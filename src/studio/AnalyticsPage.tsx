import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, Plus, RefreshCw } from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  explorerAddressUrl,
  fetchAddressTransfers,
  fetchTokenBalance,
  formatAseAmount,
  formatTokenUnits,
  shortAddress,
  toHexAddress,
} from '../lib/asentum';
import {
  formatIntervalHuman,
  getStrategyDefinition,
  getStrategyRuns,
  inspectOnChainStrategy,
  OnChainStrategySnapshot,
} from '../lib/strategies';
import { fetchLivePools, fetchVenueStats, MarketPool, VenuePlatformStats } from '../lib/venues';
import { StateLabel } from '../ui/StateLabel';

interface TokenHoldingRow {
  tokenAddress: string;
  symbol: string;
  name: string;
  decimals: number;
  walletBalanceWei: bigint;
  botLockedWei: bigint;
  spotPriceAse: number;
  estValueAse: number;
  poolKey?: string;
}

function formatCountdown(nextRunAtRaw?: string): string {
  if (!nextRunAtRaw) return '—';
  const raw = Number(nextRunAtRaw);
  if (!Number.isFinite(raw) || raw <= 0) return '—';
  const nextSec = raw > 1e12 ? Math.floor(raw / 1000) : raw;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = nextSec - nowSec;
  if (diff <= 0) return 'Due now';
  if (diff < 60) return `In ${diff}s`;
  if (diff < 3600) return `In ${Math.floor(diff / 60)}m`;
  return `In ${(diff / 3600).toFixed(1)}h`;
}

export function AnalyticsPage() {
  const { address, balanceWei, strategies, setWalletModalOpen, refreshBalance } = useWallet();
  const [snapshots, setSnapshots] = useState<OnChainStrategySnapshot[]>([]);
  const [pools, setPools] = useState<MarketPool[]>([]);
  const [venueStats, setVenueStats] = useState<VenuePlatformStats[]>([]);
  const [tokenHoldings, setTokenHoldings] = useState<TokenHoldingRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [poolsRes, statsRes, snapsRes] = await Promise.allSettled([
        fetchLivePools(),
        fetchVenueStats(),
        strategies.length > 0
          ? Promise.allSettled(
              strategies.map((s) =>
                inspectOnChainStrategy(s.address, { includeEvents: false, includeSource: false }),
              ),
            )
          : Promise.resolve([]),
      ]);

      const loadedPools = poolsRes.status === 'fulfilled' ? poolsRes.value : [];
      if (poolsRes.status === 'fulfilled') setPools(loadedPools);
      if (statsRes.status === 'fulfilled') setVenueStats(statsRes.value);

      let loadedSnaps: OnChainStrategySnapshot[] = [];
      if (snapsRes.status === 'fulfilled') {
        loadedSnaps = snapsRes.value
          .filter(
            (r): r is PromiseFulfilledResult<OnChainStrategySnapshot> => r.status === 'fulfilled',
          )
          .map((r) => r.value);
        setSnapshots(loadedSnaps);
      }

      // Compute real ARC-20 token inventory across wallet + tracked bot contracts
      const tokenCandidates = new Map<
        string,
        { symbol: string; name: string; decimals: number; price: number; poolKey?: string }
      >();

      for (const p of loadedPools) {
        const key = toHexAddress(p.tokenAddress);
        if (!tokenCandidates.has(key)) {
          tokenCandidates.set(key, {
            symbol: p.symbol,
            name: p.name,
            decimals: p.decimals,
            price: p.priceAsePerToken,
            poolKey: `${p.venue}:${p.id}`,
          });
        }
      }

      for (const s of loadedSnaps) {
        if (s.tokenAddress) {
          const key = toHexAddress(s.tokenAddress);
          if (!tokenCandidates.has(key)) {
            const matchPool = loadedPools.find(
              (p) => toHexAddress(p.tokenAddress) === key,
            );
            tokenCandidates.set(key, {
              symbol: matchPool?.symbol || `TKN-${key.slice(2, 6).toUpperCase()}`,
              name: matchPool?.name || 'ARC-20 Token',
              decimals: matchPool?.decimals || 18,
              price: matchPool?.priceAsePerToken || 0,
              poolKey: matchPool ? `${matchPool.venue}:${matchPool.id}` : undefined,
            });
          }
        }
      }

      if (address) {
        try {
          const transfers = await fetchAddressTransfers(address, 100);
          for (const tr of transfers) {
            if (tr.kind === 'token' && tr.token) {
              const key = toHexAddress(tr.token);
              if (!tokenCandidates.has(key)) {
                const matchPool = loadedPools.find(
                  (p) => toHexAddress(p.tokenAddress) === key,
                );
                tokenCandidates.set(key, {
                  symbol: tr.symbol || matchPool?.symbol || `TKN-${key.slice(2, 6).toUpperCase()}`,
                  name: tr.token_name || matchPool?.name || 'ARC-20 Token',
                  decimals: Number(tr.decimals || matchPool?.decimals || 18),
                  price: matchPool?.priceAsePerToken || 0,
                  poolKey: matchPool ? `${matchPool.venue}:${matchPool.id}` : undefined,
                });
              }
            }
          }
        } catch {
          // ignore transfer index errors
        }
      }

      const botLockedByToken = new Map<string, bigint>();
      for (const s of loadedSnaps) {
        if (s.tokenAddress && s.contractTokenBalanceWei) {
          const key = toHexAddress(s.tokenAddress);
          const cur = botLockedByToken.get(key) || 0n;
          botLockedByToken.set(key, cur + BigInt(s.contractTokenBalanceWei));
        }
      }

      const candidateEntries = Array.from(tokenCandidates.entries());
      const walletBalances: bigint[] = [];
      if (address) {
        for (let i = 0; i < candidateEntries.length; i += 8) {
          const batch = candidateEntries.slice(i, i + 8);
          const batchRes = await Promise.all(
            batch.map(([addr]) => fetchTokenBalance(addr, address)),
          );
          walletBalances.push(...batchRes);
        }
      } else {
        walletBalances.push(...candidateEntries.map(() => 0n));
      }

      const holdings: TokenHoldingRow[] = candidateEntries
        .map(([tokenAddress, meta], idx) => {
          const walletBal = walletBalances[idx] || 0n;
          const botLocked = botLockedByToken.get(tokenAddress) || 0n;
          const totalHuman =
            Number(walletBal + botLocked) / Math.pow(10, meta.decimals);
          const estValueAse = Number.isFinite(totalHuman) ? totalHuman * meta.price : 0;
          return {
            tokenAddress,
            symbol: meta.symbol,
            name: meta.name,
            decimals: meta.decimals,
            walletBalanceWei: walletBal,
            botLockedWei: botLocked,
            spotPriceAse: meta.price,
            estValueAse,
            poolKey: meta.poolKey,
          };
        })
        .filter((h) => h.walletBalanceWei > 0n || h.botLockedWei > 0n || !address)
        .sort((a, b) => b.estValueAse - a.estValueAse);

      setTokenHoldings(holdings);
      if (address) {
        await refreshBalance();
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategies, address]);

  const walletAseWei = balanceWei ?? 0n;
  const strategyTradingAseWei = snapshots.reduce(
    (sum, s) => sum + BigInt(s.contractAseBalanceWei || '0'),
    0n,
  );
  const gasEscrowWei = snapshots.reduce(
    (sum, s) => sum + BigInt(s.cronJob?.escrow || '0'),
    0n,
  );
  const gasSpentWei = snapshots.reduce(
    (sum, s) => sum + BigInt(s.cronJob?.gasSpent || '0'),
    0n,
  );
  const totalControlledWei = walletAseWei + strategyTradingAseWei + gasEscrowWei;

  const totalTokenPortfolioAse = tokenHoldings.reduce((sum, h) => sum + h.estValueAse, 0);
  const totalExecutions = snapshots.reduce(
    (sum, s) => sum + getStrategyRuns(s.rawStatus, s.cronJob),
    0,
  );
  const activeCount = snapshots.filter(
    (s) => s.status === 'active' || s.status === 'scheduled',
  ).length;
  const inactiveCount = Math.max(0, snapshots.length - activeCount);

  const templateBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; count: number; aseWei: bigint; runs: number }>();
    for (const s of snapshots) {
      const def = getStrategyDefinition(s.template);
      const cur = map.get(def.id) || { label: def.shortLabel, count: 0, aseWei: 0n, runs: 0 };
      cur.count += 1;
      cur.aseWei += BigInt(s.contractAseBalanceWei || '0') + BigInt(s.cronJob?.escrow || '0');
      cur.runs += getStrategyRuns(s.rawStatus, s.cronJob);
      map.set(def.id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [snapshots]);

  const venueBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; count: number; aseWei: bigint }>();
    for (const s of snapshots) {
      const cur = map.get(s.venueName) || { label: s.venueName, count: 0, aseWei: 0n };
      cur.count += 1;
      cur.aseWei += BigInt(s.contractAseBalanceWei || '0') + BigInt(s.cronJob?.escrow || '0');
      map.set(s.venueName, cur);
    }
    return Array.from(map.values());
  }, [snapshots]);

  const aurasPools = pools.filter((p) => p.venue === 'auras');
  const aurasTvlWei = aurasPools.reduce((sum, p) => sum + BigInt(p.reserveNativeWei), 0n);
  const asedexStats = venueStats.find((v) => v.venue === 'asedex');
  const aurasStats = venueStats.find((v) => v.venue === 'auras');
  const topTradedPools = pools.slice(0, 5);

  const pct = (part: bigint, total: bigint) => {
    if (total <= 0n) return 0;
    return Number((part * 1000n) / total) / 10;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Telemetry &amp; Portfolio</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Capital Analytics
          </h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Complete on-chain balance breakdown, ARC-20 holdings, bot Cron schedules, and network liquidity.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Chain Data</span>
        </button>
      </div>

      {/* Top 4 KPI Summary Strip */}
      <section className="grid grid-cols-1 divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17] sm:grid-cols-2 lg:grid-cols-4 sm:divide-y-0 sm:divide-x">
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Total Controlled ASE</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {address ? `${formatAseAmount(totalControlledWei, 3)} ASE` : '—'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#57585C] dark:text-neutral-400 tabular-nums">
            {address && totalTokenPortfolioAse > 0
              ? `+ ~${totalTokenPortfolioAse.toFixed(2)} ASE in tokens`
              : 'Wallet + bot capital + escrow'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Bot Fleet Status</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
            {snapshots.length > 0 ? `${activeCount} active` : '0 bots'}
          </div>
          <div className="mt-1 text-[11px] text-[#57585C] dark:text-neutral-400 tabular-nums">
            {snapshots.length > 0
              ? `${inactiveCount} completed or stopped · ${snapshots.length} total`
              : 'No bots deployed on account'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Executed Bot Runs</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#18794E] dark:text-emerald-400">
            {totalExecutions.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-[#57585C] dark:text-neutral-400">
            Confirmed Cron Registry executions
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Cron Escrow &amp; Spent</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#D9481F] dark:text-[#EA582B]">
            {formatAseAmount(gasEscrowWei, 4)} ASE
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#57585C] dark:text-neutral-400 tabular-nums">
            {formatAseAmount(gasSpentWei, 5)} ASE gas spent historically
          </div>
        </div>
      </section>

      {/* ASE Capital Distribution */}
      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold">ASE Capital Distribution</h2>
            <p className="text-xs text-[#57585C] dark:text-neutral-400">
              Trading reserves, Cron Registry gas escrow, and liquid wallet balance stay strictly separated on-chain.
            </p>
          </div>
          {address && (
            <div className="font-mono text-sm font-semibold tabular-nums">
              {formatAseAmount(totalControlledWei, 4)} ASE total
            </div>
          )}
        </div>

        {!address ? (
          <div className="border border-black/10 bg-[#F7F5F0] p-6 text-center dark:border-white/10 dark:bg-[#141412]">
            <p className="text-sm">Connect an Asentum account to inspect live ASE &amp; ARC-20 allocation.</p>
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="mt-3 bg-[#D9481F] px-5 py-2 text-xs font-medium text-white hover:bg-[#BD3B16]"
            >
              Connect Account
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="h-3.5 w-full bg-[#EFECE4] dark:bg-white/10 flex">
              <div
                style={{ width: `${pct(walletAseWei, totalControlledWei)}%` }}
                className="bg-[#111214] dark:bg-[#F2EFE9]"
              />
              <div
                style={{ width: `${pct(strategyTradingAseWei, totalControlledWei)}%` }}
                className="bg-[#18794E]"
              />
              <div
                style={{ width: `${pct(gasEscrowWei, totalControlledWei)}%` }}
                className="bg-[#D9481F]"
              />
            </div>

            <div className="grid grid-cols-1 divide-y divide-black/10 border border-black/10 dark:divide-white/10 dark:border-white/10 sm:grid-cols-2 lg:grid-cols-4 sm:divide-y-0 sm:divide-x">
              <div className="p-4">
                <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
                  <span>Wallet Liquid ASE</span>
                  <span className="tabular-nums">{pct(walletAseWei, totalControlledWei).toFixed(1)}%</span>
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums">
                  {formatAseAmount(walletAseWei, 4)} ASE
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
                  <span>Bot Trading ASE</span>
                  <span className="tabular-nums">
                    {pct(strategyTradingAseWei, totalControlledWei).toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#18794E] dark:text-emerald-400">
                  {formatAseAmount(strategyTradingAseWei, 4)} ASE
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
                  <span>Cron Escrow Remaining</span>
                  <span className="tabular-nums">{pct(gasEscrowWei, totalControlledWei).toFixed(1)}%</span>
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#D9481F] dark:text-[#EA582B]">
                  {formatAseAmount(gasEscrowWei, 4)} ASE
                </div>
              </div>
              <div className="p-4">
                <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
                  <span>Historical Gas Spent</span>
                  <span>Cumulative</span>
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#57585C] dark:text-neutral-300">
                  {formatAseAmount(gasSpentWei, 5)} ASE
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ARC-20 Token Inventory Matrix */}
      {address && (
        <section className="border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="flex flex-col gap-1 border-b border-black/10 px-6 py-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold">On-Chain ARC-20 Token Balances</h2>
              <p className="text-xs text-[#57585C] dark:text-neutral-400">
                Real token balances held in your wallet and locked inside your deployed bot contracts.
              </p>
            </div>
            <div className="font-mono text-xs tabular-nums text-[#18794E] dark:text-emerald-400">
              Est. Value: ~{totalTokenPortfolioAse.toFixed(3)} ASE
            </div>
          </div>

          {tokenHoldings.length === 0 ? (
            <div className="p-6 text-xs text-[#57585C] dark:text-neutral-400">
              No non-zero ARC-20 balances detected across tracked bots or top market pools for this account.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                    <th className="px-6 py-3">Token</th>
                    <th className="px-4 py-3 text-right">Wallet Balance</th>
                    <th className="px-4 py-3 text-right">Locked in Bots</th>
                    <th className="px-4 py-3 text-right">Spot Price</th>
                    <th className="px-4 py-3 text-right">Est. ASE Value</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10 dark:divide-white/10">
                  {tokenHoldings.map((row) => (
                    <tr key={row.tokenAddress} className="hover:bg-[#EFECE4]/40 dark:hover:bg-white/[0.02]">
                      <td className="px-6 py-3.5">
                        <div className="font-medium">{row.symbol}</div>
                        <div className="font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
                          {shortAddress(row.tokenAddress)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        {formatTokenUnits(row.walletBalanceWei, row.decimals, 4)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#18794E] dark:text-emerald-400">
                        {formatTokenUnits(row.botLockedWei, row.decimals, 4)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#57585C] dark:text-neutral-400">
                        {row.spotPriceAse > 0 ? `${row.spotPriceAse.toFixed(5)} ASE` : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium tabular-nums">
                        {row.estValueAse > 0 ? `${row.estValueAse.toFixed(3)} ASE` : '—'}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {row.poolKey ? (
                          <Link
                            to={`/app/charts?pool=${row.poolKey}`}
                            className="inline-flex items-center gap-1 text-[#D9481F] hover:underline"
                          >
                            <span>Chart</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Breakdown by Strategy Template & Venue */}
      {snapshots.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
            <h2 className="font-display text-lg font-semibold">Allocation by Bot Type</h2>
            <div className="space-y-3">
              {templateBreakdown.map((item) => {
                const share = (item.count / snapshots.length) * 100;
                return (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">
                        {item.label} ({item.count} {item.count === 1 ? 'bot' : 'bots'})
                      </span>
                      <span className="font-mono tabular-nums text-[#57585C] dark:text-neutral-400">
                        {formatAseAmount(item.aseWei, 2)} ASE · {item.runs} runs
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[#EFECE4] dark:bg-white/10">
                      <div style={{ width: `${share}%` }} className="h-full bg-[#D9481F]" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
            <h2 className="font-display text-lg font-semibold">Allocation by Liquidity Venue</h2>
            <div className="space-y-3">
              {venueBreakdown.map((item) => {
                const share = (item.count / snapshots.length) * 100;
                return (
                  <div key={item.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">
                        {item.label} ({item.count} {item.count === 1 ? 'bot' : 'bots'})
                      </span>
                      <span className="font-mono tabular-nums text-[#57585C] dark:text-neutral-400">
                        {formatAseAmount(item.aseWei, 2)} ASE
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[#EFECE4] dark:bg-white/10">
                      <div style={{ width: `${share}%` }} className="h-full bg-[#18794E]" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Full Bot Telemetry & Cron Schedule Ledger */}
      <section className="border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17]">
        <div className="flex items-center justify-between border-b border-black/10 px-6 py-4 dark:border-white/10">
          <div>
            <h2 className="font-display text-lg font-semibold">Bot Telemetry &amp; Cron Ledger</h2>
            <p className="text-xs text-[#57585C] dark:text-neutral-400">
              Live execution counts, gas escrow balances, intervals, and next scheduled blocks.
            </p>
          </div>
          <Link
            to="/app"
            className="inline-flex items-center gap-1.5 bg-[#D9481F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#BD3B16] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Launch Bot</span>
          </Link>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-6 text-sm text-[#57585C] dark:text-neutral-400">
            No strategy contracts tracked on this account yet.{' '}
            <Link to="/app" className="text-[#D9481F] hover:underline">
              Launch a bot
            </Link>{' '}
            to monitor live execution runs and Cron gas escrow.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                  <th className="px-6 py-3">Bot &amp; Contract</th>
                  <th className="px-4 py-3">Venue &amp; Pool</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Runs</th>
                  <th className="px-4 py-3 text-right">Trading ASE</th>
                  <th className="px-4 py-3 text-right">Escrow Left</th>
                  <th className="px-4 py-3 text-right">Cadence / Next</th>
                  <th className="px-6 py-3 text-right">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10 dark:divide-white/10">
                {snapshots.map((snap) => {
                  const def = getStrategyDefinition(snap.template);
                  const runs = getStrategyRuns(snap.rawStatus, snap.cronJob);
                  const maxRuns = snap.cronJob?.maxRuns;
                  const intervalSec = Number(snap.cronJob?.intervalSec || '0');
                  return (
                    <tr key={snap.address} className="hover:bg-[#EFECE4]/40 dark:hover:bg-white/[0.02]">
                      <td className="px-6 py-3.5">
                        <Link
                          to={`/app/strategy/${snap.address}`}
                          className="font-medium hover:text-[#D9481F]"
                        >
                          {def.shortLabel}
                        </Link>
                        <div className="font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
                          {shortAddress(snap.address)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#57585C] dark:text-neutral-300">
                        {snap.venueName} {snap.poolId ? `#${snap.poolId}` : ''}
                      </td>
                      <td className="px-4 py-3.5">
                        <StateLabel status={snap.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        {maxRuns && Number(maxRuns) > 0 ? `${runs} / ${maxRuns}` : runs}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#18794E] dark:text-emerald-400">
                        {formatAseAmount(snap.contractAseBalanceWei, 3)} ASE
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#D9481F] dark:text-[#EA582B]">
                        {formatAseAmount(snap.cronJob?.escrow || '0', 4)} ASE
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#57585C] dark:text-neutral-400">
                        <div>{intervalSec > 0 ? formatIntervalHuman(intervalSec) : '—'}</div>
                        <div className="text-[11px]">{formatCountdown(snap.cronJob?.nextRunAt)}</div>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <a
                          href={explorerAddressUrl(snap.address)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[#57585C] hover:text-[#D9481F]"
                        >
                          <span>View</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Asentum Protocol Venues & Most Traded Pools */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
          <h2 className="font-display text-lg font-semibold">Live Protocol Venues</h2>

          <div className="divide-y divide-black/10 border border-black/10 dark:divide-white/10 dark:border-white/10">
            <div className="p-4 flex items-center justify-between text-xs">
              <div>
                <div className="font-display text-sm font-semibold">Auras AMM</div>
                <div className="mt-0.5 text-[#57585C] dark:text-neutral-400">
                  Indexed ASE reserves: {formatAseAmount(aurasTvlWei, 2)} ASE
                </div>
              </div>
              <div className="font-mono tabular-nums">
                {aurasStats ? `${aurasStats.poolCount.toLocaleString()} pools` : '—'}
              </div>
            </div>

            <div className="p-4 flex items-center justify-between text-xs">
              <div>
                <div className="font-display text-sm font-semibold">AseDex AMM</div>
                <div className="mt-0.5 text-[#57585C] dark:text-neutral-400">
                  {asedexStats?.realAseTvlWei
                    ? `Protocol ASE TVL: ${formatAseAmount(asedexStats.realAseTvlWei, 0)} ASE · Volume: ${formatAseAmount(asedexStats.aseSwapVolumeWei || '0', 0)} ASE · ${Number(asedexStats.swapCount || '0').toLocaleString()} swaps`
                    : 'AsePad ecosystem spot AMM'}
                </div>
              </div>
              <div className="font-mono tabular-nums">
                {asedexStats ? `${asedexStats.poolCount.toLocaleString()} pools` : '—'}
              </div>
            </div>
          </div>
        </div>

        <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Top Traded Pools (24h)</h2>
            <Link to="/app/markets" className="text-xs font-medium text-[#D9481F] hover:underline">
              View All
            </Link>
          </div>

          <div className="divide-y divide-black/10 border-t border-black/10 dark:divide-white/10 dark:border-white/10">
            {topTradedPools.map((pool) => (
              <div key={`${pool.venue}-${pool.id}`} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-medium">{pool.symbol} / ASE</span>
                  <span className="ml-2 text-[#57585C] dark:text-neutral-400">
                    {pool.venue === 'auras' ? 'Auras' : 'AseDex'} #{pool.id}
                  </span>
                </div>
                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span className="text-[#18794E] dark:text-emerald-400">
                    {pool.volume24hAse && pool.volume24hAse > 0
                      ? `${pool.volume24hAse.toFixed(1)} ASE vol`
                      : `${formatAseAmount(pool.reserveNativeWei, 0)} ASE liq`}
                  </span>
                  <Link
                    to={`/app/charts?pool=${pool.venue}:${pool.id}`}
                    className="font-sans font-medium text-[#D9481F] hover:underline"
                  >
                    Chart →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

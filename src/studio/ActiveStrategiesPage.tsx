import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  computeStrategyPnl,
  getFinalStrategyPnl,
  getStrategyDefinition,
  getStrategyRuns,
  getStrategyTradesCount,
  inspectOnChainStrategy,
  OnChainStrategySnapshot,
  OnChainStrategyState,
} from '../lib/strategies';
import { fetchLivePools, MarketPool } from '../lib/venues';
import {
  fetchAddressTransfers,
  fetchContractEvents,
  fetchTokenBalance,
  formatAseAmount,
  formatTokenUnits,
  isValidAddress,
  shortAddress,
  toAse1,
  toHexAddress,
} from '../lib/asentum';

/** Closed bots may need recent Fill events to recover the token amount after withdrawal. */
function needsFillEvents(snap: OnChainStrategySnapshot): boolean {
  if (getFinalStrategyPnl(snap.address)) return false;
  const rs = snap.rawStatus || {};
  if (snap.template === 'dca' || snap.template === 'mean-reversion') {
    return (
      BigInt(snap.contractTokenBalanceWei || '0') === 0n &&
      Number(rs.spentAseWei || '0') > 0
    );
  }
  if (snap.template === 'momentum-trader') {
    return Number(rs.earned || '0') > 0;
  }
  return false;
}

async function attachFillEvents(snap: OnChainStrategySnapshot): Promise<OnChainStrategySnapshot> {
  if (!needsFillEvents(snap) || (snap.events && snap.events.length > 0)) return snap;
  const logs = await fetchContractEvents(snap.address, undefined, 1500).catch(() => []);
  if (!logs.length) return snap;
  return {
    ...snap,
    events: logs.map((l) => ({
      eventName: l.topics?.[0] ? `Event ${l.topics[0].slice(0, 10)}` : 'Log',
      blockNumber: Number(l.blockNumber || 0),
      txHash: String(l.transactionHash || ''),
      rawTopics: l.topics || [],
      data: String(l.data || ''),
    })),
  };
}
import { StateLabel } from '../ui/StateLabel';

const FILTERS: { id: 'all' | OnChainStrategyState; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'completed', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
];

const ACTIVE_SNAPS_STORAGE_PREFIX = 'strata.activeSnaps.v1:';

function readStoredSnapshots(owner: string | null): OnChainStrategySnapshot[] {
  try {
    if (!owner || typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(ACTIVE_SNAPS_STORAGE_PREFIX + owner.toLowerCase());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OnChainStrategySnapshot[]) : [];
  } catch {
    return [];
  }
}

function writeStoredSnapshots(owner: string | null, snaps: OnChainStrategySnapshot[]): void {
  try {
    if (!owner || typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ACTIVE_SNAPS_STORAGE_PREFIX + owner.toLowerCase(), JSON.stringify(snaps));
  } catch {
    // ignore quota errors
  }
}

export function ActiveStrategiesPage() {
  const { address, balanceWei, strategies, addTrackedStrategy, removeTrackedStrategy, setWalletModalOpen } =
    useWallet();
  const [filter, setFilter] = useState<'all' | OnChainStrategyState>('all');
  const [snapshots, setSnapshots] = useState<OnChainStrategySnapshot[]>(() => readStoredSnapshots(address));
  const [pools, setPools] = useState<MarketPool[]>([]);
  const [walletTokens, setWalletTokens] = useState<
    { symbol: string; tokenAddress: string; balanceWei: bigint; decimals: number; valueAse: number }[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [trackAddr, setTrackAddr] = useState('');
  const [trackError, setTrackError] = useState('');

  useEffect(() => {
    const cached = readStoredSnapshots(address);
    if (cached.length > 0) setSnapshots(cached);
  }, [address]);

  const refreshAll = async () => {
    setLoading(true);
    try {
      const poolsPromise = fetchLivePools().catch(() => [] as MarketPool[]);
      const results =
        strategies.length > 0
          ? await Promise.allSettled(
              strategies.map((s) =>
                inspectOnChainStrategy(s.address, { includeEvents: false, includeSource: false }),
              ),
            )
          : ([] as PromiseSettledResult<OnChainStrategySnapshot>[]);

      const loaded = results
        .filter((r): r is PromiseFulfilledResult<OnChainStrategySnapshot> => r.status === 'fulfilled')
        .map((r) => r.value);
      // Paint strategy cards immediately before fetching Fill events or pools.
      setSnapshots(loaded);
      writeStoredSnapshots(address, loaded);
      setLoading(false);

      const enriched = await Promise.all(loaded.map((s) => attachFillEvents(s)));
      setSnapshots(enriched);
      writeStoredSnapshots(address, enriched);

      const poolList = await poolsPromise;
      setPools(poolList);

      if (address) {
        const seen = new Map<
          string,
          { symbol: string; tokenAddress: string; decimals: number; priceAsePerToken: number }
        >();
        for (const p of poolList.slice(0, 32)) {
          const hex = toHexAddress(p.tokenAddress);
          if (!seen.has(hex)) {
            seen.set(hex, {
              symbol: p.symbol,
              tokenAddress: p.tokenAddress,
              decimals: p.decimals || 18,
              priceAsePerToken: p.priceAsePerToken,
            });
          }
        }
        try {
          const transfers = await fetchAddressTransfers(address, 100);
          for (const tr of transfers) {
            if (tr.kind === 'token' && tr.token) {
              const hex = toHexAddress(tr.token);
              if (!seen.has(hex)) {
                seen.set(hex, {
                  symbol: tr.symbol || `TKN-${hex.slice(2, 6).toUpperCase()}`,
                  tokenAddress: hex,
                  decimals: Number(tr.decimals || 18),
                  priceAsePerToken: 0,
                });
              }
            }
          }
        } catch {
          // ignore transfer index errors
        }
        const uniqueTokens = Array.from(seen.values());
        const held: {
          symbol: string;
          tokenAddress: string;
          balanceWei: bigint;
          decimals: number;
          valueAse: number;
        }[] = [];
        for (let i = 0; i < uniqueTokens.length; i += 16) {
          const batch = uniqueTokens.slice(i, i + 16);
          const bals = await Promise.all(
            batch.map((p) => fetchTokenBalance(p.tokenAddress, address)),
          );
          batch.forEach((p, idx) => {
            const bal = bals[idx] || 0n;
            if (bal > 0n) {
              const human = Number(bal) / Math.pow(10, p.decimals || 18);
              held.push({
                symbol: p.symbol,
                tokenAddress: p.tokenAddress,
                balanceWei: bal,
                decimals: p.decimals || 18,
                valueAse: Number.isFinite(human) ? human * p.priceAsePerToken : 0,
              });
            }
          });
        }
        held.sort((a, b) => b.valueAse - a.valueAse);
        setWalletTokens(held);
      } else {
        setWalletTokens([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategies, address]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError('');
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (!isValidAddress(trackAddr)) {
      setTrackError('Enter a valid Asentum contract address (ase1... or 0x...).');
      return;
    }
    try {
      const snap = await inspectOnChainStrategy(trackAddr.trim(), {
        includeEvents: false,
        includeSource: false,
      });
      addTrackedStrategy({
        address: toAse1(trackAddr.trim()),
        template: snap.template || 'custom',
        pairLabel: snap.poolId ? `Pool #${snap.poolId} / ASE` : 'Custom Contract',
        venueName: snap.venueName,
        createdAt: Date.now(),
      });
      setTrackAddr('');
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Unable to inspect contract.');
    }
  };

  const contractCapitalWei = snapshots.reduce(
    (sum, s) => sum + BigInt(s.contractAseBalanceWei || '0'),
    0n,
  );
  const totalEscrowWei = snapshots.reduce(
    (sum, s) => sum + BigInt(s.cronJob?.escrow || '0'),
    0n,
  );

  const isSettledEmpty = (s: OnChainStrategySnapshot): boolean => {
    const inactive = s.status === 'stopped' || s.status === 'completed' || s.status === 'failed';
    if (!inactive || s.cronJob) return false;
    return (
      BigInt(s.contractAseBalanceWei || '0') === 0n &&
      BigInt(s.contractTokenBalanceWei || '0') === 0n
    );
  };

  const handleDismiss = (e: React.MouseEvent, addr: string) => {
    e.preventDefault();
    e.stopPropagation();
    removeTrackedStrategy(addr);
    setSnapshots((prev) => prev.filter((s) => s.address !== addr));
  };

  const handleClearEmpty = () => {
    const emptyAddrs = snapshots.filter(isSettledEmpty).map((s) => s.address);
    for (const addr of emptyAddrs) {
      removeTrackedStrategy(addr);
    }
    setSnapshots((prev) => prev.filter((s) => !isSettledEmpty(s)));
  };

  const emptyCount = snapshots.filter(isSettledEmpty).length;

  const filtered = snapshots
    .filter((s) => (filter === 'all' ? true : s.status === filter))
    .sort((a, b) => Number(isSettledEmpty(a)) - Number(isSettledEmpty(b)));

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Portfolio</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Active Strategies
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium text-[#111214] hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            to="/app"
            className="inline-flex items-center gap-1.5 bg-[#D9481F] px-4 py-2 text-xs font-medium text-white hover:bg-[#BD3B16]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Strategy</span>
          </Link>
        </div>
      </div>

      {/* Horizontal Ledger Strip (replaces 4 KPI cards) */}
      {address && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17] sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
            <div className="px-5 py-4">
              <div className="text-xs text-[#57585C] dark:text-neutral-400">Wallet Available</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                {balanceWei !== null ? `${formatAseAmount(balanceWei, 4)} ASE` : '—'}
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="text-xs text-[#57585C] dark:text-neutral-400">Strategy Trading Capital</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
                {formatAseAmount(contractCapitalWei, 4)} ASE
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="text-xs text-[#57585C] dark:text-neutral-400">Cron Gas Escrow</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#D9481F] dark:text-[#EA582B]">
                {formatAseAmount(totalEscrowWei, 4)} ASE
              </div>
            </div>
          </div>

          {walletTokens.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border border-black/10 bg-white px-5 py-2.5 text-xs dark:border-white/10 dark:bg-[#1A1A17]">
              <span className="text-[#57585C] dark:text-neutral-400">Wallet Tokens:</span>
              {walletTokens.map((t) => (
                <span key={t.tokenAddress} className="font-mono tabular-nums">
                  <strong className="font-medium text-[#111214] dark:text-[#F2EFE9]">
                    {formatTokenUnits(t.balanceWei, t.decimals, 2)} {t.symbol}
                  </strong>
                  {t.valueAse > 0 && (
                    <span className="ml-1 text-[#57585C] dark:text-neutral-400">
                      (≈{t.valueAse < 0.01 ? t.valueAse.toFixed(4) : t.valueAse.toFixed(2)} ASE)
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filters + Track Contract Input */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === f.id
                  ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                  : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400'
              }`}
            >
              {f.label}
            </button>
          ))}
          {emptyCount > 0 && (
            <button
              type="button"
              onClick={handleClearEmpty}
              className="px-3 py-1.5 text-xs font-medium border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400 dark:hover:text-[#F2EFE9] whitespace-nowrap"
            >
              Clear empty ({emptyCount})
            </button>
          )}
        </div>

        <form onSubmit={handleTrack} className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57585C]" />
            <input
              type="text"
              value={trackAddr}
              onChange={(e) => setTrackAddr(e.target.value)}
              placeholder="Track contract address (ase1...)"
              className="w-64 border border-black/15 bg-white py-1.5 pl-8 pr-3 font-mono text-xs text-[#111214] focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
            />
          </div>
          <button
            type="submit"
            className="border border-black/15 bg-white px-3.5 py-1.5 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:hover:bg-white/5"
          >
            Track
          </button>
        </form>
      </div>

      {trackError && <p className="text-xs text-[#C22727] dark:text-red-400">{trackError}</p>}

      {!address ? (
        <div className="border border-black/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#1A1A17]">
          <p className="font-display text-lg font-medium">
            Connect an Asentum account to inspect your strategies
          </p>
          <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
            Use your Asentum browser wallet or inspect any existing account in read-only Watch mode.
          </p>
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="mt-5 bg-[#D9481F] px-6 py-2.5 text-xs font-medium text-white hover:bg-[#BD3B16]"
          >
            Connect Account
          </button>
        </div>
      ) : strategies.length === 0 ? (
        <div className="border border-black/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#1A1A17]">
          <p className="font-display text-lg font-medium">No strategies tracked yet</p>
          <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
            Compose a new automated rule or paste an existing contract address above to monitor it.
          </p>
          <Link
            to="/app"
            className="mt-5 inline-flex items-center gap-2 bg-[#D9481F] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#BD3B16]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Compose First Strategy</span>
          </Link>
        </div>
      ) : loading && snapshots.length === 0 ? (
        <div className="border border-black/10 bg-white p-8 text-sm text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17]">
          Reading on-chain status for {strategies.length} contract(s)…
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-black/10 bg-white p-8 text-center text-sm text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17]">
          No strategies match the selected filter.
        </div>
      ) : (
        <div className="divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17]">
          {filtered.map((snap) => {
            const def = getStrategyDefinition(snap.template);
            const tracked = strategies.find((s) => s.address === snap.address);
            const runs = getStrategyRuns(snap.rawStatus, snap.cronJob);
            const trades = getStrategyTradesCount(snap);
            const isSignalOnly = snap.template === 'momentum-signal';
            const nextRunMs = Number(snap.cronJob?.nextRunAt || '0');
            const pool = pools.find(
              (p) =>
                (snap.tokenAddress && toHexAddress(p.tokenAddress) === toHexAddress(snap.tokenAddress)) ||
                (snap.poolId && p.id === snap.poolId && p.ammAddress.toLowerCase() === snap.ammAddress.toLowerCase()),
            );
            const pnl = computeStrategyPnl(snap, pool?.priceAsePerToken || 0, pool?.decimals || 18);
            const pnlSign = pnl.pnlAse > 0 ? '+' : '';
            const pnlClass = !pnl.hasTrades
              ? 'text-[#57585C] dark:text-neutral-400'
              : pnl.pnlAse >= 0
                ? 'text-[#18794E] dark:text-emerald-400'
                : 'text-[#C22727] dark:text-red-400';
            const settledEmpty = isSettledEmpty(snap);
            const pnlLabel = isSignalOnly ? '—' : !pnl.hasTrades
              ? 'No trades'
              : pnl.proceedsOnly
                ? `${pnlSign}${pnl.pnlAse.toFixed(4)} ASE earned`
                : `${pnlSign}${pnl.pnlAse.toFixed(4)} ASE (${pnl.pnlPct > 0 ? '+' : ''}${pnl.pnlPct.toFixed(2)}%)`;
            return (
              <Link
                key={snap.address}
                to={`/app/strategy/${snap.address}`}
                className={`flex flex-col gap-4 p-5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                  settledEmpty
                    ? 'bg-[#F7F5F0]/70 hover:bg-[#EFECE4] dark:bg-[#121210] dark:hover:bg-white/[0.04]'
                    : 'hover:bg-[#EFECE4]/60 dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-semibold">{def.name}</span>
                    <span className="text-xs text-[#57585C]">·</span>
                    <span className="text-sm text-[#57585C] dark:text-neutral-300">
                      {tracked?.pairLabel || `Pool #${snap.poolId}`}
                    </span>
                    <span className="text-xs text-[#57585C]">·</span>
                    <span className="text-xs text-[#57585C] dark:text-neutral-400">
                      {snap.venueName}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-[#57585C] dark:text-neutral-400">
                    {shortAddress(snap.address)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 text-xs">
                  <div>
                    <div className="text-[#57585C] dark:text-neutral-400">Status</div>
                    <div className="mt-0.5">
                      <StateLabel status={snap.status} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#57585C] dark:text-neutral-400">Checks / Trades</div>
                    <div className="mt-0.5 font-mono tabular-nums">
                      {runs}
                      <span className="text-[#57585C] dark:text-neutral-400">
                        {isSignalOnly ? ' · signal' : ` · ${trades} ${trades === 1 ? 'trade' : 'trades'}`}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#57585C] dark:text-neutral-400">
                      {pnl.final ? 'PnL (final)' : 'PnL'}
                    </div>
                    <div className={`mt-0.5 font-mono tabular-nums ${pnlClass}`}>{pnlLabel}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#57585C] dark:text-neutral-400">Contract ASE</div>
                    <div className="mt-0.5 font-mono tabular-nums">
                      {formatAseAmount(snap.contractAseBalanceWei, 4)} ASE
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#57585C] dark:text-neutral-400">Gas Escrow</div>
                    <div className="mt-0.5 font-mono tabular-nums">
                      {snap.cronJob ? `${formatAseAmount(snap.cronJob.escrow, 4)} ASE` : '—'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#57585C] dark:text-neutral-400">Next Check</div>
                    <div className="mt-0.5 font-mono tabular-nums">
                      {snap.cronJob && nextRunMs > 0
                        ? nextRunMs > Date.now()
                          ? new Date(nextRunMs).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Due next block'
                        : '—'}
                    </div>
                  </div>
                  {settledEmpty && (
                    <button
                      type="button"
                      onClick={(e) => handleDismiss(e, snap.address)}
                      title="Remove from list"
                      aria-label="Remove empty bot from list"
                      className="rounded p-1 text-[#57585C] hover:bg-black/10 hover:text-[#111214] dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-[#F2EFE9]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <ArrowRight className="h-4 w-4 text-[#57585C]" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

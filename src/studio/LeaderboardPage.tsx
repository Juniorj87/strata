import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, RefreshCw, ShieldCheck, Trophy } from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { explorerAddressUrl, formatAseAmount, shortAddress, toHexAddress } from '../lib/asentum';
import { getCachedLeaderboard, LeaderboardSnapshot, loadLeaderboard } from '../lib/leaderboard';

type SortKey = 'points' | 'running' | 'fills' | 'gross' | 'escrow';

export function LeaderboardPage() {
  const { address, strategies } = useWallet();
  const [data, setData] = useState<LeaderboardSnapshot | null>(() => getCachedLeaderboard());
  const [loading, setLoading] = useState(() => !getCachedLeaderboard());
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'wallets' | 'bots'>('wallets');
  const [sortKey, setSortKey] = useState<SortKey>('points');

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const snap = await loadLeaderboard(strategies.map((s) => s.address));
      setData(snap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load on-chain leaderboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategies.length]);

  const sortedWallets = useMemo(() => {
    if (!data) return [];
    return [...data.wallets].sort((a, b) => {
      switch (sortKey) {
        case 'running':
          return b.running - a.running || b.points - a.points;
        case 'fills':
          return b.fills - a.fills || b.points - a.points;
        case 'gross':
          return b.grossAseWei > a.grossAseWei ? 1 : b.grossAseWei < a.grossAseWei ? -1 : b.fills - a.fills;
        case 'escrow':
          return b.escrowWei > a.escrowWei ? 1 : b.escrowWei < a.escrowWei ? -1 : b.points - a.points;
        default:
          return b.points - a.points || b.fills - a.fills;
      }
    });
  }, [data, sortKey]);

  const myHex = address ? toHexAddress(address) : '';
  const myRankIdx = useMemo(
    () => (myHex ? sortedWallets.findIndex((w) => w.walletHex === myHex) : -1),
    [sortedWallets, myHex],
  );
  const myRow = myRankIdx >= 0 ? sortedWallets[myRankIdx] : null;

  const totalRunning = useMemo(
    () => data?.strategies.filter((s) => s.running).length ?? 0,
    [data],
  );
  const totalFills = useMemo(
    () => data?.wallets.reduce((sum, w) => sum + w.fills, 0) ?? 0,
    [data],
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">On-Chain Rankings</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">Leaderboard</h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Wallets and verified strategy contracts ranked by deployments, active bots, executions, and gross ASE volume.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:hover:bg-white/5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            to="/app"
            className="inline-flex items-center gap-1.5 bg-[#D9481F] px-4 py-2 text-xs font-medium text-white hover:bg-[#BD3B16]"
          >
            <span>Deploy Bot</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Ranked Wallets</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {data ? data.wallets.length : '—'}
          </div>
        </div>
        <div className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Running Bots</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{data ? totalRunning : '—'}</div>
        </div>
        <div className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Indexed Executions</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">{data ? totalFills : '—'}</div>
        </div>
        <div className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Your Rank</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#D9481F] dark:text-[#EA582B]">
            {myRow ? `#${myRankIdx + 1} (${myRow.points} pts)` : address ? 'Unranked' : '—'}
          </div>
        </div>
      </div>

      {error && (
        <div className="border border-[#C22727]/30 bg-[#C22727]/10 px-4 py-3 text-xs text-[#C22727] dark:text-red-300">
          {error}
        </div>
      )}

      {/* Tabs + Sort */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 border border-black/10 bg-white p-1 dark:border-white/10 dark:bg-[#1A1A17]">
          {(['wallets', 'bots'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 text-xs font-medium transition-colors ${
                tab === t
                  ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                  : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400'
              }`}
            >
              {t === 'wallets' ? `Wallets (${sortedWallets.length})` : `Verified Bots (${data?.strategies.length ?? 0})`}
            </button>
          ))}
        </div>

        {tab === 'wallets' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-[#57585C] dark:text-neutral-400">Sort:</span>
            {(
              [
                { id: 'points', label: 'Points' },
                { id: 'running', label: 'Running' },
                { id: 'fills', label: 'Executions' },
                { id: 'gross', label: 'Gross ASE' },
                { id: 'escrow', label: 'Gas Escrow' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortKey(opt.id)}
                className={`px-2.5 py-1 border text-xs transition-colors ${
                  sortKey === opt.id
                    ? 'border-[#111214] bg-[#111214] text-white dark:border-[#F2EFE9] dark:bg-[#F2EFE9] dark:text-[#111210]'
                    : 'border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17] overflow-x-auto">
        {loading && !data ? (
          <div className="p-8 text-center text-xs text-[#57585C] dark:text-neutral-400">
            Scanning Strata Hub registrations and on-chain bot states…
          </div>
        ) : tab === 'wallets' ? (
          sortedWallets.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#57585C] dark:text-neutral-400">
              No verified strategy deployments found in the scanned block window yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                  <th className="px-4 py-3 font-medium">Rank</th>
                  <th className="px-4 py-3 font-medium">Wallet</th>
                  <th className="px-4 py-3 font-medium text-right">Points</th>
                  <th className="px-4 py-3 font-medium text-right">Deploys</th>
                  <th className="px-4 py-3 font-medium text-right">Running</th>
                  <th className="px-4 py-3 font-medium text-right">Executions</th>
                  <th className="px-4 py-3 font-medium text-right">Gas Escrow</th>
                  <th className="px-4 py-3 font-medium text-right">Gross ASE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10 dark:divide-white/10">
                {sortedWallets.map((row, idx) => {
                  const isMe = myHex && row.walletHex === myHex;
                  return (
                    <tr
                      key={row.walletHex}
                      className={isMe ? 'bg-[#D9481F]/10 dark:bg-[#EA582B]/15' : 'hover:bg-[#EFECE4]/50 dark:hover:bg-white/[0.02]'}
                    >
                      <td className="px-4 py-3 font-mono font-medium">
                        <span className="inline-flex items-center gap-1">
                          {idx < 3 && <Trophy className="h-3.5 w-3.5 text-[#D9481F]" />}
                          #{idx + 1}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <a
                          href={explorerAddressUrl(row.walletAse1)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:text-[#D9481F]"
                        >
                          <span>{shortAddress(row.walletAse1)}</span>
                          <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                        {isMe && (
                          <span className="ml-2 text-[10px] font-sans font-medium text-[#D9481F] dark:text-[#EA582B]">
                            You
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-right tabular-nums">{row.points}</td>
                      <td className="px-4 py-3 font-mono text-right tabular-nums">{row.deploys}</td>
                      <td className="px-4 py-3 font-mono text-right tabular-nums">{row.running}</td>
                      <td className="px-4 py-3 font-mono text-right tabular-nums">{row.fills}</td>
                      <td className="px-4 py-3 font-mono text-right tabular-nums">
                        {formatAseAmount(row.escrowWei, 4)} ASE
                      </td>
                      <td className="px-4 py-3 font-mono text-right tabular-nums">
                        {formatAseAmount(row.grossAseWei, 2)} ASE
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                <th className="px-4 py-3 font-medium">Contract</th>
                <th className="px-4 py-3 font-medium">Template</th>
                <th className="px-4 py-3 font-medium">Owner</th>
                <th className="px-4 py-3 font-medium">State</th>
                <th className="px-4 py-3 font-medium text-right">Executions</th>
                <th className="px-4 py-3 font-medium text-right">Gas Escrow</th>
                <th className="px-4 py-3 font-medium text-right">Gross ASE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 dark:divide-white/10">
              {(data?.strategies ?? []).map((bot) => (
                <tr key={bot.address} className="hover:bg-[#EFECE4]/50 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono">
                    <Link to={`/app/strategy/${bot.address}`} className="inline-flex items-center gap-1 text-[#D9481F] hover:underline">
                      <span>{shortAddress(bot.address)}</span>
                      {bot.hashVerified && <ShieldCheck className="h-3 w-3 text-[#18794E]" />}
                    </Link>
                  </td>
                  <td className="px-4 py-3 uppercase font-mono">{bot.template}</td>
                  <td className="px-4 py-3 font-mono">{shortAddress(bot.ownerAse1)}</td>
                  <td className="px-4 py-3">{bot.running ? 'Running' : 'Stopped'}</td>
                  <td className="px-4 py-3 font-mono text-right tabular-nums">{bot.fills}</td>
                  <td className="px-4 py-3 font-mono text-right tabular-nums">
                    {formatAseAmount(bot.escrowWei, 4)} ASE
                  </td>
                  <td className="px-4 py-3 font-mono text-right tabular-nums">
                    {formatAseAmount(bot.grossAseWei, 2)} ASE
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

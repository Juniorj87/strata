import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, BarChart3, Plus, RefreshCw, Search } from 'lucide-react';
import { fetchLivePools, fetchVenueStats, MarketPool, VenuePlatformStats } from '../lib/venues';
import { formatAseAmount, formatTokenUnits } from '../lib/asentum';

type SortMode = 'volume' | 'liquidity' | 'price';

function formatCompactAse(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(2)}K`;
  if (val >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

function formatCompactUnits(weiStr: string, decimals = 18): string {
  try {
    const val = Number(BigInt(weiStr)) / Math.pow(10, decimals);
    if (!Number.isFinite(val) || val <= 0) return '0';
    if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
    return val.toFixed(1);
  } catch {
    return formatTokenUnits(weiStr, decimals, 1);
  }
}

export function MarketsPage() {
  const [pools, setPools] = useState<MarketPool[]>([]);
  const [stats, setStats] = useState<VenuePlatformStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [venue, setVenue] = useState<'all' | 'auras' | 'asedex'>('all');
  const [sortBy, setSortBy] = useState<SortMode>('volume');
  const [query, setQuery] = useState('');

  const load = async (force = false) => {
    setLoading(true);
    setError('');
    try {
      const [p, s] = await Promise.all([fetchLivePools(force), fetchVenueStats(force)]);
      setPools(p);
      setStats(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Asentum AMM endpoints.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(false);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = pools.filter((p) => {
      if (venue !== 'all' && p.venue !== venue) return false;
      if (!q) return true;
      return (
        p.symbol.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.tokenAddress.toLowerCase().includes(q) ||
        p.id === q
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'volume') {
        const va = a.volume24hAse || 0;
        const vb = b.volume24hAse || 0;
        if (Math.abs(vb - va) > 0.0001) return vb - va;
      } else if (sortBy === 'price') {
        if (b.priceAsePerToken !== a.priceAsePerToken) {
          return b.priceAsePerToken - a.priceAsePerToken;
        }
      }
      const diff = BigInt(b.reserveNativeWei) - BigInt(a.reserveNativeWei);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
    return sorted;
  }, [pools, venue, sortBy, query]);

  const aurasStat = stats.find((s) => s.venue === 'auras');
  const asedexStat = stats.find((s) => s.venue === 'asedex');

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Liquidity &amp; Volume</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Most Traded Markets
          </h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Ranked by 24h ASE trading volume and live on-chain reserves across AseDex and Auras AMM.
          </p>
        </div>

        <button
          type="button"
          onClick={() => load(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Pools</span>
        </button>
      </div>

      {/* Venue Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17] md:grid-cols-2 md:divide-y-0 md:divide-x">
        <div className="p-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold">Auras AMM</h2>
            <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
              Flagship native AMM pairing ASE with ARC-20 tokens and TWAP price oracles.
            </p>
          </div>
          <div className="text-right font-mono text-xs tabular-nums text-[#57585C] dark:text-neutral-400 shrink-0">
            {aurasStat ? `${aurasStat.poolCount.toLocaleString()} pools` : '—'}
          </div>
        </div>

        <div className="p-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold">AseDex AMM</h2>
            <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
              {asedexStat?.realAseTvlWei
                ? `Confirmed ASE TVL: ${formatAseAmount(asedexStat.realAseTvlWei, 0)} ASE · Volume: ${formatAseAmount(asedexStat.aseSwapVolumeWei || '0', 0)} ASE`
                : 'Spot liquidity integrated with AsePad ecosystem launches.'}
            </p>
          </div>
          <div className="text-right font-mono text-xs tabular-nums text-[#57585C] dark:text-neutral-400 shrink-0">
            {asedexStat ? `${asedexStat.poolCount.toLocaleString()} pools` : '—'}
          </div>
        </div>
      </div>

      {/* Filters & Sort */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            {(['all', 'asedex', 'auras'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVenue(v)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  venue === v
                    ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                    : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400'
                }`}
              >
                {v === 'all' ? 'All Venues' : v === 'auras' ? 'Auras AMM' : 'AseDex'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 border border-black/15 bg-white p-0.5 dark:border-white/15 dark:bg-[#1A1A17]">
            {(
              [
                { id: 'volume', label: 'Most Traded (24h)' },
                { id: 'liquidity', label: 'Liquidity' },
                { id: 'price', label: 'Spot Price' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  sortBy === s.id
                    ? 'bg-[#D9481F] text-white'
                    : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-[#F2EFE9]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57585C]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol, name, or address…"
            className="w-full sm:w-72 border border-black/15 bg-white py-2 pl-9 pr-3 text-xs focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17]"
          />
        </div>
      </div>

      {error && (
        <div className="border border-[#C22727]/30 bg-[#C22727]/10 p-4 text-xs text-[#C22727]">
          {error}
        </div>
      )}

      {/* Swiss Timetable */}
      <div className="overflow-x-auto border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17]">
        {loading && pools.length === 0 ? (
          <div className="p-8 text-sm text-[#57585C]">Fetching live AMM pools and 24h trading volume…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#57585C]">No matching pools found.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-black/10 text-xs font-medium text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                <th className="pl-4 pr-2 py-3.5">Pair</th>
                <th className="px-2 py-3.5">Venue</th>
                <th className="px-2 py-3.5 text-right">Spot Price</th>
                <th className="px-2 py-3.5 text-right">24h Volume</th>
                <th className="px-2 py-3.5 text-right">ASE Liq.</th>
                <th className="px-2 py-3.5 text-right">Token Res.</th>
                <th className="px-2 py-3.5 text-right">Fee</th>
                <th className="pl-2 pr-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10 dark:divide-white/10">
              {filtered.map((pool) => (
                <tr
                  key={`${pool.venue}-${pool.id}`}
                  className="hover:bg-[#EFECE4]/50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <td className="pl-4 pr-2 py-3.5 max-w-[165px]">
                    <div className="font-medium truncate">{pool.symbol} / ASE</div>
                    <div className="text-xs text-[#57585C] dark:text-neutral-400 truncate">
                      {pool.name} · #{pool.id}
                    </div>
                  </td>
                  <td className="px-2 py-3.5 text-xs text-[#57585C] dark:text-neutral-300 whitespace-nowrap">
                    {pool.venue === 'auras' ? 'Auras' : 'AseDex'}
                  </td>
                  <td className="px-2 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                    {pool.priceAsePerToken < 0.0001
                      ? pool.priceAsePerToken.toExponential(2)
                      : pool.priceAsePerToken < 0.001
                        ? pool.priceAsePerToken.toFixed(6)
                        : pool.priceAsePerToken.toFixed(4)}{' '}
                    ASE
                  </td>
                  <td className="px-2 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                    {pool.volume24hAse && pool.volume24hAse > 0 ? (
                      <span className="font-medium text-[#18794E] dark:text-emerald-400">
                        {formatCompactAse(pool.volume24hAse)} ASE
                      </span>
                    ) : (
                      <span className="text-[#57585C] dark:text-neutral-500">—</span>
                    )}
                  </td>
                  <td className="px-2 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                    {formatAseAmount(pool.reserveNativeWei, 1)} ASE
                  </td>
                  <td className="px-2 py-3.5 text-right font-mono text-xs tabular-nums text-[#57585C] dark:text-neutral-400 whitespace-nowrap">
                    {formatCompactUnits(pool.reserveTokenWei, pool.decimals)} {pool.symbol}
                  </td>
                  <td className="px-2 py-3.5 text-right font-mono text-xs tabular-nums text-[#57585C] whitespace-nowrap">
                    {(Number(pool.feeBps) / 100).toFixed(2)}%
                  </td>
                  <td className="pl-2 pr-4 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Link
                        to={`/app/charts?pool=${pool.venue}:${pool.id}`}
                        className="inline-flex items-center gap-1 border border-black/15 px-2 py-1.5 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5 whitespace-nowrap"
                      >
                        <BarChart3 className="h-3 w-3" />
                        <span>Chart</span>
                      </Link>
                      <Link
                        to={`/app/swap?pool=${pool.venue}:${pool.id}`}
                        className="inline-flex items-center gap-1 border border-black/15 px-2 py-1.5 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5 whitespace-nowrap"
                      >
                        <ArrowLeftRight className="h-3 w-3" />
                        <span>Swap</span>
                      </Link>
                      <Link
                        to={`/app?pool=${pool.venue}:${pool.id}`}
                        className="inline-flex items-center gap-1 bg-[#D9481F] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#BD3B16] whitespace-nowrap"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Automate</span>
                      </Link>
                    </div>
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

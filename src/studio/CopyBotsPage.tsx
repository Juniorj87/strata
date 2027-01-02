import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Copy, RefreshCw, TrendingUp } from 'lucide-react';
import {
  buildCopyBotLink,
  CopyBotRow,
  formatCopyBotPnlAse,
  getCachedCopyBots,
  loadCopyBots,
} from '../lib/copyBots';
import { shortAddress } from '../lib/asentum';

export function CopyBotsPage() {
  const [rows, setRows] = useState<CopyBotRow[]>(() => getCachedCopyBots());
  const [loading, setLoading] = useState(() => getCachedCopyBots().length === 0);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  const refresh = async (force = false) => {
    setLoading(true);
    setError('');
    try {
      const list = await loadCopyBots(force, (partial) => {
        setRows(partial);
      });
      setRows(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load profitable strategies.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Community Strategies</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">Copy Bots</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#57585C] dark:text-neutral-400">
            Profitable bots created by STRATA users. Copying fills the bot form with the same
            settings already adjusted to the current pool price, balance checks and gas values.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refresh(true)}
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
            <span>Create Bot</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {error && (
        <div className="border border-[#C22727]/30 bg-[#C22727]/10 p-4 text-xs text-[#C22727]">
          {error}
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="border border-black/10 bg-white p-6 text-sm text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17] dark:text-neutral-400">
          Loading profitable strategies from Asentum Testnet…
        </div>
      ) : rows.length === 0 ? (
        <div className="border border-black/10 bg-white p-8 text-center dark:border-white/10 dark:bg-[#1A1A17]">
          <TrendingUp className="mx-auto h-6 w-6 text-[#57585C] dark:text-neutral-400" />
          <p className="mt-3 text-sm font-medium">No profitable bots yet</p>
          <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
            When a user-created bot closes in profit, it shows up here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <div
              key={row.address}
              className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17]"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-semibold">{row.templateName}</h2>
                    <span className="border border-black/10 px-1.5 py-0.5 text-[11px] text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                      {row.tokenSymbol} / ASE
                    </span>
                    <span className="border border-black/10 px-1.5 py-0.5 text-[11px] text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                      Pool #{row.poolId} · {row.venueName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 text-[11px] font-medium ${
                        row.running
                          ? 'bg-[#18794E]/10 text-[#18794E] dark:text-emerald-400'
                          : 'bg-black/5 text-[#57585C] dark:bg-white/10 dark:text-neutral-300'
                      }`}
                    >
                      {row.running ? 'Active' : 'Completed'}
                    </span>
                  </div>
                  <p className="text-sm text-[#57585C] dark:text-neutral-300">{row.ruleSentence}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#57585C] dark:text-neutral-400">
                    <Link
                      to={`/app/strategy/${row.address}`}
                      className="font-mono hover:text-[#111214] dark:hover:text-[#F2EFE9]"
                    >
                      {shortAddress(row.address)}
                    </Link>
                    <span>by {shortAddress(row.owner)}</span>
                    <span>Gas escrow {row.gasEscrowAse} ASE</span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-start gap-2 lg:items-end">
                  <div className="text-left lg:text-right">
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#18794E] dark:text-emerald-400">
                      +{formatCopyBotPnlAse(row.pnlAse)} ASE (+{row.pnlPct.toFixed(2)}%)
                    </div>
                    <div className="text-[11px] text-[#57585C] dark:text-neutral-400">PnL</div>
                  </div>
                  <Link
                    to={buildCopyBotLink(row)}
                    onClick={() => {
                      setCopied(row.address);
                      window.setTimeout(() => setCopied(''), 3000);
                    }}
                    className="inline-flex items-center gap-1.5 bg-[#111214] px-3.5 py-2 text-xs font-medium text-[#F7F5F0] hover:bg-[#2a2b2f] dark:bg-[#F2EFE9] dark:text-[#111210]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{copied === row.address ? 'Opening form…' : 'Copy Bot'}</span>
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

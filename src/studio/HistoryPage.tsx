import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, ExternalLink, RefreshCw } from 'lucide-react';
import { ActivityRecord, useWallet } from '../context/WalletContext';
import { explorerAddressUrl, explorerTxUrl, fetchReceipt, shortAddress } from '../lib/asentum';
import { StateLabel } from '../ui/StateLabel';

type ActivityFilter = 'all' | 'strategies' | 'swaps' | 'withdrawals' | 'failed';

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'strategies', label: 'Strategies' },
  { id: 'swaps', label: 'Swaps' },
  { id: 'withdrawals', label: 'Withdrawals' },
  { id: 'failed', label: 'Failed' },
];

function matchesFilter(item: ActivityRecord, filter: ActivityFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'failed') return item.status === 'failed';
  if (filter === 'swaps') return item.type === 'swap';
  if (filter === 'withdrawals') return item.type === 'withdraw';
  if (filter === 'strategies') {
    return ['deploy', 'init', 'fund', 'stop', 'register', 'topup'].includes(item.type);
  }
  return true;
}

export function HistoryPage() {
  const { address, activities, updateActivityStatus, setWalletModalOpen } = useWallet();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshReceipts = async () => {
    const pending = activities.filter(
      (a) => a.hash && (a.status === 'pending' || a.status === 'included'),
    );
    if (pending.length === 0) return;
    setRefreshing(true);
    try {
      await Promise.allSettled(
        pending.map(async (item) => {
          const receipt = await fetchReceipt(item.hash);
          if (!receipt) return;
          if (!receipt.success) {
            updateActivityStatus(item.hash, 'failed', receipt.error || 'Transaction reverted');
          } else if (receipt.finalized) {
            updateActivityStatus(item.hash, 'finalized');
          } else {
            updateActivityStatus(item.hash, 'included');
          }
        }),
      );
    } finally {
      setRefreshing(false);
    }
  };

  const filtered = activities.filter((a) => matchesFilter(a, filter));

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Ledger</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Transaction History
          </h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Signed deployments, strategy changes, withdrawals, and swaps from this account.
          </p>
        </div>

        {address && activities.length > 0 && (
          <button
            type="button"
            onClick={handleRefreshReceipts}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Check Pending Receipts</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filter === f.id
                ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!address ? (
        <div className="border border-black/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#1A1A17]">
          <p className="font-display text-lg font-medium">Connect an account to view history</p>
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="mt-4 bg-[#D9481F] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#BD3B16]"
          >
            Connect Account
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-black/10 bg-white p-10 text-center dark:border-white/10 dark:bg-[#1A1A17]">
          <p className="font-display text-lg font-medium">
            {activities.length === 0 ? 'No activity recorded yet' : 'No matching transactions'}
          </p>
          <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
            Deploy an automated rule or execute a spot swap to see confirmed receipts here.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <Link to="/app" className="bg-[#D9481F] px-4 py-2 text-xs font-medium text-white">
              Compose Strategy
            </Link>
            <Link
              to="/app/swap"
              className="border border-black/15 px-4 py-2 text-xs font-medium dark:border-white/15"
            >
              Open Swap
            </Link>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17]">
          {filtered.map((item) => {
            const expanded = expandedId === item.id;
            return (
              <div key={item.id} className="p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{item.description}</span>
                      <span className="text-[#57585C]">·</span>
                      <span className="text-xs capitalize text-[#57585C] dark:text-neutral-400">
                        {item.type}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#57585C] dark:text-neutral-400">
                      <span className="tabular-nums">{new Date(item.timestamp).toLocaleString()}</span>
                      {item.contractAddress && (
                        <Link
                          to={`/app/strategy/${item.contractAddress}`}
                          className="font-mono text-[#D9481F] hover:underline"
                        >
                          {shortAddress(item.contractAddress)}
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <StateLabel status={item.status} />
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : item.id)}
                      className="inline-flex items-center gap-1 border border-black/15 px-2.5 py-1 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5"
                    >
                      <span>Details</span>
                      {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-4 border border-black/10 bg-[#F7F5F0] p-4 text-xs dark:border-white/10 dark:bg-[#111210] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#57585C] dark:text-neutral-400">Transaction Hash</span>
                      <a
                        href={explorerTxUrl(item.hash)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline break-all"
                      >
                        <span>{item.hash}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                    {item.contractAddress && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#57585C] dark:text-neutral-400">Contract</span>
                        <a
                          href={explorerAddressUrl(item.contractAddress)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono hover:underline break-all"
                        >
                          <span>{item.contractAddress}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                    )}
                    {item.error && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#C22727] dark:text-red-400">
                        <span>Error</span>
                        <span className="font-mono">{item.error}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

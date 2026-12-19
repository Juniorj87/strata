import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  ExternalLink,
  Fuel,
  Loader2,
  PauseCircle,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  CRON_REGISTRY,
  explorerAddressUrl,
  explorerTxUrl,
  formatAseAmount,
  formatTokenUnits,
  parseUnits,
  shortAddress,
  toAse1,
  waitForConfirmation,
} from '../lib/asentum';
import {
  computeStrategyPnl,
  formatIntervalHuman,
  getCachedStrategySnapshot,
  getStrategyDefinition,
  getStrategyRuns,
  getStrategyTradesCount,
  inspectOnChainStrategy,
  OnChainStrategySnapshot,
  saveFinalStrategyPnl,
  StrategyPnlSummary,
} from '../lib/strategies';
import { fetchLivePools, MarketPool } from '../lib/venues';
import {
  askAiCopilot,
  buildBotDiagnosticContext,
  isAiConfigured,
} from '../lib/aiCopilot';
import { openAiCopilotDrawer } from '../ui/AiCopilotDrawer';
import { closeBot, CloseBotStepResult } from '../lib/botLifecycle';
import { toHexAddress } from '../lib/asentum';
import { StateLabel } from '../ui/StateLabel';

export function StrategyDetailPage() {
  const { address: contractParam = '' } = useParams();
  const navigate = useNavigate();
  const {
    mode,
    address: walletAddr,
    recordActivity,
    updateActivityStatus,
    removeTrackedStrategy,
    refreshBalance,
  } = useWallet();

  const initialCached = contractParam ? getCachedStrategySnapshot(contractParam) : null;
  const [snap, setSnap] = useState<OnChainStrategySnapshot | null>(initialCached);
  const [pnl, setPnl] = useState<StrategyPnlSummary | null>(null);
  const [loading, setLoading] = useState(!initialCached);
  const [error, setError] = useState('');

  const [actionBusy, setActionBusy] = useState(false);
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState('');
  const [lastTxHash, setLastTxHash] = useState('');
  const [topUpAse, setTopUpAse] = useState('0.1');

  const [closing, setClosing] = useState(false);
  const [closeStatus, setCloseStatus] = useState('');
  const [closeError, setCloseError] = useState('');
  const [closeSteps, setCloseSteps] = useState<CloseBotStepResult[]>([]);
  const [matchedPool, setMatchedPool] = useState<MarketPool | null>(null);
  const [aiDiagnosis, setAiDiagnosis] = useState('');
  const [aiDiagnosing, setAiDiagnosing] = useState(false);
  const [aiDiagError, setAiDiagError] = useState('');

  const loadSnapshot = useCallback(async () => {
    if (!contractParam) return;
    const cached = getCachedStrategySnapshot(contractParam);
    if (!cached) setLoading(true);
    setError('');
    try {
      const [data, pools] = await Promise.all([
        inspectOnChainStrategy(contractParam, { includeEvents: false, includeSource: false }),
        fetchLivePools().catch(() => []),
      ]);
      setSnap(data);
      const pool = pools.find(
        (p) =>
          (data.tokenAddress && toHexAddress(p.tokenAddress) === toHexAddress(data.tokenAddress)) ||
          (data.poolId && p.id === data.poolId && p.ammAddress.toLowerCase() === data.ammAddress.toLowerCase()),
      );
      setMatchedPool(pool || null);
      setPnl(computeStrategyPnl(data, pool?.priceAsePerToken || 0, pool?.decimals || 18));
      setLoading(false);

      if (!data.sourceCode) {
        void inspectOnChainStrategy(contractParam, { includeEvents: false, includeSource: true })
          .then((full) => setSnap(full))
          .catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read strategy state.');
    } finally {
      setLoading(false);
    }
  }, [contractParam]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const isOwner =
    Boolean(walletAddr) &&
    Boolean(snap?.owner) &&
    toAse1(walletAddr || '') === toAse1(snap?.owner || '');

  const runAction = async (
    label: string,
    type: 'stop' | 'withdraw' | 'topup',
    callParams: { to: string; method: string; args: string[]; value?: string; gasLimit?: string },
  ) => {
    setActionError('');
    setActionStatus('');
    setLastTxHash('');
    if (mode !== 'extension' || !window.asentum) {
      setActionError('Connect your Asentum Wallet browser extension to execute owner actions.');
      return;
    }
    setActionBusy(true);
    const preActionPnl = snap
      ? computeStrategyPnl(snap, matchedPool?.priceAsePerToken || 0, matchedPool?.decimals || 18)
      : null;
    try {
      setActionStatus(`Waiting for wallet approval: ${label}…`);
      const res = await window.asentum.callContract(callParams);
      setLastTxHash(res.txHash);
      recordActivity({
        hash: res.txHash,
        type,
        description: label,
        contractAddress: snap?.address,
        status: 'pending',
      });
      setActionStatus(`Confirming ${label} on Asentum…`);
      const receipt = await waitForConfirmation(res.txHash, {
        onIncluded: (r) =>
          updateActivityStatus(res.txHash, r.success ? 'included' : 'failed', r.error),
        onFinal: (r) =>
          updateActivityStatus(res.txHash, r.success ? 'finalized' : 'failed', r.error),
      });
      if (!receipt.success) {
        throw new Error(receipt.error || `${label} failed on-chain.`);
      }
      setActionStatus(`${label} confirmed.`);
      if (type === 'withdraw' && snap && preActionPnl) {
        saveFinalStrategyPnl(snap.address, preActionPnl);
      }
      await Promise.all([loadSnapshot(), refreshBalance()]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `${label} failed.`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCloseBot = async () => {
    if (!snap) return;
    setCloseError('');
    setCloseStatus('');
    setCloseSteps([]);
    if (mode !== 'extension' || !window.asentum) {
      setCloseError('Connect your Asentum Wallet browser extension to close a bot.');
      return;
    }
    setClosing(true);
    const preClosePnl = computeStrategyPnl(
      snap,
      matchedPool?.priceAsePerToken || 0,
      matchedPool?.decimals || 18,
    );
    try {
      const result = await closeBot({
        snapshot: snap,
        ownerAddress: walletAddr || '',
        provider: window.asentum,
        onStep: (step) => {
          setCloseSteps((prev) => [...prev, step]);
          if (step.hash) {
            recordActivity({
              hash: step.hash,
              type: step.step === 'stop' ? 'stop' : 'withdraw',
              description: `Close bot · ${step.step}`,
              contractAddress: snap.address,
              status: 'finalized',
            });
          }
        },
        onStatus: setCloseStatus,
      });
      if (!result.ok) {
        setCloseError(
          'Teardown stopped at the failed step. Completed steps are not repeated — fix the failure and run Close again.',
        );
      } else {
        setCloseStatus('Bot closed and all funds withdrawn.');
      }
      if (result.ok || result.withdrawnAseWei > 0n || result.withdrawnTokensWei > 0n) {
        saveFinalStrategyPnl(snap.address, preClosePnl);
      }
      await Promise.all([loadSnapshot(), refreshBalance()]);
    } catch (err) {
      setCloseError(err instanceof Error ? err.message : 'Teardown failed.');
    } finally {
      setClosing(false);
    }
  };

  if (loading && !snap) {
    return (
      <div className="border border-black/10 bg-white p-8 text-sm text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17]">
        Inspecting contract {shortAddress(contractParam)} on Asentum Testnet…
      </div>
    );
  }

  if (error || !snap) {
    return (
      <div className="space-y-4 border border-black/10 bg-white p-8 dark:border-white/10 dark:bg-[#1A1A17]">
        <p className="text-sm text-[#C22727] dark:text-red-400">{error || 'Contract not found.'}</p>
        <Link to="/app/active" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9481F]">
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Active Strategies</span>
        </Link>
      </div>
    );
  }

  const def = getStrategyDefinition(snap.template);
  const runs = getStrategyRuns(snap.rawStatus, snap.cronJob);
  const trades = getStrategyTradesCount(snap);
  const isSignalOnly = snap.template === 'momentum-signal';
  const contractAse = BigInt(snap.contractAseBalanceWei || '0');
  const contractTokens = BigInt(snap.contractTokenBalanceWei || '0');

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            to="/app/active"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57585C] hover:text-[#111214] dark:text-neutral-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Active Strategies</span>
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              {def.name}
            </h1>
            <StateLabel status={snap.status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#57585C] dark:text-neutral-400">
            <a
              href={explorerAddressUrl(snap.address)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
            >
              <span>{snap.address}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <span>·</span>
            <span>{snap.venueName}</span>
            {snap.poolId && (
              <>
                <span>·</span>
                <span>Pool #{snap.poolId}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={aiDiagnosing}
            onClick={async () => {
              if (!isAiConfigured()) {
                openAiCopilotDrawer(
                  `Объясни состояние бота ${snap.address} (${def.name}) и почему у него ${trades} сделок.`,
                );
                return;
              }
              setAiDiagnosing(true);
              setAiDiagError('');
              try {
                const ctx = buildBotDiagnosticContext(snap, matchedPool);
                const reply = await askAiCopilot(
                  [
                    {
                      role: 'user',
                      content:
                        'Проанализируй этого бота: работает ли он, почему есть или нет сделок, на какой цене сработает триггер, и достаточно ли Gas Escrow. Ответь кратко и по делу.',
                    },
                  ],
                  ctx,
                );
                setAiDiagnosis(reply);
              } catch (err) {
                setAiDiagError(err instanceof Error ? err.message : 'AI diagnosis failed.');
              } finally {
                setAiDiagnosing(false);
              }
            }}
            className="inline-flex items-center gap-1.5 border border-[#D9481F]/40 bg-[#D9481F]/10 px-3 py-2 text-xs font-medium text-[#D9481F] hover:bg-[#D9481F]/15 disabled:opacity-50"
          >
            {aiDiagnosing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{aiDiagnosing ? 'Analyzing…' : 'Diagnose with AI'}</span>
          </button>
          <button
            type="button"
            onClick={loadSnapshot}
            className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => {
              removeTrackedStrategy(snap.address);
              navigate('/app/active');
            }}
            className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3 py-2 text-xs font-medium text-[#57585C] hover:text-[#C22727] dark:border-white/15 dark:bg-[#1A1A17]"
            title="Remove from local tracked list (does not affect on-chain contract)"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Untrack</span>
          </button>
        </div>
      </div>

      {(aiDiagnosis || aiDiagError) && (
        <div className="border border-[#D9481F]/30 bg-white p-5 dark:bg-[#1A1A17] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D9481F]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Bot Diagnosis</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setAiDiagnosis('');
                setAiDiagError('');
              }}
              className="text-xs text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
          {aiDiagError ? (
            <p className="text-xs text-[#C22727] dark:text-red-400">{aiDiagError}</p>
          ) : (
            <p className="text-xs whitespace-pre-wrap leading-relaxed text-[#111214] dark:text-[#F2EFE9]">
              {aiDiagnosis}
            </p>
          )}
        </div>
      )}

      {/* Separated Ledger Row: Trading Capital vs Cron Escrow vs Runs */}
      <div className="grid grid-cols-1 divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17] sm:grid-cols-2 lg:grid-cols-5 sm:divide-y-0 sm:divide-x">
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">
            Strategy PnL{pnl?.final ? ' · final' : ''}
          </div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
              !pnl?.hasTrades
                ? 'text-[#57585C] dark:text-neutral-400'
                : pnl.pnlAse >= 0
                  ? 'text-[#18794E] dark:text-emerald-400'
                  : 'text-[#C22727] dark:text-red-400'
            }`}
          >
            {isSignalOnly
              ? 'Signal only'
              : pnl?.hasTrades
                ? `${pnl.pnlAse > 0 ? '+' : ''}${pnl.pnlAse.toFixed(4)} ASE${pnl.proceedsOnly ? ' earned' : ''}`
                : 'No trades yet'}
          </div>
          {pnl?.hasTrades ? (
            <div className="mt-0.5 font-mono text-xs text-[#57585C] dark:text-neutral-400 tabular-nums">
              {pnl.proceedsOnly ? (
                'Gross proceeds'
              ) : (
                <>
                  {pnl.pnlPct > 0 ? '+' : ''}
                  {pnl.pnlPct.toFixed(2)}%
                </>
              )}
            </div>
          ) : (
            <div className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
              {isSignalOnly ? 'Emits alerts only' : 'Waiting for trigger'}
            </div>
          )}
        </div>
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Contract Trading ASE</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatAseAmount(contractAse, 4)} ASE
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Contract Token Balance</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatTokenUnits(contractTokens, 18, 4)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Cron Gas Escrow</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#D9481F] dark:text-[#EA582B]">
            {snap.cronJob ? `${formatAseAmount(snap.cronJob.escrow, 4)} ASE` : '—'}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#57585C] dark:text-neutral-400">Checks / Trades</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {runs}
            <span className="text-sm font-normal text-[#57585C] dark:text-neutral-400">
              {isSignalOnly ? ' · signal' : ` · ${trades} ${trades === 1 ? 'trade' : 'trades'}`}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
            {snap.cronJob
              ? formatIntervalHuman(Number(snap.rawConfig.intervalSec || snap.cronJob.intervalSec || '0'))
              : 'Not scheduled'}
          </div>
        </div>
      </div>

      {/* Owner Controls */}
      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold">Owner Controls</h2>
            <p className="text-xs text-[#57585C] dark:text-neutral-400">
              Owner: <span className="font-mono">{snap.owner ? shortAddress(snap.owner) : '—'}</span>
              {!isOwner && snap.owner && ' · Connect the owner wallet to execute actions.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!snap.stopped && (
            <button
              type="button"
              disabled={actionBusy || !isOwner}
              onClick={() =>
                runAction('Stop Strategy', 'stop', {
                  to: snap.address,
                  method: 'stop',
                  args: [],
                  gasLimit: '350000',
                })
              }
              className="inline-flex items-center gap-1.5 border border-[#C22727]/40 bg-[#C22727]/10 px-4 py-2 text-xs font-medium text-[#C22727] hover:bg-[#C22727]/20 disabled:opacity-45 dark:text-red-300"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              <span>Stop Strategy</span>
            </button>
          )}

          {(!snap.stopped || contractAse > 0n || contractTokens > 0n) && (
            <button
              type="button"
              disabled={actionBusy || closing || !isOwner}
              onClick={handleCloseBot}
              title="Stop the bot, then withdraw all ASE and token inventory in one sequence"
              className="inline-flex items-center gap-1.5 border border-black/15 px-4 py-2 text-xs font-medium hover:bg-[#EFECE4] disabled:opacity-45 dark:border-white/15 dark:hover:bg-white/5"
            >
              <Power className="h-3.5 w-3.5" />
              <span>{closing ? 'Closing Bot…' : 'Close Bot & Withdraw All'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={actionBusy || !isOwner || !snap.stopped || contractAse <= 0n}
            onClick={() =>
              runAction('Withdraw ASE', 'withdraw', {
                to: snap.address,
                method: 'withdraw',
                args: [walletAddr || snap.owner, contractAse.toString()],
                gasLimit: '250000',
              })
            }
            className="inline-flex items-center gap-1.5 border border-black/15 px-4 py-2 text-xs font-medium hover:bg-[#EFECE4] disabled:opacity-45 dark:border-white/15 dark:hover:bg-white/5"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            <span>Withdraw All ASE</span>
          </button>

          {snap.tokenAddress && (
            <button
              type="button"
              disabled={actionBusy || !isOwner || !snap.stopped || contractTokens <= 0n}
              onClick={() =>
                runAction('Withdraw Tokens', 'withdraw', {
                  to: snap.address,
                  method: 'withdrawTokens',
                  args: [walletAddr || snap.owner, contractTokens.toString()],
                  gasLimit: '300000',
                })
              }
              className="inline-flex items-center gap-1.5 border border-black/15 px-4 py-2 text-xs font-medium hover:bg-[#EFECE4] disabled:opacity-45 dark:border-white/15 dark:hover:bg-white/5"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Withdraw Remaining Tokens</span>
            </button>
          )}

          {snap.jobId && !snap.stopped && (
            <div className="flex items-center gap-2 border-l border-black/10 pl-3 dark:border-white/10">
              <input
                type="number"
                min="0.01"
                step="0.05"
                value={topUpAse}
                onChange={(e) => setTopUpAse(e.target.value)}
                className="w-24 border border-black/15 bg-[#F7F5F0] px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-white/15 dark:bg-[#111210]"
              />
              <button
                type="button"
                disabled={actionBusy || !isOwner}
                onClick={() => {
                  try {
                    const wei = parseUnits(topUpAse, 18);
                    runAction('Top Up Gas Escrow', 'topup', {
                      to: CRON_REGISTRY,
                      method: 'topUp',
                      args: [snap.jobId],
                      value: wei.toString(),
                      gasLimit: '250000',
                    });
                  } catch {
                    setActionError('Enter a valid ASE top-up amount.');
                  }
                }}
                className="inline-flex items-center gap-1.5 bg-[#D9481F] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#BD3B16] disabled:opacity-45"
              >
                <Fuel className="h-3.5 w-3.5" />
                <span>Top Up Escrow</span>
              </button>
            </div>
          )}
        </div>

        {(closeStatus || closeError || closeSteps.length > 0) && (
          <div className="space-y-1.5 text-xs">
            {closeError ? (
              <p className="text-[#C22727] dark:text-red-400">{closeError}</p>
            ) : (
              <p className="text-[#18794E] dark:text-emerald-400">{closeStatus}</p>
            )}
            {closeSteps.map((step, index) => (
              <div
                key={`${step.step}-${index}`}
                className="flex items-center justify-between gap-3 text-[#57585C] dark:text-neutral-400"
              >
                <span className="font-mono">{step.step}</span>
                <span className="text-right">
                  {step.skipped || step.error || (step.hash ? `tx ${step.hash.slice(0, 10)}…` : '')}
                </span>
              </div>
            ))}
          </div>
        )}

        {(actionStatus || actionError) && (
          <div className="text-xs">
            {actionError ? (
              <p className="text-[#C22727] dark:text-red-400">{actionError}</p>
            ) : (
              <p className="text-[#18794E] dark:text-emerald-400">
                {actionStatus}{' '}
                {lastTxHash && (
                  <a
                    href={explorerTxUrl(lastTxHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-1 font-mono underline"
                  >
                    View receipt
                  </a>
                )}
              </p>
            )}
          </div>
        )}
      </section>

      {/* On-Chain State + Source Verification */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
          <h2 className="font-display text-lg font-semibold">On-Chain State &amp; Rules</h2>
          <dl className="divide-y divide-black/10 text-xs dark:divide-white/10">
            {Object.entries({ ...snap.rawConfig, ...snap.rawStatus }).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[#57585C] dark:text-neutral-400">{k}</dt>
                <dd className="font-mono text-right break-all">{String(v)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#18794E] dark:text-emerald-400" />
              <span>Verified Source Integrity</span>
            </h2>
            <span
              className={`text-xs font-medium ${
                snap.hashVerified
                  ? 'text-[#18794E] dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {snap.hashVerified ? 'BLAKE3 Matched' : 'Inspect on Explorer'}
            </span>
          </div>
          <div className="space-y-1 font-mono text-[11px] text-[#57585C] dark:text-neutral-400 break-all">
            <div>On-chain codeHash: {snap.codeHash || '—'}</div>
            <div>Computed BLAKE3:   {snap.computedBlake3 || '—'}</div>
          </div>
          {snap.sourceCode && (
            <pre className="max-h-72 overflow-auto bg-[#111210] p-4 font-mono text-[11px] text-[#F2EFE9]">
              {snap.sourceCode}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

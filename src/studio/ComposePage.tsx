import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Search,
  Sparkles,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  AiStrategySuggestion,
  consumePendingAiBotDraft,
  isAiConfigured,
  suggestStrategyWithAi,
} from '../lib/aiCopilot';
import { openAiCopilotDrawer } from '../ui/AiCopilotDrawer';
import {
  buildStrategyDeploymentPlan,
  formatRuleSentence,
  getStrategyDefinition,
  STRATEGIES,
  StrategyDefinition,
} from '../lib/strategies';
import { CandleBar, fetchLivePools, fetchPoolCandlesWithFallback, MarketPool } from '../lib/venues';
import { simulateSpotStrategy, SpotSimParams } from '../lib/strategySim';
import {
  explorerAddressUrl,
  explorerTxUrl,
  fetchTokenBalance,
  formatAseAmount,
  formatTokenUnits,
  parseUnits,
  shortAddress,
  STRATA_HUB,
  STRATEGY_FEE_BPS,
  toAse1,
  waitForConfirmation,
} from '../lib/asentum';
import { TrajectoryGraphic } from '../ui/TrajectoryGraphic';
import { heldBalanceOf, sortHeldFirst, TokenBalances, useWalletTokenBalances } from '../lib/walletTokens';

const DEPLOYABLE_STRATEGIES = STRATEGIES.filter((s) => s.id !== 'custom');

type DeployStage = 'idle' | 'deploying' | 'initializing' | 'funding' | 'registering' | 'complete' | 'error';

/**
 * Searchable market picker. A native <select> cannot be searched, and the pool
 * list often holds over a hundred live pools, so the selector opens a modal
 * with a magnifier search over symbol, pool id and token address.
 */
function PoolPicker({
  open,
  pools,
  selectedKey,
  balances,
  onSelect,
  onClose,
}: {
  open: boolean;
  pools: MarketPool[];
  selectedKey: string;
  /** Balances of the tokens the connected wallet holds, listed above the rest. */
  balances: TokenBalances;
  onSelect: (key: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const term = query.trim().toLowerCase();
  const visible = sortHeldFirst(
    pools.filter((pool) => {
      if (!term) return true;
      return (
        pool.symbol.toLowerCase().includes(term) ||
        pool.name.toLowerCase().includes(term) ||
        pool.tokenAddress.toLowerCase().includes(term) ||
        pool.id.toLowerCase().includes(term)
      );
    }),
    (pool) => pool.tokenAddress,
    balances,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Select trading pool"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg border border-black/10 bg-white shadow-xl dark:border-white/15 dark:bg-[#1A1A17]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/10">
          <span className="text-xs font-medium text-[#57585C] dark:text-neutral-400">
            Select a market
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
            aria-label="Close market list"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative border-b border-black/10 dark:border-white/10">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57585C] dark:text-neutral-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by symbol, pool, or address"
            aria-label="Search markets"
            className="w-full bg-transparent py-3 pl-10 pr-4 text-sm focus:outline-none"
          />
        </div>

        <div className="max-h-80 overflow-y-auto py-1">
          {visible.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#57585C] dark:text-neutral-400">
              No live pool matches that search.
            </p>
          ) : (
            visible.map((pool) => {
              const key = `${pool.venue}:${pool.id}`;
              const active = key === selectedKey;
              const held = heldBalanceOf(balances, pool.tokenAddress);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    onSelect(key);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#EFECE4]/70 dark:hover:bg-white/[0.05] ${
                    active ? 'bg-[#EFECE4]/70 dark:bg-white/[0.06]' : ''
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{pool.symbol} / ASE</span>
                    <span className="block text-[11px] text-[#57585C] dark:text-neutral-400">
                      {pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'} · Pool #{pool.id}
                    </span>
                    {held !== undefined && (
                      <span className="block text-[11px] font-medium text-[#18794E] dark:text-emerald-400">
                        In wallet · {formatTokenUnits(held, pool.decimals, 4)} {pool.symbol}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#57585C] dark:text-neutral-400">
                    {formatAseAmount(pool.reserveNativeWei, 0)} ASE
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function ComposePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStrategy = searchParams.get('strategy') || 'dca';
  const initialPoolParam = searchParams.get('pool') || '';

  const {
    mode,
    address,
    balanceWei,
    strategies: trackedStrategies,
    addTrackedStrategy,
    recordActivity,
    updateActivityStatus,
    refreshBalance,
    setWalletModalOpen,
  } = useWallet();

  const [strategyId, setStrategyId] = useState<string>(
    DEPLOYABLE_STRATEGIES.some((s) => s.id === initialStrategy) ? initialStrategy : 'dca',
  );
  const strategy: StrategyDefinition = useMemo(
    () => getStrategyDefinition(strategyId),
    [strategyId],
  );

  const [pools, setPools] = useState<MarketPool[]>([]);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState('');
  const [selectedPoolKey, setSelectedPoolKey] = useState(initialPoolParam);
  const [venueFilter, setVenueFilter] = useState<'all' | 'auras' | 'asedex'>('all');
  const [poolPickerOpen, setPoolPickerOpen] = useState(false);

  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [gasEscrowAse, setGasEscrowAse] = useState(strategy.defaultEscrowAse);
  const [registerOnHub, setRegisterOnHub] = useState(true);

  // Wallet balance of the selected pool's token. Sending inventory to the
  // contract is a plain ARC-20 transfer, so it fails on-chain when the wallet
  // does not hold it — the balance is therefore checked before deploying.
  const [tokenBalanceWei, setTokenBalanceWei] = useState<bigint | null>(null);

  const [deployStage, setDeployStage] = useState<DeployStage>('idle');
  const [deployMessage, setDeployMessage] = useState('');
  const [deployError, setDeployError] = useState('');
  const [deployedAddress, setDeployedAddress] = useState('');
  const [txHashes, setTxHashes] = useState<{ label: string; hash: string }[]>([]);

  const [aiGoal, setAiGoal] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiDraftNote, setAiDraftNote] = useState('');
  const [aiDraftError, setAiDraftError] = useState('');
  const pendingAiParamsRef = React.useRef<Record<string, string> | null>(null);
  const pendingAiEscrowRef = React.useRef<string | null>(null);

  // Copy Bots links carry settings in the query string: strategy, pool,
  // parameter keys, gas and the source bot address ("from").
  const initialCopyParams = React.useMemo(() => {
    if (!searchParams.get('from')) return null;
    const vals: Record<string, string> = {};
    for (const p of strategy.params) {
      const v = searchParams.get(p.key);
      if (v && v.trim()) vals[p.key] = v.trim();
    }
    return Object.keys(vals).length ? vals : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const initialCopyGas = React.useMemo(() => {
    const g = searchParams.get('gas');
    return g && Number.isFinite(Number(g)) && Number(g) > 0 ? g : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pendingCopyParamsRef = React.useRef<Record<string, string> | null>(initialCopyParams);
  const pendingCopyEscrowRef = React.useRef<string | null>(initialCopyGas);
  const [copiedFrom, setCopiedFrom] = useState(searchParams.get('from') || '');

  const applyAiDraft = React.useCallback(
    (suggestion: AiStrategySuggestion) => {
      setCopiedFrom('');
      if (suggestion.poolKey) {
        setSelectedPoolKey(suggestion.poolKey);
      }
      if (suggestion.templateId === strategyId) {
        setParamValues(suggestion.paramValues);
        setGasEscrowAse(suggestion.gasEscrowAse);
      } else {
        pendingAiParamsRef.current = suggestion.paramValues;
        pendingAiEscrowRef.current = suggestion.gasEscrowAse;
        handleSelectStrategy(suggestion.templateId);
      }
      const parts = [
        suggestion.entryNote ? `Entry: ${suggestion.entryNote}` : '',
        suggestion.horizon ? `Horizon: ${suggestion.horizon}` : '',
        suggestion.rationale || '',
      ].filter(Boolean);
      setAiDraftNote(parts.join(' · '));
      setAiDraftError('');
    },
    [strategyId],
  );

  useEffect(() => {
    const pending = consumePendingAiBotDraft();
    if (pending) {
      applyAiDraft(pending);
    }
    const onDraftEvent = (e: Event) => {
      const detail = (e as CustomEvent<AiStrategySuggestion>).detail;
      if (detail) applyAiDraft(detail);
    };
    window.addEventListener('strata:apply-ai-draft', onDraftEvent);
    return () => window.removeEventListener('strata:apply-ai-draft', onDraftEvent);
  }, [applyAiDraft]);

  useEffect(() => {
    if (pendingAiParamsRef.current) {
      setParamValues(pendingAiParamsRef.current);
      pendingAiParamsRef.current = null;
    } else if (pendingCopyParamsRef.current) {
      const defaults: Record<string, string> = {};
      for (const p of strategy.params) {
        defaults[p.key] = p.defaultValue;
      }
      setParamValues({ ...defaults, ...pendingCopyParamsRef.current });
      pendingCopyParamsRef.current = null;
    } else {
      const defaults: Record<string, string> = {};
      for (const p of strategy.params) {
        defaults[p.key] = p.defaultValue;
      }
      setParamValues(defaults);
    }
    if (pendingAiEscrowRef.current) {
      setGasEscrowAse(pendingAiEscrowRef.current);
      pendingAiEscrowRef.current = null;
    } else if (pendingCopyEscrowRef.current) {
      setGasEscrowAse(pendingCopyEscrowRef.current);
      pendingCopyEscrowRef.current = null;
    } else {
      setGasEscrowAse(strategy.defaultEscrowAse);
    }
    setDeployStage('idle');
    setDeployError('');
  }, [strategy]);

  useEffect(() => {
    let active = true;
    setPoolsLoading(true);
    fetchLivePools()
      .then((list) => {
        if (!active) return;
        setPools(list);
        if (list.length > 0) {
          if (
            initialPoolParam &&
            list.some((p) => `${p.venue}:${p.id}` === initialPoolParam)
          ) {
            setSelectedPoolKey(initialPoolParam);
          } else {
            setSelectedPoolKey(`${list[0].venue}:${list[0].id}`);
          }
        }
      })
      .catch((err) => {
        if (active) setPoolsError(err instanceof Error ? err.message : 'Unable to load AMM pools.');
      })
      .finally(() => {
        if (active) setPoolsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialPoolParam]);

  const filteredPools = useMemo(() => {
    if (venueFilter === 'all') return pools;
    return pools.filter((p) => p.venue === venueFilter);
  }, [pools, venueFilter]);

  const selectedPool: MarketPool | null = useMemo(() => {
    return pools.find((p) => `${p.venue}:${p.id}` === selectedPoolKey) || filteredPools[0] || null;
  }, [pools, selectedPoolKey, filteredPools]);

  const heldTokenAddresses = useMemo(
    () => pools.map((pool) => pool.tokenAddress),
    [pools],
  );
  const balances = useWalletTokenBalances(heldTokenAddresses, address);

  const planResult = useMemo(() => {
    if (!selectedPool) return { plan: null, error: '' };
    try {
      const escrowNum = Number(gasEscrowAse);
      const minEscrow = Number(strategy.minEscrowAse);
      if (!Number.isFinite(escrowNum) || escrowNum < minEscrow) {
        return {
          plan: null,
          error: `Gas escrow must be at least ${strategy.minEscrowAse} ASE.`,
        };
      }
      const plan = buildStrategyDeploymentPlan(strategy, selectedPool, paramValues, gasEscrowAse);
      return { plan, error: '' };
    } catch (err) {
      return {
        plan: null,
        error: err instanceof Error ? err.message : 'Enter valid positive numbers.',
      };
    }
  }, [selectedPool, strategy, paramValues, gasEscrowAse]);

  const plan = planResult.plan;
  const venueLabel = selectedPool
    ? selectedPool.venue === 'auras'
      ? 'Auras AMM'
      : 'AseDex'
    : 'Auras AMM';

  const ruleSentence = formatRuleSentence(
    strategy.id,
    selectedPool?.symbol || 'TOKEN',
    venueLabel,
    paramValues,
  );

  const insufficientAse =
    plan && balanceWei !== null ? balanceWei < plan.initValueWei : false;

  const insufficientTokens =
    Boolean(plan) &&
    Boolean(selectedPool) &&
    plan!.tokenFundingWei > 0n &&
    tokenBalanceWei !== null &&
    tokenBalanceWei < plan!.tokenFundingWei;

  useEffect(() => {
    if (!address || !selectedPool) {
      setTokenBalanceWei(null);
      return;
    }
    let active = true;
    setTokenBalanceWei(null);
    fetchTokenBalance(selectedPool.tokenAddress, address)
      .then((bal) => {
        if (active) setTokenBalanceWei(bal);
      })
      .catch(() => {
        if (active) setTokenBalanceWei(null);
      });
    return () => {
      active = false;
    };
  }, [address, selectedPool]);

  const handleSelectStrategy = (id: string) => {
    setStrategyId(id);
    setCopiedFrom('');
    const nextParams = new URLSearchParams(searchParams);
    for (const key of Array.from(nextParams.keys())) {
      if (key !== 'strategy' && key !== 'pool') nextParams.delete(key);
    }
    nextParams.set('strategy', id);
    setSearchParams(nextParams, { replace: true });
  };

  const handleDeploy = async () => {
    if (!plan || !selectedPool) return;
    setDeployError('');
    setTxHashes([]);

    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setDeployError(
        'Watch mode is read-only. Connect the Asentum Wallet browser extension to deploy a strategy.',
      );
      return;
    }

    // Both funding legs are validated against the wallet before anything is
    // deployed, so a missing token balance cannot leave a half-set-up bot.
    if (insufficientAse) {
      setDeployError(
        `Your wallet holds ${formatAseAmount(balanceWei || 0n, 4)} ASE, but this strategy needs ${formatAseAmount(
          plan.initValueWei,
          4,
        )} ASE at init (trading capital + gas escrow).`,
      );
      return;
    }
    const liveTokenBalance = await fetchTokenBalance(selectedPool.tokenAddress, address);
    setTokenBalanceWei(liveTokenBalance);
    if (plan.tokenFundingWei > 0n && liveTokenBalance < plan.tokenFundingWei) {
      setDeployError(
        `Your wallet does not have enough ${selectedPool.symbol}. This strategy needs ${formatTokenUnits(
          plan.tokenFundingWei,
          selectedPool.decimals,
          4,
        )} ${selectedPool.symbol}, but the wallet holds ${formatTokenUnits(
          liveTokenBalance,
          selectedPool.decimals,
          4,
        )} ${selectedPool.symbol}. Nothing was deployed.`,
      );
      return;
    }

    try {
      setDeployStage('deploying');
      setDeployMessage('Approval 1: Deploy isolated strategy contract from your wallet…');

      const deployRes = await window.asentum.deployContract({ source: plan.sourceCode });
      setTxHashes([{ label: 'Contract Deployment', hash: deployRes.txHash }]);
      recordActivity({
        hash: deployRes.txHash,
        type: 'deploy',
        description: `Deploy ${strategy.shortLabel} contract`,
        status: 'pending',
      });

      setDeployMessage('Confirming contract deployment on Asentum…');
      const deployReceipt = await waitForConfirmation(deployRes.txHash, {
        onIncluded: (r) =>
          updateActivityStatus(deployRes.txHash, r.success ? 'included' : 'failed', r.error),
        onFinal: (r) =>
          updateActivityStatus(deployRes.txHash, r.success ? 'finalized' : 'failed', r.error),
      });
      if (!deployReceipt.success) {
        throw new Error(deployReceipt.error || 'Contract deployment failed on-chain.');
      }

      const contractAddr = toAse1(deployRes.contractAddress || deployReceipt.recipient || '');
      if (!contractAddr) {
        throw new Error('Deployed contract address missing from receipt.');
      }
      setDeployedAddress(contractAddr);

      // Step 2: Initialize & attach ASE capital + Cron escrow
      setDeployStage('initializing');
      setDeployMessage('Approval 2: Initialize rules, trading capital, and Cron gas escrow…');
      const initRes = await window.asentum.callContract({
        to: contractAddr,
        method: 'init',
        args: plan.initArgs,
        value: plan.initValueWei.toString(),
        gasLimit: '2000000',
      });
      setTxHashes((prev) => [...prev, { label: 'Initialize & Schedule', hash: initRes.txHash }]);
      recordActivity({
        hash: initRes.txHash,
        type: 'init',
        description: `Initialize ${strategy.shortLabel} (${selectedPool.symbol}/ASE)`,
        contractAddress: contractAddr,
        status: 'pending',
      });

      setDeployMessage('Confirming initialization and Cron schedule…');
      const initReceipt = await waitForConfirmation(initRes.txHash, {
        onIncluded: (r) =>
          updateActivityStatus(initRes.txHash, r.success ? 'included' : 'failed', r.error),
        onFinal: (r) =>
          updateActivityStatus(initRes.txHash, r.success ? 'finalized' : 'failed', r.error),
      });
      if (!initReceipt.success) {
        throw new Error(initReceipt.error || 'Strategy initialization failed on-chain.');
      }

      // Step 3: Transfer ARC-20 token inventory if strategy sells tokens
      if (plan.tokenFundingWei > 0n) {
        setDeployStage('funding');
        setDeployMessage(
          `Approval 3: Transfer ${formatTokenUnits(plan.tokenFundingWei, selectedPool.decimals, 4)} ${selectedPool.symbol} to strategy contract…`,
        );
        const fundRes = await window.asentum.callContract({
          to: selectedPool.tokenAddress,
          method: 'transfer',
          args: [contractAddr, plan.tokenFundingWei.toString()],
          gasLimit: '250000',
        });
        setTxHashes((prev) => [...prev, { label: `Fund ${selectedPool.symbol}`, hash: fundRes.txHash }]);
        recordActivity({
          hash: fundRes.txHash,
          type: 'fund',
          description: `Fund ${selectedPool.symbol} inventory`,
          contractAddress: contractAddr,
          status: 'pending',
        });

        setDeployMessage(`Confirming ${selectedPool.symbol} funding transfer…`);
        const fundReceipt = await waitForConfirmation(fundRes.txHash, {
          onIncluded: (r) =>
            updateActivityStatus(fundRes.txHash, r.success ? 'included' : 'failed', r.error),
          onFinal: (r) =>
            updateActivityStatus(fundRes.txHash, r.success ? 'finalized' : 'failed', r.error),
        });
        if (!fundReceipt.success) {
          throw new Error(fundReceipt.error || 'Token funding transfer failed.');
        }
      }

      // Step 4: Optional Hub registration
      if (registerOnHub) {
        try {
          setDeployStage('registering');
          setDeployMessage('Registering strategy on Strata Hub (optional)…');
          const regRes = await window.asentum.callContract({
            to: STRATA_HUB,
            method: 'registerStrategy',
            args: [contractAddr, strategy.id, selectedPool.id],
            gasLimit: '200000',
          });
          setTxHashes((prev) => [...prev, { label: 'Strata Hub Registration', hash: regRes.txHash }]);
          recordActivity({
            hash: regRes.txHash,
            type: 'register',
            description: `Register ${strategy.shortLabel} on Strata Hub`,
            contractAddress: contractAddr,
            status: 'pending',
          });
          await waitForConfirmation(regRes.txHash, {
            onFinal: (r) =>
              updateActivityStatus(regRes.txHash, r.success ? 'finalized' : 'failed', r.error),
          });
        } catch {
          // Non-fatal if user skips hub registration
        }
      }

      addTrackedStrategy({
        address: contractAddr,
        template: strategy.id,
        pairLabel: `${selectedPool.symbol} / ASE`,
        venueName: venueLabel,
        createdAt: Date.now(),
      });
      await refreshBalance();
      setDeployStage('complete');
      setDeployMessage('Strategy is live and scheduled on Asentum.');
    } catch (err) {
      setDeployStage('error');
      setDeployError(err instanceof Error ? err.message : 'Deployment stopped.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header + Quiet link to active strategies */}
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">
            Bot Studio
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Launch an Automated Bot
          </h1>
        </div>
        {trackedStrategies.length > 0 && (
          <Link
            to="/app/active"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D9481F] hover:underline dark:text-[#EA582B] whitespace-nowrap"
          >
            <span>View {trackedStrategies.length} active strategy{trackedStrategies.length > 1 ? ' contracts' : ''}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>

      {/* AI Strategy Drafter Bar */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const goal = aiGoal.trim();
          if (!goal || aiDrafting) return;
          const isQuestionOrAudit =
            /\?$/.test(goal) ||
            (/\b(мои\s*бот|проанализ|почему|статус|проверь|покажи|my\s*bot|analyze|status|check|explain|why)\b/i.test(
              goal,
            ) &&
              !/\b(dca|grid|twap|scale|limit|купи|прода|создай|сделай|buy|sell|create|draft)\b/i.test(
                goal,
              ));
          if (isQuestionOrAudit) {
            openAiCopilotDrawer(goal);
            return;
          }
          setAiDrafting(true);
          setAiDraftError('');
          setAiDraftNote('');
          try {
            const suggestion = await suggestStrategyWithAi(goal, pools);
            applyAiDraft(suggestion);
          } catch (err) {
            setAiDraftError(err instanceof Error ? err.message : 'Could not draft strategy with AI.');
          } finally {
            setAiDrafting(false);
          }
        }}
        className="border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17] space-y-2"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#D9481F] shrink-0">
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Strategy Drafter</span>
          </div>
          <input
            type="text"
            value={aiGoal}
            onChange={(e) => setAiGoal(e.target.value)}
            placeholder="Describe a strategy to draft (e.g. 'Buy NOVA every 5 min with 10 ASE') — questions open AI Chat"
            className="flex-1 border border-black/15 bg-[#F7F5F0] px-3 py-2 text-xs focus:outline-none dark:border-white/15 dark:bg-[#111210]"
          />
          <button
            type="submit"
            disabled={aiDrafting || !aiGoal.trim() || pools.length === 0}
            className="inline-flex items-center justify-center gap-1.5 bg-[#111214] px-4 py-2 text-xs font-medium text-[#F7F5F0] hover:bg-[#2a2b2f] disabled:opacity-40 dark:bg-[#F2EFE9] dark:text-[#111210] whitespace-nowrap"
          >
            {aiDrafting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            <span>{aiDrafting ? 'Drafting…' : isAiConfigured() ? 'Draft with AI' : 'Draft Bot'}</span>
          </button>
          <button
            type="button"
            onClick={() => openAiCopilotDrawer(aiGoal.trim() || undefined)}
            className="inline-flex items-center justify-center border border-black/15 px-3 py-2 text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:text-[#F2EFE9] whitespace-nowrap"
          >
            Ask AI Chat
          </button>
        </div>
        {aiDraftNote && <p className="text-xs text-[#18794E] dark:text-emerald-400">{aiDraftNote}</p>}
        {aiDraftError && <p className="text-xs text-[#C22727] dark:text-red-400">{aiDraftError}</p>}
      </form>

      {copiedFrom && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-[#18794E]/30 bg-[#18794E]/10 px-4 py-3 text-xs text-[#18794E] dark:text-emerald-400">
          <span>
            Copied settings from{' '}
            <Link
              to={`/app/strategy/${copiedFrom}`}
              className="font-mono underline hover:no-underline"
            >
              {shortAddress(copiedFrom)}
            </Link>
            . Pool price and balance checks use current live values.
          </span>
          <Link
            to="/app/copy-bots"
            className="font-medium underline hover:no-underline whitespace-nowrap"
          >
            All profitable bots
          </Link>
        </div>
      )}

      {/* Strategy Selector Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {DEPLOYABLE_STRATEGIES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectStrategy(s.id)}
              className={`px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                s.id === strategy.id
                  ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                  : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400 dark:hover:text-[#F2EFE9]'
              }`}
            >
              {s.shortLabel}
            </button>
          ))}
        </div>

        <Link
          to="/app/developer"
          className="text-xs font-medium text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-[#F2EFE9] whitespace-nowrap"
        >
          Need custom JS code? Open Contract Studio →
        </Link>
      </div>

      {/* Natural-Language Live Sentence Strip */}
      <div className="border border-black/10 bg-white px-6 py-5 dark:border-white/10 dark:bg-[#1A1A17]">
        <div className="text-xs font-medium text-[#57585C] dark:text-neutral-400">
          Your Rule in Plain Words
        </div>
        <p className="mt-1.5 font-display text-xl font-medium leading-snug sm:text-2xl">
          “{ruleSentence}”
        </p>
      </div>

      {/* Main Drafting Table: Left Inputs + Right Capital Blueprint */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Drafting Pane */}
        <div className="lg:col-span-7 space-y-8">
          {/* 1. Market & Venue */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">1. Market &amp; Venue</h2>
              <div className="flex items-center gap-1">
                {(['all', 'auras', 'asedex'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVenueFilter(v)}
                    className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                      venueFilter === v
                        ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                        : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400'
                    }`}
                  >
                    {v === 'all' ? 'All' : v === 'auras' ? 'Auras AMM' : 'AseDex'}
                  </button>
                ))}
              </div>
            </div>

            {poolsLoading ? (
              <div className="border border-black/10 bg-white p-4 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17] dark:text-neutral-400">
                Loading live liquidity pools from Asentum Testnet…
              </div>
            ) : poolsError ? (
              <div className="border border-[#C22727]/30 bg-[#C22727]/10 p-4 text-xs text-[#C22727]">
                {poolsError}
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setPoolPickerOpen(true)}
                  aria-haspopup="dialog"
                  className="flex w-full items-center gap-3 border border-black/15 bg-white px-4 py-3 text-left text-sm font-medium text-[#111214] focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  <Search className="h-4 w-4 shrink-0 text-[#57585C] dark:text-neutral-400" />
                  <span className="min-w-0 flex-1 truncate">
                    {selectedPool
                      ? `${selectedPool.symbol} / ASE — ${
                          selectedPool.venue === 'auras' ? 'Auras AMM' : 'AseDex'
                        } (Pool #${selectedPool.id} · ${formatAseAmount(
                          selectedPool.reserveNativeWei,
                          0,
                        )} ASE)`
                      : 'Select a market'}
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-[#57585C] dark:text-neutral-400" />
                </button>

                {selectedPool && (
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-[#57585C] dark:text-neutral-400">
                    <span className="font-mono tabular-nums">
                      Spot price:{' '}
                      {selectedPool.priceAsePerToken < 0.001
                        ? selectedPool.priceAsePerToken.toFixed(6)
                        : selectedPool.priceAsePerToken.toFixed(4)}{' '}
                      ASE
                    </span>
                    <span className="font-mono tabular-nums">
                      Pool reserve: {formatAseAmount(selectedPool.reserveNativeWei, 2)} ASE
                    </span>
                    <span>Pool fee: {(Number(selectedPool.feeBps) / 100).toFixed(2)}%</span>
                    {STRATEGY_FEE_BPS[strategy.id] ? (
                      <span>
                        Bot fee: {(STRATEGY_FEE_BPS[strategy.id] / 100).toFixed(2)}%
                      </span>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 2. Strategy Parameters */}
          <section className="space-y-4 border-t border-black/10 pt-6 dark:border-white/10">
            <div>
              <h2 className="font-display text-lg font-semibold">2. Strategy Rules</h2>
              <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
                {strategy.plainExplanation}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {strategy.params.map((param) => (
                <div key={param.key}>
                  <label className="block text-xs font-medium text-[#111214] dark:text-[#F2EFE9]">
                    {param.label}
                  </label>
                  {param.type === 'select' ? (
                    <select
                      value={paramValues[param.key] ?? param.defaultValue}
                      onChange={(e) =>
                        setParamValues((prev) => ({ ...prev, [param.key]: e.target.value }))
                      }
                      className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 text-sm text-[#111214] focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                    >
                      {param.options?.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="relative mt-1.5">
                      <input
                        type="number"
                        min={param.min}
                        max={param.max}
                        step={param.step || 'any'}
                        value={paramValues[param.key] ?? param.defaultValue}
                        onChange={(e) =>
                          setParamValues((prev) => ({ ...prev, [param.key]: e.target.value }))
                        }
                        className="w-full border border-black/15 bg-white px-3.5 py-2.5 pr-16 font-mono text-sm tabular-nums text-[#111214] focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                      />
                      {param.unit && (
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#57585C] dark:text-neutral-400">
                          {param.unit === 'Tokens' ? selectedPool?.symbol || 'Tokens' : param.unit}
                        </span>
                      )}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] text-[#57585C] dark:text-neutral-400">
                    {param.helper}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Execution Gas Escrow */}
          <section className="space-y-4 border-t border-black/10 pt-6 dark:border-white/10">
            <div>
              <h2 className="font-display text-lg font-semibold">3. Execution Gas Escrow</h2>
              <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
                Held separately in Asentum’s Cron Registry so your strategy runs automatically even when your device is offline. Unused gas returns to your contract when stopped.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 items-start">
              <div>
                <label className="block text-xs font-medium text-[#111214] dark:text-[#F2EFE9]">
                  Gas Escrow Reserve (min {strategy.minEscrowAse} ASE)
                </label>
                <div className="relative mt-1.5">
                  <input
                    type="number"
                    min={strategy.minEscrowAse}
                    step="0.05"
                    value={gasEscrowAse}
                    onChange={(e) => setGasEscrowAse(e.target.value)}
                    className="w-full border border-black/15 bg-white px-3.5 py-2.5 pr-12 font-mono text-sm tabular-nums text-[#111214] focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#57585C] dark:text-neutral-400">
                    ASE
                  </span>
                </div>
              </div>

              <label className="flex items-start gap-2.5 pt-6 text-xs text-[#57585C] dark:text-neutral-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={registerOnHub}
                  onChange={(e) => setRegisterOnHub(e.target.checked)}
                  className="mt-0.5 accent-[#D9481F]"
                />
                <span>Register deployed contract on Strata Hub for easy account discovery.</span>
              </label>
            </div>
          </section>
        </div>

        {/* Right Live Blueprint & Capital Ledger */}
        <div className="lg:col-span-5">
          <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] lg:sticky lg:top-24 space-y-6">
            <div className="border border-black/10 bg-[#F7F5F0] p-4 dark:border-white/10 dark:bg-[#111210]">
              <TrajectoryGraphic strategyId={strategy.id} className="w-full h-32" />
            </div>

            <StrategyReplayCard
              strategyId={strategy.id}
              pool={selectedPool}
              allPools={pools}
              paramValues={paramValues}
            />

            {/* Exact Capital Split */}
            <div className="space-y-3">
              <div className="text-xs font-medium text-[#57585C] dark:text-neutral-400">
                Allocation Breakdown
              </div>

              {planErrorOrSummary(
                planResult.error,
                plan,
                selectedPool,
                balanceWei,
                tokenBalanceWei,
              )}
            </div>

            {insufficientAse && (
              <div className="border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Your wallet holds {formatAseAmount(balanceWei || 0n, 4)} ASE, which is below the{' '}
                {formatAseAmount(plan?.initValueWei || 0n, 4)} ASE required for initialization.
              </div>
            )}

            {insufficientTokens && plan && selectedPool && (
              <div className="border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Your wallet holds {formatTokenUnits(tokenBalanceWei || 0n, selectedPool.decimals, 4)}{' '}
                {selectedPool.symbol}, but this strategy needs{' '}
                {formatTokenUnits(plan.tokenFundingWei, selectedPool.decimals, 4)} {selectedPool.symbol} for
                its sell inventory. Buy {selectedPool.symbol} on Swap first, or lower the token amount.
              </div>
            )}

            {/* Execution Action & Progress */}
            {deployStage === 'idle' && (
              <div className="space-y-3">
                {!address ? (
                  <button
                    type="button"
                    onClick={() => setWalletModalOpen(true)}
                    className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#BD3B16]"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Connect Wallet to Deploy</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleDeploy}
                    disabled={
                      !plan || Boolean(planResult.error) || insufficientAse || insufficientTokens
                    }
                    className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#BD3B16] disabled:opacity-45"
                  >
                    <span>Deploy &amp; Start Strategy</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
                <p className="text-[11px] leading-relaxed text-[#57585C] dark:text-neutral-400">
                  {strategy.executionNote}
                </p>
              </div>
            )}

            {deployStage !== 'idle' && (
              <div className="border-t border-black/10 pt-5 dark:border-white/10 space-y-4">
                <div className="flex items-start gap-2.5 text-sm">
                  {deployStage === 'complete' ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-[#18794E] dark:text-emerald-400" />
                  ) : deployStage === 'error' ? (
                    <XCircle className="h-5 w-5 shrink-0 text-[#C22727] dark:text-red-400" />
                  ) : (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#D9481F]" />
                  )}
                  <div>
                    <div className="font-medium">
                      {deployStage === 'complete'
                        ? 'Strategy Deployed & Active'
                        : deployStage === 'error'
                          ? 'Deployment Interrupted'
                          : 'Waiting for Asentum Confirmation'}
                    </div>
                    <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
                      {deployError || deployMessage}
                    </p>
                  </div>
                </div>

                {txHashes.length > 0 && (
                  <div className="space-y-1.5 text-xs">
                    {txHashes.map((t) => (
                      <div key={t.hash} className="flex items-center justify-between gap-2">
                        <span className="text-[#57585C] dark:text-neutral-400">{t.label}</span>
                        <a
                          href={explorerTxUrl(t.hash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                        >
                          <span>{t.hash.slice(0, 10)}…</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}

                {deployedAddress && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-4 dark:border-white/10">
                    <a
                      href={explorerAddressUrl(deployedAddress)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-xs text-[#57585C] hover:underline dark:text-neutral-400"
                    >
                      {shortAddress(deployedAddress)}
                    </a>
                    <Link
                      to={`/app/strategy/${deployedAddress}`}
                      className="inline-flex items-center gap-1.5 bg-[#111214] px-4 py-2 text-xs font-medium text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]"
                    >
                      <span>Manage Strategy</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                )}

                {deployStage === 'error' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeployStage('idle');
                      setDeployError('');
                    }}
                    className="w-full border border-black/15 py-2 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/5"
                  >
                    Return to Editor
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <PoolPicker
        open={poolPickerOpen}
        pools={filteredPools}
        selectedKey={selectedPool ? `${selectedPool.venue}:${selectedPool.id}` : ''}
        balances={balances}
        onSelect={setSelectedPoolKey}
        onClose={() => setPoolPickerOpen(false)}
      />
    </div>
  );
}

/**
 * Historical replay — ported from the old client's strategy preview panel.
 *
 * Reads the pool's indexed candles and replays the configured rules over the
 * last week so the capital split is shown next to how those rules would have
 * behaved on the real price path, not on a synthetic line.
 */
function StrategyReplayCard({
  strategyId,
  pool,
  allPools,
  paramValues,
}: {
  strategyId: string;
  pool: MarketPool | null;
  allPools: MarketPool[];
  paramValues: Record<string, string>;
}) {
  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!pool) {
      setCandles([]);
      return;
    }
    let active = true;
    setLoading(true);
    fetchPoolCandlesWithFallback(pool, allPools)
      .then(({ candles: list }) => {
        if (active) setCandles(list);
      })
      .catch(() => {
        if (active) setCandles([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pool]);

  const sim = useMemo(() => {
    if (!pool) return null;
    return simulateSpotStrategy(candles, toSpotSimParams(strategyId, paramValues, pool));
  }, [candles, strategyId, paramValues, pool]);

  return (
    <div className="space-y-2 border-t border-black/10 pt-4 dark:border-white/10">
      <div className="flex items-center justify-between text-xs font-medium">
        <span>7-day rule replay</span>
        <span className="font-normal text-[#57585C] dark:text-neutral-400">
          {loading ? 'Loading candles…' : `${sim?.candleCount ?? 0} hourly candles`}
        </span>
      </div>
      <Sparkline candles={candles} markers={sim?.markers ?? []} />
      {sim && (
        <div className="divide-y divide-black/10 text-xs dark:divide-white/10">
          <div className="flex items-center justify-between py-1.5">
            <span className="text-[#57585C] dark:text-neutral-400">Rule return</span>
            <span
              className={`font-mono tabular-nums ${
                (sim.estReturnPct ?? 0) >= 0
                  ? 'text-[#18794E] dark:text-emerald-400'
                  : 'text-[#C22727] dark:text-red-400'
              }`}
            >
              {sim.estReturnPct === null ? '—' : `${sim.estReturnPct.toFixed(2)}%`}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="text-[#57585C] dark:text-neutral-400">Buy &amp; hold</span>
            <span className="font-mono tabular-nums">
              {sim.holdReturnPct === null ? '—' : `${sim.holdReturnPct.toFixed(2)}%`}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="text-[#57585C] dark:text-neutral-400">Triggers · max drawdown</span>
            <span className="font-mono tabular-nums">
              {sim.fillsCount} · {sim.maxDrawdownPct.toFixed(2)}%
            </span>
          </div>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-[#57585C] dark:text-neutral-400">
        {sim?.summary || 'Replay needs indexed candles for this pool.'}
      </p>
    </div>
  );
}

function Sparkline({
  candles,
  markers,
}: {
  candles: CandleBar[];
  markers: { time: number; side: 'buy' | 'sell' }[];
}) {
  if (candles.length < 2) {
    return (
      <div className="flex h-20 items-center justify-center border border-black/10 bg-[#F7F5F0] text-[11px] text-[#57585C] dark:border-white/10 dark:bg-[#111210] dark:text-neutral-400">
        No candle history to replay yet.
      </div>
    );
  }
  const closes = candles.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const x = (i: number) => (i / (candles.length - 1)) * 300;
  const y = (p: number) => 76 - ((p - min) / span) * 68;
  const path = candles.map((c, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(c.close).toFixed(1)}`).join(' ');

  return (
    <svg viewBox="0 0 300 80" className="h-20 w-full" role="img" aria-label="Price replay chart">
      <path d={path} fill="none" stroke="#D9481F" strokeWidth="1.5" />
      {markers.map((marker, index) => {
        const candleIndex = candles.findIndex((c) => c.time === marker.time);
        if (candleIndex < 0) return null;
        const candle = candles[candleIndex];
        return (
          <circle
            key={`${marker.time}-${index}`}
            cx={x(candleIndex)}
            cy={y(candle.close)}
            r="2.2"
            fill={marker.side === 'buy' ? '#18794E' : '#C22727'}
          />
        );
      })}
    </svg>
  );
}

function toSpotSimParams(
  strategyId: string,
  values: Record<string, string>,
  pool: MarketPool,
): SpotSimParams {
  const threshold =
    strategyId === 'mean-reversion'
      ? values.deviationPct
      : strategyId === 'grid'
        ? values.stepPct
        : values.thresholdPct;
  return {
    templateId: strategyId,
    spotPrice: pool.priceAsePerToken,
    thresholdBps: Math.round(Number(threshold || '3') * 100),
    levels: Number(values.levels || 4),
    slices: Number(values.slices || 10),
    intervalSec: Number(values.intervalSec || 3600),
    stopLossBps: Math.round(Number(values.stopLossPct || 0) * 100),
    takeProfitBps: Math.round(Number(values.takeProfitPct || 0) * 100),
    targetUpsideBps: Math.round(Number(values.targetUpsidePct || 0) * 100),
    costBasis: pool.priceAsePerToken,
    feeBps: Number(pool.feeBps || 0),
  };
}

function planErrorOrSummary(
  error: string,
  plan: ReturnType<typeof buildStrategyDeploymentPlan> | null,
  pool: MarketPool | null,
  balanceWei: bigint | null,
  tokenBalanceWei: bigint | null,
) {
  if (error) {
    return (
      <div className="border border-[#C22727]/30 bg-[#C22727]/10 p-3 text-xs text-[#C22727]">
        {error}
      </div>
    );
  }
  if (!plan || !pool) {
    return <p className="text-xs text-[#57585C]">Select a market pool to preview capital allocation.</p>;
  }

  return (
    <div className="divide-y divide-black/10 border-t border-b border-black/10 text-xs dark:divide-white/10 dark:border-white/10">
      <div className="flex items-center justify-between py-2.5">
        <span className="text-[#57585C] dark:text-neutral-400">Trading Capital (ASE)</span>
        <span className="font-mono font-medium tabular-nums">
          {formatAseAmount(plan.tradingCapitalWei, 4)} ASE
        </span>
      </div>
      {plan.tokenFundingWei > 0n && (
        <div className="flex items-center justify-between py-2.5">
          <span className="text-[#57585C] dark:text-neutral-400">Token Inventory</span>
          <span className="font-mono font-medium tabular-nums">
            {formatTokenUnits(plan.tokenFundingWei, pool.decimals, 4)} {pool.symbol}
          </span>
        </div>
      )}
      <div className="flex items-center justify-between py-2.5">
        <span className="text-[#57585C] dark:text-neutral-400">Cron Gas Escrow</span>
        <span className="font-mono font-medium tabular-nums text-[#D9481F] dark:text-[#EA582B]">
          {formatAseAmount(plan.gasEscrowWei, 4)} ASE
        </span>
      </div>
      <div className="flex items-center justify-between py-2.5 font-medium">
        <span>Total ASE Attached at Init</span>
        <span className="font-mono tabular-nums">
          {formatAseAmount(plan.initValueWei, 4)} ASE
        </span>
      </div>
      {plan.tokenFundingWei > 0n && tokenBalanceWei !== null && (
        <div
          className={`flex items-center justify-between py-2.5 ${
            tokenBalanceWei < plan.tokenFundingWei
              ? 'text-[#C22727] dark:text-red-400'
              : 'text-[#57585C] dark:text-neutral-400'
          }`}
        >
          <span>Your Wallet {pool.symbol}</span>
          <span className="font-mono tabular-nums">
            {formatTokenUnits(tokenBalanceWei, pool.decimals, 4)} {pool.symbol}
          </span>
        </div>
      )}
      {balanceWei !== null && (
        <div className="flex items-center justify-between py-2.5 text-[#57585C] dark:text-neutral-400">
          <span>Your Wallet Balance</span>
          <span className="font-mono tabular-nums">
            {formatAseAmount(balanceWei, 4)} ASE
          </span>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Search,
  Split,
  X,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { fetchLivePools, MarketPool } from '../lib/venues';
import {
  explorerTxUrl,
  fetchBalanceWei,
  fetchTokenBalance,
  formatAseAmount,
  formatTokenUnits,
  NATIVE_TOKEN,
  parseUnits,
  shortAddress,
  waitForConfirmation,
} from '../lib/asentum';
import {
  ExecutionResult,
  findBestRoute,
  findSplitPlan,
  listRouteAssets,
  NATIVE_ASSET,
  RouteAsset,
  RouteQuote,
  routeLabel,
  SplitPlan,
  SwapWalletBridge,
  executeRoute,
  executeSplitPlan,
} from '../lib/routing';
import { assessPoolDepth, assessPriceImpact } from '../lib/poolSafety';
import { heldBalanceOf, sortHeldFirst, TokenBalances, useWalletTokenBalances } from '../lib/walletTokens';

function TokenPicker({
  open,
  title,
  assets,
  balances,
  excludeAddress,
  onSelect,
  onClose,
}: {
  open: boolean;
  title: string;
  assets: RouteAsset[];
  /** Balances of the tokens the connected wallet holds, listed above the rest. */
  balances: TokenBalances;
  excludeAddress?: string;
  onSelect: (asset: RouteAsset) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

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
  const excluded = (excludeAddress || '').toLowerCase();
  const visible = sortHeldFirst(
    assets
      .filter((asset) => asset.address.toLowerCase() !== excluded)
      .filter(
        (asset) =>
          !term ||
          asset.symbol.toLowerCase().includes(term) ||
          asset.address.toLowerCase().includes(term),
      ),
    (asset) => asset.address,
    balances,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-24"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-black/10 bg-white shadow-xl dark:border-white/15 dark:bg-[#1A1A17]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-3 dark:border-white/10">
          <span className="text-xs font-medium text-[#57585C] dark:text-neutral-400">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
            aria-label="Close token list"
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
            placeholder="Search by symbol or contract address"
            aria-label="Search tokens"
            className="w-full bg-transparent py-3 pl-10 pr-4 text-sm focus:outline-none"
          />
        </div>

        <div className="max-h-80 overflow-y-auto py-1">
          {visible.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-[#57585C] dark:text-neutral-400">
              No live pool matches that search.
            </p>
          ) : (
            visible.map((asset) => {
              const held = heldBalanceOf(balances, asset.address);
              return (
                <button
                  key={asset.address}
                  type="button"
                  onClick={() => onSelect(asset)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#EFECE4]/70 dark:hover:bg-white/[0.05]"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{asset.symbol}</span>
                    {held !== undefined && (
                      <span className="block text-[11px] font-medium text-[#18794E] dark:text-emerald-400">
                        In wallet · {formatTokenUnits(held, asset.decimals, 4)} {asset.symbol}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
                    {asset.isNative ? 'native ASE' : shortAddress(asset.address)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <p className="border-t border-black/10 px-4 py-2.5 text-[11px] text-[#57585C] dark:border-white/10 dark:text-neutral-400">
          Every token comes from a live on-chain pool. The router compares both AMMs automatically.
        </p>
      </div>
    </div>
  );
}

export function SwapPage() {
  const [searchParams] = useSearchParams();
  const initialPoolParam = searchParams.get('pool') || '';
  const { mode, address, balanceWei, recordActivity, updateActivityStatus, refreshBalance, setWalletModalOpen } =
    useWallet();

  const [pools, setPools] = useState<MarketPool[]>([]);
  const [fromAddress, setFromAddress] = useState(NATIVE_ASSET.address);
  const [toAddress, setToAddress] = useState('');
  const [amountIn, setAmountIn] = useState('1');
  const [slippagePct, setSlippagePct] = useState('1');
  const [route, setRoute] = useState<RouteQuote | null>(null);
  const [split, setSplit] = useState<SplitPlan | null>(null);
  const [useSplit, setUseSplit] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [fromBalanceWei, setFromBalanceWei] = useState<bigint>(0n);
  const [picker, setPicker] = useState<'in' | 'out' | null>(null);

  const [swapBusy, setSwapBusy] = useState(false);
  const [swapState, setSwapState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [swapMsg, setSwapMsg] = useState('');
  const [txHash, setTxHash] = useState('');
  const [executed, setExecuted] = useState<ExecutionResult | null>(null);

  const assets = useMemo(() => listRouteAssets(pools), [pools]);
  const heldTokenAddresses = useMemo(
    () => assets.filter((asset) => !asset.isNative).map((asset) => asset.address),
    [assets],
  );
  const balances = useWalletTokenBalances(heldTokenAddresses, address);
  const fromAsset = useMemo(
    () => assets.find((a) => a.address === fromAddress) || NATIVE_ASSET,
    [assets, fromAddress],
  );
  const toAsset = useMemo(
    () => assets.find((a) => a.address === toAddress) || null,
    [assets, toAddress],
  );

  useEffect(() => {
    fetchLivePools().then((list) => {
      setPools(list);
      if (list.length === 0) return;
      const preferred = initialPoolParam
        ? list.find((p) => `${p.venue}:${p.id}` === initialPoolParam)
        : list[0];
      const preferredToken = preferred ? preferred.tokenAddress.toLowerCase() : '';
      setFromAddress(NATIVE_ASSET.address);
      setToAddress(preferredToken);
    });
  }, [initialPoolParam]);

  const slippageBps = Math.max(1, Math.round(Number(slippagePct || '1') * 100));

  const amountInWei = useMemo(() => {
    if (!amountIn || Number(amountIn) <= 0) return 0n;
    try {
      return parseUnits(amountIn, fromAsset.decimals);
    } catch {
      return 0n;
    }
  }, [amountIn, fromAsset.decimals]);

  useEffect(() => {
    if (!address) {
      setFromBalanceWei(0n);
      return;
    }
    let cancelled = false;
    const read = fromAsset.isNative
      ? fetchBalanceWei(address)
      : fetchTokenBalance(fromAsset.address, address);
    read
      .then((bal) => {
        if (!cancelled) setFromBalanceWei(bal);
      })
      .catch(() => {
        if (!cancelled) setFromBalanceWei(0n);
      });
    return () => {
      cancelled = true;
    };
  }, [address, fromAsset]);

  useEffect(() => {
    setQuoteError('');
    setUseSplit(false);
    if (!toAsset || amountInWei <= 0n || pools.length === 0) {
      setRoute(null);
      setSplit(null);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    (async () => {
      try {
        const best = await findBestRoute(fromAsset, toAsset, amountInWei, { pools, slippageBps });
        if (cancelled) return;
        setRoute(best);
        const splitPlan = await findSplitPlan(fromAsset, toAsset, amountInWei, { pools, slippageBps });
        if (!cancelled) setSplit(splitPlan);
      } catch (err) {
        if (cancelled) return;
        setRoute(null);
        setSplit(null);
        setQuoteError(err instanceof Error ? err.message : 'No live pool can price this trade.');
      } finally {
        if (!cancelled) setQuoting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fromAsset, toAsset, amountInWei, pools, slippageBps]);

  const activePlan = useSplit && split ? split : null;
  const outAsset = toAsset;
  const outAmount = activePlan ? activePlan.amountOut : route?.amountOut || 0n;
  const minOut = activePlan ? activePlan.minOut : route?.minOut || 0n;
  const impactPct = activePlan ? activePlan.priceImpactPct : route?.priceImpactPct || 0;
  const depth = assessPriceImpact(impactPct);
  const danger = depth.level;
  const depthShare =
    route && fromAsset.isNative && route.hops[0]
      ? assessPoolDepth(amountInWei, BigInt(route.hops[0].pool.reserveNativeWei || '0'))
      : null;

  const balanceLabel = fromAsset.isNative
    ? `${formatAseAmount(fromBalanceWei, 4)} ASE`
    : `${formatTokenUnits(fromBalanceWei, fromAsset.decimals, 4)} ${fromAsset.symbol}`;
  const insufficient = fromBalanceWei > 0n && amountInWei > fromBalanceWei;

  const flip = () => {
    if (!toAsset) return;
    setFromAddress(toAsset.address);
    setToAddress(fromAsset.address);
  };

  const selectIn = (asset: RouteAsset) => {
    const previous = fromAsset.address;
    setFromAddress(asset.address);
    if (asset.address === toAddress) setToAddress(previous);
    setPicker(null);
  };

  const selectOut = (asset: RouteAsset) => {
    const previous = toAddress;
    setToAddress(asset.address);
    if (asset.address === fromAddress) setFromAddress(previous);
    setPicker(null);
  };

  const record = (
    hash: string,
    label: string,
    contractAddress?: string,
  ) => {
    recordActivity({
      hash,
      type: 'swap',
      description: label,
      contractAddress,
      status: 'pending',
    });
  };

  const handleSwap = async () => {
    if (!route || !outAsset) return;
    setSwapMsg('');
    setTxHash('');
    setExecuted(null);
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setSwapState('error');
      setSwapMsg('Connect the Asentum Wallet browser extension to execute swaps.');
      return;
    }

    const provider = window.asentum;
    const bridge: SwapWalletBridge = {
      approve: async (tokenAddress, spender, amountWei) => {
        const res = await provider.callContract({
          to: tokenAddress,
          method: 'approve',
          args: [spender, amountWei.toString()],
          gasLimit: '200000',
        });
        record(res.txHash, `Approve ${fromAsset.symbol} for swap`, tokenAddress);
        const receipt = await waitForConfirmation(res.txHash, {
          onIncluded: (r) =>
            updateActivityStatus(res.txHash, r.success ? 'included' : 'failed', r.error),
          onFinal: (r) =>
            updateActivityStatus(res.txHash, r.success ? 'finalized' : 'failed', r.error),
        });
        if (!receipt.success) throw new Error(receipt.error || 'Token approval failed.');
        return res.txHash;
      },
      swap: async ({ pool, tokenIn, amountIn: legAmount, minOutWei }) => {
        const res = await provider.callContract({
          to: pool.ammAddress,
          method: 'swapExactIn',
          args: [pool.id, tokenIn, legAmount.toString(), minOutWei.toString()],
          value:
            tokenIn.toLowerCase() === NATIVE_TOKEN.toLowerCase() ? legAmount.toString() : '0',
          gasLimit: '600000',
        });
        record(
          res.txHash,
          `Swap ${fromAsset.symbol} → ${outAsset.symbol} on ${pool.venue === 'asedex' ? 'AseDex' : 'Auras'}`,
          pool.ammAddress,
        );
        return res.txHash;
      },
      wait: async (hash, hooks) => {
        const receipt = await waitForConfirmation(hash, {
          onIncluded: (r) => {
            hooks?.onIncluded?.();
            updateActivityStatus(hash, r.success ? 'included' : 'failed', r.error);
          },
          onFinal: (r) => {
            hooks?.onFinal?.();
            updateActivityStatus(hash, r.success ? 'finalized' : 'failed', r.error);
          },
        });
        return { success: receipt.success, error: receipt.error };
      },
      balanceOf: async (asset) => {
        if (!address) return 0n;
        return asset.isNative
          ? fetchBalanceWei(address)
          : fetchTokenBalance(asset.address, address);
      },
    };

    setSwapBusy(true);
    setSwapState('running');
    try {
      const result = activePlan
        ? await executeSplitPlan({
            bridge,
            plan: activePlan,
            assetIn: fromAsset,
            assetOut: outAsset,
            onStage: setSwapMsg,
            onSubmitted: ({ hash }) => setTxHash(hash),
          })
        : await executeRoute({
            bridge,
            route,
            assetIn: fromAsset,
            assetOut: outAsset,
            slippageBps,
            onStage: setSwapMsg,
            onSubmitted: ({ hash }) => setTxHash(hash),
          });
      setExecuted(result);
      await Promise.all([
        refreshBalance(),
        fromAsset.isNative
          ? Promise.resolve()
          : fetchTokenBalance(fromAsset.address, address).then(setFromBalanceWei),
      ]);
      setSwapState('done');
      setSwapMsg(
        `Swap confirmed. Received ${formatTokenUnits(result.received, outAsset.decimals, 6)} ${outAsset.symbol}.`,
      );
    } catch (err) {
      setSwapState('error');
      setSwapMsg(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      setSwapBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <div className="border-b border-black/10 pb-6 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Direct Execution</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">Spot Swap</h1>
        <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
          Every hop is quoted against each live Auras AMM and AseDex pool; the order takes the venue
          that actually pays more.
        </p>
      </div>

      <div className="space-y-5 border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17]">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400">
              You pay
            </label>
            <button
              type="button"
              onClick={() => setPicker('in')}
              className="mt-1.5 flex w-full items-center justify-between border border-black/15 bg-[#F7F5F0] px-3.5 py-2.5 text-sm font-medium focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210]"
              aria-haspopup="dialog"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-[#57585C] dark:text-neutral-400" />
                <span>{fromAsset.symbol}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-[#57585C] dark:text-neutral-400" />
            </button>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400">
              You receive
            </label>
            <button
              type="button"
              onClick={() => setPicker('out')}
              disabled={assets.length < 2}
              className="mt-1.5 flex w-full items-center justify-between border border-black/15 bg-[#F7F5F0] px-3.5 py-2.5 text-sm font-medium focus:border-[#D9481F] focus:outline-none disabled:opacity-45 dark:border-white/15 dark:bg-[#111210]"
              aria-haspopup="dialog"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-[#57585C] dark:text-neutral-400" />
                <span>{toAsset?.symbol || 'Select token'}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-[#57585C] dark:text-neutral-400" />
            </button>
          </div>
        </div>

        {/* Input Box */}
        <div className="border border-black/10 bg-[#F7F5F0] p-4 dark:border-white/10 dark:bg-[#111210]">
          <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
            <span>You pay ({fromAsset.symbol})</span>
            <span className="font-mono tabular-nums">
              Balance: {address ? balanceLabel : '—'}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <input
              type="number"
              min="0"
              step="any"
              value={amountIn}
              onChange={(e) => setAmountIn(e.target.value)}
              className="min-w-0 flex-1 bg-transparent font-mono text-2xl font-semibold tabular-nums focus:outline-none"
            />
            <span className="font-mono text-sm font-semibold">{fromAsset.symbol}</span>
          </div>
          {insufficient && (
            <p className="mt-1 text-[11px] text-[#C22727] dark:text-red-400">
              Amount exceeds your {fromAsset.symbol} balance.
            </p>
          )}
        </div>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={flip}
            className="border border-black/15 bg-white p-2 text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:hover:text-white"
            aria-label="Reverse swap direction"
          >
            <ArrowUpDown className="h-4 w-4" />
          </button>
        </div>

        {/* Output Box */}
        <div className="border border-black/10 bg-[#F7F5F0] p-4 dark:border-white/10 dark:bg-[#111210]">
          <div className="flex items-center justify-between text-xs text-[#57585C] dark:text-neutral-400">
            <span>Estimated output ({outAsset?.symbol || 'Token'})</span>
            <span>{quoting ? 'Quoting…' : 'On-chain quote'}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <div className="font-mono text-2xl font-semibold tabular-nums">
              {outAsset && outAmount > 0n
                ? formatTokenUnits(outAmount, outAsset.decimals, outAsset.isNative ? 4 : 6)
                : '0'}
            </div>
            <span className="font-mono text-sm font-semibold">{outAsset?.symbol || 'TKN'}</span>
          </div>
        </div>

        {quoteError && (
          <p className="border border-[#C22727]/30 bg-[#C22727]/10 p-3 text-xs text-[#C22727]">
            {quoteError}
          </p>
        )}

        {route && !quoteError && (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#57585C] dark:text-neutral-400">Best route</span>
              <span className="font-medium">{routeLabel(route)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#57585C] dark:text-neutral-400">Pools compared</span>
              <span className="font-mono tabular-nums">{route.compared}</span>
            </div>
            {route.runnerUp && (
              <div className="flex items-center justify-between">
                <span className="text-[#57585C] dark:text-neutral-400">Runner-up</span>
                <span className="font-mono tabular-nums">
                  {route.runnerUp.venue === 'asedex' ? 'AseDex' : 'Auras'} pays{' '}
                  {(
                    (1 - Number(route.runnerUp.amountOut) / Number(route.amountOut)) *
                    100
                  ).toFixed(2)}
                  % less
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[#57585C] dark:text-neutral-400">Price impact</span>
              <span
                className={`font-mono tabular-nums ${
                  danger === 'danger'
                    ? 'text-[#C22727] dark:text-red-400'
                    : danger === 'warn'
                      ? 'text-amber-700 dark:text-amber-400'
                      : ''
                }`}
              >
                {impactPct.toFixed(2)}%
              </span>
            </div>
            {depthShare && depthShare.depthBps > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#57585C] dark:text-neutral-400">Order size vs pool</span>
                <span className="font-mono tabular-nums">
                  {(depthShare.depthBps / 100).toFixed(2)}%
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[#57585C] dark:text-neutral-400">Max slippage</span>
              <div className="flex items-center gap-1">
                {['0.5', '1', '2', '3'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSlippagePct(s)}
                    className={`px-2 py-0.5 font-mono transition-colors ${
                      slippagePct === s
                        ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                        : 'text-[#57585C] hover:text-[#111214]'
                    }`}
                  >
                    {s}%
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#57585C] dark:text-neutral-400">Minimum received</span>
              <span className="font-mono tabular-nums">
                {outAsset ? formatTokenUnits(minOut, outAsset.decimals, 6) : '—'} {outAsset?.symbol || ''}
              </span>
            </div>
          </div>
        )}

        {danger !== 'ok' && (
          <p
            className={`border p-3 text-[11px] ${
              danger === 'danger'
                ? 'border-[#C22727]/40 bg-[#C22727]/10 text-[#C22727] dark:text-red-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            }`}
          >
            {depth.message}
          </p>
        )}

        {split && !activePlan && (
          <button
            type="button"
            onClick={() => setUseSplit(true)}
            className="flex w-full items-start gap-2 border border-black/10 p-3 text-left text-xs hover:bg-[#EFECE4]/60 dark:border-white/10 dark:hover:bg-white/[0.03]"
          >
            <Split className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D9481F]" />
            <span>
              <span className="font-medium">Split across both AMMs</span> — Auras and AseDex pay{' '}
              {formatTokenUnits(split.gainOut, outAsset?.decimals || 18, 6)} {outAsset?.symbol} more (
              {(split.gainBps / 100).toFixed(2)}%) for two wallet approvals instead of one.
            </span>
          </button>
        )}

        {activePlan && (
          <div className="space-y-1.5 border border-black/10 p-3 text-xs dark:border-white/10">
            <div className="flex items-center justify-between font-medium">
              <span className="inline-flex items-center gap-1.5">
                <Split className="h-3.5 w-3.5 text-[#D9481F]" />
                Split order
              </span>
              <span className="font-mono tabular-nums">
                +{(activePlan.gainBps / 100).toFixed(2)}%
              </span>
            </div>
            {activePlan.legs.map((leg) => (
              <div key={leg.pool.id + leg.pool.venue} className="flex items-center justify-between">
                <span className="text-[#57585C] dark:text-neutral-400">
                  {leg.pool.venue === 'asedex' ? 'AseDex' : 'Auras'} · {fromAsset.symbol}{' '}
                  {formatTokenUnits(leg.amountIn, fromAsset.decimals, 4)}
                </span>
                <span className="font-mono tabular-nums">
                  → {formatTokenUnits(leg.amountOut, outAsset?.decimals || 18, 4)} {outAsset?.symbol}
                </span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setUseSplit(false)}
              className="text-[11px] text-[#57585C] underline dark:text-neutral-400"
            >
              Use the single best pool instead
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={handleSwap}
          disabled={
            swapBusy || !route || outAmount <= 0n || insufficient || !outAsset
          }
          className="w-full bg-[#D9481F] py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#BD3B16] disabled:opacity-45"
        >
          {!address
            ? 'Connect Wallet to Swap'
            : swapBusy
              ? 'Processing Swap…'
              : `Swap ${fromAsset.symbol} for ${outAsset?.symbol || 'Token'}`}
        </button>

        {swapState !== 'idle' && (
          <div className="flex items-start gap-2 text-xs">
            {swapState === 'done' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#18794E] dark:text-emerald-400" />
            ) : swapState === 'error' ? (
              <XCircle className="h-4 w-4 shrink-0 text-[#C22727] dark:text-red-400" />
            ) : (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#D9481F]" />
            )}
            <div>
              <span>{swapMsg}</span>
              {txHash && (
                <a
                  href={explorerTxUrl(txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 inline-flex items-center gap-1 font-mono text-[#D9481F] underline"
                >
                  <span>Receipt</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {executed && executed.legs.length > 1 && (
                <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
                  {executed.legs.map((leg) => (
                    <li key={leg.hash}>
                      {leg.venue === 'asedex' ? 'AseDex' : 'Auras'} leg · pool #{leg.poolId} ·{' '}
                      {formatTokenUnits(leg.received, outAsset?.decimals || 18, 6)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      <TokenPicker
        open={picker === 'in'}
        title="You pay"
        assets={assets}
        balances={balances}
        excludeAddress={toAddress}
        onSelect={selectIn}
        onClose={() => setPicker(null)}
      />
      <TokenPicker
        open={picker === 'out'}
        title="You receive"
        assets={assets}
        balances={balances}
        excludeAddress={fromAddress}
        onSelect={selectOut}
        onClose={() => setPicker(null)}
      />
    </div>
  );
}

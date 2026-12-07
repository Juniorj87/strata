import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Target,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { fetchLivePools, MarketPool } from '../lib/venues';
import {
  AURAS_AMM,
  explorerTxUrl,
  formatAseAmount,
  formatTokenUnits,
  NATIVE_TOKEN,
  parseUnits,
  shortAddress,
  waitForConfirmation,
} from '../lib/asentum';
import { heldBalanceOf, sortHeldFirst, useWalletTokenBalances } from '../lib/walletTokens';
import {
  cancelLimitOrder,
  createLimitOrder,
  LimitOrder,
  LimitOrderConfig,
  limitOrderError,
  readLimitOrderConfig,
  readOwnerLimitOrders,
} from '../lib/limitOrders';

type Direction = 'buy' | 'sell';
type Busy = 'idle' | 'running' | 'done' | 'error';

const TTL_OPTIONS = [
  { label: '1 day', value: 86_400 },
  { label: '7 days', value: 604_800 },
  { label: '30 days', value: 2_592_000 },
  { label: '90 days', value: 7_776_000 },
];

export function LimitOrdersPage() {
  const {
    mode,
    address,
    recordActivity,
    updateActivityStatus,
    setWalletModalOpen,
    refreshBalance,
  } = useWallet();

  const [pools, setPools] = useState<MarketPool[]>([]);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolKey, setPoolKey] = useState('');
  const [config, setConfig] = useState<LimitOrderConfig | null>(null);
  const [orders, setOrders] = useState<LimitOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const [direction, setDirection] = useState<Direction>('buy');
  const [amount, setAmount] = useState('1');
  const [targetPrice, setTargetPrice] = useState('');
  const [ttlSec, setTtlSec] = useState(2_592_000);

  const [busy, setBusy] = useState<Busy>('idle');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [lastHash, setLastHash] = useState('');
  const [cancellingId, setCancellingId] = useState('');

  const selectedPool = useMemo(
    () => pools.find((p) => `${p.venue}:${p.id}` === poolKey) || null,
    [pools, poolKey],
  );

  const balances = useWalletTokenBalances(
    useMemo(() => pools.map((pool) => pool.tokenAddress), [pools]),
    address,
  );
  // Auras pools whose token sits in the wallet are listed first.
  const aurasPools = useMemo(
    () =>
      sortHeldFirst(
        pools.filter((pool) => pool.venue === 'auras'),
        (pool) => pool.tokenAddress,
        balances,
      ),
    [pools, balances],
  );

  useEffect(() => {
    let active = true;
    setPoolsLoading(true);
    Promise.all([fetchLivePools(), readLimitOrderConfig()])
      .then(([list, cfg]) => {
        if (!active) return;
        setPools(list);
        setConfig(cfg);
        if (list.length > 0) setPoolKey(`${list[0].venue}:${list[0].id}`);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load Auras pools.');
      })
      .finally(() => {
        if (active) setPoolsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedPool) return;
    const spot = selectedPool.priceAsePerToken;
    setTargetPrice(spot > 0 ? trimPrice(spot) : '');
  }, [selectedPool]);

  const loadOrders = useCallback(async () => {
    if (!address) {
      setOrders([]);
      return;
    }
    setOrdersLoading(true);
    try {
      setOrders(await readOwnerLimitOrders(address));
    } catch {
      setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }, [address]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const quote = useMemo(() => {
    if (!selectedPool) return { amountInWei: 0n, minOutWei: 0n, inputSymbol: '', outputSymbol: '' };
    const price = Number(targetPrice);
    const amountNum = Number(amount);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(amountNum) || amountNum <= 0) {
      return {
        amountInWei: 0n,
        minOutWei: 0n,
        inputSymbol: direction === 'buy' ? 'ASE' : selectedPool.symbol,
        outputSymbol: direction === 'buy' ? selectedPool.symbol : 'ASE',
      };
    }
    if (direction === 'buy') {
      const amountInWei = parseUnits(amount, 18);
      const priceWei = parseUnits(targetPrice, 18);
      const minOutWei = (amountInWei * 10n ** BigInt(selectedPool.decimals)) / priceWei;
      return { amountInWei, minOutWei, inputSymbol: 'ASE', outputSymbol: selectedPool.symbol };
    }
    const amountInWei = parseUnits(amount, selectedPool.decimals);
    const priceWei = parseUnits(targetPrice, 18);
    const minOutWei = (amountInWei * priceWei) / 10n ** BigInt(selectedPool.decimals);
    return { amountInWei, minOutWei, inputSymbol: selectedPool.symbol, outputSymbol: 'ASE' };
  }, [selectedPool, direction, amount, targetPrice]);

  const orderValueAseWei = useMemo(() => {
    if (!selectedPool) return 0n;
    if (direction === 'buy') return quote.amountInWei;
    if (quote.minOutWei > 0n) return quote.minOutWei;
    return 0n;
  }, [selectedPool, direction, quote]);

  const belowMinimum =
    config !== null && orderValueAseWei > 0n && orderValueAseWei < config.minOrderAse;

  const handleCreate = async () => {
    setError('');
    setMessage('');
    setLastHash('');

    if (!selectedPool) {
      setError('Select a live Auras pool first.');
      return;
    }
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setError('Watch mode is read-only. Connect the Asentum Wallet extension to sign orders.');
      return;
    }
    if (quote.amountInWei <= 0n || quote.minOutWei <= 0n) {
      setError('Enter a positive amount and target price.');
      return;
    }
    if (belowMinimum) {
      setError(
        `The Auras AMM requires a minimum order value of ${formatAseAmount(config!.minOrderAse, 2)} ASE.`,
      );
      return;
    }

    const provider = window.asentum;
    setBusy('running');
    try {
      const { hash, approvalHash } = await createLimitOrder({
        provider,
        ownerAddress: address,
        poolId: selectedPool.id,
        tokenIn: direction === 'buy' ? NATIVE_TOKEN : selectedPool.tokenAddress,
        amountIn: quote.amountInWei,
        minOut: quote.minOutWei,
        ttlSec,
        onStage: setMessage,
      });
      if (approvalHash) {
        recordActivity({
          hash: approvalHash,
          type: 'swap',
          description: `Approve ${selectedPool.symbol} for a limit order`,
          contractAddress: selectedPool.tokenAddress,
          status: 'pending',
        });
      }
      recordActivity({
        hash,
        type: 'swap',
        description: `Limit ${direction} ${selectedPool.symbol} on Auras AMM`,
        contractAddress: AURAS_AMM,
        status: 'pending',
      });
      setLastHash(hash);
      setMessage('Confirming the limit order on Asentum…');
      const receipt = await waitForConfirmation(hash, {
        onIncluded: (r) =>
          updateActivityStatus(hash, r.success ? 'included' : 'failed', r.error),
        onFinal: (r) =>
          updateActivityStatus(hash, r.success ? 'finalized' : 'failed', r.error),
      });
      if (!receipt.success) throw new Error(receipt.error || 'The limit order reverted.');
      setBusy('done');
      setMessage('Limit order is resting on-chain. Auras will fill it when the price is met.');
      await Promise.all([loadOrders(), refreshBalance()]);
    } catch (err) {
      setBusy('error');
      setError(limitOrderError(err));
    }
  };

  const handleCancel = async (order: LimitOrder) => {
    if (!window.asentum) {
      setError('Connect the Asentum Wallet extension to cancel orders.');
      return;
    }
    setError('');
    setMessage('');
    setCancellingId(order.id);
    try {
      const hash = await cancelLimitOrder(window.asentum, order.id);
      recordActivity({
        hash,
        type: 'swap',
        description: `Cancel limit order #${order.id}`,
        contractAddress: AURAS_AMM,
        status: 'pending',
      });
      const receipt = await waitForConfirmation(hash, {
        onIncluded: (r) =>
          updateActivityStatus(hash, r.success ? 'included' : 'failed', r.error),
        onFinal: (r) =>
          updateActivityStatus(hash, r.success ? 'finalized' : 'failed', r.error),
      });
      if (!receipt.success) throw new Error(receipt.error || 'Cancel reverted.');
      setMessage(`Order #${order.id} cancelled and its escrow returned to the wallet.`);
      await Promise.all([loadOrders(), refreshBalance()]);
    } catch (err) {
      setError(limitOrderError(err));
    } finally {
      setCancellingId('');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Auras AMM</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Escrowed Limit Orders
          </h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Post a resting order with your input escrowed in the AMM. Cron sweeps it when the pool
            output clears your minimum; cancel any time to reclaim the escrow.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          disabled={ordersLoading || !address}
          className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] disabled:opacity-45 dark:border-white/15 dark:bg-[#1A1A17] dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
          <span>Refresh orders</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          <section className="space-y-4 border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17]">
            <div className="flex items-center gap-1">
              {(['buy', 'sell'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => setDirection(side)}
                  className={`px-4 py-2 text-xs font-medium transition-colors ${
                    direction === side
                      ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                      : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-neutral-400'
                  }`}
                >
                  {side === 'buy' ? `Buy ${selectedPool?.symbol || 'token'}` : `Sell ${selectedPool?.symbol || 'token'}`}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium">Auras pool</label>
              {poolsLoading ? (
                <div className="mt-1.5 border border-black/10 bg-[#F7F5F0] px-3.5 py-2.5 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#111210] dark:text-neutral-400">
                  Loading live Auras pools…
                </div>
              ) : (
                <select
                  value={poolKey}
                  onChange={(e) => setPoolKey(e.target.value)}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 text-sm focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210]"
                >
                  {aurasPools.map((p) => {
                    const held = heldBalanceOf(balances, p.tokenAddress);
                    return (
                      <option key={`${p.venue}:${p.id}`} value={`${p.venue}:${p.id}`}>
                        {p.symbol} / ASE — Pool #{p.id} · {formatAseAmount(p.reserveNativeWei, 0)} ASE
                        {held !== undefined
                          ? ` · In wallet ${formatTokenUnits(held, p.decimals, 4)} ${p.symbol}`
                          : ''}
                      </option>
                    );
                  })}
                </select>
              )}
              {selectedPool && (
                <p className="mt-1 text-[11px] text-[#57585C] dark:text-neutral-400">
                  Spot {formatPrice(selectedPool.priceAsePerToken)} ASE per {selectedPool.symbol} ·
                  fee {(Number(selectedPool.feeBps) / 100).toFixed(2)}%
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">
                  Amount ({direction === 'buy' ? 'ASE' : selectedPool?.symbol || 'tokens'})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">
                  Target price (ASE per {selectedPool?.symbol || 'token'})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium">Expiry</label>
              <select
                value={ttlSec}
                onChange={(e) => setTtlSec(Number(e.target.value))}
                className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 text-sm focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210]"
              >
                {TTL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {config && (
                <p className="mt-1 text-[11px] text-[#57585C] dark:text-neutral-400">
                  Contract limits: minimum {formatAseAmount(config.minOrderAse, 2)} ASE, max{' '}
                  {config.maxOpenPerWallet} open orders per wallet, TTL up to{' '}
                  {Math.round(config.maxTtlSec / 86_400)} days.
                </p>
              )}
            </div>
          </section>
        </div>

        <div className="lg:col-span-5">
          <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] lg:sticky lg:top-24 space-y-5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#57585C] dark:text-neutral-400">
              <Target className="h-3.5 w-3.5 text-[#D9481F]" />
              <span>Order preview</span>
            </div>

            <div className="divide-y divide-black/10 border-t border-b border-black/10 text-xs dark:divide-white/10 dark:border-white/10">
              <Row label="You escrow">
                {selectedPool && quote.amountInWei > 0n
                  ? direction === 'buy'
                    ? `${formatAseAmount(quote.amountInWei, 6)} ASE`
                    : `${formatTokenUnits(quote.amountInWei, selectedPool.decimals, 6)} ${selectedPool.symbol}`
                  : '—'}
              </Row>
              <Row label="Minimum received">
                {selectedPool && quote.minOutWei > 0n
                  ? direction === 'buy'
                    ? `${formatTokenUnits(quote.minOutWei, selectedPool.decimals, 6)} ${selectedPool.symbol}`
                    : `${formatAseAmount(quote.minOutWei, 6)} ASE`
                  : '—'}
              </Row>
              <Row label="Order value">
                {orderValueAseWei > 0n ? `${formatAseAmount(orderValueAseWei, 4)} ASE` : '—'}
              </Row>
              <Row label="Fills">
                <span className="text-[#57585C] dark:text-neutral-400">
                  When Auras pool price {direction === 'buy' ? 'drops to or below' : 'rises to or above'} the target
                </span>
              </Row>
            </div>

            {belowMinimum && (
              <p className="border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-300">
                Order value is below the Auras minimum of {formatAseAmount(config!.minOrderAse, 2)} ASE.
              </p>
            )}

            {!address ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#BD3B16]"
              >
                <Wallet className="h-4 w-4" />
                <span>Connect Wallet to Trade</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={
                  busy === 'running' ||
                  !selectedPool ||
                  quote.amountInWei <= 0n ||
                  quote.minOutWei <= 0n ||
                  belowMinimum
                }
                className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#BD3B16] disabled:opacity-45"
              >
                {busy === 'running' && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{busy === 'running' ? 'Posting order…' : `Post limit ${direction}`}</span>
              </button>
            )}

            {busy !== 'idle' && (
              <div className="flex items-start gap-2 text-xs">
                {busy === 'done' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#18794E] dark:text-emerald-400" />
                ) : busy === 'error' ? (
                  <XCircle className="h-4 w-4 shrink-0 text-[#C22727] dark:text-red-400" />
                ) : (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#D9481F]" />
                )}
                <div>
                  <span>{error || message}</span>
                  {lastHash && (
                    <a
                      href={explorerTxUrl(lastHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-2 inline-flex items-center gap-1 font-mono text-[#D9481F] underline"
                    >
                      <span>Receipt</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold">Your open orders</h2>
        {!address ? (
          <p className="border border-black/10 bg-white p-6 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17] dark:text-neutral-400">
            Connect a wallet to see its resting limit orders.
          </p>
        ) : orders.length === 0 ? (
          <p className="border border-black/10 bg-white p-6 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17] dark:text-neutral-400">
            {ordersLoading ? 'Reading orders from Auras…' : 'No limit orders on this wallet.'}
          </p>
        ) : (
          <div className="divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17]">
            {orders.map((order) => {
              const pool = pools.find((p) => p.id === String(order.poolId)) || null;
              const isBuy = order.tokenIn.toLowerCase() === NATIVE_TOKEN;
              const inDecimals = isBuy ? 18 : pool?.decimals ?? 18;
              const outDecimals = isBuy ? pool?.decimals ?? 18 : 18;
              return (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs"
              >
                <div>
                  <div className="font-medium">
                    Order #{order.id} · {isBuy ? 'Buy' : 'Sell'} {pool?.symbol || 'token'} · pool #
                    {order.poolId}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
                    escrow {formatTokenUnits(order.amountIn, inDecimals, 4)}{' '}
                    {isBuy ? 'ASE' : pool?.symbol || ''} · min out{' '}
                    {formatTokenUnits(order.minOut, outDecimals, 4)}{' '}
                    {isBuy ? pool?.symbol || '' : 'ASE'} ·{' '}
                    {order.createdAt ? new Date(Number(order.createdAt) * 1000).toLocaleString() : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`px-2 py-0.5 text-[11px] font-medium ${
                      order.status === 'open'
                        ? 'bg-[#18794E]/10 text-[#18794E] dark:text-emerald-400'
                        : order.status === 'filled'
                          ? 'bg-[#D9481F]/10 text-[#D9481F] dark:text-[#EA582B]'
                          : 'bg-black/5 text-[#57585C] dark:bg-white/5 dark:text-neutral-400'
                    }`}
                  >
                    {order.status}
                  </span>
                  {order.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => void handleCancel(order)}
                      disabled={cancellingId === order.id}
                      className="border border-black/15 px-3 py-1.5 font-medium hover:bg-black/5 disabled:opacity-45 dark:border-white/15 dark:hover:bg-white/5"
                    >
                      {cancellingId === order.id ? 'Cancelling…' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
        {address && (
          <p className="font-mono text-[11px] text-[#57585C] dark:text-neutral-400">
            wallet {shortAddress(address)}
          </p>
        )}
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="text-[#57585C] dark:text-neutral-400">{label}</span>
      <span className="text-right font-mono tabular-nums">{children}</span>
    </div>
  );
}

function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return value < 0.001 ? value.toFixed(8) : value.toFixed(4);
}

function trimPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return value < 0.001 ? value.toFixed(8) : String(Number(value.toFixed(6)));
}

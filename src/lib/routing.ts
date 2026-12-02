import { NATIVE_TOKEN, toHexAddress } from './asentum';
import { MarketPool, VenueId, quoteSwap } from './venues';

/**
 * Best-route swap engine — ported from the previous Strata client.
 *
 * The swap form used to be pinned to one selected pool, so a token listed on
 * both Auras and AseDex always traded against whichever venue the user picked,
 * and token -> token swaps were impossible. This module quotes every live pool
 * that lists the asset, keeps the venue that actually pays more, and builds a
 * token -> ASE -> token route when the two tokens share no direct pool.
 *
 * Quoting is pure: every quote comes from a read-only contract call, so a stale
 * pool cannot make the UI lie about a price. Signing stays in the wallet
 * bridge, which means the wallet still confirms every leg.
 */

export interface RouteAsset {
  /** Lowercase 0x address, or NATIVE_TOKEN for ASE. */
  address: string;
  symbol: string;
  decimals: number;
  isNative: boolean;
}

/** Reads one pool's output for an exact input. A view call, never a transaction. */
export type Sweep = (pool: MarketPool, tokenIn: string, amountInWei: bigint) => Promise<bigint>;

export const onChainSweep: Sweep = (pool, tokenIn, amountInWei) =>
  quoteSwap(pool, tokenIn, amountInWei);

export const NATIVE_ASSET: RouteAsset = {
  address: toHexAddress(NATIVE_TOKEN),
  symbol: 'ASE',
  decimals: 18,
  isNative: true,
};

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Every distinct asset the live venues list, ASE first. One entry per token
 * address: a token with pools on both venues still appears once.
 */
export function listRouteAssets(pools: MarketPool[]): RouteAsset[] {
  const seen = new Map<string, RouteAsset>();
  for (const pool of pools) {
    const key = toHexAddress(pool.tokenAddress);
    if (!key || seen.has(key)) continue;
    seen.set(key, {
      address: key,
      symbol: pool.symbol,
      decimals: pool.decimals,
      isNative: false,
    });
  }
  const assets = Array.from(seen.values()).sort((a, b) => a.symbol.localeCompare(b.symbol));
  return [NATIVE_ASSET, ...assets];
}

/** Live pools that list the given non-native asset, deepest liquidity first. */
export function poolsForAsset(asset: RouteAsset, pools: MarketPool[]): MarketPool[] {
  if (asset.isNative) return [];
  return pools
    .filter((pool) => sameAddress(pool.tokenAddress, asset.address))
    .sort((a, b) => {
      const av = Number(BigInt(a.reserveNativeWei || '0'));
      const bv = Number(BigInt(b.reserveNativeWei || '0'));
      return bv - av;
    });
}

function applySlippage(amountOut: bigint, slippageBps: number): bigint {
  const bps = BigInt(Math.max(0, Math.min(10_000, Math.round(slippageBps))));
  return (amountOut * (10_000n - bps)) / 10_000n;
}

/**
 * Price impact of one hop, in percent, from the pool reserves the quote was
 * taken against. Positive means the trade moved the price against the trader.
 */
export function hopPriceImpactPct(
  pool: MarketPool,
  tokenIn: string,
  amountInWei: bigint,
  amountOutWei: bigint,
): number {
  try {
    const nativeReserve = Number(BigInt(pool.reserveNativeWei || '0')) / 1e18;
    const tokenReserve = Number(BigInt(pool.reserveTokenWei || '0')) / 10 ** pool.decimals;
    if (nativeReserve <= 0 || tokenReserve <= 0) return 0;
    const spotAsePerToken = nativeReserve / tokenReserve;

    if (sameAddress(tokenIn, NATIVE_TOKEN)) {
      const tokensOut = Number(amountOutWei) / 10 ** pool.decimals;
      if (tokensOut <= 0) return 0;
      const execAsePerToken = Number(amountInWei) / 1e18 / tokensOut;
      return Math.max(0, (execAsePerToken / spotAsePerToken - 1) * 100);
    }

    const tokensIn = Number(amountInWei) / 10 ** pool.decimals;
    if (tokensIn <= 0) return 0;
    const execAsePerToken = Number(amountOutWei) / 1e18 / tokensIn;
    return Math.max(0, (1 - execAsePerToken / spotAsePerToken) * 100);
  } catch {
    return 0;
  }
}

export interface HopQuote {
  pool: MarketPool;
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
  priceImpactPct: number;
}

export interface RouteQuote {
  /** One hop for a direct AMM swap, two for a routed token -> ASE -> token swap. */
  hops: HopQuote[];
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
  priceImpactPct: number;
  /** Venue of every hop, in execution order. */
  venues: VenueId[];
  ammAddresses: string[];
  /** How many live pools were compared for this route. */
  compared: number;
  /** The best quote that lost, when a second pool could price the same hop. */
  runnerUp: { venue: VenueId; poolId: string; amountOut: bigint } | null;
}

export interface RoutingOptions {
  pools: MarketPool[];
  slippageBps: number;
  sweep?: Sweep;
}

interface HopBest {
  hop: HopQuote;
  compared: number;
  runnerUp: RouteQuote['runnerUp'];
}

/**
 * Quote one hop on every live pool that lists the non-native asset and keep
 * the highest output. Failed pools are skipped: one stale pool must not block a
 * trade another venue can price.
 */
async function bestHop(
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint,
  { pools, slippageBps, sweep = onChainSweep }: RoutingOptions,
): Promise<HopBest | null> {
  const nativeIn = sameAddress(tokenIn, NATIVE_TOKEN);
  const nativeOut = sameAddress(tokenOut, NATIVE_TOKEN);
  if (nativeIn === nativeOut) return null;

  const asset = nativeIn ? tokenOut : tokenIn;
  const candidates = pools.filter((pool) => sameAddress(pool.tokenAddress, asset));
  if (candidates.length === 0) return null;

  const settled = await Promise.allSettled(
    candidates.map((pool) => sweep(pool, tokenIn, amountIn)),
  );

  const priced: { pool: MarketPool; amountOut: bigint }[] = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled' && result.value > 0n) {
      priced.push({ pool: candidates[index], amountOut: result.value });
    }
  });

  if (priced.length === 0) {
    // Surface the real pool/RPC error rather than a generic "no pool" message.
    const failure = settled.find((result) => result.status === 'rejected');
    if (failure && failure.status === 'rejected') {
      throw failure.reason instanceof Error ? failure.reason : new Error(String(failure.reason));
    }
    return null;
  }

  priced.sort((a, b) => (b.amountOut > a.amountOut ? 1 : b.amountOut < a.amountOut ? -1 : 0));
  const winner = priced[0];
  const second = priced[1];
  const amountOut = winner.amountOut;

  return {
    hop: {
      pool: winner.pool,
      tokenIn,
      tokenOut,
      amountIn,
      amountOut,
      minOut: applySlippage(amountOut, slippageBps),
      priceImpactPct: hopPriceImpactPct(winner.pool, tokenIn, amountIn, amountOut),
    },
    compared: candidates.length,
    runnerUp: second
      ? { venue: second.pool.venue, poolId: second.pool.id, amountOut: second.amountOut }
      : null,
  };
}

/**
 * Best executable route between two assets.
 *
 * - ASE <-> token: direct swap on whichever venue pays more.
 * - token -> token: token -> ASE, then ASE -> token, each hop routed to its
 *   own best pool.
 *
 * Throws with a readable reason when no venue can price the trade.
 */
export async function findBestRoute(
  assetIn: RouteAsset,
  assetOut: RouteAsset,
  amountIn: bigint,
  options: RoutingOptions,
): Promise<RouteQuote> {
  if (amountIn <= 0n) throw new Error('Enter an amount to swap.');
  if (sameAddress(assetIn.address, assetOut.address)) {
    throw new Error('Pick two different assets.');
  }
  if (assetIn.isNative && assetOut.isNative) {
    throw new Error('Pick two different assets.');
  }

  if (assetIn.isNative || assetOut.isNative) {
    const best = await bestHop(assetIn.address, assetOut.address, amountIn, options);
    if (!best) throw new Error('No live pool can price this trade.');
    return {
      hops: [best.hop],
      amountIn,
      amountOut: best.hop.amountOut,
      minOut: best.hop.minOut,
      priceImpactPct: best.hop.priceImpactPct,
      venues: [best.hop.pool.venue],
      ammAddresses: [best.hop.pool.ammAddress],
      compared: best.compared,
      runnerUp: best.runnerUp,
    };
  }

  // Both tokens price against ASE, so route through it.
  const first = await bestHop(assetIn.address, NATIVE_TOKEN, amountIn, options);
  if (!first) throw new Error(`No live ASE pool for ${assetIn.symbol}.`);
  const second = await bestHop(NATIVE_TOKEN, assetOut.address, first.hop.amountOut, options);
  if (!second) throw new Error(`No live ASE pool for ${assetOut.symbol}.`);

  return {
    hops: [first.hop, second.hop],
    amountIn,
    amountOut: second.hop.amountOut,
    minOut: second.hop.minOut,
    priceImpactPct: first.hop.priceImpactPct + second.hop.priceImpactPct,
    venues: [first.hop.pool.venue, second.hop.pool.venue],
    ammAddresses: [first.hop.pool.ammAddress, second.hop.pool.ammAddress],
    compared: first.compared + second.compared,
    runnerUp: second.runnerUp ?? first.runnerUp,
  };
}

/** Short human description of the route, e.g. "Auras → AseDex". */
export function routeLabel(route: RouteQuote | null): string {
  if (!route) return '—';
  return route.venues.map((venue) => (venue === 'asedex' ? 'AseDex' : 'Auras')).join(' → ');
}

/**
 * One order split across both spot AMMs.
 *
 * A constant-product pool prices the last unit worse than the first, so two
 * smaller swaps in two separate pools can return more than one large swap in
 * the deepest pool. This is an optional second signature, never the default: a
 * split only appears when both venues list the pair and the extra output is
 * real.
 */
export interface SplitLeg {
  pool: MarketPool;
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
}

export interface SplitPlan {
  legs: SplitLeg[];
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
  priceImpactPct: number;
  /** What the single best venue would have paid for the whole amount. */
  singleBestOut: bigint;
  gainOut: bigint;
  gainBps: number;
}

/** A second wallet prompt is only worth it above this gain (0.05%). */
export const SPLIT_MIN_GAIN_BPS = 5;

/** Fractions tried on both venues: two quotes each, so the grid stays cheap. */
const SPLIT_FRACTIONS = [0.5, 0.4, 0.6, 0.3, 0.7];

/**
 * Best split of a direct pair across every venue that lists it.
 *
 * Returns null when the pair is not direct (token -> token already routes
 * through ASE), when only one venue prices it, or when the split does not beat
 * the best single pool by SPLIT_MIN_GAIN_BPS.
 */
export async function findSplitPlan(
  assetIn: RouteAsset,
  assetOut: RouteAsset,
  amountIn: bigint,
  options: RoutingOptions,
): Promise<SplitPlan | null> {
  if (amountIn <= 0n) return null;
  if (assetIn.isNative === assetOut.isNative) return null;
  const { pools, slippageBps, sweep = onChainSweep } = options;

  const asset = assetIn.isNative ? assetOut : assetIn;
  const candidates = pools.filter((pool) => sameAddress(pool.tokenAddress, asset.address));
  const venues: MarketPool[] = [];
  for (const venue of ['auras', 'asedex'] as VenueId[]) {
    const pool = candidates.find((item) => item.venue === venue);
    if (pool) venues.push(pool);
  }
  if (venues.length < 2) return null;

  const full = await Promise.allSettled(
    venues.map((pool) => sweep(pool, assetIn.address, amountIn)),
  );
  const fullPriced = full
    .map((result, index) =>
      result.status === 'fulfilled' && result.value > 0n
        ? { pool: venues[index], amountOut: result.value }
        : null,
    )
    .filter((item): item is { pool: MarketPool; amountOut: bigint } => item !== null);
  if (fullPriced.length < 2) return null;

  const singleBest = fullPriced.reduce((best, item) =>
    item.amountOut > best.amountOut ? item : best,
  );

  const [a, b] = fullPriced;
  let best: { a: bigint; b: bigint; aOut: bigint; bOut: bigint; total: bigint } | null = null;

  for (const fraction of SPLIT_FRACTIONS) {
    const aAmount = (amountIn * BigInt(Math.round(fraction * 100))) / 100n;
    if (aAmount <= 0n || aAmount >= amountIn) continue;
    const bAmount = amountIn - aAmount;
    const [ra, rb] = await Promise.allSettled([
      sweep(a.pool, assetIn.address, aAmount),
      sweep(b.pool, assetIn.address, bAmount),
    ]);
    if (ra.status !== 'fulfilled' || rb.status !== 'fulfilled') continue;
    if (ra.value <= 0n || rb.value <= 0n) continue;
    const total = ra.value + rb.value;
    if (!best || total > best.total) {
      best = { a: aAmount, b: bAmount, aOut: ra.value, bOut: rb.value, total };
    }
  }

  if (!best) return null;
  const gainOut = best.total - singleBest.amountOut;
  if (gainOut <= 0n) return null;
  const gainBps = Number((gainOut * 10_000n) / singleBest.amountOut);
  if (gainBps < SPLIT_MIN_GAIN_BPS) return null;

  const impactA = hopPriceImpactPct(a.pool, assetIn.address, best.a, best.aOut);
  const impactB = hopPriceImpactPct(b.pool, assetIn.address, best.b, best.bOut);
  const priceImpactPct =
    (impactA * Number(best.a) + impactB * Number(best.b)) / Number(amountIn);

  return {
    legs: [
      {
        pool: a.pool,
        amountIn: best.a,
        amountOut: best.aOut,
        minOut: applySlippage(best.aOut, slippageBps),
      },
      {
        pool: b.pool,
        amountIn: best.b,
        amountOut: best.bOut,
        minOut: applySlippage(best.bOut, slippageBps),
      },
    ],
    amountIn,
    amountOut: best.total,
    minOut: applySlippage(best.aOut, slippageBps) + applySlippage(best.bOut, slippageBps),
    priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : 0,
    singleBestOut: singleBest.amountOut,
    gainOut,
    gainBps,
  };
}

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

/**
 * Everything execution needs from the wallet. Kept as a bridge so the routing
 * engine stays pure and testable without a browser extension.
 */
export interface SwapWalletBridge {
  /** Approve `spender` for `amountWei` and resolve after the receipt. */
  approve: (tokenAddress: string, spender: string, amountWei: bigint) => Promise<string>;
  /** Submit `swapExactIn` and resolve with the transaction hash. */
  swap: (params: {
    pool: MarketPool;
    tokenIn: string;
    amountIn: bigint;
    minOutWei: bigint;
  }) => Promise<string>;
  /** Wait for the receipt of a submitted transaction. */
  wait: (
    hash: string,
    hooks?: { onIncluded?: () => void; onFinal?: () => void },
  ) => Promise<{ success: boolean; error?: string }>;
  /** Current balance of an asset for the connected account. */
  balanceOf: (asset: RouteAsset) => Promise<bigint>;
}

export interface ExecutedLeg {
  hash: string;
  approvalHash?: string;
  venue: VenueId;
  poolId: string;
  amountIn: bigint;
  received: bigint;
}

export interface ExecutionResult {
  legs: ExecutedLeg[];
  received: bigint;
}

export interface ExecutionCallbacks {
  onStage?: (stage: string) => void;
  onSubmitted?: (leg: { hash: string; approvalHash?: string; label: string }) => void;
}

function assetMeta(
  address: string,
  assetIn: RouteAsset,
  assetOut: RouteAsset,
): { symbol: string; isNative: boolean; decimals: number } {
  if (sameAddress(address, NATIVE_TOKEN)) {
    return { symbol: 'ASE', isNative: true, decimals: 18 };
  }
  const known = [assetIn, assetOut].find((asset) => sameAddress(asset.address, address));
  return {
    symbol: known?.symbol ?? 'TOKEN',
    isNative: false,
    decimals: known?.decimals ?? 18,
  };
}

/**
 * Execute one hop: approve the AMM when the input is a token, submit the swap,
 * wait for the receipt, and read what actually arrived.
 */
async function executeHop(
  bridge: SwapWalletBridge,
  hop: HopQuote,
  assetIn: RouteAsset,
  assetOut: RouteAsset,
  callbacks: ExecutionCallbacks,
): Promise<ExecutedLeg> {
  const tokenIn = assetMeta(hop.tokenIn, assetIn, assetOut);
  const tokenOut = assetMeta(hop.tokenOut, assetIn, assetOut);
  let approvalHash: string | undefined;

  if (!tokenIn.isNative) {
    callbacks.onStage?.(`Approval: allow ${tokenIn.symbol} to trade on ${hop.pool.venue === 'asedex' ? 'AseDex' : 'Auras'}…`);
    approvalHash = await bridge.approve(hop.tokenIn, hop.pool.ammAddress, hop.amountIn);
  }

  const outAsset: RouteAsset = {
    address: hop.tokenOut,
    symbol: tokenOut.symbol,
    decimals: tokenOut.decimals,
    isNative: tokenOut.isNative,
  };
  const before = await bridge.balanceOf(outAsset).catch(() => null);
  callbacks.onStage?.(
    `Swap ${tokenIn.symbol} → ${tokenOut.symbol} on ${hop.pool.venue === 'asedex' ? 'AseDex' : 'Auras'}…`,
  );
  const hash = await bridge.swap({
    pool: hop.pool,
    tokenIn: hop.tokenIn,
    amountIn: hop.amountIn,
    minOutWei: hop.minOut,
  });
  callbacks.onSubmitted?.({
    hash,
    approvalHash,
    label: `Swap ${tokenIn.symbol} → ${tokenOut.symbol}`,
  });

  callbacks.onStage?.(`Waiting for ${tokenOut.symbol}…`);
  const receipt = await bridge.wait(hash);
  if (!receipt.success) {
    throw new Error(
      `${tokenIn.symbol} → ${tokenOut.symbol} reverted on chain.${receipt.error ? ` ${receipt.error}` : ''}`,
    );
  }

  const after = await bridge.balanceOf(outAsset).catch(() => null);
  const received =
    before !== null && after !== null && after > before ? after - before : hop.amountOut;
  return {
    hash,
    approvalHash,
    venue: hop.pool.venue,
    poolId: hop.pool.id,
    amountIn: hop.amountIn,
    received,
  };
}

/**
 * Execute a route hop by hop, waiting for each receipt before signing the next
 * one. That is deliberate: the second hop spends the ASE the first produced,
 * so it must not be quoted or submitted against a pre-trade balance.
 */
export async function executeRoute({
  bridge,
  route,
  assetIn,
  assetOut,
  slippageBps,
  onStage,
  onSubmitted,
}: {
  bridge: SwapWalletBridge;
  route: RouteQuote;
  assetIn: RouteAsset;
  assetOut: RouteAsset;
  slippageBps: number;
  onStage?: (stage: string) => void;
  onSubmitted?: ExecutionCallbacks['onSubmitted'];
}): Promise<ExecutionResult> {
  const callbacks: ExecutionCallbacks = { onStage, onSubmitted };
  const legs: ExecutedLeg[] = [];
  if (route.amountIn <= 0n) throw new Error('Enter an amount to swap.');

  for (let index = 0; index < route.hops.length; index += 1) {
    let hop = route.hops[index];
    if (index > 0) {
      // A later hop spends what the previous hop actually delivered.
      const next = assetMeta(hop.tokenIn, assetIn, assetOut);
      callbacks.onStage?.(`Re-quoting ${next.symbol} hop from the received balance…`);
      const fresh = await bridge.balanceOf({
        address: hop.tokenIn,
        symbol: next.symbol,
        decimals: next.decimals,
        isNative: next.isNative,
      });
      if (fresh <= 0n) {
        throw new Error(
          'The previous leg settled but no received balance is visible yet. Retry the remaining hop once the node catches up.',
        );
      }
      const requoted = await bestHop(
        hop.tokenIn,
        hop.tokenOut,
        fresh,
        { pools: [hop.pool], slippageBps },
      );
      if (!requoted) {
        throw new Error(
          'The previous leg settled, but the next hop could not be re-quoted against this pool.',
        );
      }
      hop = requoted.hop;
    }
    legs.push(await executeHop(bridge, hop, assetIn, assetOut, callbacks));
  }

  return { legs, received: legs[legs.length - 1]?.received ?? 0n };
}

/**
 * Execute a split order one leg at a time. Each leg is re-quoted against its
 * own pool right before signing, so its minimum output matches the pool it
 * actually trades in rather than the other venue's reserves.
 */
export async function executeSplitPlan({
  bridge,
  plan,
  assetIn,
  assetOut,
  onStage,
  onSubmitted,
}: {
  bridge: SwapWalletBridge;
  plan: SplitPlan;
  assetIn: RouteAsset;
  assetOut: RouteAsset;
  onStage?: (stage: string) => void;
  onSubmitted?: ExecutionCallbacks['onSubmitted'];
}): Promise<ExecutionResult> {
  const legs: ExecutedLeg[] = [];
  for (let index = 0; index < plan.legs.length; index += 1) {
    const planned = plan.legs[index];
    const step = ` (${index + 1}/${plan.legs.length})`;
    onStage?.(`Re-quoting the ${planned.pool.venue === 'asedex' ? 'AseDex' : 'Auras'} half${step}…`);
    const fresh = await onChainSweep(planned.pool, assetIn.address, planned.amountIn);
    const bps = (planned.minOut * 10_000n) / planned.amountOut;
    const minOutWei = (fresh * bps) / 10_000n;
    legs.push(
      await executeHop(
        bridge,
        {
          pool: planned.pool,
          tokenIn: assetIn.address,
          tokenOut: assetOut.address,
          amountIn: planned.amountIn,
          amountOut: fresh,
          minOut: minOutWei,
          priceImpactPct: 0,
        },
        assetIn,
        assetOut,
        { onStage, onSubmitted },
      ),
    );
  }
  const received = legs.reduce((sum, leg) => sum + leg.received, 0n);
  return { legs, received };
}

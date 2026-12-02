/**
 * Pool-depth guard — ported from the previous Strata client.
 *
 * Two checks, because they answer different questions:
 * - `assessPriceImpact` reads the quote itself: how far did this order move the
 *   price against the trader?
 * - `assessPoolDepth` compares the order size to the pool reserve before the
 *   quote exists, which is what the old swap form used to warn early.
 */
export type PoolDepthLevel = 'ok' | 'warn' | 'danger';

/** An order worth 1% of the native reserve is already thin for the pool. */
export const POOL_DEPTH_WARN_BPS = 100;
/** 5% of the reserve is where a single order starts moving the pair. */
export const POOL_DEPTH_DANGER_BPS = 500;

export interface PoolDepth {
  level: PoolDepthLevel;
  /** Trade size as a share of the pool reserve, in basis points. */
  depthBps: number;
  message: string;
}

export function assessPoolDepth(tradeWei: bigint, reserveWei: bigint): PoolDepth | null {
  if (reserveWei <= 0n) return null;
  if (tradeWei <= 0n) return { level: 'ok', depthBps: 0, message: 'No order size yet.' };

  const depthBps = Number((tradeWei * 10_000n) / reserveWei);
  if (depthBps >= POOL_DEPTH_DANGER_BPS) {
    return {
      level: 'danger',
      depthBps,
      message: `This order is ${(depthBps / 100).toFixed(1)}% of the pool reserve — it will move the price.`,
    };
  }
  if (depthBps >= POOL_DEPTH_WARN_BPS) {
    return {
      level: 'warn',
      depthBps,
      message: `This order is ${(depthBps / 100).toFixed(1)}% of the pool reserve — expect slippage.`,
    };
  }
  return { level: 'ok', depthBps, message: '' };
}

/** Thresholds applied to a quoted price impact, in percent. */
export const IMPACT_WARN_PCT = 1;
export const IMPACT_DANGER_PCT = 5;

export function assessPriceImpact(impactPct: number): PoolDepth {
  if (!Number.isFinite(impactPct) || impactPct < IMPACT_WARN_PCT) {
    return { level: 'ok', depthBps: 0, message: '' };
  }
  if (impactPct >= IMPACT_DANGER_PCT) {
    return {
      level: 'danger',
      depthBps: 0,
      message: `This order is large for the pool and moves the price about ${impactPct.toFixed(1)}%. Consider a smaller size or a split order.`,
    };
  }
  return {
    level: 'warn',
    depthBps: 0,
    message: `Price impact is about ${impactPct.toFixed(1)}% — the pool is thin for this size.`,
  };
}

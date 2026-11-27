import type { AsentumClient } from '@asentum/connect';
import { AURAS_AMM, NATIVE, getPool, viewCall } from './rpc';

/**
 * Liquidity plumbing for the live Auras AMM (v2).
 *
 * The AMM takes both sides in pool order and pulls them itself:
 *   approve(amm, amount) on the ARC-20 side
 *   addLiquidity(poolId, amount0, amount1)   [msg.value = native side]
 *   removeLiquidity(poolId, shares)          [handled elsewhere / owner action]
 * LP shares are credited to msg.sender and read back with sharesOf().
 *
 * This module signs nothing on its own: every transaction is a `client.call`
 * the wallet shows to the user.
 */

export interface AurasLiquidityPool {
  poolId: string;
  amm: string;
  /** ARC-20 side of the pool. */
  token: string;
  tokenSymbol: string;
  tokenDecimals: number;
  /** True when the native ASE side is token0 in the AMM storage. */
  nativeFirst: boolean;
  reserveNative: bigint;
  reserveToken: bigint;
  totalShares: bigint;
  feeBps: number;
}

export interface LiquidityAmounts {
  /** Amounts exactly as addLiquidity expects them: [token0, token1]. */
  amount0: bigint;
  amount1: bigint;
  nativeWei: bigint;
  tokenWei: bigint;
}

/**
 * Read one Auras pool and prove it is the ASE/token pair we expect. A numeric
 * pool id alone is not enough: the indexer and the AMM can drift apart after a
 * redeploy, so the pair is re-read from chain before any money moves.
 */
export async function loadAurasLiquidityPool(
  poolId: string,
  tokenSymbol: string,
  tokenDecimals: number,
  amm: string = AURAS_AMM,
): Promise<AurasLiquidityPool> {
  const pool = await getPool(poolId, amm);
  if (!pool) throw new Error('The Auras AMM returned no pool for this id.');

  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const nativeFirst = token0 === NATIVE;
  const nativeSide = nativeFirst ? token0 : token1;
  if (nativeSide !== NATIVE) throw new Error('This pool is not paired with native ASE.');

  const token = nativeFirst ? token1 : token0;
  if (!token || token === NATIVE) throw new Error('This pool has no ARC-20 side to deposit.');

  return {
    poolId: String(pool.id ?? poolId),
    amm,
    token,
    tokenSymbol,
    tokenDecimals,
    nativeFirst,
    reserveNative: BigInt((nativeFirst ? pool.reserve0 : pool.reserve1) || '0'),
    reserveToken: BigInt((nativeFirst ? pool.reserve1 : pool.reserve0) || '0'),
    totalShares: BigInt(pool.totalShares || '0'),
    feeBps: Number(pool.feeBps || 30),
  };
}

/** Token units that match a given ASE amount at the current reserve ratio. */
export function tokenForNative(pool: AurasLiquidityPool, nativeWei: bigint): bigint {
  if (nativeWei <= 0n) return 0n;
  if (pool.reserveNative <= 0n || pool.reserveToken <= 0n) return 0n;
  return (nativeWei * pool.reserveToken) / pool.reserveNative;
}

/** ASE units that match a given token amount at the current reserve ratio. */
export function nativeForToken(pool: AurasLiquidityPool, tokenWei: bigint): bigint {
  if (tokenWei <= 0n) return 0n;
  if (pool.reserveNative <= 0n || pool.reserveToken <= 0n) return 0n;
  return (tokenWei * pool.reserveNative) / pool.reserveToken;
}

/** Order the two sides the way the AMM expects them. */
export function amountsForNative(pool: AurasLiquidityPool, nativeWei: bigint): LiquidityAmounts {
  const tokenWei = tokenForNative(pool, nativeWei);
  return {
    nativeWei,
    tokenWei,
    amount0: pool.nativeFirst ? nativeWei : tokenWei,
    amount1: pool.nativeFirst ? tokenWei : nativeWei,
  };
}

function sqrt(value: bigint): bigint {
  if (value < 2n) return value;
  let x = value;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + value / x) / 2n;
  }
  return x;
}

/**
 * Shares the AMM will mint for these amounts. The contract mints the smaller
 * of the two proportional sides, so this is an upper bound when the price has
 * moved since the quote.
 */
export function estimateShares(pool: AurasLiquidityPool, amounts: LiquidityAmounts): bigint {
  if (amounts.amount0 <= 0n || amounts.amount1 <= 0n) return 0n;
  if (pool.totalShares === 0n) return sqrt(amounts.amount0 * amounts.amount1);
  if (pool.reserveNative <= 0n || pool.reserveToken <= 0n) return 0n;
  const reserve0 = pool.nativeFirst ? pool.reserveNative : pool.reserveToken;
  const reserve1 = pool.nativeFirst ? pool.reserveToken : pool.reserveNative;
  if (reserve0 <= 0n || reserve1 <= 0n) return 0n;
  const s0 = (amounts.amount0 * pool.totalShares) / reserve0;
  const s1 = (amounts.amount1 * pool.totalShares) / reserve1;
  return s0 < s1 ? s0 : s1;
}

export async function readLpShares(poolId: string, owner: string, amm: string = AURAS_AMM): Promise<bigint> {
  const raw = await viewCall<unknown>(amm, 'sharesOf', [poolId, owner]);
  try {
    return BigInt(String(raw).replace(/"/g, '') || '0');
  } catch {
    return 0n;
  }
}

export interface AddLiquidityParams {
  client: AsentumClient;
  ownerHex: string;
  pool: AurasLiquidityPool;
  nativeWei: bigint;
  onStage?: (stage: string) => void;
}

export interface AddLiquidityResult {
  hash: string;
  approvalHash?: string;
  shares: bigint | null;
}

/** Approve the ARC-20 side when needed, then add liquidity in one AMM call. */
export async function addLiquidity({
  client,
  ownerHex,
  pool,
  nativeWei,
  onStage,
}: AddLiquidityParams): Promise<AddLiquidityResult> {
  const amounts = amountsForNative(pool, nativeWei);
  if (amounts.nativeWei <= 0n) throw new Error('Enter the ASE amount to deposit.');
  if (amounts.tokenWei <= 0n) {
    throw new Error(`This ASE amount is too small to pair with ${pool.tokenSymbol}.`);
  }

  let allowance = 0n;
  try {
    const raw = await client.view<unknown>(pool.token, 'allowance', [ownerHex, pool.amm]);
    allowance = BigInt(String(raw).replace(/"/g, '') || '0');
  } catch {
    allowance = 0n;
  }

  let approvalHash: string | undefined;
  if (allowance < amounts.tokenWei) {
    onStage?.(`Approve ${pool.tokenSymbol} for the Auras AMM`);
    approvalHash = await client.call(pool.token, 'approve', [pool.amm, amounts.tokenWei.toString()]);
    onStage?.('Waiting for the approval to confirm…');
    const approvalReceipt = await client.waitReceipt(approvalHash, 120_000);
    if (!approvalReceipt.success) {
      throw new Error('The token approval reverted. No liquidity was added.');
    }
  }

  onStage?.('Confirm the liquidity deposit in your wallet');
  const hash = await client.call(
    pool.amm,
    'addLiquidity',
    [pool.poolId, amounts.amount0.toString(), amounts.amount1.toString()],
    amounts.nativeWei.toString(),
    { gasLimit: 600_000 },
  );
  onStage?.('Waiting for the pool to confirm…');
  const receipt = await client.waitReceipt(hash, 180_000);
  if (!receipt.success) {
    throw new Error('The AMM rejected the deposit. Your balance is unchanged.');
  }

  return { hash, approvalHash, shares: readAddedShares(receipt as unknown as Record<string, unknown>) };
}

/** Shares reported by the LiquidityAdded event of a confirmed deposit. */
export function readAddedShares(receipt: Record<string, unknown> | null): bigint | null {
  if (!receipt || !Array.isArray((receipt as { events?: unknown }).events)) return null;
  const events = (receipt as { events: { name?: string; data?: Record<string, unknown> }[] }).events;
  const added = events.find((event) => event?.name === 'LiquidityAdded')?.data;
  if (!added) return null;
  try {
    return BigInt(String(added.shares ?? '0'));
  } catch {
    return null;
  }
}

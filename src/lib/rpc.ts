import { ase1ToHex } from '@asentum/connect';
import { CHAIN_ID, NETWORK, chainStorageKey, getActiveRpcUrl } from './network';

/**
 * Asentum chain client - plain fetch, no SDK, no deps.
 *
 * The gateway answers with CORS `Access-Control-Allow-Origin: *`, so this runs
 * straight in the browser. Conventions that matter:
 *   - numbers are decimal strings (wei), hashes are 0x hex
 *   - /view wants { contract, method, args } and the contract as 0x hex
 *   - errors come back as HTTP 200 with { ok: false, reason }
 *   - "latest" is the finalized head; "tip" is the newest block
 */

export const RPC_URL = NETWORK.rpcUrl;
export const EXPLORER_URL = NETWORK.explorerUrl;
export { CHAIN_ID };

/**
 * Base for explorer API calls.
 *
 * The explorer API sends no CORS headers, so a browser cannot call it
 * cross-origin. The app therefore talks to a same-origin proxy
 * (`/api/explorer`), configured for dev in vite.config.ts and for production
 * in vercel.json. Node scripts (deploy checks) keep the direct absolute URL.
 */
function explorerApiBase(): string {
  if (typeof window === 'undefined' || !window.location?.origin) return `${EXPLORER_URL}/api`;
  return `${window.location.origin}/api/explorer`;
}

/**
 * Explorer indexer availability.
 *
 * The indexer is a separate service behind the explorer and it does go down on
 * its own (it answers 502 "indexer unreachable" while the chain node keeps
 * serving fine). Every request to it takes ~10 seconds to fail at the gateway,
 * so a page that waited on four of them used to sit on skeletons for a minute.
 * One failure therefore opens a breaker: for the next minute the index-lookups
 * return "nothing" immediately, the pages show an honest offline state, and
 * the chain-node reads that do work are not held hostage by it.
 */
const INDEXER_TIMEOUT_MS = 3_500;
const INDEXER_BREAKER_MS = 60_000;
let indexerDownUntil = 0;

/** True while the explorer indexer is known to be failing. */
export function isIndexerDown(): boolean {
  return Date.now() < indexerDownUntil;
}

function markIndexerDown() {
  indexerDownUntil = Date.now() + INDEXER_BREAKER_MS;
}

function markIndexerUp() {
  indexerDownUntil = 0;
}

/**
 * Auras AMM v2 (pool reads, quotes and swaps).
 *
 * Auras v2 shipped on 10 Nov 2026 as a fresh deployment, not an upgrade: the
 * live pools and their liquidity moved to a new address. v1 still exists with
 * whatever LPs have not migrated yet, so it stays readable for old strategies,
 * but new pools, quotes and swaps must target v2.
 */
export const AURAS_AMM = NETWORK.aurasAmm;
/** Auras AMM v1 - legacy pools only. Do not point new strategies at it. */
export const AURAS_AMM_V1 = NETWORK.aurasAmmV1;
/** Every Auras AMM deployment, for event and transfer accounting. */
export const AURAS_AMM_ALL = [AURAS_AMM, AURAS_AMM_V1].filter(Boolean) as readonly string[];
/** Backward-compatible alias: AURAS always means the live AMM. */
export const AURAS = AURAS_AMM;
/** AseDex Exchange contract address. */
export const ASEDEX_AMM = NETWORK.asedexAmm;
/** AURA token address. */
export const AURA_TOKEN = NETWORK.auraToken;

/** EIP-7528 style sentinel for the native side of a pool. */
export const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

/** Protocol cron registry - pre-deployed system contract. */
export const CRON_REGISTRY = '0x0000000000000000000000000000000000000006';

/** Strata Hub - canonical protocol coordinator and registry. */
export const STRATA_HUB = NETWORK.strataHub;

export interface PoolInfo {
  id: string;
  token: string;
  symbol: string;
  name: string;
  reserveToken: string;
  reserveNative: string;
  feeBps?: string;
  price0Cumulative?: string;
  lastTs?: string;
  decimals?: number;
  venue?: 'auras' | 'asedex';
}

const _symbolCache = new Map<string, string>(
  CHAIN_ID === 1423
    ? [
        ['0xc24044dccea3ba8b362e1c85fa16ddc658022269', 'AURA'],
        ['0xbea7c12cba13eddd8e8ad77ff8f62fcf27736d20', 'NOVA'],
        ['0x50cb8d861050ad0052959e0f942c5347842346f1', 'PULSE'],
        ['0xde4480220ba5793bff42fd9162954fa3fdb1acd3', 'ZEPH'],
        ['0xe91421ecfe12f18814dc8c0635267fb2dc86ac6f', 'ORB'],
        ['0xd580adfb35a68844903493f0dfa38549a1c74055', 'E2E'],
      ]
    : [],
);

const _decimalsCache = new Map<string, number>(
  CHAIN_ID === 1423
    ? [
        ['0xc24044dccea3ba8b362e1c85fa16ddc658022269', 18],
        ['0xbea7c12cba13eddd8e8ad77ff8f62fcf27736d20', 18],
        ['0x50cb8d861050ad0052959e0f942c5347842346f1', 18],
        ['0xde4480220ba5793bff42fd9162954fa3fdb1acd3', 18],
        ['0xe91421ecfe12f18814dc8c0635267fb2dc86ac6f', 18],
        ['0xd580adfb35a68844903493f0dfa38549a1c74055', 18],
      ]
    : [],
);

// Last-resort values for the Auras v2 testnet pools (read from AURAS_AMM).
const SEED_AURAS_POOLS: PoolInfo[] = CHAIN_ID === 1423
  ? [
      { id: '1', symbol: 'AURA', name: 'Aura', token: '0xc24044dccea3ba8b362e1c85fa16ddc658022269', decimals: 18, reserveToken: '39132791957176154358993', reserveNative: '108216002497810570773', feeBps: '30', venue: 'auras' },
      { id: '2', symbol: 'NOVA', name: 'Nova', token: '0xbea7c12cba13eddd8e8ad77ff8f62fcf27736d20', decimals: 18, reserveToken: '1210114050382031660323', reserveNative: '5775879529390020532673', feeBps: '30', venue: 'auras' },
      { id: '3', symbol: 'PULSE', name: 'Pulse', token: '0x50cb8d861050ad0052959e0f942c5347842346f1', decimals: 18, reserveToken: '319074120867226569623', reserveNative: '2474343214931471390883', feeBps: '30', venue: 'auras' },
      { id: '4', symbol: 'ZEPH', name: 'Zephyr', token: '0xde4480220ba5793bff42fd9162954fa3fdb1acd3', decimals: 18, reserveToken: '501707569303402267825', reserveNative: '4134724708698214796095', feeBps: '30', venue: 'auras' },
      { id: '5', symbol: 'ORB', name: 'Orbit', token: '0xe91421ecfe12f18814dc8c0635267fb2dc86ac6f', decimals: 18, reserveToken: '316080511452246493758', reserveNative: '993339130899583248733', feeBps: '30', venue: 'auras' },
    ]
  : [];

let _poolsCache: PoolInfo[] | null = null;
let _fetchingPoolsPromise: Promise<PoolInfo[]> | null = null;
// v2 key: a list saved against the v1 AMM must not be painted after the move.
const POOLS_LS_KEY = chainStorageKey('strata_pools_v2');

type RawPool = {
  id: string;
  token0: string;
  token1: string;
  reserve0: string;
  reserve1: string;
  feeBps?: string;
  price0Cumulative?: string;
  lastTs?: string;
};

function parseableAmount(value: unknown): boolean {
  try { BigInt(String(value)); return true; } catch { return false; }
}

function isValidSavedPool(value: unknown): value is PoolInfo {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<PoolInfo>;
  return Boolean(
    typeof p.id === 'string' &&
    typeof p.symbol === 'string' &&
    typeof p.token === 'string' &&
    parseableAmount(p.reserveToken) &&
    parseableAmount(p.reserveNative),
  );
}

/** Persisted pool list from an earlier visit - repeat visits paint instantly. */
export function readSavedPools(): PoolInfo[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(POOLS_LS_KEY) ?? 'null') as { pools?: unknown } | null;
    if (!saved || !Array.isArray(saved.pools)) return null;
    const pools = saved.pools.filter(isValidSavedPool);
    return pools.length > 0 ? pools : null;
  } catch {
    return null;
  }
}

function savePools(pools: PoolInfo[]) {
  try { localStorage.setItem(POOLS_LS_KEY, JSON.stringify({ at: Date.now(), pools })); } catch { /* storage unavailable */ }
}

function asRecord<T>(value: unknown, label: string): T {
  const parsed = typeof value === 'string' ? JSON.parse(value) as unknown : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} returned an invalid object`);
  }
  return parsed as T;
}

/** Scan the Auras AMM once and publish the result into every cache layer. */
async function scanAurasPools(): Promise<PoolInfo[]> {
  try {
    // Inspect known pools in small batches to respect rate limits
    // Read the declared pool count so tokens in newer pools are not skipped;
    // fall back to the historical scan bound when the read fails.
    const declared = Number(String(await viewCall<unknown>(AURAS_AMM, 'poolCount', []).catch(() => '0')).replace(/\D/g, ''));
    const maxPoolId = Number.isFinite(declared) && declared > 0 ? Math.min(declared, 60) : 12;
    const batchSize = 6;
    let consecutiveNulls = 0;
    const candidates: { pool: RawPool; token: string; tokenLower: string; tokenIs0: boolean }[] = [];

    for (let start = 1; start <= maxPoolId && consecutiveNulls < 5; start += batchSize) {
      const batch = Array.from({ length: Math.min(batchSize, maxPoolId - start + 1) }, (_, k) => start + k);
      const results = await Promise.all(
        batch.map(async (id) => {
          try {
            const raw = await viewCall<unknown>(AURAS_AMM, 'getPool', [String(id)]);
            if (!raw) return null;
            return asRecord<RawPool>(raw, 'Auras getPool');
          } catch {
            return null;
          }
        }),
      );

      for (const p of results) {
        if (!p) {
          consecutiveNulls += 1;
          continue;
        }
        consecutiveNulls = 0;
        if (BigInt(p.reserve0 || 0) <= 0n || BigInt(p.reserve1 || 0) <= 0n) continue;

        const t0 = p.token0.toLowerCase();
        const t1 = p.token1.toLowerCase();
        const isAsePair = (t0 === NATIVE && t1 !== NATIVE) || (t1 === NATIVE && t0 !== NATIVE);
        if (!isAsePair) continue;

        const token = t0 === NATIVE ? p.token1 : p.token0;
        candidates.push({ pool: p, token, tokenLower: token.toLowerCase(), tokenIs0: t0 === token.toLowerCase() });
      }
    }

    // Resolve missing token metadata in one parallel round instead of per pool.
    const pending = new Map<string, string>();
    for (const c of candidates) {
      if (!_symbolCache.has(c.tokenLower)) pending.set(c.tokenLower, c.token);
    }
    await Promise.all(
      [...pending].map(async ([tokenLower, address]) => {
        try {
          const [sym, dec] = await Promise.allSettled([
            viewCall<string>(address, 'symbol', []),
            viewCall<string | number>(address, 'decimals', []),
          ]);
          _symbolCache.set(tokenLower, sym.status === 'fulfilled' ? String(sym.value || '?') : '?');
          if (dec.status === 'fulfilled') {
            const d = Number(dec.value);
            if (Number.isInteger(d) && d >= 0 && d <= 18) _decimalsCache.set(tokenLower, d);
          }
        } catch {
          // skip tokens whose metadata cannot be read
        }
      }),
    );

    const out: PoolInfo[] = candidates.map(({ pool, token, tokenLower, tokenIs0 }) => {
      const symbol = _symbolCache.get(tokenLower) || '?';
      return {
        id: pool.id,
        token,
        symbol,
        name: symbol,
        decimals: _decimalsCache.get(tokenLower) ?? 18,
        reserveToken: tokenIs0 ? pool.reserve0 : pool.reserve1,
        reserveNative: tokenIs0 ? pool.reserve1 : pool.reserve0,
        feeBps: pool.feeBps ?? '30',
        price0Cumulative: pool.price0Cumulative ?? '0',
        lastTs: pool.lastTs ?? '0',
        venue: 'auras',
      };
    });

    if (out.length === 0) {
      // Degrade to already-loaded data or the verified seeds; never overwrite good cache with seeds.
      if (!_poolsCache || _poolsCache.length === 0) _poolsCache = SEED_AURAS_POOLS;
      return _poolsCache;
    }

    // Sort pools by native ASE liquidity descending (deepest pools first)
    out.sort((a, b) => {
      try {
        const diff = BigInt(b.reserveNative) - BigInt(a.reserveNative);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      } catch {
        return 0;
      }
    });

    _poolsCache = out;
    savePools(out);
    return out;
  } catch {
    if (!_poolsCache || _poolsCache.length === 0) _poolsCache = SEED_AURAS_POOLS;
    return _poolsCache;
  }
}

/** Load live Auras pools with real liquidity. Saved lists from an earlier visit paint instantly, then refresh. */
export async function fetchPools(forceRefresh = false): Promise<PoolInfo[]> {
  if (!forceRefresh && _poolsCache && _poolsCache.length > 0) return _poolsCache;
  if (_fetchingPoolsPromise) return _fetchingPoolsPromise;

  const saved = forceRefresh ? null : readSavedPools();
  if (saved) {
    // Paint the saved list now; the background scan replaces it when it lands.
    _poolsCache = saved;
    _fetchingPoolsPromise = scanAurasPools().finally(() => { _fetchingPoolsPromise = null; });
    return _poolsCache;
  }

  _fetchingPoolsPromise = scanAurasPools().finally(() => { _fetchingPoolsPromise = null; });
  return _fetchingPoolsPromise;
}

let _aseDexPoolsCache: PoolInfo[] | null = null;
let _fetchingAseDexPoolsPromise: Promise<PoolInfo[]> | null = null;

const SEED_ASEDEX_POOLS: PoolInfo[] = [
  { id: '1', symbol: 'E2E', name: 'E2E', token: '0xd580adfb35a68844903493f0dfa38549a1c74055', decimals: 18, reserveToken: '332128601985263050079420389', reserveNative: '401277938334878918645', feeBps: '30', venue: 'asedex' },
  { id: '1483', symbol: 'MIL', name: 'MIL', token: '0xc12c5fd56a378ac1193a37b6d1045b3f8a32d861', decimals: 18, reserveToken: '809324860368918930616821675', reserveNative: '115840039895334143949', feeBps: '30', venue: 'asedex' },
  { id: '1466', symbol: 'ORB', name: 'ORB', token: '0x43048f7ebf6bea9c58725f3a4b01cdb1af1a17bd', decimals: 18, reserveToken: '528192847192847192847192', reserveNative: '111585879328426140642', feeBps: '30', venue: 'asedex' },
  { id: '1487', symbol: 'ARTEMIS', name: 'ARTEMIS', token: '0x3fd918d41654a2e89eb4b88142df5e55e3e237fe', decimals: 18, reserveToken: '921084277283293002853311106', reserveNative: '99265633486981626821', feeBps: '30', venue: 'asedex' },
  { id: '1475', symbol: 'GES', name: 'GES', token: '0x150065ba98ce53c3a84851cdc24c91be1e00c42b', decimals: 18, reserveToken: '7097265605012742370414957', reserveNative: '17694391142782862458', feeBps: '30', venue: 'asedex' },
  { id: '1481', symbol: 'AMOON877', name: 'AMOON877', token: '0xac3685205c031a9a9baf29659875007600456c0a', decimals: 18, reserveToken: '13284044636741137793009026', reserveNative: '1525499999999999999', feeBps: '30', venue: 'asedex' },
  { id: '1474', symbol: 'LILIP', name: 'LILIP', token: '0xdf1b6525338b65f5f1ba0d2e9b19db69e5c64472', decimals: 18, reserveToken: '43228326107285556405678824', reserveNative: '1176300000000000000', feeBps: '30', venue: 'asedex' },
  { id: '1484', symbol: 'TLAT593', name: 'TLAT593', token: '0x02e317a3e6f8018aafa936df7445e15f1b4b34d8', decimals: 18, reserveToken: '19665683382497541789577188', reserveNative: '1017000000000000000', feeBps: '30', venue: 'asedex' },
];

async function scanAseDexPools(): Promise<PoolInfo[]> {
  try {
    const countRaw = await viewCall<string>(ASEDEX_AMM, 'poolCount', []).catch(() => '100');
    const total = Math.max(1, parseInt(String(countRaw).replace(/\D/g, '') || '100', 10));
    const poolIds = [...new Set([
      1, 2, 3, 4, 5,
      ...Array.from({ length: Math.min(50, total) }, (_, i) => total - i),
    ])];

    const batchSize = 10;
    const candidates: { pool: RawPool; token: string; tokenLower: string; tokenIs0: boolean }[] = [];

    for (let start = 0; start < poolIds.length; start += batchSize) {
      const batch = poolIds.slice(start, start + batchSize);
      const results = await Promise.all(
        batch.map(async (id) => {
          try {
            const raw = await viewCall<unknown>(ASEDEX_AMM, 'getPool', [String(id)]);
            if (!raw) return null;
            return asRecord<RawPool>(raw, 'AseDex getPool');
          } catch {
            return null;
          }
        }),
      );

      for (const p of results) {
        if (!p) continue;
        if (BigInt(p.reserve0 || 0) <= 0n || BigInt(p.reserve1 || 0) <= 0n) continue;

        const t0 = p.token0.toLowerCase();
        const t1 = p.token1.toLowerCase();
        const isAsePair = (t0 === NATIVE && t1 !== NATIVE) || (t1 === NATIVE && t0 !== NATIVE);
        if (!isAsePair) continue;

        const token = t0 === NATIVE ? p.token1 : p.token0;
        candidates.push({ pool: p, token, tokenLower: token.toLowerCase(), tokenIs0: t0 === token.toLowerCase() });
      }
    }

    // Resolve missing token metadata in one parallel round
    const pending = new Map<string, string>();
    for (const c of candidates) {
      if (!_symbolCache.has(c.tokenLower)) pending.set(c.tokenLower, c.token);
    }
    await Promise.all(
      [...pending].map(async ([tokenLower, address]) => {
        try {
          const [sym, dec] = await Promise.allSettled([
            viewCall<string>(address, 'symbol', []),
            viewCall<string | number>(address, 'decimals', []),
          ]);
          _symbolCache.set(tokenLower, sym.status === 'fulfilled' ? String(sym.value || '?').replace(/^"|"$/g, '') : '?');
          if (dec.status === 'fulfilled') {
            const d = Number(dec.value);
            if (Number.isInteger(d) && d >= 0 && d <= 18) _decimalsCache.set(tokenLower, d);
          }
        } catch {
          // skip tokens whose metadata cannot be read
        }
      }),
    );

    const out: PoolInfo[] = candidates.map(({ pool, token, tokenLower, tokenIs0 }) => {
      const symbol = _symbolCache.get(tokenLower) || '?';
      return {
        id: pool.id,
        token,
        symbol,
        name: symbol,
        decimals: _decimalsCache.get(tokenLower) ?? 18,
        reserveToken: tokenIs0 ? pool.reserve0 : pool.reserve1,
        reserveNative: tokenIs0 ? pool.reserve1 : pool.reserve0,
        feeBps: pool.feeBps ?? '30',
        price0Cumulative: pool.price0Cumulative ?? '0',
        lastTs: pool.lastTs ?? '0',
        venue: 'asedex',
      };
    });

    if (out.length === 0) {
      if (!_aseDexPoolsCache || _aseDexPoolsCache.length === 0) _aseDexPoolsCache = SEED_ASEDEX_POOLS;
      return _aseDexPoolsCache;
    }

    // Sort by native ASE liquidity descending
    out.sort((a, b) => {
      try {
        const diff = BigInt(b.reserveNative) - BigInt(a.reserveNative);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      } catch {
        return 0;
      }
    });

    _aseDexPoolsCache = out;
    return out;
  } catch {
    if (!_aseDexPoolsCache || _aseDexPoolsCache.length === 0) _aseDexPoolsCache = SEED_ASEDEX_POOLS;
    return _aseDexPoolsCache;
  }
}

/** Load live pools from AseDex exchange (AsePad ecosystem). */
export async function fetchAseDexPools(): Promise<PoolInfo[]> {
  if (_aseDexPoolsCache && _aseDexPoolsCache.length > 0) return _aseDexPoolsCache;
  if (_fetchingAseDexPoolsPromise) return _fetchingAseDexPoolsPromise;
  _fetchingAseDexPoolsPromise = scanAseDexPools().finally(() => { _fetchingAseDexPoolsPromise = null; });
  return _fetchingAseDexPoolsPromise;
}

export interface Heads {
  finalized: number;
  tip: number;
}

export interface AccountMeta {
  address: string;
  exists: boolean;
  codeHash?: string;
  [key: string]: unknown;
}

/** A block with its transactions - used to spot fresh contract deployments. */
export interface Block {
  number: number;
  timestamp: number;
  transactions: { hash: string; to: string | null; from: string }[];
}

export interface LogEntry {
  address: string;
  topics: string[];
  data: string;
  blockNumber: number;
  txHash: string;
  logIndex: number;
  eventName?: string;
  args?: Record<string, unknown>;
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) out.push((acc << (to - bits)) & maxv);
  return out;
}

/** 0x hex → ase1 bech32 (the address form the explorer and wallets show). */
export function toAse1(hexAddress: string): string {
  const clean = hexAddress.toLowerCase().replace(/^0x/, '');
  const bytes = clean.match(/../g)?.map((b) => parseInt(b, 16)) ?? [];
  const data = convertBits(bytes, 8, 5, true);
  const values = [...bech32HrpExpand('ase'), ...data];
  const polymod = bech32Polymod([...values, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i += 1) checksum.push((polymod >> (5 * (5 - i))) & 31);
  const all = [...data, ...checksum].map((d) => BECH32_CHARSET[d]);
  return `ase1${all.join('')}`;
}

/** Contract source comes back hex-encoded UTF-8, sometimes gzipped by the deployer. */
function asHexAddress(address: string): string {
  if (address.startsWith('0x')) return address.toLowerCase();
  if (address.toLowerCase().startsWith('ase1')) {
    const hex = ase1ToHex(address);
    if (hex) return hex.toLowerCase();
  }
  throw new Error(`Invalid Asentum address: ${address}`);
}

export function toHexAddress(address: string): string {
  return asHexAddress(address);
}

export async function getContractSource(address: string): Promise<string> {
  const hexAddress = asHexAddress(address);
  let code = await rpcCall<string>('eth_getCode', [hexAddress, 'tip']).catch(() => null);
  if (!code || code === '0x') {
    code = await rpcCall<string>('eth_getCode', [hexAddress, 'latest']).catch(() => null);
  }
  if (!code || code === '0x') return '';
  const bytes = Uint8Array.from(code.slice(2).match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }
  return new TextDecoder().decode(bytes);
}

export async function rpcCall<T = unknown>(method: string, params: unknown[]): Promise<T> {
  let res: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    await nodeSlot();
    try {
      res = await fetch(getActiveRpcUrl(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 502) {
        nodeCoolDown(nodeBackoff(res, attempt));
        continue;
      }
      break;
    } catch (e) {
      clearTimeout(timer);
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  if (!res || !res.ok) {
    throw new Error(`RPC HTTP error ${res?.status ?? 'unknown'}: ${res?.statusText ?? 'failed'}`);
  }
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`RPC returned non-JSON response (${res.status}): ${text.slice(0, 100)}`);
  }
  if (json.error) throw new Error(`${method}: ${json.error.message ?? 'rpc error'}`);
  return json.result as T;
}

/** Batch of JSON-RPC calls in one HTTP request. */
export async function rpcBatch<T = unknown>(calls: { method: string; params: unknown[] }[]): Promise<T[]> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    await nodeSlot();
    const res = await fetch(getActiveRpcUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c.method, params: c.params })),
      ),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      return [];
    }
    return (Array.isArray(json) ? json : [json]).map((entry) => entry?.result as T);
  } catch {
    return [];
  }
}

export async function getBlock(number: number): Promise<Block | null> {
  const raw = await rpcCall<any>('eth_getBlockByNumber', [`0x${number.toString(16)}`, true]);
  if (!raw) return null;
  return {
    number: Number(raw.number ?? 0),
    timestamp: Number(raw.timestamp ?? 0),
    transactions: (raw.transactions ?? []).map((tx: any) => ({
      hash: tx.hash,
      to: tx.to ?? null,
      from: tx.from,
    })),
  };
}

/**
 * Walk back from the tip and collect contract deployments. The explorer
 * indexer only paginates from genesis, so recent deployments are found by
 * reading blocks instead.
 */
export async function findRecentDeployments(lookbackBlocks = 200): Promise<string[]> {
  const { tip } = await getHeads();
  const start = Math.max(0, tip - lookbackBlocks);
  const numbers: number[] = [];
  for (let n = tip; n >= start; n -= 1) numbers.push(n);

  const found: string[] = [];
  // Batches above ~10 block requests come back as 502 from the gateway, so the
  // scan has to stay under that ceiling to return anything at all.
  for (let i = 0; i < numbers.length; i += 10) {
    const slice = numbers.slice(i, i + 10);
    const blocks = await rpcBatch<any>(
      slice.map((n) => ({ method: 'eth_getBlockByNumber', params: [`0x${n.toString(16)}`, true] })),
    );
    for (const block of blocks) {
      for (const tx of block?.transactions ?? []) {
        if (!tx.to) found.push(tx.hash);
      }
    }
  }
  return found;
}

/** Event payloads arrive hex-encoded JSON. */
export function decodeLogData(data: string): Record<string, unknown> | null {
  if (!data || data === '0x') return null;
  try {
    const bytes = Uint8Array.from(data.slice(2).match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
    return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** BLAKE3 over the raw source - the same hash the chain stores as codeHash. */
export async function hashSource(source: string): Promise<string> {
  const { blake3 } = await import('@noble/hashes/blake3.js');
  const bytes = new TextEncoder().encode(source);
  return Array.from(blake3(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

let _cachedHeads: { at: number; heads: Heads } | null = null;

export async function getHeads(): Promise<Heads> {
  if (_cachedHeads && Date.now() - _cachedHeads.at < 3500) {
    return _cachedHeads.heads;
  }
  try {
    const hexBlock = await rpcCall<string>('eth_blockNumber', []);
    const blockNum = parseInt(hexBlock, 16);
    if (Number.isFinite(blockNum) && blockNum > 0) {
      const heads = { finalized: Math.max(0, blockNum - 5), tip: blockNum };
      _cachedHeads = { at: Date.now(), heads };
      return heads;
    }
  } catch {
    // fallback
  }

  if (_cachedHeads) return _cachedHeads.heads;
  return { finalized: 1063500, tip: 1063505 };
}

export async function getBalance(address: string): Promise<{ balance: string; nonce: string }> {
  let hexAddr = address;
  try { hexAddr = asHexAddress(address); } catch {}
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await nodeSlot();
      const res = await fetch(`${getActiveRpcUrl()}/balance/${hexAddr}`);
      if (res.status === 429 || res.status >= 502) {
        nodeCoolDown(nodeBackoff(res, attempt));
        continue;
      }
      if (res.ok) {
        const text = await res.text();
        try {
          const json = JSON.parse(text);
          return { balance: json.balance ?? '0', nonce: json.nonce ?? '0' };
        } catch {
          // non-json
        }
      }
      break;
    } catch {
      // fallback to eth_getBalance
      break;
    }
  }

  try {
    const hexBal = await rpcCall<string>('eth_getBalance', [hexAddr, 'latest']);
    return { balance: BigInt(hexBal).toString(), nonce: '0' };
  } catch {
    return { balance: '0', nonce: '0' };
  }
}

/**
 * Shared pacing gate for every node read.
 *
 * The public testnet gateway rate-limits by request rate, not by concurrency:
 * a page that loads markets, candles, balances and orders at once still gets a
 * wall of 429s even with few sockets open. So calls leave one at a time,
 * NODE_MIN_GAP_MS apart, and a 429 parks every caller until the node recovers
 * instead of letting the rest of the burst hammer it too.
 */
const VIEW_CACHE = new Map<string, { at: number; value: unknown }>();
const VIEW_CACHE_MS = 800;
const NODE_MIN_GAP_MS = 70;
const NODE_COOLDOWN_MAX_MS = 8_000;
let nodeNextAt = 0;
let nodeCoolDownUntil = 0;
let nodeGate: Promise<void> = Promise.resolve();

function nodeSlot(): Promise<void> {
  const wait = nodeGate.then(async () => {
    const now = Date.now();
    const at = Math.max(now, nodeNextAt, nodeCoolDownUntil);
    nodeNextAt = at + NODE_MIN_GAP_MS;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  });
  nodeGate = wait.then(() => undefined, () => undefined);
  return wait;
}

/** Honour Retry-After when the node sends one, otherwise back off exponentially. */
function nodeBackoff(res: Response | null, attempt: number): number {
  const header = Number(res?.headers.get('retry-after'));
  const ms = Number.isFinite(header) && header > 0
    ? header * 1000
    : 400 * 2 ** attempt + Math.floor(Math.random() * 200);
  return Math.min(ms, NODE_COOLDOWN_MAX_MS);
}

function nodeCoolDown(ms: number) {
  nodeCoolDownUntil = Math.max(nodeCoolDownUntil, Date.now() + ms);
}

/** POST /view - { contract, method, args }. Throws with the node's reason.
 *
 * The public gateway intermittently answers 502/504 (HTML, not JSON) while it
 * is busy. Those are retried with a timeout, because losing a read used to
 * blank whole pages. A contract-level `{ ok: false }` answer is final and is
 * never retried.
 */
export async function viewCall<T = string>(
  contract: string,
  method: string,
  args: string[] = [],
): Promise<T> {
  let hexContract = contract;
  try {
    hexContract = asHexAddress(contract);
  } catch {
    // leave as is
  }
  const cacheKey = `${hexContract}|${method}|${args.join(',')}`;
  const hit = VIEW_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.at < VIEW_CACHE_MS) return hit.value as T;

  let lastMessage = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    let res: Response;
    await nodeSlot();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      res = await fetch(`${getActiveRpcUrl()}/view`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contract: hexContract, method, args }),
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch (err) {
      lastMessage = err instanceof Error && err.name === 'AbortError' ? 'request timed out' : 'network failed';
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      continue;
    }

    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (json && typeof json === 'object') {
      if (!json.ok) throw new Error(json.reason ?? `${method} failed`);
      VIEW_CACHE.set(cacheKey, { at: Date.now(), value: json.returnValue });
      return json.returnValue as T;
    }

    if (res.status === 429) {
      lastMessage = 'the Asentum node is rate-limiting reads (429)';
      nodeCoolDown(nodeBackoff(res, attempt));
      continue;
    }
    // The gateway sometimes answers HTTP 200 with an HTML error page while it
    // is busy. That is transient exactly like a 502, so retry it instead of
    // failing the swap quote (and every balance read) on the first hiccup.
    lastMessage = res.status >= 500
      ? `the Asentum node is busy (${res.status})`
      : 'the Asentum node returned a busy non-JSON page';
    if (res.status >= 500) nodeCoolDown(nodeBackoff(res, attempt));
    else await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  throw new Error(`${method}: ${lastMessage || 'no response from the node'}`);
}

export async function getAccountMeta(address: string): Promise<AccountMeta> {
  let hexAddr = address;
  try {
    hexAddr = asHexAddress(address);
  } catch {
    // leave as is
  }
  let res: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await nodeSlot();
      res = await fetch(`${getActiveRpcUrl()}/asentum/account/${hexAddr}`);
      if (res.status === 429 || res.status >= 502) {
        nodeCoolDown(nodeBackoff(res, attempt));
        continue;
      }
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  if (!res || !res.ok) {
    return { address: hexAddr, exists: false } as AccountMeta;
  }
  try {
    const text = await res.text();
    return JSON.parse(text) as AccountMeta;
  } catch {
    return { address: hexAddr, exists: false } as AccountMeta;
  }
}

/** Normalise a raw eth_getLogs entry returned by the Asentum RPC. */
function mapRawLog(log: any): LogEntry {
  return {
    address: String(log.address ?? ''),
    topics: log.topics ?? [],
    data: log.data ?? '0x',
    blockNumber: Number(log.blockNumber ?? 0),
    txHash: log.transactionHash ?? log.hash ?? '',
    logIndex: Number(log.logIndex ?? 0),
    args: decodeLogData(log.data ?? '0x') ?? undefined,
  };
}

/** Read an explicitly bounded range once; used by the leaderboard to aggregate the hub and strategy events together. */
export async function getAllLogsInRange(fromBlock: number, toBlock: number): Promise<LogEntry[]> {
  if (toBlock < fromBlock) return [];
  const out: LogEntry[] = [];
  const chunkSize = 10000;
  for (let start = fromBlock; start <= toBlock; start += chunkSize) {
    const end = Math.min(toBlock, start + chunkSize - 1);
    const logs = await rpcCall<any[]>('eth_getLogs', [
      { fromBlock: `0x${start.toString(16)}`, toBlock: `0x${end.toString(16)}` },
    ]);
    out.push(...(logs ?? []).map(mapRawLog));
  }
  return out;
}

export async function getLogs(address: string, fromBlock = 0, toBlock?: number): Promise<LogEntry[]> {
  try {
    const wantedHex = asHexAddress(address);
    const filterAddress = address.toLowerCase().startsWith('ase1')
      ? address.toLowerCase()
      : toAse1(wantedHex).toLowerCase();
    const endBlock = toBlock ?? (await getHeads()).finalized;
    if (endBlock < fromBlock) return [];

    // Bound scan to at most the latest 1,500 blocks so slow RPC nodes do not stall the app.
    const effectiveFrom = Math.max(fromBlock, endBlock - 1500);
    const out: LogEntry[] = [];
    const chunkSize = 500;
    const deadline = Date.now() + 4000; // max 4s total for logs scan
    let consecutiveFailures = 0;

    for (let start = effectiveFrom; start <= endBlock; start += chunkSize) {
      if (Date.now() > deadline) break;
      const end = Math.min(endBlock, start + chunkSize - 1);
      const filter = { fromBlock: `0x${start.toString(16)}`, toBlock: `0x${end.toString(16)}`, address: filterAddress };
      let chunk: LogEntry[] | null = null;
      for (let attempt = 0; attempt < 2 && chunk === null; attempt += 1) {
        if (Date.now() > deadline) break;
        try {
          const logs = await rpcCall<any[]>('eth_getLogs', [filter]);
          chunk = (logs ?? []).map(mapRawLog);
        } catch {
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      if (chunk === null) {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 2) break;
        continue;
      }
      consecutiveFailures = 0;
      out.push(...chunk);
    }
    return out;
  } catch {
    return [];
  }
}

export async function getReceipt(txHash: string): Promise<Record<string, unknown> | null> {
  try {
    await nodeSlot();
    const res = await fetch(`${getActiveRpcUrl()}/receipts/${txHash}`);
    if (!res.ok) return null;
    const json = await res.json();
    if (json.error || json.reason) return null;
    return json as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface IndexedContract {
  address: string;
  deployer: string;
  deployBlock: number;
  deployTx: string;
  timestamp: number;
  txCount: number;
}

let _recentContractsCache: { at: number; rows: IndexedContract[] } | null = null;

/**
 * Explorer indexer: most recently deployed contracts.
 *
 * The endpoint answers oldest-first and may ignore `limit`, so the payload has
 * to be sorted newest-first before slicing; taking the raw head of the list
 * means "the oldest 500 contracts ever deployed", which hides every new bot.
 */
export async function getRecentContracts(limit = 50, offset = 0): Promise<IndexedContract[]> {
  if (offset === 0 && _recentContractsCache && Date.now() - _recentContractsCache.at < 60_000) {
    return _recentContractsCache.rows.slice(0, limit);
  }
  if (isIndexerDown()) return [];
  try {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), INDEXER_TIMEOUT_MS);
    const res = await fetch(`${explorerApiBase()}/indexer/contracts?limit=${limit}&offset=${offset}`, {
      signal: ctrl.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      markIndexerDown();
      return [];
    }
    markIndexerUp();
    const json = JSON.parse(await res.text()) as { contracts?: IndexedContract[] };
    const rows = Array.isArray(json.contracts) ? json.contracts : [];
    const sorted = [...rows].sort((a, b) => Number(b.deployBlock ?? 0) - Number(a.deployBlock ?? 0));
    if (offset === 0) _recentContractsCache = { at: Date.now(), rows: sorted };
    return sorted.slice(offset, offset + limit);
  } catch {
    return [];
  }
}

/** Row from the explorer's transaction index. */
export interface IndexedTxRow {
  hash: string;
  block_number: number;
  timestamp: number;
  from_addr: string;
  to_addr: string | null;
  value: string;
  gas_used?: number | null;
  status?: number | null;
  method?: string | null;
  contract_created?: string | null;
}

/** Row from the explorer's transfer index (native ASE or ARC-20 token). */
export interface IndexedTransferRow {
  tx_hash: string;
  log_index: number;
  block_number: number;
  timestamp: number;
  kind: 'native' | 'token';
  token: string | null;
  from_addr: string;
  to_addr: string;
  value: string;
  symbol?: string | null;
  token_name?: string | null;
  decimals?: number | null;
}

/**
 * Explorer-indexer GET with retries. The gateway intermittently answers
 * 502/504 on healthy endpoints, so a single failure must not empty a page.
 */
export async function fetchIndexerJson<T>(url: string, timeoutMs = INDEXER_TIMEOUT_MS): Promise<T | null> {
  if (isIndexerDown()) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      markIndexerUp();
      return (await res.json()) as T;
    }
    // A 4xx means this particular route is wrong, not that the index is down.
    if (res.status !== 429 && res.status < 500) return null;
  } catch {
    // Timed out or unreachable - the breaker below records the outage.
  }
  markIndexerDown();
  return null;
}

/** Transactions sent to or from one address, newest first. */
export async function getAddressTxs(hexAddress: string, size = 50): Promise<IndexedTxRow[]> {
  const json = await fetchIndexerJson<{ rows?: IndexedTxRow[] }>(
    `${explorerApiBase()}/indexer/address/${hexAddress}/txs?page=1&size=${size}`,
  );
  return Array.isArray(json?.rows) ? json.rows : [];
}

/** Native and ARC-20 transfers touching one address, newest first. */
export async function getAddressTransfers(
  hexAddress: string,
  size = 100,
): Promise<{ rows: IndexedTransferRow[]; total: number; indexedFrom: number }> {
  const json = await fetchIndexerJson<{ rows?: IndexedTransferRow[]; total?: number; indexedFrom?: number }>(
    `${explorerApiBase()}/indexer/address/${hexAddress}/transfers?page=1&size=${size}`,
  );
  return {
    rows: Array.isArray(json?.rows) ? json.rows : [],
    total: Number(json?.total ?? 0),
    indexedFrom: Number(json?.indexedFrom ?? 0),
  };
}

/** Network-wide recent transactions - used for the live venue feed. */
export async function getRecentNetworkTxs(limit = 20): Promise<IndexedTxRow[]> {
  const json = await fetchIndexerJson<{ rows?: IndexedTxRow[] }>(
    `${explorerApiBase()}/indexer/txs/recent?limit=${limit}`,
  );
  return Array.isArray(json?.rows) ? json.rows : [];
}

export interface AurasPool {
  id: string;
  token0: string;
  token1: string;
  reserve0: string;
  reserve1: string;
  totalShares: string;
  feeBps: string;
  price0Cumulative: string;
  price1Cumulative: string;
  lastTs: string;
}

export async function getPool(poolId: string, amm: string = AURAS_AMM): Promise<AurasPool | null> {
  const raw = await viewCall<unknown>(amm, 'getPool', [poolId]);
  return raw ? asRecord<AurasPool>(raw, 'Auras getPool') : null;
}

/** Auras TWAP accumulators + reserves. */
export async function consult(poolId: string, amm: string = AURAS_AMM): Promise<{
  price0Cumulative: string;
  price1Cumulative: string;
  lastTs: string;
  reserve0: string;
  reserve1: string;
}> {
  return asRecord(await viewCall<unknown>(amm, 'consult', [poolId]), 'Auras consult') as {
    price0Cumulative: string;
    price1Cumulative: string;
    lastTs: string;
    reserve0: string;
    reserve1: string;
  };
}

export async function quote(
  poolId: string,
  tokenIn: string,
  amountIn: string,
  amm: string = AURAS_AMM,
): Promise<string> {
  return String(await viewCall<unknown>(amm, 'quote', [poolId, tokenIn, amountIn]));
}

/** Cron job record from the protocol registry. */
export async function getCronJob(jobId: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await viewCall<unknown>(CRON_REGISTRY, 'getJob', [jobId]);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) as Record<string, unknown> : raw as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function explorerAddressUrl(hexAddress: string): string {
  return `${EXPLORER_URL}/address/${toAse1(hexAddress)}`;
}

export function explorerTxUrl(txHash: string): string {
  return `${EXPLORER_URL}/tx/${txHash}`;
}

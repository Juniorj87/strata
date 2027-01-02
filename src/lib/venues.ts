import {
  ASEDEX_AMM,
  ASEPAD_FETCH_URL,
  AURAS_AMM,
  AURAS_INDEXER_FETCH_URL,
  NATIVE_TOKEN,
  toHexAddress,
  viewContract,
} from './asentum';

/** Indexers sometimes stall; never let the chart hang on a silent socket. */
function fetchWithTimeout(url: string, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

export type VenueId = 'auras' | 'asedex';

export interface VenueMetadata {
  id: VenueId;
  name: string;
  contractAddress: string;
  tagline: string;
  description: string;
  supportedFeatures: string[];
  website: string;
}

export const VENUES: Record<VenueId, VenueMetadata> = {
  auras: {
    id: 'auras',
    name: 'Auras AMM',
    contractAddress: AURAS_AMM,
    tagline: 'Primary native AMM on Asentum',
    description:
      'Asentum’s flagship decentralized exchange pairing native ASE directly with ARC-20 tokens, providing spot liquidity and cumulative TWAP price feeds.',
    supportedFeatures: ['Spot swaps', 'TWAP cumulative prices', 'Direct ASE pairs', 'Automated strategies'],
    website: 'https://auras.finance',
  },
  asedex: {
    id: 'asedex',
    name: 'AseDex',
    contractAddress: ASEDEX_AMM,
    tagline: 'AsePad integrated spot AMM',
    description:
      'Community spot exchange connected directly with the AsePad token launchpad, providing deep pools for newly launched Asentum ecosystem tokens.',
    supportedFeatures: ['Spot swaps', 'AsePad token pools', 'Direct ASE pairs', 'Automated strategies'],
    website: 'https://asepad.fun',
  },
};

export interface MarketPool {
  id: string;
  venue: VenueId;
  ammAddress: string;
  tokenAddress: string;
  symbol: string;
  name: string;
  decimals: number;
  reserveTokenWei: string;
  reserveNativeWei: string;
  feeBps: string;
  priceAsePerToken: number;
  price0Cumulative: string;
  price1Cumulative: string;
  lastTs: string;
  volumeAseWei?: string;
  volume24hAse?: number;
  tvlUsd?: number;
  updatedAt?: number;
  swapCount?: string;
}

export interface CandleBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // ASE volume
  trades: number;
}

export interface PoolTrade {
  trader: string;
  side: 'buy' | 'sell';
  amountInWei: string;
  amountOutWei: string;
  aseWei: string;
  aseAmount: number;
  tx: string;
  block: number;
  ts: number; // unix ms
}

export interface VenuePlatformStats {
  venue: VenueId;
  poolCount: number;
  realAseTvlWei?: string;
  aseSwapVolumeWei?: string;
  swapCount?: string;
}

const KNOWN_TESTNET_TOKENS = new Map<string, { symbol: string; name: string; decimals: number }>([
  ['0xc24044dccea3ba8b362e1c85fa16ddc658022269', { symbol: 'AURA', name: 'Aura', decimals: 18 }],
  ['0xbea7c12cba13eddd8e8ad77ff8f62fcf27736d20', { symbol: 'NOVA', name: 'Nova', decimals: 18 }],
  ['0x50cb8d861050ad0052959e0f942c5347842346f1', { symbol: 'PULSE', name: 'Pulse', decimals: 18 }],
  ['0xde4480220ba5793bff42fd9162954fa3fdb1acd3', { symbol: 'ZEPH', name: 'Zephyr', decimals: 18 }],
  ['0xe91421ecfe12f18814dc8c0635267fb2dc86ac6f', { symbol: 'ORB', name: 'Orbit', decimals: 18 }],
  ['0xd580adfb35a68844903493f0dfa38549a1c74055', { symbol: 'E2E', name: 'E2E Token', decimals: 18 }],
  ['0xc12c5fd56a378ac1193a37b6d1045b3f8a32d861', { symbol: 'MIL', name: 'MIL', decimals: 18 }],
  ['0x43048f7ebf6bea9c58725f3a4b01cdb1af1a17bd', { symbol: 'ORB', name: 'ORB (AsePad)', decimals: 18 }],
  ['0x3fd918d41654a2e89eb4b88142df5e55e3e237fe', { symbol: 'ARTEMIS', name: 'Artemis', decimals: 18 }],
]);

interface RawPoolResponse {
  id: string;
  token0: string;
  token1: string;
  reserve0: string;
  reserve1: string;
  feeBps?: string;
  price0Cumulative?: string;
  price1Cumulative?: string;
  lastTs?: string;
  volumeAseWei?: string;
  swapCount?: string;
}

interface AsePadPoolRecord {
  dex: string;
  pool_id: string | number;
  token0: string;
  token1: string;
  reserve0: string | number;
  reserve1: string | number;
  fee_bps?: number;
  tvl_usd?: number | null;
  f_tvl?: number | null;
  vol24_ase?: number | string | null;
  f_vol24?: number | null;
  t0_symbol?: string | null;
  t0_name?: string | null;
  t0_decimals?: number | null;
  t1_symbol?: string | null;
  t1_name?: string | null;
  t1_decimals?: number | null;
  updated_at?: number | null;
}

function safeParseWeiString(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) return '0';
    return BigInt(Math.round(n)).toString();
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return '0';
    return BigInt(Math.round(raw)).toString();
  }
  return '0';
}

function computeSpotPrice(reserveTokenWei: string, reserveNativeWei: string, decimals = 18): number {
  try {
    const t = Number(BigInt(reserveTokenWei)) / Math.pow(10, decimals);
    const n = Number(BigInt(reserveNativeWei)) / 1e18;
    if (!Number.isFinite(t) || t <= 0 || !Number.isFinite(n)) return 0;
    return n / t;
  } catch {
    return 0;
  }
}

const TOKEN_META_STORAGE_KEY = 'strata.tokenMeta.v1';
const POOLS_STORAGE_KEY = 'strata.livePools.v2';
const MAX_ACTIVE_POOLS = 50;
const POOLS_FRESH_TTL_MS = 25_000;
const POOLS_STALE_MAX_MS = 10 * 60_000;
const DIRECTORY_TTL_MS = 120_000;

let cachedDirectory: { at: number; map: Map<string, { symbol: string; name: string; decimals: number }> } | null = null;
let directoryInFlight: Promise<Map<string, { symbol: string; name: string; decimals: number }>> | null = null;

function loadStoredTokenMeta(map: Map<string, { symbol: string; name: string; decimals: number }>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(TOKEN_META_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { symbol: string; name: string; decimals: number }>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.symbol === 'string' && !map.has(k)) {
        map.set(k, v);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function saveStoredTokenMeta(key: string, meta: { symbol: string; name: string; decimals: number }): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(TOKEN_META_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    parsed[key] = meta;
    window.localStorage.setItem(TOKEN_META_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage errors
  }
}

async function fetchAsePadTokenDirectory(): Promise<
  Map<string, { symbol: string; name: string; decimals: number }>
> {
  if (cachedDirectory && Date.now() - cachedDirectory.at < DIRECTORY_TTL_MS) {
    return cachedDirectory.map;
  }
  if (directoryInFlight) return directoryInFlight;

  directoryInFlight = (async () => {
    const map = new Map(KNOWN_TESTNET_TOKENS);
    loadStoredTokenMeta(map);
    try {
      const res = await fetchWithTimeout(`${ASEPAD_FETCH_URL}/api/tokens`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.tokens)) {
          for (const t of data.tokens) {
            if (t.address && t.symbol) {
              map.set(String(t.address).toLowerCase(), {
                symbol: String(t.symbol),
                name: String(t.name || t.symbol),
                decimals: typeof t.decimals === 'number' ? t.decimals : 18,
              });
            }
          }
        }
      }
    } catch {
      // fallback silently to on-chain symbol resolution
    }
    cachedDirectory = { at: Date.now(), map };
    return map;
  })().finally(() => {
    directoryInFlight = null;
  });

  return directoryInFlight;
}

async function resolveTokenMeta(
  tokenAddress: string,
  directory: Map<string, { symbol: string; name: string; decimals: number }>,
): Promise<{ symbol: string; name: string; decimals: number }> {
  const key = tokenAddress.toLowerCase();
  const cached = directory.get(key);
  if (cached) return cached;

  try {
    const [symbolRes, nameRes, decRes] = await Promise.allSettled([
      viewContract<string>(tokenAddress, 'symbol', []),
      viewContract<string>(tokenAddress, 'name', []),
      viewContract<string | number>(tokenAddress, 'decimals', []),
    ]);
    const symbol =
      symbolRes.status === 'fulfilled' && symbolRes.value
        ? String(symbolRes.value)
        : `TKN-${tokenAddress.slice(2, 6).toUpperCase()}`;
    const name =
      nameRes.status === 'fulfilled' && nameRes.value ? String(nameRes.value) : symbol;
    const dec =
      decRes.status === 'fulfilled' && Number.isInteger(Number(decRes.value))
        ? Number(decRes.value)
        : 18;
    const meta = { symbol, name, decimals: dec };
    directory.set(key, meta);
    saveStoredTokenMeta(key, meta);
    return meta;
  } catch {
    return {
      symbol: `TKN-${tokenAddress.slice(2, 6).toUpperCase()}`,
      name: 'ARC-20 Token',
      decimals: 18,
    };
  }
}

export async function fetchVenuePoolCount(venue: VenueId): Promise<number> {
  const amm = VENUES[venue].contractAddress;
  const count = await viewContract<string | number>(amm, 'poolCount', []);
  return Number(count || 0);
}

let cachedVenueStats: { at: number; value: VenuePlatformStats[] } | null = null;
let venueStatsInFlight: Promise<VenuePlatformStats[]> | null = null;

export async function fetchVenueStats(forceRefresh = false): Promise<VenuePlatformStats[]> {
  if (!forceRefresh && cachedVenueStats && Date.now() - cachedVenueStats.at < POOLS_FRESH_TTL_MS) {
    return cachedVenueStats.value;
  }
  if (!forceRefresh && venueStatsInFlight) return venueStatsInFlight;

  venueStatsInFlight = (async () => {
    const results: VenuePlatformStats[] = [];

    const [aurasCount, asedexStats] = await Promise.allSettled([
      fetchVenuePoolCount('auras'),
      viewContract<{
        poolCount: string;
        realAseTvlWei: string;
        aseSwapVolumeWei: string;
        swapCount: string;
      }>(ASEDEX_AMM, 'platformStats', []),
    ]);

    if (aurasCount.status === 'fulfilled') {
      results.push({
        venue: 'auras',
        poolCount: aurasCount.value,
      });
    }

    if (asedexStats.status === 'fulfilled' && asedexStats.value) {
      results.push({
        venue: 'asedex',
        poolCount: Number(asedexStats.value.poolCount || 0),
        realAseTvlWei: asedexStats.value.realAseTvlWei,
        aseSwapVolumeWei: asedexStats.value.aseSwapVolumeWei,
        swapCount: asedexStats.value.swapCount,
      });
    }

    if (results.length > 0) {
      cachedVenueStats = { at: Date.now(), value: results };
    }
    return results;
  })().finally(() => {
    venueStatsInFlight = null;
  });

  return venueStatsInFlight;
}

let cachedLivePools: { at: number; value: MarketPool[] } | null = null;
let livePoolsInFlight: Promise<MarketPool[]> | null = null;

function readStoredPools(): MarketPool[] | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(POOLS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; value?: MarketPool[] };
    if (!parsed || typeof parsed.at !== 'number' || !Array.isArray(parsed.value)) return null;
    if (Date.now() - parsed.at > POOLS_STALE_MAX_MS || parsed.value.length === 0) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

function writeStoredPools(pools: MarketPool[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || pools.length === 0) return;
    window.localStorage.setItem(POOLS_STORAGE_KEY, JSON.stringify({ at: Date.now(), value: pools }));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchLivePools(forceRefresh = false): Promise<MarketPool[]> {
  if (!forceRefresh && cachedLivePools && Date.now() - cachedLivePools.at < POOLS_FRESH_TTL_MS) {
    return cachedLivePools.value;
  }

  if (!forceRefresh) {
    const stored = readStoredPools();
    if (stored) {
      cachedLivePools = { at: Date.now() - POOLS_FRESH_TTL_MS + 3_000, value: stored };
      if (!livePoolsInFlight) {
        void refreshLivePoolsInternal();
      }
      return stored;
    }
  }

  return refreshLivePoolsInternal();
}

function refreshLivePoolsInternal(): Promise<MarketPool[]> {
  if (livePoolsInFlight) return livePoolsInFlight;

  livePoolsInFlight = (async (): Promise<MarketPool[]> => {
    const aurasSeedIds = Array.from({ length: 15 }, (_, i) => String(i + 1));
    const asedexSeedIds = ['1', '1466', '1483', '1487'];

    const loadPoolOnChain = async (
      venue: VenueId,
      id: string,
      directory: Map<string, { symbol: string; name: string; decimals: number }>,
    ): Promise<MarketPool | null> => {
      const amm = VENUES[venue].contractAddress;
      try {
        const p = await viewContract<RawPoolResponse>(amm, 'getPool', [id]);
        if (!p || !p.token0 || !p.token1) return null;
        const r0 = BigInt(safeParseWeiString(p.reserve0));
        const r1 = BigInt(safeParseWeiString(p.reserve1));
        if (r0 <= 0n || r1 <= 0n) return null;

        const t0 = p.token0.toLowerCase();
        const t1 = p.token1.toLowerCase();
        const nativeLower = NATIVE_TOKEN.toLowerCase();
        if (t0 !== nativeLower && t1 !== nativeLower) return null;

        const tokenIs0 = t1 === nativeLower;
        const tokenAddress = tokenIs0 ? p.token0 : p.token1;
        const reserveTokenWei = tokenIs0 ? r0.toString() : r1.toString();
        const reserveNativeWei = tokenIs0 ? r1.toString() : r0.toString();

        const meta = await resolveTokenMeta(tokenAddress, directory);
        const priceAsePerToken = computeSpotPrice(reserveTokenWei, reserveNativeWei, meta.decimals);
        const volAseNum = p.volumeAseWei ? Number(p.volumeAseWei) / 1e18 : 0;

        return {
          id: String(p.id || id),
          venue,
          ammAddress: amm,
          tokenAddress: toHexAddress(tokenAddress),
          symbol: meta.symbol,
          name: meta.name,
          decimals: meta.decimals,
          reserveTokenWei,
          reserveNativeWei,
          feeBps: String(p.feeBps || '30'),
          priceAsePerToken,
          price0Cumulative: String(p.price0Cumulative || '0'),
          price1Cumulative: String(p.price1Cumulative || '0'),
          lastTs: String(p.lastTs || '0'),
          volumeAseWei: p.volumeAseWei,
          volume24hAse: Number.isFinite(volAseNum) && volAseNum > 0 ? volAseNum : 0,
          swapCount: p.swapCount,
        };
      } catch {
        return null;
      }
    };

    const fetchRawTopTradedPools = async (): Promise<AsePadPoolRecord[]> => {
      try {
        const res = await fetchWithTimeout(`${ASEPAD_FETCH_URL}/api/pools?sort=vol24&limit=80`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.pools) ? data.pools : [];
      } catch {
        return [];
      }
    };

    const parseTopTradedIndexedPools = (
      rawList: AsePadPoolRecord[],
      directory: Map<string, { symbol: string; name: string; decimals: number }>,
    ): MarketPool[] => {
      try {
        const nativeLower = NATIVE_TOKEN.toLowerCase();

        const parsed: MarketPool[] = [];
        for (const row of rawList) {
          const dexLower = String(row.dex || '').toLowerCase();
          const venue: VenueId | null =
            dexLower === ASEDEX_AMM.toLowerCase()
              ? 'asedex'
              : dexLower === AURAS_AMM.toLowerCase()
                ? 'auras'
                : null;
          if (!venue) continue;

          const t0 = String(row.token0 || '').toLowerCase();
          const t1 = String(row.token1 || '').toLowerCase();
          if (t0 !== nativeLower && t1 !== nativeLower) continue;

          const tokenIs0 = t1 === nativeLower;
          const tokenAddress = tokenIs0 ? row.token0 : row.token1;
          const reserveTokenWei = safeParseWeiString(tokenIs0 ? row.reserve0 : row.reserve1);
          const reserveNativeWei = safeParseWeiString(tokenIs0 ? row.reserve1 : row.reserve0);

          try {
            if (BigInt(reserveTokenWei) <= 0n || BigInt(reserveNativeWei) <= 0n) continue;
          } catch {
            continue;
          }

          const dirMeta = directory.get(tokenAddress.toLowerCase());
          const symbolRaw = tokenIs0 ? row.t0_symbol : row.t1_symbol;
          const nameRaw = tokenIs0 ? row.t0_name : row.t1_name;
          const decRaw = tokenIs0 ? row.t0_decimals : row.t1_decimals;

          const symbol =
            (symbolRaw && String(symbolRaw).trim()) ||
            dirMeta?.symbol ||
            `TKN-${tokenAddress.slice(2, 6).toUpperCase()}`;
          const name = (nameRaw && String(nameRaw).trim()) || dirMeta?.name || symbol;
          const decimals =
            typeof decRaw === 'number' && Number.isInteger(decRaw)
              ? decRaw
              : dirMeta?.decimals || 18;

          if (!dirMeta && symbolRaw) {
            directory.set(tokenAddress.toLowerCase(), { symbol, name, decimals });
          }

          const vol24Num = Number(row.vol24_ase || 0) / 1e18;
          const tvlUsd = typeof row.f_tvl === 'number' ? row.f_tvl : typeof row.tvl_usd === 'number' ? row.tvl_usd : undefined;
          const priceAsePerToken = computeSpotPrice(reserveTokenWei, reserveNativeWei, decimals);

          parsed.push({
            id: String(row.pool_id),
            venue,
            ammAddress: VENUES[venue].contractAddress,
            tokenAddress: toHexAddress(tokenAddress),
            symbol,
            name,
            decimals,
            reserveTokenWei,
            reserveNativeWei,
            feeBps: String(row.fee_bps ?? 30),
            priceAsePerToken,
            price0Cumulative: '0',
            price1Cumulative: '0',
            lastTs: row.updated_at ? String(Math.floor(row.updated_at / 1000)) : '0',
            volume24hAse: Number.isFinite(vol24Num) && vol24Num > 0 ? vol24Num : 0,
            tvlUsd,
            updatedAt: row.updated_at || undefined,
          });
        }
        return parsed;
      } catch {
        return [];
      }
    };

    const fetchAurasIndexedPairs = async (): Promise<Record<string, unknown>[]> => {
      try {
        const res = await fetchWithTimeout(`${AURAS_INDEXER_FETCH_URL}/api/pairs`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.pairs) ? (data.pairs as Record<string, unknown>[]) : [];
      } catch {
        // The Auras indexer is best effort; on-chain seeds still cover the venue.
        return [];
      }
    };

    // Fetch directory, Auras indexed pairs, and top AsePad pools all in parallel.
    const [directory, aurasPairs, rawTopTradedPools] = await Promise.all([
      fetchAsePadTokenDirectory(),
      fetchAurasIndexedPairs(),
      fetchRawTopTradedPools(),
    ]);

    const buildAurasIndexedPools = (
      pairs: Record<string, unknown>[],
      dir: Map<string, { symbol: string; name: string; decimals: number }>,
    ): MarketPool[] => {
      const nativeLower = NATIVE_TOKEN.toLowerCase();
      const aurasLower = AURAS_AMM.toLowerCase();
      const pools: MarketPool[] = [];

      for (const row of pairs) {
        if (String(row?.amm || '').toLowerCase() !== aurasLower) continue;
        const id = String(row?.chainPoolId || '').trim();
        if (!id) continue;
        const t0 = String(row?.token0 || '').toLowerCase();
        const t1 = String(row?.token1 || '').toLowerCase();
        const nativeIsT1 = t1 === nativeLower;
        if (!nativeIsT1 && t0 !== nativeLower) continue;

        const priceQuotePerBase = Number(row?.price ?? 0);
        const tvlNative = Number(row?.tvlQuote ?? 0);
        if (!(priceQuotePerBase > 0) || !(tvlNative > 0)) continue;
        const asePerToken = nativeIsT1 ? priceQuotePerBase : 1 / priceQuotePerBase;
        if (!(asePerToken > 0) || !Number.isFinite(asePerToken)) continue;

        const reserveNative = tvlNative / 2;
        const reserveToken = reserveNative / asePerToken;
        if (!(reserveNative > 0) || !(reserveToken > 0)) continue;

        const tokenAddress = toHexAddress(String(nativeIsT1 ? row.token0 : row.token1));
        const dirMeta = dir.get(tokenAddress.toLowerCase());
        const symbolRaw = String((nativeIsT1 ? row.base : row.quote) || '').trim();
        const symbol = dirMeta?.symbol || symbolRaw || `TKN-${tokenAddress.slice(2, 6).toUpperCase()}`;
        const name = dirMeta?.name || symbol;
        const decimals = dirMeta?.decimals ?? 18;

        const volume24 = Number(row?.volume24 ?? 0);
        const volumeAse =
          Number.isFinite(volume24) && volume24 > 0
            ? nativeIsT1
              ? volume24
              : volume24 * asePerToken
            : 0;
        const trades24 = Number(row?.trades24 ?? 0);
        const lastTrade = row?.lastTradeAt ? Date.parse(String(row.lastTradeAt)) : NaN;

        pools.push({
          id,
          venue: 'auras',
          ammAddress: AURAS_AMM,
          tokenAddress,
          symbol,
          name,
          decimals,
          reserveTokenWei: BigInt(Math.round(reserveToken * 10 ** decimals)).toString(),
          reserveNativeWei: BigInt(Math.round(reserveNative * 1e18)).toString(),
          feeBps: String(row?.feeBps ?? 30),
          priceAsePerToken: asePerToken,
          price0Cumulative: '0',
          price1Cumulative: '0',
          lastTs: Number.isFinite(lastTrade) ? String(Math.floor(lastTrade / 1000)) : '0',
          volume24hAse: volumeAse,
          swapCount: Number.isFinite(trades24) && trades24 > 0 ? String(trades24) : undefined,
        });
      }

      return pools.sort((a, b) => (b.volume24hAse || 0) - (a.volume24hAse || 0));
    };

    const fetchAurasIndexedVolumes = (
      pairs: Record<string, unknown>[],
    ): Map<string, { volume24hAse: number; swapCount?: number }> => {
      const map = new Map<string, { volume24hAse: number; swapCount?: number }>();
      const aurasLower = AURAS_AMM.toLowerCase();
      const nativeLower = NATIVE_TOKEN.toLowerCase();
      for (const row of pairs) {
        if (String(row?.amm || '').toLowerCase() !== aurasLower) continue;
        const poolId = String(row?.chainPoolId || '').trim();
        if (!poolId) continue;
        const t0 = String(row?.token0 || '').toLowerCase();
        const t1 = String(row?.token1 || '').toLowerCase();
        const rawVol = Number(row?.volume24 ?? 0);
        const rawPrice = Number(row?.price ?? 0);
        let volume24hAse = 0;
        if (t1 === nativeLower && Number.isFinite(rawVol) && rawVol > 0) {
          volume24hAse = rawVol;
        } else if (t0 === nativeLower && Number.isFinite(rawVol) && rawVol > 0 && rawPrice > 0) {
          volume24hAse = rawVol / rawPrice;
        }
        const trades24 = Number(row?.trades24 ?? 0);
        map.set(poolId, {
          volume24hAse,
          swapCount: Number.isFinite(trades24) && trades24 > 0 ? String(trades24) : undefined,
        } as unknown as { volume24hAse: number; swapCount?: number });
      }
      return map;
    };

    const aurasIndexedPools = buildAurasIndexedPools(aurasPairs, directory);

    const aurasIds =
      aurasIndexedPools.length > 0
        ? aurasIndexedPools.slice(0, 10).map((p) => p.id)
        : aurasSeedIds;

    const loadPoolsInChunks = async (
      venue: VenueId,
      ids: string[],
      size = 12,
    ): Promise<(MarketPool | null)[]> => {
      const result: (MarketPool | null)[] = [];
      for (let i = 0; i < ids.length; i += size) {
        const chunk = await Promise.all(
          ids.slice(i, i + size).map((id) => loadPoolOnChain(venue, id, directory)),
        );
        result.push(...chunk);
      }
      return result;
    };

    const indexedTopPools = parseTopTradedIndexedPools(rawTopTradedPools, directory);
    const [aurasPools, seedAsedexPools] = await Promise.all([
      loadPoolsInChunks('auras', aurasIds),
      Promise.all(asedexSeedIds.map((id) => loadPoolOnChain('asedex', id, directory))),
    ]);

    const aurasVolumes = fetchAurasIndexedVolumes(aurasPairs);
    const poolMap = new Map<string, MarketPool>();

    for (const p of indexedTopPools) {
      poolMap.set(`${p.venue}:${p.id}`, p);
    }

    for (const p of aurasIndexedPools) {
      poolMap.set(`${p.venue}:${p.id}`, p);
    }

    for (const p of [...aurasPools, ...seedAsedexPools]) {
      if (!p) continue;
      const key = `${p.venue}:${p.id}`;
      const existing = poolMap.get(key);
      const aurasMeta = p.venue === 'auras' ? aurasVolumes.get(p.id) : undefined;
      if (existing) {
        poolMap.set(key, {
          ...p,
          volume24hAse: existing.volume24hAse ?? aurasMeta?.volume24hAse ?? p.volume24hAse,
          swapCount: existing.swapCount ?? (aurasMeta?.swapCount as string | undefined) ?? p.swapCount,
          tvlUsd: existing.tvlUsd ?? p.tvlUsd,
          updatedAt: existing.updatedAt ?? p.updatedAt,
        });
      } else {
        poolMap.set(key, {
          ...p,
          volume24hAse: aurasMeta?.volume24hAse ?? p.volume24hAse,
          swapCount: (aurasMeta?.swapCount as string | undefined) ?? p.swapCount,
        });
      }
    }

    const allPools = Array.from(poolMap.values());

    allPools.sort((a, b) => {
      const volA = a.volume24hAse || 0;
      const volB = b.volume24hAse || 0;
      if (Math.abs(volB - volA) > 0.0001) return volB - volA;
      const diff = BigInt(b.reserveNativeWei) - BigInt(a.reserveNativeWei);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });

    // Drop spam/untraded pools (0 volume or dust liquidity) so pickers and
    // wallet balance checks only touch actively traded markets.
    const activePools = allPools.filter((p) => {
      if (KNOWN_TESTNET_TOKENS.has(p.tokenAddress.toLowerCase())) return true;
      const reserveAse = Number(BigInt(p.reserveNativeWei)) / 1e18;
      const vol24 = p.volume24hAse || 0;
      return vol24 >= 1 && reserveAse >= 10;
    });

    const combined = (activePools.length > 0 ? activePools : allPools.slice(0, 25)).slice(
      0,
      MAX_ACTIVE_POOLS,
    );

    if (combined.length > 0) {
      cachedLivePools = { at: Date.now(), value: combined };
      writeStoredPools(combined);
    }

    return combined;
  })().finally(() => {
    livePoolsInFlight = null;
  });

  return livePoolsInFlight;
}

const candlesCache = new Map<string, { at: number; value: CandleBar[] }>();
const candlesInFlight = new Map<string, Promise<CandleBar[]>>();

export async function fetchPoolCandles(ammAddress: string, poolId: string): Promise<CandleBar[]> {
  const cacheKey = `${toHexAddress(ammAddress)}:${poolId}`;
  const cached = candlesCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 12_000) return cached.value;

  const existing = candlesInFlight.get(cacheKey);
  if (existing) return existing;

  const work = (async () => {
    try {
      const isAuras = toHexAddress(ammAddress).toLowerCase() === AURAS_AMM.toLowerCase();
      const url = isAuras
        ? `${AURAS_INDEXER_FETCH_URL}/api/candles?pool=${encodeURIComponent(`auras2-${poolId}`)}&interval=3600&from=${Math.floor(Date.now() / 1000) - 30 * 86400}`
        : `${ASEPAD_FETCH_URL}/api/candles?pool=${encodeURIComponent(`${toHexAddress(ammAddress)}:${poolId}`)}`;
      const res = await fetchWithTimeout(url);
      if (!res.ok) return cached?.value ?? [];
      const data = await res.json();
      const list = Array.isArray(data?.candles) ? data.candles : [];
      const bars = list
        .map((c: Record<string, unknown>) => ({
          time: Number(c.time || 0),
          open: Number(c.open || 0),
          high: Number(c.high || 0),
          low: Number(c.low || 0),
          close: Number(c.close || 0),
          volume: Number(c.volume || 0),
          trades: Number(c.trades || 0),
        }))
        .filter((c: CandleBar) => c.time > 0 && c.close > 0)
        .sort((a: CandleBar, b: CandleBar) => a.time - b.time);
      if (bars.length > 0) candlesCache.set(cacheKey, { at: Date.now(), value: bars });
      return bars;
    } catch {
      return cached?.value ?? [];
    } finally {
      candlesInFlight.delete(cacheKey);
    }
  })();

  candlesInFlight.set(cacheKey, work);
  return work;
}

export async function fetchPoolTrades(
  ammAddress: string,
  poolId: string,
  limit = 30,
): Promise<PoolTrade[]> {
  try {
    const isAuras = toHexAddress(ammAddress).toLowerCase() === AURAS_AMM.toLowerCase();
    if (isAuras) {
      const res = await fetchWithTimeout(
        `${AURAS_INDEXER_FETCH_URL}/api/trades?pool=${encodeURIComponent(`auras2-${poolId}`)}&limit=${limit}`,
      );
      if (!res.ok) return [];
      const data = await res.json();
      const list = Array.isArray(data?.trades) ? data.trades : [];
      return list.map((t: Record<string, unknown>) => {
        const parsedTs = typeof t.ts === 'string' ? Date.parse(t.ts) : Number(t.ts || 0);
        const sizeQuote = Number(t.sizeQuote ?? 0);
        const aseWei = Number.isFinite(sizeQuote) && sizeQuote > 0 ? String(Math.round(sizeQuote * 1e18)) : '0';
        return {
          trader: String(t.trader || ''),
          side: t.side === 'sell' ? 'sell' : 'buy',
          amountInWei: safeParseWeiString(t.amountIn as string | number | undefined),
          amountOutWei: safeParseWeiString(t.amountOut as string | number | undefined),
          aseWei,
          aseAmount: Number.isFinite(sizeQuote) ? sizeQuote : 0,
          tx: String(t.txHash || t.tx || ''),
          block: Number(t.block || 0),
          ts: Number.isFinite(parsedTs) ? parsedTs : 0,
        };
      });
    }
    const poolKey = `${toHexAddress(ammAddress)}:${poolId}`;
    const res = await fetchWithTimeout(
      `${ASEPAD_FETCH_URL}/api/trades?pool=${encodeURIComponent(poolKey)}&limit=${limit}`,
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.trades) ? data.trades : [];
    return list.map((t: Record<string, unknown>) => {
      const aseWei = safeParseWeiString(t.ase_wei as string | number | undefined);
      const aseAmount = Number(aseWei) / 1e18;
      return {
        trader: String(t.trader || ''),
        side: t.side === 'sell' ? 'sell' : 'buy',
        amountInWei: safeParseWeiString(t.amount_in as string | number | undefined),
        amountOutWei: safeParseWeiString(t.amount_out as string | number | undefined),
        aseWei,
        aseAmount: Number.isFinite(aseAmount) ? aseAmount : 0,
        tx: String(t.tx || ''),
        block: Number(t.block || 0),
        ts: Number(t.ts || 0),
      };
    });
  } catch {
    return [];
  }
}

export async function quoteSwap(
  pool: MarketPool,
  tokenIn: string,
  amountInWei: bigint,
): Promise<bigint> {
  if (amountInWei <= 0n) return 0n;
  const result = await viewContract<string>(pool.ammAddress, 'quote', [
    pool.id,
    toHexAddress(tokenIn),
    amountInWei.toString(),
  ]);
  return BigInt(result || '0');
}

export type CandleSource = 'indexed' | 'cross-venue' | 'trades' | 'synthetic';

function buildCandlesFromTrades(trades: PoolTrade[], decimals: number): CandleBar[] {
  if (trades.length === 0) return [];
  const scale = Math.pow(10, decimals || 18);
  const buckets = new Map<number, CandleBar>();
  const sorted = [...trades].filter((t) => t.ts > 0).sort((a, b) => a.ts - b.ts);
  for (const t of sorted) {
    const tokWei = t.side === 'buy' ? Number(t.amountOutWei) : Number(t.amountInWei);
    const tokHuman = tokWei / scale;
    if (tokHuman <= 0 || t.aseAmount <= 0) continue;
    const px = t.aseAmount / tokHuman;
    if (!Number.isFinite(px) || px <= 0) continue;
    const tsSec = t.ts > 1e12 ? Math.floor(t.ts / 1000) : Math.floor(t.ts);
    const bucket = Math.floor(tsSec / 300) * 300;
    const existing = buckets.get(bucket);
    if (!existing) {
      buckets.set(bucket, {
        time: bucket,
        open: px,
        high: px,
        low: px,
        close: px,
        volume: t.aseAmount,
        trades: 1,
      });
    } else {
      existing.high = Math.max(existing.high, px);
      existing.low = Math.min(existing.low, px);
      existing.close = px;
      existing.volume += t.aseAmount;
      existing.trades += 1;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Fetches OHLCV candles with automatic fallbacks so Auras AMM and low-activity
 * pools never render an empty or broken chart:
 * 1) Indexed candles for this exact pool
 * 2) Cross-venue indexed candles for the same token (e.g. AseDex -> Auras)
 * 3) Bucketed OHLCV derived from recent trades
 * 4) Live spot-price baseline when no indexed history exists yet
 */
export async function fetchPoolCandlesWithFallback(
  pool: MarketPool,
  allPools: MarketPool[] = [],
): Promise<{ candles: CandleBar[]; source: CandleSource; sourceVenue?: VenueId }> {
  const direct = await fetchPoolCandles(pool.ammAddress, pool.id);
  if (direct.length >= 2) {
    return { candles: direct, source: 'indexed' };
  }

  const targetTok = toHexAddress(pool.tokenAddress);
  const altPool = allPools.find(
    (p) =>
      toHexAddress(p.tokenAddress) === targetTok &&
      (p.ammAddress.toLowerCase() !== pool.ammAddress.toLowerCase() || p.id !== pool.id),
  );
  if (altPool) {
    const cross = await fetchPoolCandles(altPool.ammAddress, altPool.id);
    if (cross.length >= 2) {
      return { candles: cross, source: 'cross-venue', sourceVenue: altPool.venue };
    }
  }

  const trades = await fetchPoolTrades(pool.ammAddress, pool.id, 100);
  const fromTrades = buildCandlesFromTrades(trades, pool.decimals);
  if (fromTrades.length >= 2) {
    return { candles: fromTrades, source: 'trades' };
  }

  if (direct.length === 1) {
    const c = direct[0];
    return {
      candles: [{ ...c, time: c.time - 3600 }, c],
      source: 'indexed',
    };
  }

  const spot = pool.priceAsePerToken > 0 ? pool.priceAsePerToken : 0.0001;
  const nowSec = Math.floor(Date.now() / 1000);
  const baseBars: CandleBar[] = [];
  for (let i = 23; i >= 0; i -= 1) {
    baseBars.push({
      time: nowSec - i * 3600,
      open: spot,
      high: spot,
      low: spot,
      close: spot,
      volume: 0,
      trades: 0,
    });
  }
  return { candles: baseBars, source: 'synthetic' };
}

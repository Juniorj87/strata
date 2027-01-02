import {
  createClient,
  fetchHeads,
  fetchRecentContracts,
  NATIVE_TOKEN,
  STRATA_HUB,
  toAse1,
  toHexAddress,
} from './asentum';
import { inspectOnChainStrategy, OnChainStrategySnapshot } from './strategies';

export interface LeaderboardWalletRow {
  walletHex: string;
  walletAse1: string;
  points: number;
  deploys: number;
  running: number;
  fills: number;
  escrowWei: bigint;
  grossAseWei: bigint;
  strategies: string[];
}

export interface LeaderboardStrategyRow {
  address: string;
  ownerAse1: string;
  template: string;
  poolId: string;
  running: boolean;
  fills: number;
  escrowWei: bigint;
  grossAseWei: bigint;
  hashVerified: boolean;
}

export interface LeaderboardSnapshot {
  wallets: LeaderboardWalletRow[];
  strategies: LeaderboardStrategyRow[];
  fromBlock: number;
  toBlock: number;
  skippedUnverified: number;
  loadedAt: number;
}

function safeBig(val: unknown): bigint {
  try {
    return BigInt(String(val ?? '0'));
  } catch {
    return 0n;
  }
}

function parseFillGrossAse(snap: OnChainStrategySnapshot): { fills: number; grossAseWei: bigint } {
  const nativeLower = NATIVE_TOKEN.toLowerCase();
  const fillEvents = snap.events.filter((e) => e.eventName === 'Fill');
  let grossAseWei = 0n;

  for (const ev of fillEvents) {
    try {
      const parsed = JSON.parse(ev.data || '{}') as Record<string, unknown>;
      const tokenIn = String(parsed.tokenIn ?? '').toLowerCase();
      const tokenOut = String(parsed.tokenOut ?? '').toLowerCase();
      const amountIn = safeBig(parsed.amountIn);
      const amountOut = safeBig(parsed.amountOut);
      if (tokenIn === nativeLower) grossAseWei += amountIn;
      else if (tokenOut === nativeLower) grossAseWei += amountOut;
      else if (parsed.aseAmount) grossAseWei += safeBig(parsed.aseAmount);
    } catch {
      // ignore unparseable event payload
    }
  }

  if (grossAseWei === 0n) {
    const rs = snap.rawStatus || {};
    grossAseWei =
      safeBig(rs.spentAseWei) +
      safeBig(rs.buySpentAseWei) +
      safeBig(rs.earnedAseWei || rs.earned);
  }

  const statusFills = Number(
    snap.rawStatus.legs || snap.rawStatus.ticks || snap.rawStatus.fills || snap.rawStatus.cycles || 0,
  );
  const fills = Math.max(fillEvents.length, Number.isFinite(statusFills) ? statusFills : 0);

  return { fills, grossAseWei };
}

let cachedLeaderboard: { key: string; at: number; value: LeaderboardSnapshot } | null = null;
const leaderboardInFlight = new Map<string, Promise<LeaderboardSnapshot>>();
const LEADERBOARD_CACHE_TTL_MS = 180_000;
const LEADERBOARD_STORAGE_KEY = 'strata.leaderboard.v1';
let cachedHubDeployBlock: number | null = null;

function serializeLeaderboard(snap: LeaderboardSnapshot): string {
  return JSON.stringify({
    ...snap,
    wallets: snap.wallets.map((w) => ({
      ...w,
      escrowWei: w.escrowWei.toString(),
      grossAseWei: w.grossAseWei.toString(),
    })),
    strategies: snap.strategies.map((s) => ({
      ...s,
      escrowWei: s.escrowWei.toString(),
      grossAseWei: s.grossAseWei.toString(),
    })),
  });
}

function deserializeLeaderboard(raw: string): LeaderboardSnapshot | null {
  try {
    const parsed = JSON.parse(raw) as LeaderboardSnapshot & {
      wallets?: Array<LeaderboardWalletRow & { escrowWei: string; grossAseWei: string }>;
      strategies?: Array<LeaderboardStrategyRow & { escrowWei: string; grossAseWei: string }>;
    };
    if (!parsed || !Array.isArray(parsed.wallets) || !Array.isArray(parsed.strategies)) return null;
    return {
      ...parsed,
      wallets: parsed.wallets.map((w) => ({
        ...w,
        escrowWei: safeBig(w.escrowWei),
        grossAseWei: safeBig(w.grossAseWei),
      })),
      strategies: parsed.strategies.map((s) => ({
        ...s,
        escrowWei: safeBig(s.escrowWei),
        grossAseWei: safeBig(s.grossAseWei),
      })),
    };
  } catch {
    return null;
  }
}

function readStoredLeaderboard(): { key: string; at: number; value: LeaderboardSnapshot } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key?: string; at?: number; payload?: string };
    if (!parsed || typeof parsed.at !== 'number' || typeof parsed.payload !== 'string') return null;
    const value = deserializeLeaderboard(parsed.payload);
    if (!value) return null;
    return { key: parsed.key ?? '', at: parsed.at, value };
  } catch {
    return null;
  }
}

function writeStoredLeaderboard(key: string, value: LeaderboardSnapshot): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      LEADERBOARD_STORAGE_KEY,
      JSON.stringify({ key, at: Date.now(), payload: serializeLeaderboard(value) }),
    );
  } catch {
    // ignore quota errors
  }
}

/** Synchronously returns cached leaderboard (memory or localStorage) for instant paint. */
export function getCachedLeaderboard(): LeaderboardSnapshot | null {
  if (cachedLeaderboard?.value) return cachedLeaderboard.value;
  const stored = readStoredLeaderboard();
  if (stored) {
    cachedLeaderboard = stored;
    return stored.value;
  }
  return null;
}

export async function loadLeaderboard(
  extraAddresses: string[] = [],
  forceRefresh = false,
): Promise<LeaderboardSnapshot> {
  if (!cachedLeaderboard) cachedLeaderboard = readStoredLeaderboard();
  const cacheKey = extraAddresses.map((a) => toHexAddress(a)).filter(Boolean).sort().join(',');
  if (
    !forceRefresh &&
    cachedLeaderboard &&
    cachedLeaderboard.key === cacheKey &&
    Date.now() - cachedLeaderboard.at < LEADERBOARD_CACHE_TTL_MS
  ) {
    return cachedLeaderboard.value;
  }

  const existing = !forceRefresh ? leaderboardInFlight.get(cacheKey) : undefined;
  if (existing) return existing;

  const work = (async () => {

  const [heads, recent] = await Promise.all([
    fetchHeads(),
    cachedHubDeployBlock !== null
      ? Promise.resolve([])
      : fetchRecentContracts(400, 0).catch(() => []),
  ]);
  let fromBlock = cachedHubDeployBlock ?? Math.max(0, heads.finalized - 250_000);
  if (cachedHubDeployBlock === null) {
    const hubHex = toHexAddress(STRATA_HUB);
    const hub = recent.find((c) => toHexAddress(c.address) === hubHex);
    if (hub && Number.isFinite(hub.deployBlock)) {
      cachedHubDeployBlock = Number(hub.deployBlock);
      fromBlock = cachedHubDeployBlock;
    }
  }

  const candidates = new Map<string, { owner: string; template: string; poolId: string }>();

  try {
    const client = createClient();
    const logs = await Promise.race([
      client.getLogs({
        address: toHexAddress(STRATA_HUB),
        fromBlock,
        toBlock: heads.finalized,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
    ]);

    for (const log of logs) {
      let args: Record<string, unknown> = (log as { args?: Record<string, unknown> }).args ?? {};
      if (!args.strategy && typeof log.data === 'string' && log.data.startsWith('0x')) {
        try {
          const hex = log.data.slice(2);
          const bytes = new Uint8Array(hex.length / 2);
          for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
          args = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
        } catch {
          // ignore
        }
      }
      const strat = String(args.strategy ?? '');
      const owner = String(args.user ?? args.owner ?? '');
      const template = String(args.template ?? '');
      const poolId = String(args.poolId ?? '');
      if (strat && owner) {
        candidates.set(toHexAddress(strat), {
          owner: toHexAddress(owner),
          template,
          poolId,
        });
      }
    }
  } catch {
    // Hub logs unavailable; continue with any extra addresses
  }

  for (const addr of extraAddresses) {
    const hex = toHexAddress(addr);
    if (hex && !candidates.has(hex)) {
      candidates.set(hex, { owner: '', template: '', poolId: '' });
    }
  }

  const entries = Array.from(candidates.entries()).slice(0, 48);
  const snapshots: { addr: string; meta: { owner: string; template: string; poolId: string }; snap: OnChainStrategySnapshot }[] = [];

  for (let i = 0; i < entries.length; i += 24) {
    const batch = entries.slice(i, i + 24);
    const results = await Promise.allSettled(
      batch.map(([addr]) => inspectOnChainStrategy(addr, { includeEvents: false, includeSource: true })),
    );
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        snapshots.push({ addr: batch[idx][0], meta: batch[idx][1], snap: res.value });
      }
    });
  }

  let skippedUnverified = 0;
  const walletMap = new Map<string, LeaderboardWalletRow>();
  const strategyRows: LeaderboardStrategyRow[] = [];

  for (const { meta, snap } of snapshots) {
    if (!snap.hashVerified && !snap.owner) {
      skippedUnverified += 1;
      continue;
    }
    const ownerHex = toHexAddress(snap.owner || meta.owner);
    if (!ownerHex) continue;

    const ownerAse1 = toAse1(ownerHex);
    const running = !snap.stopped && snap.status !== 'completed' && snap.status !== 'failed';
    const escrowWei = safeBig(snap.cronJob?.escrow);
    const { fills, grossAseWei } = parseFillGrossAse(snap);

    strategyRows.push({
      address: snap.address,
      ownerAse1,
      template: snap.template || meta.template || 'custom',
      poolId: snap.poolId || meta.poolId || '',
      running,
      fills,
      escrowWei,
      grossAseWei,
      hashVerified: snap.hashVerified,
    });

    const existing = walletMap.get(ownerHex) ?? {
      walletHex: ownerHex,
      walletAse1: ownerAse1,
      points: 0,
      deploys: 0,
      running: 0,
      fills: 0,
      escrowWei: 0n,
      grossAseWei: 0n,
      strategies: [],
    };

    existing.deploys += 1;
    if (running) existing.running += 1;
    existing.fills += fills;
    existing.escrowWei += escrowWei;
    existing.grossAseWei += grossAseWei;
    existing.strategies.push(snap.address);

    const grossAseNum = Number(existing.grossAseWei) / 1e18;
    existing.points = Math.round(
      existing.deploys * 10 +
        existing.running * 25 +
        existing.fills * 5 +
        (Number.isFinite(grossAseNum) ? grossAseNum * 0.5 : 0),
    );

    walletMap.set(ownerHex, existing);
  }

  const wallets = Array.from(walletMap.values()).sort((a, b) => b.points - a.points || b.fills - a.fills);
  strategyRows.sort((a, b) => b.fills - a.fills || Number(b.grossAseWei - a.grossAseWei));

  const snapshot: LeaderboardSnapshot = {
    wallets,
    strategies: strategyRows,
    fromBlock,
    toBlock: heads.finalized,
    skippedUnverified,
    loadedAt: Date.now(),
  };
  cachedLeaderboard = { key: cacheKey, at: Date.now(), value: snapshot };
  writeStoredLeaderboard(cacheKey, snapshot);
  return snapshot;
  })().finally(() => {
    leaderboardInFlight.delete(cacheKey);
  });

  leaderboardInFlight.set(cacheKey, work);
  return work;
}

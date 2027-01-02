import {
  ASEDEX_AMM,
  AURAS_AMM,
  fetchAddressTxs,
  getConfiguredRpcUrl,
  STRATA_HUB,
  toAse1,
  toHexAddress,
} from './asentum';
import {
  computeStrategyPnl,
  formatRuleSentence,
  getStrategyDefinition,
  inspectOnChainStrategy,
  OnChainStrategySnapshot,
  StrategyTemplateId,
} from './strategies';
import { fetchLivePools, MarketPool } from './venues';

export interface CopyBotRow {
  address: string;
  owner: string;
  template: StrategyTemplateId;
  templateName: string;
  poolId: string;
  poolKey: string;
  venueName: string;
  tokenSymbol: string;
  pnlAse: number;
  pnlPct: number;
  trades: number;
  gasEscrowAse: string;
  params: Record<string, string>;
  ruleSentence: string;
  running: boolean;
}

const COPYABLE_TEMPLATES: StrategyTemplateId[] = [
  'dca',
  'grid',
  'twap',
  'momentum-trader',
  'mean-reversion',
  'limit-exit',
  'risk-managed',
  'scale',
  'momentum-signal',
];

function safeBig(val: unknown): bigint {
  try {
    return BigInt(String(val ?? '0'));
  } catch {
    return 0n;
  }
}

/** Convert wei/token-unit string to a plain decimal string without float rounding. */
function formatUnitsExact(wei: unknown, decimals: number): string {
  const value = safeBig(wei);
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}

function bpsToPct(bps: unknown): string {
  const n = Number(String(bps ?? '0')) / 100;
  if (!Number.isFinite(n) || n <= 0) return '0';
  return String(Number(n.toFixed(2)));
}

function mapConfigToParams(
  snap: OnChainStrategySnapshot,
  tokenDecimals: number,
): Record<string, string> {
  const rc = snap.rawConfig || {};
  const rs = snap.rawStatus || {};
  const template = snap.template as StrategyTemplateId;
  const out: Record<string, string> = {};

  switch (template) {
    case 'dca':
      out.buySizeAse = formatUnitsExact(rc.buySizeAseWei, 18);
      out.totalBudgetAse = formatUnitsExact(rc.totalBudgetAseWei, 18);
      out.intervalSec = String(rc.intervalSec || '3600');
      break;
    case 'grid':
      out.stepPct = bpsToPct(rc.stepBps);
      out.levels = String(rc.levels || '4');
      out.buySizeAse = formatUnitsExact(rc.buySizeAseWei, 18);
      out.sellSizeToken = formatUnitsExact(rc.sellSizeWei, tokenDecimals);
      break;
    case 'twap':
      out.notionalToken = formatUnitsExact(rc.notionalWei, tokenDecimals);
      out.slices = String(rc.slices || '10');
      break;
    case 'momentum-trader': {
      const size = formatUnitsExact(rc.sizeWei, tokenDecimals);
      out.thresholdPct = bpsToPct(rc.thresholdBps);
      out.sizeToken = size;
      const held = formatUnitsExact(snap.contractTokenBalanceWei, tokenDecimals);
      out.budgetToken = Number(held) > Number(size) ? held : size;
      out.intervalSec = String(rc.intervalSec || '300');
      break;
    }
    case 'mean-reversion':
      out.deviationPct = bpsToPct(rc.deviationBps);
      out.buySizeAse = formatUnitsExact(rc.buySizeAseWei, 18);
      out.totalBudgetAse = formatUnitsExact(rc.totalBudgetAseWei, 18);
      out.intervalSec = String(rc.intervalSec || '300');
      break;
    case 'limit-exit':
      out.sizeToken = formatUnitsExact(rc.sizeWei, tokenDecimals);
      out.targetUpsidePct = bpsToPct(rc.targetUpsideBps);
      out.intervalSec = String(rc.intervalSec || '60');
      break;
    case 'risk-managed':
      out.sizeToken = formatUnitsExact(rc.sizeWei, tokenDecimals);
      out.budgetToken = formatUnitsExact(rc.budgetWei, tokenDecimals);
      out.stopLossPct = bpsToPct(rc.stopLossBps);
      out.takeProfitPct = bpsToPct(rc.takeProfitBps);
      out.maxDrawdownPct = bpsToPct(rc.maxDrawdownBps);
      break;
    case 'scale':
      out.sizePerLevelToken = formatUnitsExact(rc.sizePerLevelWei, tokenDecimals);
      out.levels = String(rc.levels || '5');
      out.targetUpsidePct = bpsToPct(rc.targetUpsideBps);
      break;
    case 'momentum-signal':
      out.thresholdPct = bpsToPct(rc.thresholdBps);
      out.intervalSec = String(rc.intervalSec || rs.intervalSec || '60');
      break;
    default:
      break;
  }

  return out;
}

async function fetchTxCallArgs(hash: string): Promise<unknown[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(getConfiguredRpcUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getTransactionByHash',
        params: [hash],
      }),
      signal: controller.signal,
    });
    const json = await res.json();
    const input = typeof json?.result?.input === 'string' ? json.result.input : '';
    if (!input.startsWith('0x') || input.length <= 2) return null;
    const hex = input.slice(2);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { args?: unknown[] };
    return Array.isArray(parsed?.args) ? parsed.args : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const HEX_ADDR_RE = /^0x[0-9a-f]{40}$/;

async function fetchHubStrategyCandidates(): Promise<Map<string, { owner: string; template: string }>> {
  const candidates = new Map<string, { owner: string; template: string }>();
  const hubTxs = await fetchAddressTxs(STRATA_HUB, 100).catch(() => []);
  const owners = new Set<string>();

  // Explorer lists hub calls newest first. registerStrategy args: [strategy, template, poolId].
  const regTxs = hubTxs.filter((t) => t.method === 'registerStrategy' && t.status !== 0 && t.hash);
  await Promise.all(
    regTxs.map(async (t) => {
      const owner = toHexAddress(t.from_addr || '');
      const args = await fetchTxCallArgs(t.hash);
      if (!args) return;
      if (owner) owners.add(owner);
      const strat = String(args[0] ?? '').toLowerCase();
      if (HEX_ADDR_RE.test(strat)) {
        candidates.set(strat, { owner, template: String(args[1] ?? '') });
      }
    }),
  );

  // Bots that skipped hub registration: inspect contracts created by the same owners.
  const ownerList = Array.from(owners).slice(0, 8);
  await Promise.all(
    ownerList.map(async (owner) => {
      const txs = await fetchAddressTxs(owner, 100).catch(() => []);
      for (const t of txs) {
        const created = t.contract_created ? toHexAddress(String(t.contract_created)) : '';
        if (!HEX_ADDR_RE.test(created) || candidates.has(created)) continue;
        candidates.set(created, { owner, template: '' });
      }
    }),
  );

  return candidates;
}

let cachedCopyBots: { at: number; value: CopyBotRow[] } | null = null;
let copyBotsInFlight: Promise<CopyBotRow[]> | null = null;
const COPY_BOTS_CACHE_TTL_MS = 180_000;
const COPY_BOTS_STORAGE_KEY = 'strata.copyBots.v1';

function readStoredCopyBots(): { at: number; value: CopyBotRow[] } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(COPY_BOTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; value?: CopyBotRow[] };
    if (!parsed || typeof parsed.at !== 'number' || !Array.isArray(parsed.value)) return null;
    return { at: parsed.at, value: parsed.value };
  } catch {
    return null;
  }
}

function writeStoredCopyBots(value: CopyBotRow[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(COPY_BOTS_STORAGE_KEY, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // ignore quota errors
  }
}

/** Synchronously returns cached Copy Bots (memory or localStorage) for instant paint. */
export function getCachedCopyBots(): CopyBotRow[] {
  if (cachedCopyBots?.value) return cachedCopyBots.value;
  const stored = readStoredCopyBots();
  if (stored) {
    cachedCopyBots = stored;
    return stored.value;
  }
  return [];
}

export async function loadCopyBots(
  forceRefresh = false,
  onProgress?: (rows: CopyBotRow[]) => void,
): Promise<CopyBotRow[]> {
  if (!cachedCopyBots) cachedCopyBots = readStoredCopyBots();
  if (!forceRefresh && cachedCopyBots && Date.now() - cachedCopyBots.at < COPY_BOTS_CACHE_TTL_MS) {
    return cachedCopyBots.value;
  }
  if (!forceRefresh && copyBotsInFlight) return copyBotsInFlight;

  const toRows = (
    snapshots: OnChainStrategySnapshot[],
    poolByKey: Map<string, MarketPool>,
    poolByToken: Map<string, MarketPool>,
  ): CopyBotRow[] => {
    const out: CopyBotRow[] = [];
    for (const snap of snapshots) {
      const template = snap.template as StrategyTemplateId;
      if (!COPYABLE_TEMPLATES.includes(template)) continue;
      if (!snap.owner) continue;

      const ammLower = String(snap.ammAddress || '').toLowerCase();
      const venueKey = ammLower === ASEDEX_AMM.toLowerCase() ? 'asedex' : 'auras';
      const venueName = venueKey === 'asedex' ? 'AseDex' : 'Auras AMM';
      const pool =
        poolByKey.get(`${venueKey}:${snap.poolId}`) ||
        poolByToken.get(toHexAddress(snap.tokenAddress)) ||
        null;
      const tokenDecimals = pool?.decimals || 18;
      const spotPrice = pool?.priceAsePerToken || 0;
      if (spotPrice <= 0) continue;

      const pnl = computeStrategyPnl(snap, spotPrice, tokenDecimals);
      if (!pnl.hasTrades || pnl.proceedsOnly || !(pnl.pnlAse > 0) || !(pnl.pnlPct > 0)) continue;

      const params = mapConfigToParams(snap, tokenDecimals);
      const def = getStrategyDefinition(template);
      const escrowWei = snap.cronJob?.escrow || '';
      const gasEscrowAse = escrowWei ? formatUnitsExact(escrowWei, 18) : def.defaultEscrowAse;

      out.push({
        address: snap.address,
        owner: snap.owner,
        template,
        templateName: def.name,
        poolId: snap.poolId || pool?.id || '',
        poolKey: `${venueKey}:${snap.poolId || pool?.id || ''}`,
        venueName,
        tokenSymbol: pool?.symbol || `TKN-${toHexAddress(snap.tokenAddress).slice(2, 6).toUpperCase()}`,
        pnlAse: pnl.pnlAse,
        pnlPct: pnl.pnlPct,
        trades: Number(snap.rawStatus?.legs || snap.rawStatus?.completedLevels || snap.rawStatus?.legsDone || 0) || 0,
        gasEscrowAse,
        params,
        ruleSentence: formatRuleSentence(template, pool?.symbol || 'TOKEN', venueName, params),
        running: !snap.stopped && snap.status !== 'completed' && snap.status !== 'failed',
      });
    }
    out.sort((a, b) => b.pnlPct - a.pnlPct || b.pnlAse - a.pnlAse);
    return out;
  };

  const work = (async () => {
    const [candidates, pools] = await Promise.all([
      fetchHubStrategyCandidates(),
      fetchLivePools().catch(() => [] as MarketPool[]),
    ]);

    // Newest deployments are most useful to copy.
    const entries = Array.from(candidates.entries()).slice(0, 36);

    const poolByKey = new Map<string, MarketPool>();
    const poolByToken = new Map<string, MarketPool>();
    for (const p of pools) {
      poolByKey.set(`${p.venue}:${p.id}`, p);
      const t = toHexAddress(p.tokenAddress);
      if (t && !poolByToken.has(t)) poolByToken.set(t, p);
    }

    const snapshots: OnChainStrategySnapshot[] = [];
    for (let i = 0; i < entries.length; i += 12) {
      const batch = entries.slice(i, i + 12);
      const results = await Promise.allSettled(
        batch.map(([addr]) =>
          inspectOnChainStrategy(addr, { includeEvents: true, includeSource: false }),
        ),
      );
      for (const res of results) {
        if (res.status === 'fulfilled') snapshots.push(res.value);
      }
      if (onProgress && i + 12 < entries.length) {
        const partial = toRows(snapshots, poolByKey, poolByToken);
        if (partial.length > 0) onProgress(partial);
      }
    }

    const rows = toRows(snapshots, poolByKey, poolByToken);
    cachedCopyBots = { at: Date.now(), value: rows };
    writeStoredCopyBots(rows);
    return rows;
  })().finally(() => {
    copyBotsInFlight = null;
  });

  copyBotsInFlight = work;
  return work;
}

export function buildCopyBotLink(row: CopyBotRow): string {
  const params = new URLSearchParams();
  params.set('strategy', row.template);
  if (row.poolKey) params.set('pool', row.poolKey);
  for (const [key, value] of Object.entries(row.params)) {
    if (value) params.set(key, value);
  }
  if (row.gasEscrowAse) params.set('gas', row.gasEscrowAse);
  params.set('from', row.address);
  return `/app?${params.toString()}`;
}

export function formatCopyBotPnlAse(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return abs.toFixed(1);
  if (abs >= 1) return abs.toFixed(3);
  return abs.toFixed(4);
}

export function formatCopyBotAddress(address: string): string {
  if (!address) return '';
  return toAse1(address);
}

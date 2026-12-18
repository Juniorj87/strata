import {
  AsentumClient,
  TESTNET_CHAIN_ID,
  toAse1 as sdkToAse1,
  toHexAddress as sdkToHex,
  isAddress as sdkIsAddress,
  shortAse1 as sdkShortAse1,
  formatAse as sdkFormatAse,
  aseToWei as sdkAseToWei,
  eventTopic as sdkEventTopic,
  ase1ArgsToHex,
  type Receipt,
  type Heads,
} from '@asentum/sdk';
import { blake3 } from '@noble/hashes/blake3.js';

export const CHAIN_ID = Number(TESTNET_CHAIN_ID); // 1423
export const DEFAULT_RPC_URL = 'https://testnet.asentum.com';
export const EXPLORER_URL = 'https://explorer.asentum.com';
export const NATIVE_TOKEN = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
export const CRON_REGISTRY = '0x0000000000000000000000000000000000000006';
export const CRON_REGISTRY_ASE1 = 'ase1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqxgkr943';
export const AURAS_AMM = '0xcc1c9029cfe92004bca76c013cef2fdaa75351a2';
export const ASEDEX_AMM = '0xc3833b73eb30242289e533b3e97c4b72b97e24e9';
export const ASEPAD_API_URL = 'https://api.asepad.fun';
export const ASEPAD_FETCH_URL = typeof window !== 'undefined' ? '/api/asepad' : ASEPAD_API_URL;
export const AURAS_INDEXER_URL = 'https://auras.asentum.com';
export const AURAS_INDEXER_FETCH_URL =
  typeof window !== 'undefined' ? '/api/auras' : AURAS_INDEXER_URL;
export const STRATA_HUB = 'ase1utdzul2gxdw4c60fr7fcphghlak63sjf8mqnut';
export const FEE_COLLECTOR_ASE1 = 'ase1eez0empgn9265wgh6z2qe92w2gfh94wtkhglx5';
export const FEE_COLLECTOR_HEX = '0xce44fcec289955aa3917d0940c954e521372d5cb';

/** Protocol fee in basis points per strategy template. */
export const STRATEGY_FEE_BPS: Record<string, number> = {
  dca: 25, // 0.25%
  'limit-exit': 50, // Take-Profit: 0.50%
  grid: 25, // Grid Bot: 0.25%
  'risk-managed': 25, // Stop-Loss: 0.25%
  twap: 25, // TWAP: 0.25%
};

const RPC_STORAGE_KEY = 'strata.rpc.url';

export function getConfiguredRpcUrl(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(RPC_STORAGE_KEY)?.trim();
      if (saved && /^https?:\/\/[^/]+/i.test(saved)) {
        return saved.replace(/\/+$/, '');
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_RPC_URL;
}

export function setConfiguredRpcUrl(url: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const clean = url.trim().replace(/\/+$/, '');
      if (!clean) {
        window.localStorage.removeItem(RPC_STORAGE_KEY);
      } else if (/^https?:\/\/[^/]+/i.test(clean)) {
        window.localStorage.setItem(RPC_STORAGE_KEY, clean);
      }
    }
  } catch {
    // ignore
  }
}

export function createClient(rpcUrl?: string): AsentumClient {
  return new AsentumClient(rpcUrl || getConfiguredRpcUrl(), {
    retries: 2,
    requestTimeoutMs: 15000,
    expectedChainId: TESTNET_CHAIN_ID,
  });
}

export function toAse1(addr: string): string {
  if (!addr) return '';
  try {
    return sdkToAse1(addr);
  } catch {
    return addr;
  }
}

export function toHexAddress(addr: string): string {
  if (!addr) return '';
  try {
    return sdkToHex(addr).toLowerCase();
  } catch {
    return addr.toLowerCase();
  }
}

export function isValidAddress(addr: string): boolean {
  if (!addr) return false;
  try {
    return sdkIsAddress(addr.trim());
  } catch {
    return false;
  }
}

export function shortAddress(addr: string): string {
  if (!addr) return '';
  try {
    const ase1 = addr.startsWith('ase1') ? addr : toAse1(addr);
    return sdkShortAse1(ase1);
  } catch {
    return addr.length > 14 ? `${addr.slice(0, 8)}…${addr.slice(-6)}` : addr;
  }
}

export function formatAseAmount(weiStr: string | bigint, maxDecimals = 4): string {
  try {
    const wei = typeof weiStr === 'bigint' ? weiStr : BigInt(weiStr || '0');
    const formatted = sdkFormatAse(wei);
    const [whole, frac = ''] = formatted.split('.');
    if (!frac || maxDecimals <= 0) return Number(whole).toLocaleString('en-US');
    const trimmed = frac.slice(0, maxDecimals).replace(/0+$/, '');
    const wholeFmt = Number(whole).toLocaleString('en-US');
    return trimmed ? `${wholeFmt}.${trimmed}` : wholeFmt;
  } catch {
    return '0';
  }
}

export function formatTokenUnits(weiStr: string | bigint, decimals = 18, maxDecimals = 4): string {
  try {
    const val = typeof weiStr === 'bigint' ? weiStr : BigInt(weiStr || '0');
    if (val === 0n) return '0';
    const base = 10n ** BigInt(decimals);
    const whole = val / base;
    const rem = val % base;
    const wholeFmt = whole.toLocaleString('en-US');
    if (rem === 0n || maxDecimals <= 0) return wholeFmt;
    const fracFull = rem.toString().padStart(decimals, '0');
    const frac = fracFull.slice(0, maxDecimals).replace(/0+$/, '');
    return frac ? `${wholeFmt}.${frac}` : wholeFmt;
  } catch {
    return '0';
  }
}

export function parseUnits(amountStr: string, decimals = 18): bigint {
  const clean = amountStr.trim();
  if (!clean || !/^\d+(\.\d+)?$/.test(clean)) {
    throw new Error('Enter a valid positive number');
  }
  if (decimals === 18) {
    return sdkAseToWei(clean);
  }
  const [whole, frac = ''] = clean.split('.');
  const paddedFrac = (frac + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(paddedFrac || '0');
}

export function computeBlake3Hex(source: string): string {
  const bytes = new TextEncoder().encode(source);
  const digest = blake3(bytes);
  return (
    '0x' +
    Array.from(digest)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function explorerAddressUrl(addr: string): string {
  return `${EXPLORER_URL}/address/${toAse1(addr)}`;
}

export function explorerTxUrl(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`;
}

export interface CronJobRecord {
  id: string;
  owner: string;
  target: string;
  method: string;
  args: unknown[];
  nextRunAt: string;
  intervalSec: string;
  maxRuns: string;
  runs: string;
  gasLimit: string;
  escrow: string;
  gasSpent?: string;
}

export interface AsentumProvider {
  connect: () => Promise<{ address: string }>;
  getAddress: () => Promise<string | null>;
  disconnect: () => Promise<void>;
  isUnlocked?: () => Promise<boolean>;
  callContract: (params: {
    to: string;
    method: string;
    args: string[];
    value?: string;
    gasLimit?: string;
  }) => Promise<{ txHash: string }>;
  deployContract: (params: { source: string }) => Promise<{ txHash: string; contractAddress?: string }>;
  sendTransfer: (params: { to: string; amount: string; toName?: string }) => Promise<{ txHash: string }>;
  signMessage?: (message: string) => Promise<{ address: string; publicKey: string; signature: string }>;
}

declare global {
  interface Window {
    asentum?: AsentumProvider;
  }
}

/** Reject `work` after `ms` so a silent node cannot freeze a whole page. */
export async function withTimeout<T>(work: Promise<T>, ms: number, label = 'request'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
  });
  try {
    return await Promise.race([work, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Resolve with the work's value, or with `fallback` when it takes too long. */
export async function withDeadline<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  try {
    return await withTimeout(work, ms);
  } catch {
    return fallback;
  }
}

const RPC_MAX_CONCURRENT = 8;
let rpcActive = 0;
const rpcQueue: Array<() => void> = [];
const viewInFlight = new Map<string, Promise<unknown>>();

async function scheduleRpc<T>(fn: () => Promise<T>): Promise<T> {
  if (rpcActive >= RPC_MAX_CONCURRENT) {
    await new Promise<void>((resolve) => rpcQueue.push(resolve));
  }
  rpcActive++;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const is429 = msg.includes('429') || msg.includes('RATE_LIMITED') || msg.includes('slow down');
        if (!is429 || attempt === 2) throw err;
        await new Promise<void>((resolve) => setTimeout(resolve, 600 + attempt * 400));
      }
    }
    throw new Error('unreachable');
  } finally {
    rpcActive--;
    const next = rpcQueue.shift();
    if (next) next();
  }
}

export async function viewContract<T = unknown>(
  contract: string,
  method: string,
  args: unknown[] = [],
  rpcUrl?: string,
): Promise<T> {
  const url = rpcUrl || getConfiguredRpcUrl();
  const hexContract = toHexAddress(contract);
  const hexArgs = ase1ArgsToHex(args).map((a) => (typeof a === 'string' ? a : JSON.stringify(a)));
  const dedupKey = `${url}|${hexContract}|${method}|${hexArgs.join(',')}`;

  const existing = viewInFlight.get(dedupKey);
  if (existing) return existing as Promise<T>;

  const work = scheduleRpc(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(`${url}/view`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contract: hexContract,
          method,
          args: hexArgs,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      throw new Error(
        err instanceof Error && err.name === 'AbortError'
          ? `The Asentum node did not answer ${method} in time.`
          : `The Asentum node could not be reached for ${method}.`,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      throw new Error(`RPC view error (${res.status})`);
    }
    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.reason || `View call ${method} failed`);
    }
    if (typeof data.returnValue === 'string') {
      try {
        return JSON.parse(data.returnValue) as T;
      } catch {
        return data.returnValue as T;
      }
    }
    return data.returnValue as T;
  }).finally(() => {
    viewInFlight.delete(dedupKey);
  });

  viewInFlight.set(dedupKey, work);
  return work;
}

export async function fetchHeads(rpcUrl?: string): Promise<Heads> {
  const client = createClient(rpcUrl);
  return client.getHeads();
}

export async function fetchBalanceWei(address: string, rpcUrl?: string): Promise<bigint> {
  const url = rpcUrl || getConfiguredRpcUrl();
  const res = await fetch(`${url}/balance/${toAse1(address)}`);
  if (!res.ok) throw new Error(`Balance request failed (${res.status})`);
  const data = await res.json();
  return BigInt(data.balance || '0');
}

export async function fetchAccountDetails(address: string, rpcUrl?: string) {
  const client = createClient(rpcUrl);
  return client.getAccount(toAse1(address));
}

async function getContractCodeHex(address: string, tag: string, rpcUrl?: string): Promise<string> {
  const url = rpcUrl || getConfiguredRpcUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getCode',
        params: [toHexAddress(address), tag],
      }),
      signal: controller.signal,
    });
    const json = await res.json();
    return typeof json?.result === 'string' ? json.result : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchContractSource(address: string, rpcUrl?: string): Promise<string> {
  // 'tip' is the canonical tag on Asentum; 'latest' is the fallback for nodes
  // that only implement the Ethereum-compatible one.
  const code = (await getContractCodeHex(address, 'tip', rpcUrl)) || (await getContractCodeHex(address, 'latest', rpcUrl));
  if (!code || code === '0x') return '';
  const hex = code.startsWith('0x') ? code.slice(2) : code;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  // Deployers may gzip the stored source, which starts with the gzip magic.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).text();
    } catch {
      // fall through to the raw decode
    }
  }
  return new TextDecoder().decode(bytes);
}

export async function fetchCronJob(jobId: string, rpcUrl?: string): Promise<CronJobRecord | null> {
  if (!jobId) return null;
  try {
    const raw = await withDeadline(
      viewContract<Record<string, unknown> | null>(CRON_REGISTRY, 'getJob', [String(jobId)], rpcUrl),
      6000,
      null,
    );
    if (!raw || typeof raw !== 'object') return null;
    const rawInterval = Number(raw.intervalSec ?? '0');
    const intervalSec =
      Number.isFinite(rawInterval) && rawInterval >= 1000
        ? String(Math.round(rawInterval / 1000))
        : String(raw.intervalSec ?? '0');
    return {
      id: String(raw.id ?? jobId),
      owner: String(raw.owner ?? ''),
      target: String(raw.target ?? ''),
      method: String(raw.method ?? ''),
      args: Array.isArray(raw.args) ? raw.args : [],
      nextRunAt: String(raw.nextRunAt ?? '0'),
      intervalSec,
      maxRuns: String(raw.maxRuns ?? '0'),
      runs: String(raw.runs ?? '0'),
      gasLimit: String(raw.gasLimit ?? '0'),
      escrow: String(raw.gasEscrow ?? raw.escrow ?? '0'),
      gasSpent: raw.gasSpent != null ? String(raw.gasSpent) : undefined,
    };
  } catch {
    return null;
  }
}

export async function fetchReceipt(hash: string, rpcUrl?: string): Promise<Receipt | null> {
  const client = createClient(rpcUrl);
  return client.getReceipt(hash);
}

export async function waitForConfirmation(
  hash: string,
  callbacks?: {
    onIncluded?: (receipt: Receipt) => void;
    onFinal?: (receipt: Receipt) => void;
    onReorg?: () => void;
  },
  rpcUrl?: string,
): Promise<Receipt> {
  const client = createClient(rpcUrl);
  return client.waitForReceipt(hash, {
    until: 'final',
    timeoutMs: 90_000,
    pollIntervalMs: 1200,
    onIncluded: callbacks?.onIncluded,
    onFinal: callbacks?.onFinal,
    onReorg: callbacks?.onReorg,
  });
}

let cachedHeads: { at: number; value: Heads } | null = null;
let explorerDownUntil = 0;

async function getCachedHeads(client: AsentumClient): Promise<Heads> {
  if (cachedHeads && Date.now() - cachedHeads.at < 3000) {
    return cachedHeads.value;
  }
  const heads = await withTimeout(client.getHeads(), 4000, 'block head request');
  cachedHeads = { at: Date.now(), value: heads };
  return heads;
}

export async function fetchContractEvents(
  contractAddress: string,
  eventName?: string,
  lookbackBlocks = 1200,
  rpcUrl?: string,
) {
  const client = createClient(rpcUrl);
  const topics = eventName ? [sdkEventTopic(eventName)] : undefined;
  // The public gateway frequently never answers an unbounded eth_getLogs call,
  // so the scan is capped by both block range and a hard deadline.
  try {
    const heads = await getCachedHeads(client);
    const toBlock = heads.tip;
    const fromBlock = Math.max(0, toBlock - Math.min(lookbackBlocks, 1500));
    return await withTimeout(
      client.getLogs({
        address: toHexAddress(contractAddress),
        fromBlock,
        toBlock,
        topics,
      }),
      4000,
      'event log scan',
    );
  } catch {
    return [];
  }
}

export async function fetchTokenBalance(tokenAddress: string, ownerAddress: string, rpcUrl?: string): Promise<bigint> {
  try {
    const val = await withDeadline(
      viewContract<string>(tokenAddress, 'balanceOf', [toHexAddress(ownerAddress)], rpcUrl),
      6000,
      '0',
    );
    return BigInt(String(val || '0').replace(/"|'/g, '') || '0');
  } catch {
    return 0n;
  }
}

export interface IndexedContractRow {
  address: string;
  deployer: string;
  deployBlock: number;
  deployTx: string;
  timestamp: number;
  txCount: number;
}

export interface IndexedTxRow {
  hash: string;
  block_number: number;
  timestamp: number;
  from_addr: string;
  to_addr: string | null;
  value: string;
  status?: number | null;
  method?: string | null;
  contract_created?: string | null;
}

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

function explorerApiBase(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/explorer`;
  }
  return `${EXPLORER_URL}/api`;
}

const recentContractsCache = new Map<string, { at: number; value: IndexedContractRow[] }>();
const recentContractsInFlight = new Map<string, Promise<IndexedContractRow[]>>();

export async function fetchRecentContracts(limit = 300, offset = 0): Promise<IndexedContractRow[]> {
  if (Date.now() < explorerDownUntil) return [];
  const key = `${limit}:${offset}`;
  const cached = recentContractsCache.get(key);
  if (cached && Date.now() - cached.at < 30_000) return cached.value;

  const existing = recentContractsInFlight.get(key);
  if (existing) return existing;

  const work = (async () => {
    try {
      const res = await withTimeout(
        fetch(`${explorerApiBase()}/indexer/contracts?limit=${limit}&offset=${offset}`),
        3500,
        'contracts index',
      );
      if (!res.ok) {
        if (res.status >= 500) explorerDownUntil = Date.now() + 60_000;
        return cached?.value ?? [];
      }
      const data = await res.json();
      const list: IndexedContractRow[] = Array.isArray(data?.contracts) ? data.contracts : [];
      const sorted = [...list].sort((a, b) => Number(b.deployBlock || 0) - Number(a.deployBlock || 0));
      recentContractsCache.set(key, { at: Date.now(), value: sorted });
      return sorted;
    } catch {
      explorerDownUntil = Date.now() + 60_000;
      return cached?.value ?? [];
    } finally {
      recentContractsInFlight.delete(key);
    }
  })();

  recentContractsInFlight.set(key, work);
  return work;
}

export async function fetchAddressTxs(address: string, size = 80): Promise<IndexedTxRow[]> {
  if (Date.now() < explorerDownUntil) return [];
  try {
    const hex = toHexAddress(address);
    const res = await withTimeout(
      fetch(`${explorerApiBase()}/indexer/address/${hex}/txs?page=1&size=${size}`),
      3500,
      'address txs',
    );
    if (!res.ok) {
      if (res.status >= 500) explorerDownUntil = Date.now() + 60_000;
      return [];
    }
    const data = await res.json();
    return Array.isArray(data?.rows) ? data.rows : [];
  } catch {
    explorerDownUntil = Date.now() + 60_000;
    return [];
  }
}

export async function fetchAddressTransfers(address: string, size = 100): Promise<IndexedTransferRow[]> {
  if (Date.now() < explorerDownUntil) return [];
  try {
    const hex = toHexAddress(address);
    const res = await withTimeout(
      fetch(`${explorerApiBase()}/indexer/address/${hex}/transfers?page=1&size=${size}`),
      3500,
      'address transfers',
    );
    if (!res.ok) {
      if (res.status >= 500) explorerDownUntil = Date.now() + 60_000;
      return [];
    }
    const data = await res.json();
    return Array.isArray(data?.rows) ? data.rows : [];
  } catch {
    explorerDownUntil = Date.now() + 60_000;
    return [];
  }
}

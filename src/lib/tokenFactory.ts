import {
  AsentumProvider,
  toHexAddress,
  viewContract,
  waitForConfirmation,
} from './asentum';

/**
 * ARC-20 token deployment on Asentum — ported from the previous Strata client.
 *
 * Asentum has no protocol-level token factory: a token is a JavaScript
 * contract. This module deploys the ARC-20 interface from the published
 * standard (name/symbol/decimals/totalSupply/balanceOf/allowance, transfer,
 * approve, transferFrom, Transfer and Approval events, standard storage keys)
 * and mints the entire supply to the deployer in `init`.
 *
 * There is deliberately no owner mint, tax, blacklist or pause. The standard
 * has no description field, so the form does not ask for one.
 */

export const ARC20_SOURCE = `// ARC-20: fixed-supply fungible token.
// Strata token factory · Asentum Request for Comment 20
//
// Storage layout follows the ARC-20 standard:
//   meta:name / meta:symbol / meta:decimals / meta:totalSupply
//   balance:<addr> / allowance:<owner>:<spender>

const ZERO = '0x' + '0'.repeat(40);

function bal(addr) {
  return BigInt(storage.get('balance:' + addr) || '0');
}

({
  init(name, symbol, decimals, initialSupply) {
    assert(!storage.get('meta:name'), 'already initialised');
    assert(typeof name === 'string' && name.length > 0 && name.length <= 64, 'name required (max 64 chars)');
    assert(typeof symbol === 'string' && symbol.length > 0 && symbol.length <= 16, 'symbol required (max 16 chars)');
    const dec = BigInt(decimals);
    assert(dec >= 0n && dec <= 38n, 'decimals out of range');
    const supply = BigInt(initialSupply);
    assert(supply > 0n, 'supply must be positive');
    const sender = String(msg.sender).toLowerCase();

    storage.set('meta:name', name);
    storage.set('meta:symbol', symbol);
    storage.set('meta:decimals', dec.toString());
    storage.set('meta:totalSupply', supply.toString());
    storage.set('balance:' + sender, supply.toString());
    emit('Transfer', { from: ZERO, to: sender, value: supply.toString() });
    return true;
  },

  name() { return storage.get('meta:name') || ''; },
  symbol() { return storage.get('meta:symbol') || ''; },
  decimals() { return storage.get('meta:decimals') || '0'; },
  totalSupply() { return storage.get('meta:totalSupply') || '0'; },

  balanceOf(addr) {
    return storage.get('balance:' + String(addr).toLowerCase()) || '0';
  },

  allowance(owner, spender) {
    return storage.get(
      'allowance:' + String(owner).toLowerCase() + ':' + String(spender).toLowerCase(),
    ) || '0';
  },

  transfer(to, amount) {
    const from = String(msg.sender).toLowerCase();
    const recipient = String(to).toLowerCase();
    assert(recipient !== ZERO, 'transfer to zero address');
    const amt = BigInt(amount);
    assert(amt >= 0n, 'amount must be non-negative');
    const fromBal = bal(from);
    assert(fromBal >= amt, 'insufficient balance');
    storage.set('balance:' + from, (fromBal - amt).toString());
    storage.set('balance:' + recipient, (bal(recipient) + amt).toString());
    emit('Transfer', { from, to: recipient, value: amt.toString() });
    return true;
  },

  approve(spender, amount) {
    const owner = String(msg.sender).toLowerCase();
    const sp = String(spender).toLowerCase();
    const amt = BigInt(amount);
    assert(amt >= 0n, 'amount must be non-negative');
    storage.set('allowance:' + owner + ':' + sp, amt.toString());
    emit('Approval', { owner, spender: sp, value: amt.toString() });
    return true;
  },

  transferFrom(from, to, amount) {
    const owner = String(from).toLowerCase();
    const spender = String(msg.sender).toLowerCase();
    const recipient = String(to).toLowerCase();
    assert(recipient !== ZERO, 'transfer to zero address');
    const amt = BigInt(amount);
    assert(amt >= 0n, 'amount must be non-negative');
    const key = 'allowance:' + owner + ':' + spender;
    const allowed = BigInt(storage.get(key) || '0');
    assert(allowed >= amt, 'allowance exceeded');
    const fromBal = bal(owner);
    assert(fromBal >= amt, 'insufficient balance');
    const next = allowed - amt;
    storage.set(key, next.toString());
    emit('Approval', { owner, spender, value: next.toString() });
    storage.set('balance:' + owner, (fromBal - amt).toString());
    storage.set('balance:' + recipient, (bal(recipient) + amt).toString());
    emit('Transfer', { from: owner, to: recipient, value: amt.toString() });
    return true;
  },
});
`;

export interface Arc20Params {
  name: string;
  symbol: string;
  decimals: number;
  /** Raw integer supply, already scaled by 10^decimals. */
  supplyRaw: string;
}

export interface Arc20Deployment {
  address: string;
  deployTxHash: string;
  initTxHash: string;
}

const DRAFT_KEY = 'strata:token_draft_v1';

export interface TokenDraft {
  address: string;
  deployTxHash: string;
  initTxHash?: string;
  params: Arc20Params;
  owner: string;
  createdAt: number;
  status: 'deployed' | 'initialised';
}

/**
 * A draft is resumed later and its address is the contract that `init` is sent
 * to, so a stored value that no longer looks like a deployment is discarded
 * instead of being replayed.
 */
export function loadTokenDraft(): TokenDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TokenDraft;
    if (!parsed || typeof parsed.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(parsed.address)) {
      return null;
    }
    if (!parsed.params || typeof parsed.params !== 'object') return null;
    let supply: bigint;
    try {
      supply = BigInt(String(parsed.params.supplyRaw));
    } catch {
      return null;
    }
    if (supply <= 0n) return null;
    if (
      !Number.isInteger(parsed.params.decimals) ||
      parsed.params.decimals < 0 ||
      parsed.params.decimals > 18
    ) {
      return null;
    }
    if (typeof parsed.params.name !== 'string' || typeof parsed.params.symbol !== 'string') return null;
    if (typeof parsed.deployTxHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(parsed.deployTxHash)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveTokenDraft(draft: TokenDraft): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable */
  }
}

export function clearTokenDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* storage unavailable */
  }
}

function normalizeParams(params: Arc20Params): Arc20Params {
  const name = params.name.trim();
  const symbol = params.symbol.trim().toUpperCase();
  if (!name) throw new Error('Enter a token name.');
  if (name.length > 64) throw new Error('Token name must be 64 characters or fewer.');
  if (!symbol) throw new Error('Enter a token symbol.');
  if (!/^[A-Z0-9]{1,16}$/.test(symbol)) throw new Error('Symbol must be 1–16 letters or digits.');
  if (!Number.isInteger(params.decimals) || params.decimals < 0 || params.decimals > 18) {
    throw new Error('Decimals must be a whole number between 0 and 18.');
  }
  let supply: bigint;
  try {
    supply = BigInt(params.supplyRaw);
  } catch {
    throw new Error('Supply is not a valid integer.');
  }
  if (supply <= 0n) throw new Error('Supply must be greater than zero.');
  return { name, symbol, decimals: params.decimals, supplyRaw: supply.toString() };
}

/** Deploy the contract only. Recoverable on its own if `init` fails. */
export async function deployArc20(
  provider: AsentumProvider,
  params: Arc20Params,
  onStage?: (stage: string) => void,
): Promise<{ address: string; txHash: string }> {
  normalizeParams(params);
  onStage?.('Confirm the token contract deployment in your wallet');
  const { txHash, contractAddress } = await provider.deployContract({ source: ARC20_SOURCE });
  const receipt = await waitForConfirmation(txHash).catch(() => null);
  if (receipt && !receipt.success) {
    throw new Error('The token contract deployment reverted on chain. No token was created.');
  }
  const raw = contractAddress || receipt?.recipient || '';
  const address = toHexAddress(raw);
  if (!address) {
    throw new Error('The wallet returned no contract address for the deployment.');
  }
  onStage?.('Deployment confirmed.');
  return { address, txHash };
}

/** Initialise a deployed contract and mint the fixed supply to its deployer. */
export async function initArc20(
  provider: AsentumProvider,
  address: string,
  params: Arc20Params,
  onStage?: (stage: string) => void,
): Promise<string> {
  const clean = normalizeParams(params);
  // `init` mints the whole supply to whoever calls it first, and the Asentum
  // runtime exposes no deployer identity, so a third party can initialise a
  // fresh contract before its deployer does (see H-1 in security-audit/).
  // Reading the state before the wallet prompt turns that race into a clear
  // error instead of a reverted transaction the user cannot explain.
  let existingName = '';
  try {
    const current = await viewContract<unknown>(address, 'name', []);
    existingName = typeof current === 'string' ? current.trim() : String(current ?? '');
  } catch {
    // A failed read must not block a legitimate initialisation: `init` is
    // guarded on chain and reverts if the contract already has a name.
  }
  if (existingName) {
    throw new Error(
      `This contract is already initialised as "${existingName}". Either an earlier init() of yours landed, or another account called it first and owns the supply. Verify totalSupply and your balance on the explorer before doing anything else; if the supply is not yours, deploy a new token instead of funding this address.`,
    );
  }
  onStage?.('Confirm the token initialisation in your wallet');
  const res = await provider.callContract({
    to: address,
    method: 'init',
    args: [clean.name, clean.symbol, String(clean.decimals), clean.supplyRaw],
    gasLimit: '1200000',
  });
  onStage?.('Waiting for initialisation to confirm…');
  const receipt = await waitForConfirmation(res.txHash);
  if (!receipt.success) {
    throw new Error('Initialisation reverted. The contract exists but has no supply; retry initialisation.');
  }
  return res.txHash;
}

export interface Arc20Verification {
  name: string;
  symbol: string;
  decimals: string;
  totalSupply: string;
  deployerBalance: string;
}

/** Read the token back from chain state after creation. */
export async function verifyArc20(
  address: string,
  ownerAddress: string,
): Promise<Arc20Verification> {
  const ownerHex = toHexAddress(ownerAddress);
  const [name, symbol, decimals, totalSupply, deployerBalance] = await Promise.all([
    viewContract<unknown>(address, 'name', []).then((v) => String(v ?? '')),
    viewContract<unknown>(address, 'symbol', []).then((v) => String(v ?? '')),
    viewContract<unknown>(address, 'decimals', []).then((v) => String(v ?? '0')),
    viewContract<unknown>(address, 'totalSupply', []).then((v) => String(v ?? '0')),
    viewContract<unknown>(address, 'balanceOf', [ownerHex]).then((v) => String(v ?? '0')),
  ]);
  return { name, symbol, decimals, totalSupply, deployerBalance };
}

export function tokenFactoryError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/reject|denied|cancel|declin/i.test(raw)) return 'The wallet rejected the transaction. Nothing was sent.';
  if (/already initialised/i.test(raw)) return 'This contract was already initialised. Do not initialise it twice.';
  if (/non-JSON|busy|502|504|timed out|network|fetch|no response/i.test(raw)) {
    return 'The Asentum node did not answer. Check the explorer before retrying so a token is not deployed twice.';
  }
  return raw;
}

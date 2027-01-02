import { useEffect, useMemo, useState } from 'react';
import { fetchTokenBalance, toHexAddress } from './asentum';

/**
 * Which of the listed tokens the connected wallet actually holds, and how
 * much. Token pickers use it to surface the user's own holdings above the
 * rest of the live market list and to label them with their balance.
 *
 * Balances are cached briefly so switching between the swap, bot, chart and
 * limit-order pages does not re-query the same token over and over.
 */

const CACHE_TTL_MS = 120_000;
const BATCH_SIZE = 24;

export type TokenBalances = Map<string, bigint>;

const balanceCache = new Map<string, { balance: bigint; at: number }>();
const balanceInFlight = new Map<string, Promise<bigint>>();

function readCachedBalances(tokens: string[], ownerAddress: string): TokenBalances {
  const next: TokenBalances = new Map();
  const now = Date.now();
  for (const token of tokens) {
    const cached = balanceCache.get(`${ownerAddress}:${token}`);
    if (cached && now - cached.at < CACHE_TTL_MS && cached.balance > 0n) {
      next.set(token, cached.balance);
    }
  }
  return next;
}

function fetchBalanceDeduped(token: string, ownerAddress: string): Promise<bigint> {
  const cacheKey = `${ownerAddress}:${token}`;
  const cached = balanceCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return Promise.resolve(cached.balance);
  }
  const existing = balanceInFlight.get(cacheKey);
  if (existing) return existing;

  const work = (async () => {
    let balance = 0n;
    try {
      balance = await fetchTokenBalance(token, ownerAddress);
    } catch {
      balance = 0n;
    }
    balanceCache.set(cacheKey, { balance, at: Date.now() });
    return balance;
  })().finally(() => {
    balanceInFlight.delete(cacheKey);
  });

  balanceInFlight.set(cacheKey, work);
  return work;
}

export function useWalletTokenBalances(
  tokenAddresses: string[],
  ownerAddress: string | null,
): TokenBalances {
  const key = tokenAddresses
    .map((token) => toHexAddress(token))
    .filter(Boolean)
    .sort()
    .join(',');

  const [balances, setBalances] = useState<TokenBalances>(() => {
    if (!ownerAddress || !key) return new Map();
    return readCachedBalances(Array.from(new Set(key.split(','))), ownerAddress);
  });

  useEffect(() => {
    if (!ownerAddress || !key) {
      setBalances(new Map());
      return;
    }

    const tokens = Array.from(new Set(key.split(',')));
    let active = true;

    const seeded = readCachedBalances(tokens, ownerAddress);
    if (seeded.size > 0) {
      setBalances(seeded);
    }

    // Query tokens with known cached balances first so user holdings appear immediately.
    const ordered = [
      ...tokens.filter((t) => seeded.has(t)),
      ...tokens.filter((t) => !seeded.has(t)),
    ];

    (async () => {
      const next: TokenBalances = new Map(seeded);
      for (let i = 0; i < ordered.length; i += BATCH_SIZE) {
        const batch = ordered.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map((token) => fetchBalanceDeduped(token, ownerAddress)),
        );
        if (!active) return;
        let changed = false;
        batch.forEach((token, idx) => {
          if (results[idx] > 0n) {
            if (next.get(token) !== results[idx]) changed = true;
            next.set(token, results[idx]);
          } else if (next.has(token)) {
            next.delete(token);
            changed = true;
          }
        });
        if (changed) {
          setBalances(new Map(next));
        }
      }
      if (active) setBalances(new Map(next));
    })();

    return () => {
      active = false;
    };
  }, [ownerAddress, key]);

  return balances;
}

/** Just the addresses of held tokens, for ordering lists. */
export function useHeldTokenAddresses(
  tokenAddresses: string[],
  ownerAddress: string | null,
): Set<string> {
  const balances = useWalletTokenBalances(tokenAddresses, ownerAddress);
  return useMemo(() => new Set(balances.keys()), [balances]);
}

/** Reads a held balance in the normalized address format used as the map key. */
export function heldBalanceOf(
  balances: TokenBalances,
  address: string,
): bigint | undefined {
  return balances.get(toHexAddress(address));
}

/** Stable sort: wallet holdings first, original order otherwise. */
export function sortHeldFirst<T>(
  items: T[],
  getAddress: (item: T) => string,
  held: { has(address: string): boolean },
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      isHeld: held.has(toHexAddress(getAddress(item))),
    }))
    .sort((a, b) => Number(b.isHeld) - Number(a.isHeld) || a.index - b.index)
    .map(({ item }) => item);
}

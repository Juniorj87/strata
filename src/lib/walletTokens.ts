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

const CACHE_TTL_MS = 30_000;
const BATCH_SIZE = 6;

export type TokenBalances = Map<string, bigint>;

const balanceCache = new Map<string, { balance: bigint; at: number }>();

export function useWalletTokenBalances(
  tokenAddresses: string[],
  ownerAddress: string | null,
): TokenBalances {
  const [balances, setBalances] = useState<TokenBalances>(() => new Map());
  const key = tokenAddresses
    .map((token) => toHexAddress(token))
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!ownerAddress || !key) {
      setBalances(new Map());
      return;
    }

    const tokens = Array.from(new Set(key.split(',')));
    let active = true;

    (async () => {
      const next: TokenBalances = new Map();
      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        const batch = tokens.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map(async (token) => {
            const cacheKey = `${ownerAddress}:${token}`;
            const cached = balanceCache.get(cacheKey);
            if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.balance;
            let balance = 0n;
            try {
              balance = await fetchTokenBalance(token, ownerAddress);
            } catch {
              // A token whose contract does not answer is simply not held.
              balance = 0n;
            }
            balanceCache.set(cacheKey, { balance, at: Date.now() });
            return balance;
          }),
        );
        if (!active) return;
        batch.forEach((token, idx) => {
          if (results[idx] > 0n) next.set(token, results[idx]);
        });
      }
      if (active) setBalances(next);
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

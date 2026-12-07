import { useEffect, useState } from 'react';
import { fetchTokenBalance, toHexAddress } from './asentum';

/**
 * Which of the listed tokens the connected wallet actually holds. Token
 * pickers use it to surface the user's own holdings above the rest of the
 * live market list.
 *
 * Balances are cached briefly so switching between the swap, bot, chart and
 * limit-order pages does not re-query the same token over and over.
 */

const CACHE_TTL_MS = 30_000;
const BATCH_SIZE = 6;

const balanceCache = new Map<string, { held: boolean; at: number }>();

export function useHeldTokenAddresses(
  tokenAddresses: string[],
  ownerAddress: string | null,
): Set<string> {
  const [held, setHeld] = useState<Set<string>>(() => new Set());
  const key = tokenAddresses
    .map((token) => toHexAddress(token))
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!ownerAddress || !key) {
      setHeld(new Set());
      return;
    }

    const tokens = Array.from(new Set(key.split(',')));
    let active = true;

    (async () => {
      const next = new Set<string>();
      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        const batch = tokens.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map(async (token) => {
            const cacheKey = `${ownerAddress}:${token}`;
            const cached = balanceCache.get(cacheKey);
            if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.held;
            const balance = await fetchTokenBalance(token, ownerAddress);
            const isHeld = balance > 0n;
            balanceCache.set(cacheKey, { held: isHeld, at: Date.now() });
            return isHeld;
          }),
        );
        if (!active) return;
        batch.forEach((token, idx) => {
          if (results[idx]) next.add(token);
        });
      }
      if (active) setHeld(next);
    })();

    return () => {
      active = false;
    };
  }, [ownerAddress, key]);

  return held;
}

/** Stable sort: wallet holdings first, original order otherwise. */
export function sortHeldFirst<T>(
  items: T[],
  getAddress: (item: T) => string,
  held: Set<string>,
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

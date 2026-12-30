import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  type AsentumProvider,
  fetchAddressTxs,
  fetchBalanceWei,
  fetchHeads,
  isValidAddress,
  toAse1,
  toHexAddress,
} from '../lib/asentum';
import { inspectOnChainStrategy } from '../lib/strategies';
import {
  clearTelegramSession,
  createTelegramProvider,
  getTelegramSessionStatus,
  loadSavedTelegramSession,
  saveTelegramSession,
} from '../lib/telegramWallet';

export type WalletMode = 'disconnected' | 'extension' | 'telegram' | 'watch';

export interface ActivityRecord {
  id: string;
  hash: string;
  type: 'deploy' | 'init' | 'fund' | 'swap' | 'stop' | 'withdraw' | 'register' | 'topup';
  description: string;
  contractAddress?: string;
  timestamp: number;
  status: 'pending' | 'included' | 'finalized' | 'failed';
  error?: string;
}

export interface TrackedStrategyEntry {
  address: string;
  template: string;
  pairLabel: string;
  venueName: string;
  createdAt: number;
}

interface WalletContextValue {
  mode: WalletMode;
  canSign: boolean;
  provider: AsentumProvider | null;
  address: string | null;
  addressHex: string | null;
  balanceWei: bigint | null;
  balanceLoading: boolean;
  extensionInstalled: boolean;
  extensionLocked: boolean;
  heads: { tip: number; finalized: number } | null;
  strategies: TrackedStrategyEntry[];
  activities: ActivityRecord[];
  connectExtension: () => Promise<void>;
  connectTelegramSession: (sessionId: string, address: string) => void;
  connectWatchAddress: (addr: string) => void;
  disconnect: () => Promise<void>;
  refreshBalance: () => Promise<void>;
  addTrackedStrategy: (entry: TrackedStrategyEntry) => void;
  removeTrackedStrategy: (addr: string) => void;
  recordActivity: (item: Omit<ActivityRecord, 'id' | 'timestamp'>) => string;
  updateActivityStatus: (hash: string, status: ActivityRecord['status'], error?: string) => void;
  walletModalOpen: boolean;
  setWalletModalOpen: (open: boolean) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

const WATCH_STORAGE_KEY = 'strata.watch.address';
const STRATEGIES_PREFIX = 'strata.strategies.';
const ACTIVITY_PREFIX = 'strata.activity.';

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<WalletMode>('disconnected');
  const [address, setAddress] = useState<string | null>(null);
  const [telegramSessionId, setTelegramSessionId] = useState<string | null>(null);
  const [balanceWei, setBalanceWei] = useState<bigint | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [extensionInstalled, setExtensionInstalled] = useState(false);
  const [extensionLocked, setExtensionLocked] = useState(false);
  const [heads, setHeads] = useState<{ tip: number; finalized: number } | null>(null);
  const [strategies, setStrategies] = useState<TrackedStrategyEntry[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  const loadAccountData = useCallback((addr: string | null) => {
    if (!addr) {
      setStrategies([]);
      setActivities([]);
      return;
    }
    const key = toAse1(addr);
    try {
      const sRaw = window.localStorage.getItem(`${STRATEGIES_PREFIX}${key}`);
      setStrategies(sRaw ? JSON.parse(sRaw) : []);
      const aRaw = window.localStorage.getItem(`${ACTIVITY_PREFIX}${key}`);
      setActivities(aRaw ? JSON.parse(aRaw) : []);
    } catch {
      setStrategies([]);
      setActivities([]);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!address) {
      setBalanceWei(null);
      return;
    }
    setBalanceLoading(true);
    try {
      const bal = await fetchBalanceWei(address);
      setBalanceWei(bal);
    } catch {
      // keep previous balance or null
    } finally {
      setBalanceLoading(false);
    }
  }, [address]);

  // Poll extension availability & heads
  useEffect(() => {
    let cancelled = false;
    const syncHeads = async () => {
      try {
        const h = await fetchHeads();
        if (!cancelled) {
          setHeads({ tip: Number(h.tip), finalized: Number(h.finalized) });
        }
      } catch {
        // ignore transient network glitches
      }
    };
    syncHeads();
    const timer = setInterval(syncHeads, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Detect extension & restore previous session
  useEffect(() => {
    const checkProvider = async () => {
      const prov = typeof window !== 'undefined' ? window.asentum : undefined;
      setExtensionInstalled(Boolean(prov));
      if (prov) {
        try {
          if (prov.isUnlocked) {
            const unlocked = await prov.isUnlocked();
            setExtensionLocked(!unlocked);
          }
          const existing = await prov.getAddress();
          if (existing && isValidAddress(existing)) {
            const ase1 = toAse1(existing);
            setMode('extension');
            setTelegramSessionId(null);
            setAddress(ase1);
            loadAccountData(ase1);
            return;
          }
        } catch {
          // ignore
        }
      }
      // Restore saved Telegram wallet session if still active
      const tg = loadSavedTelegramSession();
      if (tg && isValidAddress(tg.address)) {
        let alive = true;
        try {
          const st = await getTelegramSessionStatus(tg.sessionId);
          alive = st.status === 'connected';
        } catch {
          // Keep session on transient network blips
          alive = true;
        }
        if (alive) {
          const ase1 = toAse1(tg.address);
          setMode('telegram');
          setTelegramSessionId(tg.sessionId);
          setAddress(ase1);
          loadAccountData(ase1);
          return;
        }
        clearTelegramSession();
      }
      // Fallback to saved watch address if any
      try {
        const watch = window.localStorage.getItem(WATCH_STORAGE_KEY);
        if (watch && isValidAddress(watch)) {
          const ase1 = toAse1(watch);
          setMode('watch');
          setTelegramSessionId(null);
          setAddress(ase1);
          loadAccountData(ase1);
        }
      } catch {
        // ignore
      }
    };
    checkProvider();
  }, [loadAccountData]);

  useEffect(() => {
    refreshBalance();
  }, [refreshBalance]);

  // Auto-discover any on-chain strategy contracts deployed by this wallet
  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    const ownerHex = toHexAddress(address);

    const discover = async () => {
      try {
        const txs = await fetchAddressTxs(address, 100);
        if (cancelled) return;
        const created = txs.filter((t) => Boolean(t.contract_created));
        if (created.length === 0) return;

        const knownKey = `${STRATEGIES_PREFIX}${toAse1(address)}`;
        let existing: TrackedStrategyEntry[] = [];
        try {
          const raw = window.localStorage.getItem(knownKey);
          existing = raw ? JSON.parse(raw) : [];
        } catch {
          existing = [];
        }
        const knownAddrs = new Set(existing.map((s) => toHexAddress(s.address)));
        const candidates = created.filter(
          (t) => t.contract_created && !knownAddrs.has(toHexAddress(t.contract_created)),
        );
        if (candidates.length === 0) return;

        const discovered: TrackedStrategyEntry[] = [];
        for (let i = 0; i < candidates.length; i += 4) {
          if (cancelled) return;
          const batch = candidates.slice(i, i + 4);
          const results = await Promise.allSettled(
            batch.map((t) =>
              inspectOnChainStrategy(t.contract_created!, { includeEvents: false, includeSource: false }),
            ),
          );
          results.forEach((res, idx) => {
            if (res.status !== 'fulfilled') return;
            const snap = res.value;
            const isStrategy =
              Boolean(snap.poolId) ||
              Boolean(snap.jobId) ||
              Object.keys(snap.rawStatus || {}).length > 0;
            if (!isStrategy) return;
            if (snap.owner && toHexAddress(snap.owner) !== ownerHex) return;
            const txRow = batch[idx];
            discovered.push({
              address: snap.address,
              template: snap.template || 'custom',
              pairLabel: snap.poolId ? `Pool #${snap.poolId}` : 'Strategy',
              venueName: snap.venueName || 'Asentum',
              createdAt: txRow?.timestamp ? Number(txRow.timestamp) : Date.now(),
            });
          });
        }

        if (!cancelled && discovered.length > 0) {
          setStrategies((prev) => {
            const seen = new Set(prev.map((s) => toHexAddress(s.address)));
            const fresh = discovered.filter((d) => !seen.has(toHexAddress(d.address)));
            if (fresh.length === 0) return prev;
            const next = [...fresh, ...prev];
            try {
              window.localStorage.setItem(knownKey, JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
        }
      } catch {
        // ignore discovery errors
      }
    };

    discover();
    return () => {
      cancelled = true;
    };
  }, [address]);

  const connectExtension = async () => {
    const prov = typeof window !== 'undefined' ? window.asentum : undefined;
    if (!prov) {
      throw new Error(
        'Quantrix browser extension was not detected. Install Quantrix or connect with Telegram Wallet instead.',
      );
    }
    const res = await prov.connect();
    if (!res?.address) throw new Error('Wallet connection did not return an address.');
    const ase1 = toAse1(res.address);
    clearTelegramSession();
    try {
      window.localStorage.removeItem(WATCH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setMode('extension');
    setTelegramSessionId(null);
    setExtensionLocked(false);
    setAddress(ase1);
    loadAccountData(ase1);
    setWalletModalOpen(false);
  };

  const connectTelegramSession = useCallback(
    (sessionId: string, rawAddr: string) => {
      if (!isValidAddress(rawAddr)) {
        throw new Error('Telegram wallet returned an invalid Asentum address.');
      }
      const ase1 = toAse1(rawAddr.trim());
      saveTelegramSession({ sessionId, address: ase1 });
      try {
        window.localStorage.removeItem(WATCH_STORAGE_KEY);
      } catch {
        // ignore
      }
      setMode('telegram');
      setTelegramSessionId(sessionId);
      setAddress(ase1);
      loadAccountData(ase1);
      setWalletModalOpen(false);
    },
    [loadAccountData],
  );

  const connectWatchAddress = (rawAddr: string) => {
    if (!isValidAddress(rawAddr)) {
      throw new Error('Enter a valid Asentum address (ase1... or 0x...)');
    }
    const ase1 = toAse1(rawAddr.trim());
    clearTelegramSession();
    try {
      window.localStorage.setItem(WATCH_STORAGE_KEY, ase1);
    } catch {
      // ignore
    }
    setMode('watch');
    setTelegramSessionId(null);
    setAddress(ase1);
    loadAccountData(ase1);
    setWalletModalOpen(false);
  };

  const disconnect = useCallback(async () => {
    if (mode === 'extension' && window.asentum?.disconnect) {
      try {
        await window.asentum.disconnect();
      } catch {
        // ignore
      }
    }
    clearTelegramSession();
    try {
      window.localStorage.removeItem(WATCH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setMode('disconnected');
    setTelegramSessionId(null);
    setAddress(null);
    setBalanceWei(null);
    setStrategies([]);
    setActivities([]);
  }, [mode]);

  const provider = useMemo<AsentumProvider | null>(() => {
    if (mode === 'extension') {
      return typeof window !== 'undefined' && window.asentum ? window.asentum : null;
    }
    if (mode === 'telegram' && telegramSessionId && address) {
      return createTelegramProvider(telegramSessionId, address, () => {
        void disconnect();
        setWalletModalOpen(true);
      });
    }
    return null;
  }, [mode, telegramSessionId, address, disconnect]);

  const canSign = Boolean(provider) && (mode === 'extension' || mode === 'telegram');

  const addTrackedStrategy = useCallback(
    (entry: TrackedStrategyEntry) => {
      if (!address) return;
      const key = toAse1(address);
      setStrategies((prev) => {
        const cleanAddr = toAse1(entry.address);
        const filtered = prev.filter((s) => toAse1(s.address) !== cleanAddr);
        const next = [{ ...entry, address: cleanAddr }, ...filtered];
        try {
          window.localStorage.setItem(`${STRATEGIES_PREFIX}${key}`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [address],
  );

  const removeTrackedStrategy = useCallback(
    (addr: string) => {
      if (!address) return;
      const key = toAse1(address);
      const cleanAddr = toAse1(addr);
      setStrategies((prev) => {
        const next = prev.filter((s) => toAse1(s.address) !== cleanAddr);
        try {
          window.localStorage.setItem(`${STRATEGIES_PREFIX}${key}`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [address],
  );

  const recordActivity = useCallback(
    (item: Omit<ActivityRecord, 'id' | 'timestamp'>): string => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry: ActivityRecord = { ...item, id, timestamp: Date.now() };
      if (!address) return id;
      const key = toAse1(address);
      setActivities((prev) => {
        const next = [entry, ...prev].slice(0, 100);
        try {
          window.localStorage.setItem(`${ACTIVITY_PREFIX}${key}`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      return id;
    },
    [address],
  );

  const updateActivityStatus = useCallback(
    (hash: string, status: ActivityRecord['status'], error?: string) => {
      if (!address) return;
      const key = toAse1(address);
      setActivities((prev) => {
        const next = prev.map((a) => (a.hash === hash ? { ...a, status, error } : a));
        try {
          window.localStorage.setItem(`${ACTIVITY_PREFIX}${key}`, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [address],
  );

  return (
    <WalletContext.Provider
      value={{
        mode,
        canSign,
        provider,
        address,
        addressHex: address ? toHexAddress(address) : null,
        balanceWei,
        balanceLoading,
        extensionInstalled,
        extensionLocked,
        heads,
        strategies,
        activities,
        connectExtension,
        connectTelegramSession,
        connectWatchAddress,
        disconnect,
        refreshBalance,
        addTrackedStrategy,
        removeTrackedStrategy,
        recordActivity,
        updateActivityStatus,
        walletModalOpen,
        setWalletModalOpen,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider');
  return ctx;
}

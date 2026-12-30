import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { STRATA_HUB } from '../lib/asentum';
import {
  TELEGRAM_BOT_URL,
  TELEGRAM_BOT_USERNAME,
  createTelegramSession,
  getTelegramSessionStatus,
} from '../lib/telegramWallet';

type ModalView = 'select' | 'telegram';

function formatCountdown(expiresAt?: number): string {
  if (!expiresAt) return '';
  const leftSec = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  if (leftSec <= 0) return 'expired';
  const m = Math.floor(leftSec / 60);
  const s = leftSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function WalletSheet() {
  const {
    walletModalOpen,
    setWalletModalOpen,
    extensionInstalled,
    extensionLocked,
    connectExtension,
    connectTelegramSession,
    connectWatchAddress,
  } = useWallet();

  const [view, setView] = useState<ModalView>('select');
  const [watchInput, setWatchInput] = useState('');
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);

  const [tgSessionId, setTgSessionId] = useState<string | null>(null);
  const [tgCode, setTgCode] = useState('');
  const [tgExpiresAt, setTgExpiresAt] = useState<number | undefined>(undefined);
  const [tgBotUsername, setTgBotUsername] = useState(TELEGRAM_BOT_USERNAME);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgTtl, setTgTtl] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const tgBotUrl = tgBotUsername ? `https://t.me/${tgBotUsername}` : TELEGRAM_BOT_URL;

  // Reset modal state whenever it closes
  useEffect(() => {
    if (!walletModalOpen) {
      setView('select');
      setError('');
      setConnecting(false);
      setTgSessionId(null);
      setTgCode('');
      setTgExpiresAt(undefined);
      setTgLoading(false);
      setTgTtl('');
      setCopiedCode(false);
    }
  }, [walletModalOpen]);

  // Countdown timer for Telegram pairing code
  useEffect(() => {
    if (!walletModalOpen || view !== 'telegram' || !tgExpiresAt) {
      setTgTtl('');
      return;
    }
    const update = () => setTgTtl(formatCountdown(tgExpiresAt));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [walletModalOpen, view, tgExpiresAt]);

  // Poll Telegram pairing session until user enters code in @AsentumWalletBot
  useEffect(() => {
    if (!walletModalOpen || view !== 'telegram' || !tgSessionId) return;
    let cancelled = false;
    let inFlight = false;

    const poll = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await getTelegramSessionStatus(tgSessionId);
        if (cancelled) return;
        if (res.status === 'connected' && res.address) {
          connectTelegramSession(tgSessionId, res.address);
          return;
        }
        if (res.status === 'expired' || res.status === 'rejected') {
          setTgTtl('expired');
          setTgSessionId(null);
        }
      } catch {
        // transient network blip — keep polling
      } finally {
        inFlight = false;
      }
    };

    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [walletModalOpen, view, tgSessionId, connectTelegramSession]);

  if (!walletModalOpen) return null;

  const handleClose = () => setWalletModalOpen(false);

  const handleExtension = async () => {
    setError('');
    setConnecting(true);
    try {
      await connectExtension();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Quantrix Wallet.');
    } finally {
      setConnecting(false);
    }
  };

  const startTelegramPairing = async () => {
    setError('');
    setView('telegram');
    setTgLoading(true);
    setTgSessionId(null);
    setTgCode('');
    setTgExpiresAt(undefined);
    setTgTtl('');
    setCopiedCode(false);
    try {
      const session = await createTelegramSession('Strata');
      setTgSessionId(session.sessionId);
      setTgCode(session.code);
      setTgExpiresAt(session.expiresAt);
      setTgBotUsername(session.botUsername || TELEGRAM_BOT_USERNAME);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Telegram wallet pairing.');
    } finally {
      setTgLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (!tgCode) return;
    try {
      await navigator.clipboard.writeText(tgCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleWatch = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      connectWatchAddress(watchInput);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enter a valid ase1... or 0x... address.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-dialog-title"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto border border-black/15 bg-[#F7F5F0] text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]">
        <div className="flex items-center justify-between gap-2 border-b border-black/10 px-4 sm:px-6 py-4 dark:border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {view === 'telegram' && (
              <button
                type="button"
                onClick={() => {
                  setView('select');
                  setError('');
                  setTgSessionId(null);
                }}
                className="p-1 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white shrink-0"
                aria-label="Back to wallet options"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 id="wallet-dialog-title" className="font-display text-base sm:text-lg font-semibold truncate">
              {view === 'telegram' ? 'Pair Telegram Wallet' : 'Connect Asentum Wallet'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white shrink-0"
            aria-label="Close account modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-4 sm:p-6">
          {view === 'select' ? (
            <>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleExtension}
                  disabled={connecting}
                  className="flex w-full items-center justify-between gap-3 border border-transparent bg-[#D9481F] px-4 sm:px-5 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-[#BD3B16] disabled:opacity-50"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Wallet className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {connecting
                        ? 'Connecting Quantrix…'
                        : extensionInstalled
                          ? extensionLocked
                            ? 'Unlock Quantrix Wallet'
                            : 'Quantrix Wallet'
                          : 'Quantrix Wallet'}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-white/85">
                    {extensionInstalled ? 'Detected' : 'Extension'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={startTelegramPairing}
                  disabled={connecting}
                  className="flex w-full items-center justify-between gap-3 border border-black/15 bg-white px-4 sm:px-5 py-3.5 text-left text-sm font-medium text-[#111214] transition-colors hover:border-[#229ED9] hover:bg-[#229ED9]/5 disabled:opacity-50 dark:border-white/15 dark:bg-[#23231F] dark:text-[#F2EFE9] dark:hover:border-[#229ED9]"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Send className="h-4 w-4 shrink-0 text-[#229ED9]" />
                    <span className="truncate">Telegram Wallet</span>
                  </span>
                  <span className="shrink-0 text-xs text-[#57585C] dark:text-neutral-400">
                    6-digit code
                  </span>
                </button>

                <p className="pt-1 text-xs leading-relaxed text-[#57585C] dark:text-neutral-400">
                  Choose Quantrix browser extension on desktop, or pair @{TELEGRAM_BOT_USERNAME} with a 6-digit code on any device. STRATA never sees private keys or recovery phrases.
                </p>
              </div>

              <div className="border-t border-black/10 pt-5 dark:border-white/10">
                <form onSubmit={handleWatch} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="watch-addr-input"
                      className="flex items-center gap-2 text-xs font-medium text-[#111214] dark:text-[#F2EFE9]"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0 text-[#57585C] dark:text-neutral-400" />
                      <span>Inspect Read-Only</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setWatchInput(STRATA_HUB)}
                      className="text-xs text-[#D9481F] hover:underline dark:text-[#EA582B] shrink-0"
                    >
                      Try Strata Hub
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="watch-addr-input"
                      type="text"
                      value={watchInput}
                      onChange={(e) => setWatchInput(e.target.value)}
                      placeholder="ase1... or 0x..."
                      className="min-w-0 flex-1 border border-black/15 bg-white px-3 py-2 font-mono text-xs text-[#111214] placeholder:text-[#57585C]/60 focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#111210] dark:text-[#F2EFE9]"
                    />
                    <button
                      type="submit"
                      className="shrink-0 border border-black/15 bg-white px-4 py-2 text-xs font-medium text-[#111214] hover:bg-black/5 dark:border-white/15 dark:bg-[#23231F] dark:text-[#F2EFE9] dark:hover:bg-white/5"
                    >
                      Inspect
                    </button>
                  </div>
                </form>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm leading-relaxed text-[#57585C] dark:text-neutral-300">
                Open{' '}
                <a
                  href={tgBotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#229ED9] hover:underline"
                >
                  @{tgBotUsername}
                </a>{' '}
                in Telegram, tap <span className="font-semibold text-[#111214] dark:text-white">Connect wallet</span>, and enter this code:
              </p>

              {tgLoading ? (
                <div className="flex items-center justify-center border border-black/10 bg-white py-8 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#111210] dark:text-neutral-400">
                  Generating pairing code…
                </div>
              ) : tgCode ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                    {tgCode.split('').map((digit, idx) => (
                      <span
                        key={idx}
                        className="flex h-12 w-10 sm:h-14 sm:w-12 items-center justify-center border border-black/15 bg-white font-mono text-xl sm:text-2xl font-semibold text-[#111214] dark:border-white/15 dark:bg-[#111210] dark:text-[#F2EFE9]"
                      >
                        {digit}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-[#57585C] dark:text-neutral-400">
                    <span>
                      {tgTtl === 'expired'
                        ? 'Code expired'
                        : tgTtl
                          ? `Expires in ${tgTtl}`
                          : 'Waiting for confirmation in Telegram…'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1 text-[#111214] hover:text-[#D9481F] dark:text-[#F2EFE9] dark:hover:text-[#EA582B]"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#18794E]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy code</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={tgBotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-2 bg-[#229ED9] px-4 py-3 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#1c89be]"
                >
                  <Send className="h-4 w-4 shrink-0" />
                  <span>Open @{tgBotUsername}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={startTelegramPairing}
                  disabled={tgLoading}
                  className="inline-flex items-center justify-center gap-1.5 border border-black/15 bg-white px-4 py-3 text-xs font-medium text-[#111214] hover:bg-black/5 disabled:opacity-50 dark:border-white/15 dark:bg-[#23231F] dark:text-[#F2EFE9] dark:hover:bg-white/5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>New code</span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="border border-[#C22727]/30 bg-[#C22727]/10 px-4 py-3 text-xs text-[#C22727] dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-black/10 pt-4 text-xs text-[#57585C] dark:border-white/10 dark:text-neutral-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#18794E] dark:text-emerald-400" />
            <span>Asentum Testnet (Chain ID 1423) · Non-custodial execution</span>
          </div>
        </div>
      </div>
    </div>
  );
}

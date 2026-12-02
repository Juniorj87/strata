import React, { useState } from 'react';
import { Eye, ShieldCheck, Wallet, X } from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { STRATA_HUB } from '../lib/asentum';

export function WalletSheet() {
  const {
    walletModalOpen,
    setWalletModalOpen,
    extensionInstalled,
    extensionLocked,
    connectExtension,
    connectWatchAddress,
  } = useWallet();

  const [watchInput, setWatchInput] = useState('');
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);

  if (!walletModalOpen) return null;

  const handleExtension = async () => {
    setError('');
    setConnecting(true);
    try {
      await connectExtension();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Asentum Wallet.');
    } finally {
      setConnecting(false);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-dialog-title"
    >
      <div className="w-full max-w-md border border-black/15 bg-[#F7F5F0] text-[#111214] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]">
        <div className="flex items-center justify-between border-b border-black/10 px-6 py-4 dark:border-white/10">
          <h2 id="wallet-dialog-title" className="font-display text-lg font-semibold">
            Connect Asentum Account
          </h2>
          <button
            type="button"
            onClick={() => setWalletModalOpen(false)}
            className="p-1.5 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
            aria-label="Close account modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleExtension}
              disabled={connecting}
              className="flex w-full items-center justify-between border border-transparent bg-[#D9481F] px-5 py-3.5 text-left text-sm font-medium text-white transition-colors hover:bg-[#BD3B16] disabled:opacity-50"
            >
              <span className="flex items-center gap-3">
                <Wallet className="h-4 w-4 shrink-0" />
                <span>
                  {connecting
                    ? 'Connecting wallet…'
                    : extensionInstalled
                      ? extensionLocked
                        ? 'Unlock Asentum Wallet'
                        : 'Connect Asentum Extension'
                      : 'Connect Asentum Wallet'}
                </span>
              </span>
              <span className="text-xs text-white/80">
                {extensionInstalled ? 'Detected' : 'Extension'}
              </span>
            </button>
            <p className="text-xs leading-relaxed text-[#57585C] dark:text-neutral-400">
              Signs contract deployments, strategy funding, and swaps directly in your browser wallet. STRATA never sees private keys or recovery phrases.
            </p>
          </div>

          <div className="border-t border-black/10 pt-5 dark:border-white/10">
            <form onSubmit={handleWatch} className="space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="watch-addr-input"
                  className="flex items-center gap-2 text-xs font-medium text-[#111214] dark:text-[#F2EFE9]"
                >
                  <Eye className="h-3.5 w-3.5 text-[#57585C] dark:text-neutral-400" />
                  <span>Inspect Read-Only (Watch Address)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setWatchInput(STRATA_HUB)}
                  className="text-xs text-[#D9481F] hover:underline dark:text-[#EA582B]"
                >
                  Try Strata Hub
                </button>
              </div>
              <div className="flex gap-2">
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
                  className="border border-black/15 bg-white px-4 py-2 text-xs font-medium text-[#111214] hover:bg-black/5 dark:border-white/15 dark:bg-[#23231F] dark:text-[#F2EFE9] dark:hover:bg-white/5"
                >
                  Inspect
                </button>
              </div>
            </form>
          </div>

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

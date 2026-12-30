import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  Eye,
  LogOut,
  Menu,
  Moon,
  Sparkles,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { StrataEmblem } from '../ui/StrataEmblem';
import { WalletSheet } from '../ui/WalletSheet';
import { AiCopilotDrawer } from '../ui/AiCopilotDrawer';
import { useWallet } from '../context/WalletContext';
import { useTheme } from '../context/ThemeContext';
import { shortAddress } from '../lib/asentum';
import { isAppSubdomain, MAIN_SITE_URL } from '../lib/domains';
import { fetchLivePools, fetchVenueStats } from '../lib/venues';

const WORKSPACE_TABS = [
  { to: '/app', label: 'Bots', end: true },
  { to: '/app/active', label: 'Active', end: false },
  { to: '/app/copy-bots', label: 'Copy Bots', end: false },
  { to: '/app/markets', label: 'Markets', end: false },
  { to: '/app/swap', label: 'Swap', end: false },
  { to: '/app/activity', label: 'History', end: false },
];

const MORE_ITEMS = [
  { to: '/app/charts', label: 'Charts' },
  { to: '/app/limit-orders', label: 'Limit Orders' },
  { to: '/app/create-token', label: 'Create Token' },
  { to: '/app/analytics', label: 'Capital Analytics' },
  { to: '/app/leaderboard', label: 'Leaderboard' },
  { to: '/app/developer', label: 'Contract Studio' },
  { to: '/app/docs', label: 'Guide & Addresses' },
  { to: '/app/settings', label: 'Network & Settings' },
];

export function StudioShell({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const { mode, address, heads, setWalletModalOpen, disconnect } = useWallet();
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => {
    const onOpenAi = () => setAiOpen(true);
    window.addEventListener('strata:open-ai', onOpenAi);
    return () => window.removeEventListener('strata:open-ai', onOpenAi);
  }, []);

  // Pre-warm live pools and venue stats once when entering the studio so
  // switching between Bots, Markets, Charts, Swap, and Limit Orders is instant.
  useEffect(() => {
    void fetchLivePools().catch(() => {});
    void fetchVenueStats().catch(() => {});
  }, []);

  useEffect(() => {
    setMoreOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const tabClass = ({ isActive }: { isActive: boolean }) =>
    `px-2 lg:px-2.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
      isActive
        ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
        : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-[#F2EFE9]'
    }`;

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#111214] dark:bg-[#111210] dark:text-[#F2EFE9] flex flex-col">
      {/* Unified Studio Top Ribbon (No Sidebar) */}
      <header className="sticky top-0 z-40 border-b border-black/10 bg-[#F7F5F0]/95 backdrop-blur-sm dark:border-white/10 dark:bg-[#111210]/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
          <div className="flex items-center gap-3 lg:gap-5 min-w-0">
            {isAppSubdomain() ? (
              <a
                href={MAIN_SITE_URL}
                className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap shrink-0"
                title="Back to stratadex.site"
              >
                <StrataEmblem className="h-5 w-5" />
                <span className="font-display">STRATA</span>
              </a>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap shrink-0"
                title="Back to Home"
              >
                <StrataEmblem className="h-5 w-5" />
                <span className="font-display">STRATA</span>
              </Link>
            )}

            <nav className="hidden md:flex items-center gap-1" aria-label="Workspace views">
              {WORKSPACE_TABS.map((t) => (
                <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
                  {t.label}
                </NavLink>
              ))}

              <div className="relative" ref={moreRef}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((o) => !o)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-[#F2EFE9] whitespace-nowrap"
                >
                  <span>Tools</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {moreOpen && (
                  <div className="absolute left-0 top-full mt-2 w-52 border border-black/15 bg-white py-1.5 shadow-sm dark:border-white/15 dark:bg-[#1A1A17]">
                    {MORE_ITEMS.map((item) => (
                      <Link
                        key={item.to}
                        to={item.to}
                        className="block px-4 py-2 text-xs font-medium text-[#111214] hover:bg-[#EFECE4] dark:text-[#F2EFE9] dark:hover:bg-white/5"
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {heads && (
              <span className="hidden 2xl:inline-block font-mono text-xs text-[#57585C] dark:text-neutral-400 tabular-nums whitespace-nowrap">
                Block {heads.tip.toLocaleString()}
              </span>
            )}

            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 border border-black/15 bg-white px-2.5 py-1.5 text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
              title="Open STRATA AI Copilot"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D9481F]" />
              <span className="hidden sm:inline">AI</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="hidden sm:inline-flex shrink-0 border border-black/15 p-2 text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:text-neutral-400 dark:hover:text-[#F2EFE9]"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {mode === 'disconnected' || !address ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="inline-flex items-center gap-1.5 sm:gap-2 bg-[#D9481F] px-3 py-1.5 sm:px-4 sm:py-2 text-xs font-medium text-white transition-colors hover:bg-[#BD3B16] whitespace-nowrap shrink-0"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Connect</span>
                <span className="hidden sm:inline">Wallet</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setWalletModalOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 sm:gap-2 border border-black/15 bg-white px-2.5 py-1.5 sm:px-3 font-mono text-xs text-[#111214] hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9] dark:hover:bg-white/5 whitespace-nowrap"
                >
                  {mode === 'watch' ? (
                    <Eye className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <Wallet className={`h-3.5 w-3.5 shrink-0 ${mode === 'telegram' ? 'text-[#229ED9]' : 'text-[#D9481F] dark:text-[#EA582B]'}`} />
                  )}
                  <span className="hidden sm:inline">{shortAddress(address)}</span>
                  <span className="sm:hidden">
                    {address.length > 14 ? `${address.slice(0, 7)}...${address.slice(-4)}` : address}
                  </span>
                  {mode === 'watch' && (
                    <span className="hidden sm:inline font-sans text-[11px] text-amber-700 dark:text-amber-400">
                      (Watch)
                    </span>
                  )}
                  {mode === 'telegram' && (
                    <span className="hidden sm:inline font-sans text-[11px] text-[#229ED9]">
                      (TG)
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={disconnect}
                  title="Disconnect wallet"
                  aria-label="Disconnect wallet"
                  className="hidden sm:inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap border border-black/15 p-1.5 2xl:px-2.5 2xl:py-1.5 text-xs font-medium text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:text-neutral-400 dark:hover:text-[#F2EFE9]"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden 2xl:inline">Disconnect</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="inline-flex md:hidden p-2 text-[#111214] dark:text-[#F2EFE9] shrink-0"
              aria-label="Toggle workspace menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-black/10 bg-[#F7F5F0] px-4 py-4 dark:border-white/10 dark:bg-[#111210] md:hidden space-y-3">
            <nav className="flex flex-col gap-1">
              {WORKSPACE_TABS.map((t) => (
                <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
                  {t.label}
                </NavLink>
              ))}
            </nav>
            <div className="border-t border-black/10 pt-3 dark:border-white/10 flex flex-col gap-2">
              {MORE_ITEMS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="px-3 py-1 text-xs font-medium text-[#57585C] dark:text-neutral-400"
                >
                  {item.label}
                </Link>
              ))}
              <button
                type="button"
                onClick={toggleTheme}
                className="flex items-center gap-2 px-3 py-1 text-left text-xs font-medium text-[#111214] dark:text-[#F2EFE9]"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                <span>Switch to {theme === 'light' ? 'Dark' : 'Light'} Mode</span>
              </button>
              {address && (
                <button
                  type="button"
                  onClick={disconnect}
                  className="px-3 py-1 text-left text-xs font-medium text-[#C22727]"
                >
                  Disconnect Account
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>

      <WalletSheet />
      <AiCopilotDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
}

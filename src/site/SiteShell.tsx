import React, { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { StrataEmblem } from '../ui/StrataEmblem';
import { AppLink } from '../ui/AppLink';
import { useTheme } from '../context/ThemeContext';

export function SiteShell({ children }: { children: React.ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const isHome = location.pathname === '/';

  const jumpTo = (id: string) => {
    setMobileOpen(false);
    if (!isHome) return;
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4 ${
      isActive
        ? 'text-[#111214] dark:text-[#F2EFE9] font-semibold'
        : 'text-[#57585C] hover:text-[#111214] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]'
    }`;

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#111214] dark:bg-[#141412] dark:text-[#F2EFE9] flex flex-col transition-colors">
      {/* Strict 3-zone top bar */}
      <header className="sticky top-0 z-40 border-b border-black/15 bg-[#F7F5F0]/95 backdrop-blur-sm dark:border-white/10 dark:bg-[#141412]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] whitespace-nowrap shrink-0"
          >
            <StrataEmblem className="h-5 w-5 text-[#111214] dark:text-[#F2EFE9]" />
            <span className="font-display">STRATA</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#57585C] dark:text-[#A8A49B]">
            {isHome ? (
              <>
                <a
                  href="#benefits"
                  onClick={(e) => {
                    e.preventDefault();
                    jumpTo('benefits');
                  }}
                  className="hover:text-[#111214] dark:hover:text-[#F2EFE9] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Why STRATA
                </a>
                <a
                  href="#capabilities"
                  onClick={(e) => {
                    e.preventDefault();
                    jumpTo('capabilities');
                  }}
                  className="hover:text-[#111214] dark:hover:text-[#F2EFE9] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Bot Capabilities
                </a>
              </>
            ) : (
              <>
                <Link
                  to="/#benefits"
                  className="hover:text-[#111214] dark:hover:text-[#F2EFE9] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Why STRATA
                </Link>
                <Link
                  to="/#capabilities"
                  className="hover:text-[#111214] dark:hover:text-[#F2EFE9] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  Bot Capabilities
                </Link>
              </>
            )}
            <NavLink to="/how-to" className={navLinkClass}>
              How It Works
            </NavLink>
            <NavLink to="/docs" className={navLinkClass}>
              Docs
            </NavLink>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="https://github.com/Juniorj87/strata"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center justify-center border border-black/15 bg-white p-2 text-[#57585C] transition-colors hover:text-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
              aria-label="STRATA on GitHub"
              title="GitHub"
            >
              <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
            </a>

            <a
              href="https://x.com"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center justify-center border border-black/15 bg-white p-2 text-[#57585C] transition-colors hover:text-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
              aria-label="STRATA on X (Twitter)"
              title="X (Twitter)"
            >
              <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>

            <button
              type="button"
              onClick={toggleTheme}
              className="hidden sm:inline-flex items-center justify-center border border-black/15 bg-white p-2 text-[#57585C] transition-colors hover:text-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              title={theme === 'light' ? 'Night theme' : 'Day theme'}
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            <AppLink
              to="/app"
              className="inline-flex items-center justify-center bg-[#D9481F] px-3.5 sm:px-5 py-2 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#BD3B16] whitespace-nowrap shrink-0"
            >
              Open App
            </AppLink>

            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="inline-flex md:hidden items-center justify-center p-2 text-[#111214] hover:bg-black/5 dark:text-[#F2EFE9] dark:hover:bg-white/5"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="border-t border-black/10 bg-[#F7F5F0] px-6 py-4 dark:border-white/10 dark:bg-[#141412] md:hidden">
            <nav className="flex flex-col gap-3 text-sm font-medium text-[#57585C] dark:text-[#A8A49B]">
              <Link to="/#benefits" onClick={() => setMobileOpen(false)} className="py-1">
                Why STRATA
              </Link>
              <Link to="/#capabilities" onClick={() => setMobileOpen(false)} className="py-1">
                Bot Capabilities
              </Link>
              <Link to="/how-to" onClick={() => setMobileOpen(false)} className="py-1">
                How It Works
              </Link>
              <Link to="/docs" onClick={() => setMobileOpen(false)} className="py-1">
                Docs
              </Link>
              <div className="flex items-center gap-3 border-t border-black/10 pt-3 dark:border-white/10">
                <a
                  href="https://github.com/Juniorj87/strata"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111214] dark:text-[#F2EFE9]"
                >
                  <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                  </svg>
                  <span>GitHub</span>
                </a>
                <a
                  href="https://x.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111214] dark:text-[#F2EFE9]"
                >
                  <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                  <span>X (Twitter)</span>
                </a>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="flex items-center gap-2 border-t border-black/10 pt-3 text-left text-xs font-medium text-[#111214] dark:border-white/10 dark:text-[#F2EFE9]"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                <span>{theme === 'light' ? 'Switch to Night Theme' : 'Switch to Day Theme'}</span>
              </button>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-black/15 bg-[#EFECE4] dark:border-white/10 dark:bg-[#10100E]">
        <div className="mx-auto max-w-6xl px-6 py-14">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
            <div className="md:col-span-2">
              <div className="inline-flex items-center gap-2.5 text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                <StrataEmblem className="h-5 w-5 text-[#111214] dark:text-[#F2EFE9]" />
                <span className="font-display">STRATA</span>
              </div>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Autonomous trading bots executed directly on the Asentum blockchain. Define your strategy, retain wallet custody, and step away from the screen.
              </p>
              <div className="mt-4 flex items-center gap-3">
                <a
                  href="https://github.com/Juniorj87/strata"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3 py-1.5 text-xs font-medium text-[#111214] transition-colors hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#F2EFE9]"
                  aria-label="STRATA GitHub repository"
                >
                  <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                  </svg>
                  <span>GitHub</span>
                </a>
                <a
                  href="https://x.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3 py-1.5 text-xs font-medium text-[#111214] transition-colors hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#F2EFE9]"
                  aria-label="STRATA on X (Twitter)"
                >
                  <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                  <span>X (Twitter)</span>
                </a>
              </div>
              <p className="mt-4 text-xs text-[#57585C] dark:text-[#8E8A81]">
                Built for Asentum Testnet (Chain ID 1423). Testnet tokens hold no monetary value.
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">Platform</h3>
              <ul className="mt-3 space-y-2.5 text-sm text-[#57585C] dark:text-[#A8A49B]">
                <li>
                  <AppLink to="/app" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Open App
                  </AppLink>
                </li>
                <li>
                  <Link to="/how-to" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    How Every Bot Works
                  </Link>
                </li>
                <li>
                  <Link to="/docs" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Documentation
                  </Link>
                </li>
                <li>
                  <AppLink to="/app/developer" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Contract Studio
                  </AppLink>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">Asentum Ecosystem</h3>
              <ul className="mt-3 space-y-2.5 text-sm text-[#57585C] dark:text-[#A8A49B]">
                <li>
                  <a href="https://www.asentum.com" target="_blank" rel="noreferrer" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Asentum Network
                  </a>
                </li>
                <li>
                  <a href="https://auras.finance" target="_blank" rel="noreferrer" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Auras AMM
                  </a>
                </li>
                <li>
                  <a href="https://asepad.fun" target="_blank" rel="noreferrer" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    AsePad &amp; AseDex
                  </a>
                </li>
                <li>
                  <a href="https://explorer.asentum.com" target="_blank" rel="noreferrer" className="hover:text-[#111214] dark:hover:text-[#F2EFE9]">
                    Asentum Explorer
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col gap-3 border-t border-black/10 pt-8 text-xs text-[#57585C] dark:border-white/10 dark:text-[#8E8A81] sm:flex-row sm:items-center sm:justify-between">
            <p>
              Automated on-chain execution involves market, liquidity, and smart contract risks. Bots require funded gas escrow to run.
            </p>
            <p className="shrink-0">STRATA on Asentum</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

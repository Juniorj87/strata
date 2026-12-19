import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { WalletProvider } from './context/WalletContext';
import { SiteShell } from './site/SiteShell';
import { StudioShell } from './studio/StudioShell';
import { isAppSubdomain } from './lib/domains';

const LandingPage = lazy(() => import('./site/LandingPage').then((m) => ({ default: m.LandingPage })));
const HowToPage = lazy(() => import('./site/HowToPage').then((m) => ({ default: m.HowToPage })));
const GuideContent = lazy(() => import('./site/GuidePage').then((m) => ({ default: m.GuideContent })));
const ComposePage = lazy(() => import('./studio/ComposePage').then((m) => ({ default: m.ComposePage })));
const ActiveStrategiesPage = lazy(() => import('./studio/ActiveStrategiesPage').then((m) => ({ default: m.ActiveStrategiesPage })));
const StrategyDetailPage = lazy(() => import('./studio/StrategyDetailPage').then((m) => ({ default: m.StrategyDetailPage })));
const CopyBotsPage = lazy(() => import('./studio/CopyBotsPage').then((m) => ({ default: m.CopyBotsPage })));
const MarketsPage = lazy(() => import('./studio/MarketsPage').then((m) => ({ default: m.MarketsPage })));
const ScreenerPage = lazy(() => import('./studio/ScreenerPage').then((m) => ({ default: m.ScreenerPage })));
const SwapPage = lazy(() => import('./studio/SwapPage').then((m) => ({ default: m.SwapPage })));
const LimitOrdersPage = lazy(() => import('./studio/LimitOrdersPage').then((m) => ({ default: m.LimitOrdersPage })));
const CreateTokenPage = lazy(() => import('./studio/CreateTokenPage').then((m) => ({ default: m.CreateTokenPage })));
const HistoryPage = lazy(() => import('./studio/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const AnalyticsPage = lazy(() => import('./studio/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const LeaderboardPage = lazy(() => import('./studio/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })));
const CodeStudioPage = lazy(() => import('./studio/CodeStudioPage').then((m) => ({ default: m.CodeStudioPage })));
const SettingsPage = lazy(() => import('./studio/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function PageFallback() {
  return (
    <div className="p-8 text-xs text-[#57585C] dark:text-neutral-400">
      Loading view…
    </div>
  );
}

function ScrollHandler() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const id = hash.slice(1);
      const timer = setTimeout(() => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return () => clearTimeout(timer);
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);

  return null;
}

export default function App() {
  const appSubdomain = isAppSubdomain();

  return (
    <ThemeProvider>
      <WalletProvider>
        <BrowserRouter>
          <ScrollHandler />
          <Suspense fallback={<PageFallback />}>
            <Routes>
            {/* Public STRATA Website (or Studio root on app.stratadex.site) */}
            <Route
              path="/"
              element={
                appSubdomain ? (
                  <StudioShell>
                    <ComposePage />
                  </StudioShell>
                ) : (
                  <LandingPage />
                )
              }
            />
            <Route path="/how-to" element={<HowToPage />} />
            <Route
              path="/docs"
              element={
                appSubdomain ? (
                  <StudioShell>
                    <GuideContent embedded />
                  </StudioShell>
                ) : (
                  <SiteShell>
                    <GuideContent />
                  </SiteShell>
                )
              }
            />

            {appSubdomain && (
              <>
                <Route path="/create" element={<StudioShell><ComposePage /></StudioShell>} />
                <Route path="/active" element={<StudioShell><ActiveStrategiesPage /></StudioShell>} />
                <Route path="/my-strategies" element={<StudioShell><ActiveStrategiesPage /></StudioShell>} />
                <Route path="/strategy/:address" element={<StudioShell><StrategyDetailPage /></StudioShell>} />
                <Route path="/copy-bots" element={<StudioShell><CopyBotsPage /></StudioShell>} />
                <Route path="/charts" element={<StudioShell><ScreenerPage /></StudioShell>} />
                <Route path="/markets" element={<StudioShell><MarketsPage /></StudioShell>} />
                <Route path="/swap" element={<StudioShell><SwapPage /></StudioShell>} />
                <Route path="/limit-orders" element={<StudioShell><LimitOrdersPage /></StudioShell>} />
                <Route path="/create-token" element={<StudioShell><CreateTokenPage /></StudioShell>} />
                <Route path="/activity" element={<StudioShell><HistoryPage /></StudioShell>} />
                <Route path="/analytics" element={<StudioShell><AnalyticsPage /></StudioShell>} />
                <Route path="/leaderboard" element={<StudioShell><LeaderboardPage /></StudioShell>} />
                <Route path="/developer" element={<StudioShell><CodeStudioPage /></StudioShell>} />
                <Route path="/settings" element={<StudioShell><SettingsPage /></StudioShell>} />
              </>
            )}

            {/* STRATA Trading Studio */}
            <Route
              path="/app"
              element={
                <StudioShell>
                  <ComposePage />
                </StudioShell>
              }
            />
            <Route
              path="/app/create"
              element={
                <StudioShell>
                  <ComposePage />
                </StudioShell>
              }
            />
            <Route
              path="/app/active"
              element={
                <StudioShell>
                  <ActiveStrategiesPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/my-strategies"
              element={
                <StudioShell>
                  <ActiveStrategiesPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/strategies"
              element={<Navigate to="/app" replace />}
            />
            <Route
              path="/app/strategy/:address"
              element={
                <StudioShell>
                  <StrategyDetailPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/copy-bots"
              element={
                <StudioShell>
                  <CopyBotsPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/charts"
              element={
                <StudioShell>
                  <ScreenerPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/markets"
              element={
                <StudioShell>
                  <MarketsPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/swap"
              element={
                <StudioShell>
                  <SwapPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/limit-orders"
              element={
                <StudioShell>
                  <LimitOrdersPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/create-token"
              element={
                <StudioShell>
                  <CreateTokenPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/activity"
              element={
                <StudioShell>
                  <HistoryPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/analytics"
              element={
                <StudioShell>
                  <AnalyticsPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/leaderboard"
              element={
                <StudioShell>
                  <LeaderboardPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/developer"
              element={
                <StudioShell>
                  <CodeStudioPage />
                </StudioShell>
              }
            />
            <Route
              path="/app/docs"
              element={
                <StudioShell>
                  <GuideContent embedded />
                </StudioShell>
              }
            />
            <Route
              path="/app/settings"
              element={
                <StudioShell>
                  <SettingsPage />
                </StudioShell>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </WalletProvider>
    </ThemeProvider>
  );
}

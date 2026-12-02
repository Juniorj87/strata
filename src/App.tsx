import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { WalletProvider } from './context/WalletContext';
import { SiteShell } from './site/SiteShell';
import { LandingPage } from './site/LandingPage';
import { HowToPage } from './site/HowToPage';
import { GuideContent } from './site/GuidePage';
import { StudioShell } from './studio/StudioShell';
import { ComposePage } from './studio/ComposePage';
import { ActiveStrategiesPage } from './studio/ActiveStrategiesPage';
import { StrategyDetailPage } from './studio/StrategyDetailPage';
import { MarketsPage } from './studio/MarketsPage';
import { ScreenerPage } from './studio/ScreenerPage';
import { SwapPage } from './studio/SwapPage';
import { LimitOrdersPage } from './studio/LimitOrdersPage';
import { CreateTokenPage } from './studio/CreateTokenPage';
import { HistoryPage } from './studio/HistoryPage';
import { AnalyticsPage } from './studio/AnalyticsPage';
import { LeaderboardPage } from './studio/LeaderboardPage';
import { CodeStudioPage } from './studio/CodeStudioPage';
import { SettingsPage } from './studio/SettingsPage';
import { isAppSubdomain } from './lib/domains';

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
        </BrowserRouter>
      </WalletProvider>
    </ThemeProvider>
  );
}

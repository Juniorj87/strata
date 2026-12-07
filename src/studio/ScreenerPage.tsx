import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  ChevronDown,
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer,
  Percent,
  RefreshCw,
  Ruler,
  Search,
  Trash2,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import {
  CandleBar,
  CandleSource,
  fetchLivePools,
  fetchPoolCandlesWithFallback,
  fetchPoolTrades,
  MarketPool,
  PoolTrade,
} from '../lib/venues';
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatAseAmount,
  formatTokenUnits,
  shortAddress,
} from '../lib/asentum';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import { heldBalanceOf, sortHeldFirst, TokenBalances, useWalletTokenBalances } from '../lib/walletTokens';

type Timeframe = '5m' | '15m' | '1h';
type ChartViewMode = 'candles' | 'depth';
type DrawingTool = 'cursor' | 'hline' | 'trendline' | 'fib' | 'measure';

interface ChartPoint {
  time: number;
  price: number;
}

type ChartDrawing =
  | { id: string; kind: 'hline'; price: number }
  | { id: string; kind: 'trendline'; p1: ChartPoint; p2: ChartPoint }
  | { id: string; kind: 'fib'; p1: ChartPoint; p2: ChartPoint }
  | { id: string; kind: 'measure'; p1: ChartPoint; p2: ChartPoint };

const DRAWINGS_STORAGE_KEY = 'strata.chart.drawings.v1';

function formatPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val < 0.0001) return val.toExponential(3);
  if (val < 0.01) return val.toFixed(6);
  if (val < 1) return val.toFixed(5);
  return val.toFixed(4);
}

function formatCompactAse(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(2)}K`;
  if (val >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

function formatTimeShort(unixSec: number): string {
  if (!unixSec) return '';
  const d = new Date(unixSec * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

function formatTimeAgo(tsMs: number): string {
  if (!tsMs) return '—';
  const diff = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function aggregateCandles(candles: CandleBar[], tf: Timeframe): CandleBar[] {
  if (candles.length === 0 || tf === '5m') return candles;
  const bucketSec = tf === '15m' ? 900 : 3600;
  const map = new Map<number, CandleBar>();
  for (const c of candles) {
    const bTime = Math.floor(c.time / bucketSec) * bucketSec;
    const existing = map.get(bTime);
    if (!existing) {
      map.set(bTime, { ...c, time: bTime });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
      existing.trades += c.trades;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

interface DepthPoint {
  aseSize: number;
  buyImpactPct: number;
  sellImpactPct: number;
}

function computeAmmDepthCurve(pool: MarketPool): DepthPoint[] {
  const aseReserve = Number(BigInt(pool.reserveNativeWei)) / 1e18;
  const feeMult = 1 - Number(pool.feeBps || '30') / 10000;
  if (!Number.isFinite(aseReserve) || aseReserve <= 0) return [];
  const maxTestAse = Math.max(50, Math.min(aseReserve * 0.45, 5000));
  const steps = 16;
  const points: DepthPoint[] = [];
  for (let i = 1; i <= steps; i++) {
    const dx = (maxTestAse * i) / steps;
    const dxEff = dx * feeMult;
    // Constant product slippage: buy moves price up by (dx / (R + dx)), sell moves price down
    const buySlip = ((aseReserve + dxEff) / aseReserve - 1) * 100;
    const sellSlip = (1 - aseReserve / (aseReserve + dxEff)) * 100;
    points.push({
      aseSize: dx,
      buyImpactPct: buySlip,
      sellImpactPct: sellSlip,
    });
  }
  return points;
}

export function ScreenerPage() {
  const { theme } = useTheme();
  const { address } = useWallet();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPoolParam = searchParams.get('pool') || '';

  const [pools, setPools] = useState<MarketPool[]>([]);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [venueFilter, setVenueFilter] = useState<'all' | 'asedex' | 'auras'>('all');
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState(initialPoolParam);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const pairMenuRef = useRef<HTMLDivElement>(null);

  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [candleSource, setCandleSource] = useState<CandleSource>('indexed');
  const [candleSourceVenue, setCandleSourceVenue] = useState<'auras' | 'asedex' | null>(null);
  const [trades, setTrades] = useState<PoolTrade[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [viewMode, setViewMode] = useState<ChartViewMode>('candles');
  const [showSma, setShowSma] = useState(true);
  const [showEma, setShowEma] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRangeLines, setShowRangeLines] = useState(true);
  const [expandedChart, setExpandedChart] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Interactive technical analysis drawing tools (persisted per pool)
  const [activeTool, setActiveTool] = useState<DrawingTool>('cursor');
  const [draftPoint, setDraftPoint] = useState<ChartPoint | null>(null);
  const [hoverPoint, setHoverPoint] = useState<ChartPoint | null>(null);
  const [drawingsByPool, setDrawingsByPool] = useState<Record<string, ChartDrawing[]>>(() => {
    try {
      const raw = window.localStorage.getItem(DRAWINGS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Chart navigation: `zoom` scales how many candles are visible and
  // `windowEnd` is the exclusive index of the right edge of the window.
  const [zoom, setZoom] = useState(1);
  const [windowEnd, setWindowEnd] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; end: number; moved: boolean } | null>(null);

  const loadPools = async () => {
    setPoolsLoading(true);
    try {
      const list = await fetchLivePools();
      setPools(list);
      if (list.length > 0) {
        if (initialPoolParam && list.some((p) => `${p.venue}:${p.id}` === initialPoolParam)) {
          setSelectedKey(initialPoolParam);
        } else if (!selectedKey || !list.some((p) => `${p.venue}:${p.id}` === selectedKey)) {
          setSelectedKey(`${list[0].venue}:${list[0].id}`);
        }
      }
    } finally {
      setPoolsLoading(false);
    }
  };

  useEffect(() => {
    loadPools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredPools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pools.filter((p) => {
      if (venueFilter !== 'all' && p.venue !== venueFilter) return false;
      if (!q) return true;
      return (
        p.symbol.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.tokenAddress.toLowerCase().includes(q) ||
        p.id === q
      );
    });
  }, [pools, venueFilter, query]);

  const selectedPool: MarketPool | null = useMemo(() => {
    return pools.find((p) => `${p.venue}:${p.id}` === selectedKey) || filteredPools[0] || null;
  }, [pools, selectedKey, filteredPools]);

  const heldTokenAddresses = useMemo(
    () => pools.map((pool) => pool.tokenAddress),
    [pools],
  );
  const balances = useWalletTokenBalances(heldTokenAddresses, address);
  // Wallet holdings first in the pair dropdown; the chart still keeps the
  // currently selected pool untouched.
  const orderedPools = useMemo(
    () => sortHeldFirst(filteredPools, (pool) => pool.tokenAddress, balances),
    [filteredPools, balances],
  );

  const loadSelectedChart = async (
    pool: MarketPool,
    poolList: MarketPool[] = pools,
    options: { silent?: boolean } = {},
  ) => {
    if (!options.silent) {
      setChartLoading(true);
      setHoverIdx(null);
      setDraftPoint(null);
    }
    try {
      const [{ candles: c, source, sourceVenue }, t] = await Promise.all([
        fetchPoolCandlesWithFallback(pool, poolList),
        fetchPoolTrades(pool.ammAddress, pool.id, 30),
      ]);
      setCandles(c);
      setCandleSource(source);
      setCandleSourceVenue(sourceVenue ?? null);
      setTrades(t);
      setLastUpdated(Date.now());
      if (!options.silent) setViewMode('candles');
    } catch {
      // Keep the last good chart if a refresh fails; the next tick retries.
    } finally {
      if (!options.silent) setChartLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedPool) return;
    loadSelectedChart(selectedPool, pools);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPool?.venue, selectedPool?.id]);

  // Live refresh: candles, trades and pool reserves kept a minute behind at
  // most, without flashing the loading overlay or resetting the zoom.
  useEffect(() => {
    if (!selectedPool) return;
    const { venue, id } = selectedPool;
    const timer = window.setInterval(async () => {
      try {
        const list = await fetchLivePools();
        setPools(list);
        const fresh = list.find((p) => p.venue === venue && p.id === id) || selectedPool;
        await loadSelectedChart(fresh, list, { silent: true });
      } catch {
        // Network hiccup: the next tick tries again.
      }
    }, 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPool?.venue, selectedPool?.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAWINGS_STORAGE_KEY, JSON.stringify(drawingsByPool));
    } catch {
      // ignore storage errors
    }
  }, [drawingsByPool]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoint(null);
        setActiveTool('cursor');
        setPairMenuOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (pairMenuRef.current && !pairMenuRef.current.contains(e.target as Node)) {
        setPairMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  const currentPoolKey = selectedPool ? `${selectedPool.venue}:${selectedPool.id}` : '';
  const currentDrawings = currentPoolKey ? drawingsByPool[currentPoolKey] || [] : [];

  const addDrawing = (drawing: ChartDrawing) => {
    if (!currentPoolKey) return;
    setDrawingsByPool((prev) => ({
      ...prev,
      [currentPoolKey]: [...(prev[currentPoolKey] || []), drawing],
    }));
  };

  const undoDrawing = () => {
    if (!currentPoolKey) return;
    setDrawingsByPool((prev) => {
      const list = prev[currentPoolKey] || [];
      if (list.length === 0) return prev;
      return { ...prev, [currentPoolKey]: list.slice(0, -1) };
    });
  };

  const clearDrawings = () => {
    if (!currentPoolKey) return;
    setDrawingsByPool((prev) => ({ ...prev, [currentPoolKey]: [] }));
    setDraftPoint(null);
  };

  const handleSelectPool = (pool: MarketPool) => {
    const key = `${pool.venue}:${pool.id}`;
    setSelectedKey(key);
    setSearchParams({ pool: key });
  };

  const bars = useMemo(() => aggregateCandles(candles, timeframe).slice(-72), [candles, timeframe]);
  const depthPoints = useMemo(() => (selectedPool ? computeAmmDepthCurve(selectedPool) : []), [selectedPool]);

  // Visible slice of the candle window after zooming / panning.
  const totalBars = bars.length;
  // Low-activity pools can produce only two or three candles; allow the window
  // to shrink below that so the wheel still visibly zooms those charts.
  const minVisible = totalBars <= 4 ? Math.max(1, totalBars - 1) : 4;
  const visibleCount = Math.max(
    minVisible,
    Math.min(totalBars || 1, Math.ceil(totalBars / Math.max(1, zoom))),
  );
  const viewEnd = Math.max(visibleCount, Math.min(totalBars, windowEnd ?? totalBars));
  const viewStart = Math.max(0, viewEnd - visibleCount);
  const visibleBars = useMemo(() => bars.slice(viewStart, viewEnd), [bars, viewStart, viewEnd]);
  const canNavigate = viewMode === 'candles' && totalBars > minVisible;

  const resetView = () => {
    setZoom(1);
    setWindowEnd(null);
    setHoverIdx(null);
  };

  const zoomBy = (factor: number) => {
    if (viewMode !== 'candles' || !canNavigate) return;
    const targetCount =
      factor > 1
        ? Math.max(minVisible, Math.floor(visibleCount / factor))
        : Math.min(totalBars, Math.ceil(visibleCount / factor));
    if (targetCount === visibleCount) return;
    setZoom(Math.max(1, totalBars / targetCount));
    setWindowEnd(null);
    setHoverIdx(null);
  };

  useEffect(() => {
    resetView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPool?.venue, selectedPool?.id, timeframe]);

  const chartStats = useMemo(() => {
    const aseReserve = selectedPool ? Number(BigInt(selectedPool.reserveNativeWei)) / 1e18 : 0;
    const buyTrades = trades.filter((t) => t.side === 'buy').length;
    const sellTrades = trades.filter((t) => t.side === 'sell').length;
    const buyRatioPct = trades.length > 0 ? (buyTrades / trades.length) * 100 : null;
    const avgTradeAse =
      trades.length > 0
        ? trades.reduce((sum, t) => sum + t.aseAmount, 0) / trades.length
        : 0;
    const slip25Ase = aseReserve > 0 ? ((aseReserve + 25) / aseReserve - 1) * 100 : 0;

    if (bars.length === 0) {
      return {
        changePct: null as number | null,
        rangeSpreadPct: null as number | null,
        periodHigh: null as number | null,
        periodLow: null as number | null,
        totalTradesInBars: 0,
        buyTrades,
        sellTrades,
        buyRatioPct,
        avgTradeAse,
        slip25Ase,
        aseReserve,
      };
    }

    const first = bars[0].open;
    const last = bars[bars.length - 1].close;
    const periodHigh = Math.max(...bars.map((b) => b.high));
    const periodLow = Math.min(...bars.map((b) => b.low));
    const changePct = first > 0 ? ((last - first) / first) * 100 : 0;
    const rangeSpreadPct = periodLow > 0 ? ((periodHigh - periodLow) / periodLow) * 100 : 0;
    const totalTradesInBars = bars.reduce((s, b) => s + b.trades, 0);

    return {
      changePct,
      rangeSpreadPct,
      periodHigh,
      periodLow,
      totalTradesInBars,
      buyTrades,
      sellTrades,
      buyRatioPct,
      avgTradeAse,
      slip25Ase,
      aseReserve,
    };
  }, [bars, trades, selectedPool]);

  const botRecommendations = useMemo(() => {
    if (!selectedPool) return [];
    const recs: {
      strategyId: string;
      name: string;
      reason: string;
    }[] = [];

    const spread = chartStats.rangeSpreadPct;
    const chg = chartStats.changePct;
    const slip = chartStats.slip25Ase;

    if (spread !== null && spread >= 4) {
      recs.push({
        strategyId: 'grid',
        name: 'Grid Trading',
        reason: `Observed ${spread.toFixed(1)}% high–low price band across recent candles — suited to spaced buy/sell grid levels.`,
      });
    } else {
      recs.push({
        strategyId: 'dca',
        name: 'DCA Accumulation',
        reason: `Allocate ASE gradually into ${selectedPool.symbol} over timed intervals without mistiming entry.`,
      });
    }

    if (chg !== null && chg <= -2) {
      recs.push({
        strategyId: 'mean-reversion',
        name: 'Mean Reversion',
        reason: `Price moved ${chg.toFixed(1)}% over the chart window — buy dips automatically when spot diverges below rolling average.`,
      });
    } else if (chg !== null && chg >= 3) {
      recs.push({
        strategyId: 'scale',
        name: 'Scale Out Ladder',
        reason: `Up +${chg.toFixed(1)}% in the active chart window — lock gains across ascending take-profit rungs.`,
      });
    } else {
      recs.push({
        strategyId: 'momentum-trader',
        name: 'Momentum Bot',
        reason: `Monitor cumulative TWAP drift on ${selectedPool.symbol} and execute automatically once a breakout threshold is crossed.`,
      });
    }

    if (slip > 1.5 || chartStats.aseReserve < 1500) {
      recs.push({
        strategyId: 'twap',
        name: 'TWAP Slicer',
        reason: `25 ASE order impacts pool by ~${slip.toFixed(2)}% — slicing orders across 5-minute intervals cuts slippage.`,
      });
    } else {
      recs.push({
        strategyId: 'risk-managed',
        name: 'Risk-Managed Exit',
        reason: `Deep pool (${chartStats.aseReserve.toFixed(0)} ASE reserve) supports automated stop-loss, take-profit, and trailing drawdown protection.`,
      });
    }

    return recs;
  }, [selectedPool, chartStats]);

  // Draw Interactive Canvas Chart (OHLCV Candles OR AMM Slippage Depth)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width);
    const height = Math.max(260, rect.height);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isDark = theme === 'dark';
    const bg = isDark ? '#141412' : '#FCFBF8';
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(17,18,20,0.07)';
    const textColor = isDark ? '#8E8A81' : '#57585C';
    const upColor = isDark ? '#27B376' : '#18794E';
    const downColor = isDark ? '#EA582B' : '#D9481F';
    const smaColor = isDark ? '#E5A93B' : '#B45309';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const padLeft = 14;
    const padRight = 78;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (viewMode === 'depth' || visibleBars.length === 0) {
      if (depthPoints.length === 0) return;
      const maxImpact = Math.max(1, ...depthPoints.map((d) => d.buyImpactPct));
      const maxAse = depthPoints[depthPoints.length - 1].aseSize;

      // Grid lines
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillStyle = textColor;
      ctx.textAlign = 'left';

      for (let g = 0; g <= 4; g++) {
        const y = padTop + (plotH * g) / 4;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        const pctVal = maxImpact * (1 - g / 4);
        ctx.fillText(`+${pctVal.toFixed(1)}%`, padLeft + plotW + 8, y + 4);
      }

      // Draw Buy Price Impact Curve
      ctx.beginPath();
      depthPoints.forEach((pt, idx) => {
        const x = padLeft + (pt.aseSize / maxAse) * plotW;
        const y = padTop + plotH - (pt.buyImpactPct / maxImpact) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = upColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw Sell Price Impact Curve
      ctx.beginPath();
      depthPoints.forEach((pt, idx) => {
        const x = padLeft + (pt.aseSize / maxAse) * plotW;
        const y = padTop + plotH - (pt.sellImpactPct / maxImpact) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = downColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // X-axis labels
      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      [0.25, 0.5, 0.75, 1].forEach((f) => {
        const x = padLeft + plotW * f;
        ctx.fillText(`${Math.round(maxAse * f)} ASE`, x, height - 8);
      });
      return;
    }

    // OHLCV Candle Mode
    const priceH = plotH * 0.76;
    const volTop = padTop + priceH + 10;
    const volH = plotH * 0.24 - 10;

    const minLow = Math.min(...visibleBars.map((b) => b.low));
    const maxHigh = Math.max(...visibleBars.map((b) => b.high));
    const priceSpan = maxHigh - minLow || maxHigh * 0.04 || 1e-6;
    const pMin = minLow - priceSpan * 0.08;
    const pMax = maxHigh + priceSpan * 0.08;
    const pRange = pMax - pMin || 1e-6;
    const maxVol = Math.max(0.0001, ...visibleBars.map((b) => b.volume));

    const yForPrice = (p: number) => padTop + priceH - ((p - pMin) / pRange) * priceH;

    // Horizontal grid & price axis
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';

    for (let g = 0; g <= 4; g++) {
      const y = padTop + (priceH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      const val = pMax - (pRange * g) / 4;
      ctx.fillText(formatPrice(val), padLeft + plotW + 8, y + 4);
    }

    // Range high/low dashed lines
    if (showRangeLines) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isDark ? 'rgba(242,239,233,0.22)' : 'rgba(17,18,20,0.22)';
      const yHi = yForPrice(maxHigh);
      const yLo = yForPrice(minLow);
      ctx.beginPath();
      ctx.moveTo(padLeft, yHi);
      ctx.lineTo(padLeft + plotW, yHi);
      ctx.moveTo(padLeft, yLo);
      ctx.lineTo(padLeft + plotW, yLo);
      ctx.stroke();
      ctx.restore();
    }

    const stepW = plotW / Math.max(visibleBars.length, 1);
    const candleW = Math.max(2, Math.min(18, stepW * 0.65));

    // Draw candles & volume bars
    visibleBars.forEach((bar, i) => {
      const cx = padLeft + stepW * i + stepW / 2;
      const isUp = bar.close >= bar.open;
      const color = isUp ? upColor : downColor;

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, yForPrice(bar.high));
      ctx.lineTo(cx, yForPrice(bar.low));
      ctx.stroke();

      // Body
      const yOpen = yForPrice(bar.open);
      const yClose = yForPrice(bar.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);

      // Volume bar
      const vh = Math.max(1, (bar.volume / maxVol) * volH);
      ctx.globalAlpha = 0.35;
      ctx.fillRect(cx - candleW / 2, volTop + volH - vh, candleW, vh);
      ctx.globalAlpha = 1;
    });

    // Optional SMA-20 curve
    if (showSma && visibleBars.length >= 3) {
      ctx.beginPath();
      visibleBars.forEach((_, i) => {
        const globalIndex = viewStart + i;
        const winStart = Math.max(0, globalIndex - 19);
        const slice = bars.slice(winStart, globalIndex + 1);
        const avg = slice.reduce((s, b) => s + b.close, 0) / slice.length;
        const cx = padLeft + stepW * i + stepW / 2;
        const cy = yForPrice(avg);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.strokeStyle = smaColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Optional EMA-50 curve
    if (showEma && bars.length >= 3) {
      const k = 2 / (50 + 1);
      const emaValues: number[] = [];
      bars.forEach((b, idx) => {
        if (idx === 0) emaValues.push(b.close);
        else emaValues.push(b.close * k + emaValues[idx - 1] * (1 - k));
      });
      ctx.beginPath();
      visibleBars.forEach((_, i) => {
        const cx = padLeft + stepW * i + stepW / 2;
        const cy = yForPrice(emaValues[viewStart + i]);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.strokeStyle = isDark ? '#60A5FA' : '#2563EB';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Optional Bollinger Bands (20, 2σ)
    if (showBollinger && visibleBars.length >= 5) {
      const upperPts: [number, number][] = [];
      const lowerPts: [number, number][] = [];
      visibleBars.forEach((_, i) => {
        const globalIndex = viewStart + i;
        const winStart = Math.max(0, globalIndex - 19);
        const slice = bars.slice(winStart, globalIndex + 1);
        const mean = slice.reduce((s, b) => s + b.close, 0) / slice.length;
        const variance =
          slice.reduce((s, b) => s + (b.close - mean) * (b.close - mean), 0) / slice.length;
        const std = Math.sqrt(variance);
        const cx = padLeft + stepW * i + stepW / 2;
        upperPts.push([cx, yForPrice(mean + 2 * std)]);
        lowerPts.push([cx, yForPrice(mean - 2 * std)]);
      });
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(168,85,247,0.65)' : 'rgba(126,34,206,0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      upperPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.beginPath();
      lowerPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.restore();
    }

    // Helper: map timestamp -> X coordinate in current visible window
    const xForTime = (time: number): number => {
      if (visibleBars.length === 1) return padLeft + plotW / 2;
      const firstT = visibleBars[0].time;
      const lastT = visibleBars[visibleBars.length - 1].time;
      const avgDt = (lastT - firstT) / Math.max(1, visibleBars.length - 1) || 300;
      if (time <= firstT) {
        return padLeft + stepW / 2 - ((firstT - time) / avgDt) * stepW;
      }
      if (time >= lastT) {
        return padLeft + stepW * (visibleBars.length - 1) + stepW / 2 + ((time - lastT) / avgDt) * stepW;
      }
      for (let i = 1; i < visibleBars.length; i += 1) {
        if (visibleBars[i].time >= time) {
          const t0 = visibleBars[i - 1].time;
          const t1 = visibleBars[i].time;
          const frac = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
          return padLeft + stepW * (i - 1 + frac) + stepW / 2;
        }
      }
      return padLeft + plotW / 2;
    };

    // Draw saved technical analysis drawings + active draft preview
    const renderDrawings: (ChartDrawing & { isDraft?: boolean })[] = [...currentDrawings];
    if (draftPoint && hoverPoint && (activeTool === 'trendline' || activeTool === 'fib' || activeTool === 'measure')) {
      renderDrawings.push({
        id: '__draft__',
        kind: activeTool,
        p1: draftPoint,
        p2: hoverPoint,
        isDraft: true,
      });
    }

    if (renderDrawings.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, priceH);
      ctx.clip();

      for (const d of renderDrawings) {
        if (d.kind === 'hline') {
          const y = yForPrice(d.price);
          ctx.strokeStyle = downColor;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(padLeft, y);
          ctx.lineTo(padLeft + plotW, y);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (d.kind === 'trendline') {
          const x1 = xForTime(d.p1.time);
          const y1 = yForPrice(d.p1.price);
          const x2 = xForTime(d.p2.time);
          const y2 = yForPrice(d.p2.price);
          ctx.strokeStyle = isDark ? '#F2EFE9' : '#111214';
          ctx.lineWidth = 1.75;
          ctx.setLineDash(d.isDraft ? [4, 4] : []);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
          for (const [px, py] of [[x1, y1], [x2, y2]]) {
            ctx.fillStyle = downColor;
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (d.kind === 'fib') {
          const levels = [0, 0.236, 0.382, 0.5, 0.618, 1];
          const xStart = Math.min(xForTime(d.p1.time), xForTime(d.p2.time));
          const xEnd = Math.max(xForTime(d.p1.time), xForTime(d.p2.time), xStart + 60);
          const diff = d.p2.price - d.p1.price;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          for (const lvl of levels) {
            const p = d.p1.price + diff * lvl;
            const y = yForPrice(p);
            ctx.strokeStyle = lvl === 0.618 || lvl === 0.5 ? downColor : isDark ? 'rgba(242,239,233,0.4)' : 'rgba(17,18,20,0.4)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(xStart, y);
            ctx.lineTo(xEnd, y);
            ctx.stroke();
            ctx.fillStyle = textColor;
            ctx.fillText(`${(lvl * 100).toFixed(1)}% · ${formatPrice(p)}`, xStart + 4, y - 3);
          }
          ctx.setLineDash([]);
        } else if (d.kind === 'measure') {
          const x1 = xForTime(d.p1.time);
          const y1 = yForPrice(d.p1.price);
          const x2 = xForTime(d.p2.time);
          const y2 = yForPrice(d.p2.price);
          const rx = Math.min(x1, x2);
          const ry = Math.min(y1, y2);
          const rw = Math.abs(x2 - x1);
          const rh = Math.abs(y2 - y1);
          const pct = d.p1.price > 0 ? ((d.p2.price - d.p1.price) / d.p1.price) * 100 : 0;
          const isGain = pct >= 0;
          ctx.fillStyle = isGain ? 'rgba(24,121,78,0.14)' : 'rgba(217,72,31,0.14)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = isGain ? upColor : downColor;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(rx, ry, rw, rh);
          const label = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% (${d.p2.price - d.p1.price >= 0 ? '+' : ''}${formatPrice(d.p2.price - d.p1.price)})`;
          ctx.font = '11px "JetBrains Mono", monospace';
          const tw = ctx.measureText(label).width + 10;
          const lx = Math.min(Math.max(padLeft + 4, rx + rw / 2 - tw / 2), padLeft + plotW - tw - 4);
          const ly = Math.max(padTop + 4, ry - 20);
          ctx.fillStyle = isDark ? '#1A1A17' : '#FFFFFF';
          ctx.fillRect(lx, ly, tw, 17);
          ctx.strokeRect(lx, ly, tw, 17);
          ctx.fillStyle = isGain ? upColor : downColor;
          ctx.textAlign = 'left';
          ctx.fillText(label, lx + 5, ly + 12);
        }
      }
      ctx.restore();

      // Right-axis price tags for horizontal lines
      for (const d of renderDrawings) {
        if (d.kind === 'hline') {
          const y = yForPrice(d.price);
          if (y >= padTop && y <= padTop + priceH) {
            const label = formatPrice(d.price);
            ctx.font = '10px "JetBrains Mono", monospace';
            const tw = ctx.measureText(label).width + 8;
            ctx.fillStyle = downColor;
            ctx.fillRect(padLeft + plotW + 2, y - 8, Math.min(padRight - 4, tw), 16);
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'left';
            ctx.fillText(label, padLeft + plotW + 6, y + 3);
          }
        }
      }
    }

    // X-axis timestamps
    ctx.fillStyle = textColor;
    const labelCount = Math.min(5, visibleBars.length);
    for (let k = 0; k < labelCount; k++) {
      const idx = Math.floor((k * (visibleBars.length - 1)) / Math.max(1, labelCount - 1));
      const cx = padLeft + stepW * idx + stepW / 2;
      ctx.textAlign = k === 0 ? 'left' : k === labelCount - 1 ? 'right' : 'center';
      const labelX = k === 0 ? padLeft : k === labelCount - 1 ? padLeft + plotW : cx;
      ctx.fillText(formatTimeShort(visibleBars[idx].time), labelX, height - 6);
    }

    // Hover crosshair with price and time tags
    if (hoverIdx !== null && visibleBars[hoverIdx]) {
      const b = visibleBars[hoverIdx];
      const cx = padLeft + stepW * hoverIdx + stepW / 2;
      const cy = yForPrice(b.close);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isDark ? 'rgba(242,239,233,0.45)' : 'rgba(17,18,20,0.45)';
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, volTop + volH);
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(padLeft + plotW, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Price tag on the right axis
      const tagText = formatPrice(b.close);
      ctx.font = '11px "JetBrains Mono", monospace';
      const tagW = ctx.measureText(tagText).width + 10;
      ctx.fillStyle = isDark ? '#F2EFE9' : '#111214';
      ctx.fillRect(padLeft + plotW + 2, cy - 9, Math.min(padRight - 4, tagW), 18);
      ctx.fillStyle = isDark ? '#141412' : '#F7F5F0';
      ctx.textAlign = 'left';
      ctx.fillText(tagText, padLeft + plotW + 7, cy + 4);

      // Time tag on the bottom axis
      const timeText = formatTimeShort(b.time);
      const timeW = ctx.measureText(timeText).width + 10;
      const tagX = Math.min(Math.max(padLeft, cx - timeW / 2), padLeft + plotW - timeW);
      ctx.fillStyle = isDark ? '#F2EFE9' : '#111214';
      ctx.fillRect(tagX, height - 20, timeW, 17);
      ctx.fillStyle = isDark ? '#141412' : '#F7F5F0';
      ctx.textAlign = 'left';
      ctx.fillText(timeText, tagX + 5, height - 8);
      ctx.restore();
    }
  }, [
    bars,
    visibleBars,
    viewStart,
    depthPoints,
    viewMode,
    showSma,
    showEma,
    showBollinger,
    showRangeLines,
    hoverIdx,
    theme,
    currentDrawings,
    draftPoint,
    hoverPoint,
    activeTool,
  ]);

  const pointerPlotWidth = () => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return Math.max(1, (rect?.width || 600) - 14 - 78);
  };

  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

  // Wheel zoom anchored on the candle under the cursor. The listener is bound
  // once per mounted canvas and reads the latest view state from a ref, so a
  // fast wheel gesture is never dropped while the chart re-renders.
  const wheelStateRef = useRef({
    zoom,
    viewStart,
    visibleCount,
    totalBars,
    minVisible,
    canNavigate,
    viewMode,
  });
  wheelStateRef.current = { zoom, viewStart, visibleCount, totalBars, minVisible, canNavigate, viewMode };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      const state = wheelStateRef.current;
      if (state.viewMode !== 'candles' || !state.canNavigate) return;
      event.preventDefault();
      // Step by bars, not by a zoom factor: rounding a 1.25x factor keeps the
      // same bar count on 2-3 candle charts and the wheel looks dead.
      const nextCount =
        event.deltaY < 0
          ? Math.max(state.minVisible, Math.floor(state.visibleCount * 0.8))
          : Math.min(state.totalBars, Math.ceil(state.visibleCount * 1.25));
      if (nextCount === state.visibleCount) return;
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(1, rect.width - 14 - 78);
      const rel = clamp((event.clientX - rect.left - 14) / plotW, 0, 1);
      const anchor = state.viewStart + rel * state.visibleCount;
      const nextEnd = clamp(
        Math.round(anchor + (1 - rel) * nextCount),
        nextCount,
        state.totalBars,
      );
      setZoom(Math.max(1, state.totalBars / nextCount));
      setWindowEnd(nextEnd >= state.totalBars ? null : nextEnd);
      setHoverIdx(null);
    };
    // Listen on the canvas container so the loading overlay cannot swallow the wheel.
    const target: HTMLElement = canvas.parentElement ?? canvas;
    target.addEventListener('wheel', onWheel, { passive: false });
    return () => target.removeEventListener('wheel', onWheel);
  }, [selectedPool?.venue, selectedPool?.id]);

  const pointerToChartPoint = (clientX: number, clientY: number): ChartPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas || visibleBars.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 14;
    const padRight = 78;
    const padTop = 18;
    const padBottom = 26;
    const plotW = Math.max(1, rect.width - padLeft - padRight);
    const plotH = Math.max(1, rect.height - padTop - padBottom);
    const priceH = plotH * 0.76;

    const relX = clamp((clientX - rect.left - padLeft) / plotW, 0, 1);
    const relY = clamp((clientY - rect.top - padTop) / priceH, 0, 1);

    const minLow = Math.min(...visibleBars.map((b) => b.low));
    const maxHigh = Math.max(...visibleBars.map((b) => b.high));
    const priceSpan = maxHigh - minLow || maxHigh * 0.04 || 1e-6;
    const pMin = minLow - priceSpan * 0.08;
    const pMax = maxHigh + priceSpan * 0.08;
    const price = pMax - relY * (pMax - pMin);

    const idxFloat = relX * Math.max(0, visibleBars.length - 1);
    const i0 = Math.floor(idxFloat);
    const i1 = Math.min(visibleBars.length - 1, i0 + 1);
    const frac = idxFloat - i0;
    const t0 = visibleBars[i0].time;
    const t1 = visibleBars[i1].time;
    const time = Math.round(t0 + frac * (t1 - t0));

    return { time, price };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (viewMode === 'candles' && activeTool !== 'cursor') {
      const pt = pointerToChartPoint(e.clientX, e.clientY);
      if (!pt) return;
      if (activeTool === 'hline') {
        addDrawing({ id: `${Date.now()}`, kind: 'hline', price: pt.price });
        setActiveTool('cursor');
        return;
      }
      if (!draftPoint) {
        setDraftPoint(pt);
        setHoverPoint(pt);
      } else {
        addDrawing({
          id: `${Date.now()}`,
          kind: activeTool,
          p1: draftPoint,
          p2: pt,
        });
        setDraftPoint(null);
        setHoverPoint(null);
        setActiveTool('cursor');
      }
      return;
    }
    if (!canNavigate) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, end: viewEnd, moved: false };
  };

  const handleCanvasMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (viewMode !== 'candles' || visibleBars.length === 0 || !canvasRef.current) return;
    if (activeTool !== 'cursor') {
      const pt = pointerToChartPoint(e.clientX, e.clientY);
      setHoverPoint(pt);
    }
    const drag = dragRef.current;
    if (drag && canNavigate) {
      const stepW = pointerPlotWidth() / Math.max(visibleBars.length, 1);
      const shifted = Math.round((e.clientX - drag.x) / Math.max(1, stepW));
      if (shifted !== 0) {
        drag.moved = true;
        const nextEnd = clamp(drag.end - shifted, visibleBars.length, totalBars);
        setWindowEnd(nextEnd >= totalBars ? null : nextEnd);
        setHoverIdx(null);
      }
      return;
    }
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 14;
    const padRight = 78;
    const plotW = Math.max(1, rect.width - padLeft - padRight);
    const rel = (x - padLeft) / plotW;
    if (rel < 0 || rel > 1) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.min(
      visibleBars.length - 1,
      Math.max(0, Math.floor(rel * visibleBars.length)),
    );
    setHoverIdx(idx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // pointer capture may already be released
      }
    }
    dragRef.current = null;
  };

  const activeCandle =
    hoverIdx !== null && visibleBars[hoverIdx]
      ? visibleBars[hoverIdx]
      : visibleBars.length > 0
        ? visibleBars[visibleBars.length - 1]
        : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-6 dark:border-white/10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Token Screener</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
            Chart Screener &amp; Bot Selector
          </h1>
          <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
            Analyze live price candles, buy/sell flow, and pool slippage before launching a bot on any token.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            loadPools();
            if (selectedPool) loadSelectedChart(selectedPool);
          }}
          disabled={poolsLoading || chartLoading}
          className="inline-flex items-center gap-1.5 border border-black/15 bg-white px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#1A1A17] dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${poolsLoading || chartLoading ? 'animate-spin' : ''}`} />
          <span>Refresh Market Data</span>
        </button>
      </div>

      <div className="space-y-6">
        {/* Full-Width Chart + Bot Analysis Workspace */}
        {selectedPool ? (
          <div className="space-y-6 min-w-0">
            {/* Selected Token Summary Header with Pair Selector Dropdown */}
            <div className="border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-[#1A1A17]">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative" ref={pairMenuRef}>
                      <button
                        type="button"
                        onClick={() => setPairMenuOpen((v) => !v)}
                        className="inline-flex items-center gap-2 border border-black/15 bg-[#F7F5F0] px-3.5 py-1.5 font-display text-xl font-semibold transition-colors hover:border-[#D9481F] dark:border-white/15 dark:bg-[#141412] dark:hover:border-[#EA582B]"
                        aria-expanded={pairMenuOpen}
                        aria-haspopup="listbox"
                      >
                        <span>{selectedPool.symbol} / ASE</span>
                        <ChevronDown className={`h-4 w-4 text-[#57585C] transition-transform ${pairMenuOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {pairMenuOpen && (
                        <div className="absolute left-0 top-full z-40 mt-2 w-[340px] max-w-[calc(100vw-2rem)] border border-black/15 bg-white shadow-xl dark:border-white/15 dark:bg-[#1A1A17]">
                          <div className="p-3 border-b border-black/10 dark:border-white/10 space-y-2.5">
                            <div className="flex items-center gap-1">
                              {(['all', 'asedex', 'auras'] as const).map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() => setVenueFilter(v)}
                                  className={`flex-1 py-1.5 text-xs font-medium transition-colors ${
                                    venueFilter === v
                                      ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                                      : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400'
                                  }`}
                                >
                                  {v === 'all' ? 'All' : v === 'asedex' ? 'AseDex' : 'Auras'}
                                </button>
                              ))}
                            </div>
                            <div className="relative">
                              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57585C]" />
                              <input
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search token, symbol, or pool…"
                                autoFocus
                                className="w-full border border-black/15 bg-[#F7F5F0] py-1.5 pl-8 pr-2.5 text-xs focus:border-[#D9481F] focus:outline-none dark:border-white/15 dark:bg-[#141412]"
                              />
                            </div>
                          </div>

                          <div className="max-h-80 overflow-y-auto divide-y divide-black/10 dark:divide-white/10">
                            {poolsLoading && pools.length === 0 ? (
                              <div className="p-4 text-xs text-[#57585C]">Loading active pools…</div>
                            ) : filteredPools.length === 0 ? (
                              <div className="p-4 text-xs text-[#57585C]">No pools match your filter.</div>
                            ) : (
                              orderedPools.map((pool) => {
                                const key = `${pool.venue}:${pool.id}`;
                                const isSelected = selectedPool && `${selectedPool.venue}:${selectedPool.id}` === key;
                                const held = heldBalanceOf(balances, pool.tokenAddress);
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => {
                                      handleSelectPool(pool);
                                      setPairMenuOpen(false);
                                    }}
                                    className={`w-full px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
                                      isSelected
                                        ? 'bg-[#D9481F]/10 dark:bg-[#EA582B]/15'
                                        : 'hover:bg-[#EFECE4]/60 dark:hover:bg-white/[0.03]'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-medium text-xs truncate">{pool.symbol} / ASE</span>
                                        {isSelected && (
                                          <span className="text-[10px] font-medium text-[#D9481F] dark:text-[#EA582B]">
                                            Selected
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-[#57585C] dark:text-neutral-400 truncate">
                                        {pool.venue === 'auras' ? 'Auras' : 'AseDex'} #{pool.id}
                                      </div>
                                      {held !== undefined && (
                                        <div className="mt-0.5 text-[11px] font-medium text-[#18794E] dark:text-emerald-400 truncate">
                                          In wallet · {formatTokenUnits(held, pool.decimals, 4)} {pool.symbol}
                                        </div>
                                      )}
                                    </div>

                                    <div className="text-right font-mono text-[11px] tabular-nums shrink-0">
                                      <div>{formatPrice(pool.priceAsePerToken)}</div>
                                      <div className="text-[#57585C] dark:text-neutral-400">
                                        {pool.volume24hAse && pool.volume24hAse > 0
                                          ? `Vol ${formatCompactAse(pool.volume24hAse)}`
                                          : `Liq ${formatAseAmount(pool.reserveNativeWei, 0)}`}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="text-xs text-[#57585C] dark:text-neutral-400">
                      {selectedPool.name} · {selectedPool.venue === 'auras' ? 'Auras AMM' : 'AseDex'} Pool #{selectedPool.id}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#57585C] dark:text-neutral-400 font-mono">
                    <a
                      href={explorerAddressUrl(selectedPool.tokenAddress)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 hover:text-[#D9481F]"
                    >
                      <span>{shortAddress(selectedPool.tokenAddress)}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <span>·</span>
                    <span>Fee {(Number(selectedPool.feeBps) / 100).toFixed(2)}%</span>
                  </div>
                </div>

                <Link
                  to={`/app?pool=${selectedPool.venue}:${selectedPool.id}`}
                  className="inline-flex items-center justify-center gap-2 bg-[#D9481F] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#BD3B16] whitespace-nowrap shrink-0"
                >
                  <span>Run Bot on {selectedPool.symbol}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-black/10 pt-4 dark:border-white/10 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-[#57585C] dark:text-neutral-400">Spot Price</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPrice(selectedPool.priceAsePerToken)} ASE
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#57585C] dark:text-neutral-400">24h Volume</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#18794E] dark:text-emerald-400">
                    {selectedPool.volume24hAse && selectedPool.volume24hAse > 0
                      ? `${formatCompactAse(selectedPool.volume24hAse)} ASE`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#57585C] dark:text-neutral-400">Pool Liquidity</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatAseAmount(selectedPool.reserveNativeWei, 1)} ASE
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#57585C] dark:text-neutral-400">25 ASE Slippage</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {chartStats.slip25Ase.toFixed(2)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Chart Panel */}
            <div className="border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {candles.length > 0 && (
                    <div className="flex items-center border border-black/15 p-0.5 dark:border-white/15">
                      {(['5m', '15m', '1h'] as const).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => {
                            setViewMode('candles');
                            setTimeframe(tf);
                          }}
                          className={`px-2.5 py-1 font-mono text-xs transition-colors ${
                            viewMode === 'candles' && timeframe === tf
                              ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]'
                              : 'text-[#57585C] hover:text-[#111214] dark:text-neutral-400'
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setViewMode('depth')}
                    className={`border px-3 py-1.5 text-xs font-medium transition-colors ${
                      viewMode === 'depth'
                        ? 'border-[#D9481F] bg-[#D9481F] text-white'
                        : 'border-black/15 text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:text-neutral-400'
                    }`}
                  >
                    Slippage Depth Curve
                  </button>
                </div>

                {viewMode === 'candles' && bars.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <div className="flex items-center border border-black/15 dark:border-white/15">
                      <button
                        type="button"
                        onClick={() => zoomBy(0.8)}
                        disabled={zoom <= 1}
                        className="px-2.5 py-1 font-mono text-xs text-[#57585C] hover:text-[#111214] disabled:opacity-40 dark:text-neutral-400"
                        aria-label="Zoom out"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => zoomBy(1.25)}
                        disabled={visibleBars.length <= minVisible}
                        className="px-2.5 py-1 font-mono text-xs text-[#57585C] hover:text-[#111214] disabled:opacity-40 dark:text-neutral-400"
                        aria-label="Zoom in"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={resetView}
                        disabled={zoom === 1}
                        className="border-l border-black/15 px-2.5 py-1 text-xs text-[#57585C] hover:text-[#111214] disabled:opacity-40 dark:border-white/15 dark:text-neutral-400"
                      >
                        Reset
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSma((s) => !s)}
                      className={`border px-2.5 py-1 transition-colors ${
                        showSma
                          ? 'border-amber-600/50 text-amber-700 dark:text-amber-400'
                          : 'border-black/15 text-[#57585C] dark:border-white/15'
                      }`}
                    >
                      SMA 20
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowEma((s) => !s)}
                      className={`border px-2.5 py-1 transition-colors ${
                        showEma
                          ? 'border-blue-600/50 text-blue-700 dark:text-blue-400'
                          : 'border-black/15 text-[#57585C] dark:border-white/15'
                      }`}
                    >
                      EMA 50
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBollinger((s) => !s)}
                      className={`border px-2.5 py-1 transition-colors ${
                        showBollinger
                          ? 'border-purple-600/50 text-purple-700 dark:text-purple-400'
                          : 'border-black/15 text-[#57585C] dark:border-white/15'
                      }`}
                    >
                      BB (20)
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRangeLines((s) => !s)}
                      className={`border px-2.5 py-1 transition-colors ${
                        showRangeLines
                          ? 'border-black/40 text-[#111214] dark:border-white/40 dark:text-[#F2EFE9]'
                          : 'border-black/15 text-[#57585C] dark:border-white/15'
                      }`}
                    >
                      Hi/Lo Band
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedChart((v) => !v)}
                      className="inline-flex items-center gap-1 border border-black/15 px-2.5 py-1 text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:text-neutral-400 dark:hover:text-[#F2EFE9]"
                      title={expandedChart ? 'Restore chart height' : 'Expand chart'}
                    >
                      {expandedChart ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Technical Analysis Drawing Toolbar */}
              {viewMode === 'candles' && bars.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-black/10 py-2 text-xs dark:border-white/10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'cursor', label: 'Crosshair', icon: MousePointer },
                        { id: 'trendline', label: 'Trend Line', icon: TrendingUp },
                        { id: 'hline', label: 'H-Line', icon: Minus },
                        { id: 'fib', label: 'Fib Retracement', icon: Percent },
                        { id: 'measure', label: 'Measure %', icon: Ruler },
                      ] as const
                    ).map((tool) => {
                      const Icon = tool.icon;
                      const active = activeTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => {
                            setActiveTool(tool.id);
                            setDraftPoint(null);
                          }}
                          className={`inline-flex items-center gap-1.5 border px-2.5 py-1 transition-colors ${
                            active
                              ? 'border-[#D9481F] bg-[#D9481F] text-white'
                              : 'border-black/15 text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:text-neutral-400 dark:hover:text-[#F2EFE9]'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          <span>{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {activeTool !== 'cursor' && (
                      <span className="mr-2 font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">
                        {activeTool === 'hline'
                          ? 'Click chart to place level'
                          : draftPoint
                            ? 'Click second point (Esc to cancel)'
                            : 'Click start point'}
                      </span>
                    )}
                    {candleSource !== 'indexed' && (
                      <span className="mr-2 text-[11px] text-[#57585C] dark:text-neutral-400">
                        {candleSource === 'cross-venue'
                          ? `Cross-venue price feed · ${candleSourceVenue === 'asedex' ? 'AseDex' : 'Auras'} data`
                          : candleSource === 'trades'
                            ? 'Built from recent swaps'
                            : 'Live on-chain spot baseline'}
                      </span>
                    )}
                    {lastUpdated !== null && (
                      <span className="mr-2 text-[11px] text-[#57585C] dark:text-neutral-400">
                        Updated{' '}
                        {new Date(lastUpdated).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={undoDrawing}
                      disabled={currentDrawings.length === 0}
                      className="inline-flex items-center gap-1 border border-black/15 px-2 py-1 text-[#57585C] hover:text-[#111214] disabled:opacity-40 dark:border-white/15 dark:text-neutral-400"
                      title="Undo last drawing"
                    >
                      <Undo2 className="h-3 w-3" />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      onClick={clearDrawings}
                      disabled={currentDrawings.length === 0}
                      className="inline-flex items-center gap-1 border border-black/15 px-2 py-1 text-[#57585C] hover:text-[#C22727] disabled:opacity-40 dark:border-white/15 dark:text-neutral-400"
                      title="Clear all drawings on this pool"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Clear ({currentDrawings.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Crosshair OHLCV Bar or Depth Legend */}
              {viewMode === 'candles' && activeCandle ? (
                <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums text-[#57585C] dark:text-neutral-400">
                  <span>{formatTimeShort(activeCandle.time)}</span>
                  <span>
                    O <strong className="text-[#111214] dark:text-[#F2EFE9]">{formatPrice(activeCandle.open)}</strong>
                  </span>
                  <span>
                    H <strong className="text-[#111214] dark:text-[#F2EFE9]">{formatPrice(activeCandle.high)}</strong>
                  </span>
                  <span>
                    L <strong className="text-[#111214] dark:text-[#F2EFE9]">{formatPrice(activeCandle.low)}</strong>
                  </span>
                  <span>
                    C <strong className="text-[#111214] dark:text-[#F2EFE9]">{formatPrice(activeCandle.close)}</strong>
                  </span>
                  <span>
                    Vol <strong className="text-[#111214] dark:text-[#F2EFE9]">{formatCompactAse(activeCandle.volume)} ASE</strong>
                  </span>
                  <span>Trades: {activeCandle.trades}</span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#57585C] dark:text-neutral-400">
                  <span>
                    {candles.length === 0
                      ? 'Historical OHLCV candles are not indexed for this Auras AMM pool. Showing live constant-product slippage depth from on-chain reserves.'
                      : 'Constant-product AMM price impact across trade sizes (Buy upward impact vs Sell downward impact).'}
                  </span>
                  <div className="flex items-center gap-4 font-mono text-[11px]">
                    <span className="text-[#18794E] dark:text-emerald-400">Buy Impact</span>
                    <span className="text-[#D9481F] dark:text-[#EA582B]">Sell Impact</span>
                  </div>
                </div>
              )}

              <div
                className={`relative w-full border border-black/10 dark:border-white/10 ${
                  expandedChart ? 'h-[76vh] min-h-[540px]' : 'h-[520px] lg:h-[600px]'
                }`}
              >
                {chartLoading && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 text-xs text-[#57585C] dark:bg-[#141412]/70">
                    Loading live pool telemetry…
                  </div>
                )}
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handleCanvasMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onPointerLeave={() => {
                    dragRef.current = null;
                    setHoverIdx(null);
                    setHoverPoint(null);
                  }}
                  onDoubleClick={resetView}
                  className={`h-full w-full block touch-none select-none ${
                    activeTool !== 'cursor'
                      ? 'cursor-crosshair'
                      : canNavigate
                        ? 'cursor-grab active:cursor-grabbing'
                        : 'cursor-crosshair'
                  }`}
                />
              </div>

              {canNavigate && (
                <p className="text-[11px] text-[#57585C] dark:text-neutral-400">
                  Scroll to zoom · drag to pan · double-click to reset. Hover shows the price and time
                  markers.
                </p>
              )}

              {/* Computed Chart Metrics Row */}
              <div className="grid grid-cols-2 gap-4 border-t border-black/10 pt-4 dark:border-white/10 sm:grid-cols-4 text-xs">
                <div>
                  <div className="text-[#57585C] dark:text-neutral-400">Window Return</div>
                  <div
                    className={`mt-0.5 font-mono font-semibold tabular-nums ${
                      chartStats.changePct === null
                        ? ''
                        : chartStats.changePct >= 0
                          ? 'text-[#18794E] dark:text-emerald-400'
                          : 'text-[#D9481F] dark:text-[#EA582B]'
                    }`}
                  >
                    {chartStats.changePct === null
                      ? '—'
                      : `${chartStats.changePct >= 0 ? '+' : ''}${chartStats.changePct.toFixed(2)}%`}
                  </div>
                </div>
                <div>
                  <div className="text-[#57585C] dark:text-neutral-400">Hi–Lo Range Spread</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums">
                    {chartStats.rangeSpreadPct !== null ? `${chartStats.rangeSpreadPct.toFixed(2)}%` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#57585C] dark:text-neutral-400">Recent Buy Pressure</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums">
                    {chartStats.buyRatioPct !== null
                      ? `${chartStats.buyRatioPct.toFixed(0)}% buys (${chartStats.buyTrades}/${trades.length})`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#57585C] dark:text-neutral-400">Avg Trade Size</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums">
                    {chartStats.avgTradeAse > 0 ? `${chartStats.avgTradeAse.toFixed(2)} ASE` : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Bot Selection Recommendations */}
            <div className="border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#D9481F]" />
                <h3 className="font-display text-lg font-semibold">
                  Suggested Bots for {selectedPool.symbol}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {botRecommendations.map((rec) => (
                  <div
                    key={rec.strategyId}
                    className="flex flex-col justify-between border border-black/10 p-4 dark:border-white/10"
                  >
                    <div>
                      <div className="font-display text-sm font-semibold">{rec.name}</div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#57585C] dark:text-neutral-400">
                        {rec.reason}
                      </p>
                    </div>
                    <Link
                      to={`/app?pool=${selectedPool.venue}:${selectedPool.id}&strategy=${rec.strategyId}`}
                      className="mt-4 inline-flex items-center justify-between border border-black/15 px-3 py-2 text-xs font-medium hover:border-[#D9481F] hover:text-[#D9481F] dark:border-white/15"
                    >
                      <span>Launch {rec.name}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Recent Trades Table */}
            <div className="border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17]">
              <div className="flex items-center justify-between border-b border-black/10 px-5 py-3.5 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#57585C]" />
                  <h3 className="font-display text-base font-semibold">Recent Pool Trades</h3>
                </div>
                <span className="font-mono text-xs text-[#57585C] dark:text-neutral-400">
                  {trades.length} latest swaps
                </span>
              </div>

              {trades.length === 0 ? (
                <div className="p-6 text-xs text-[#57585C] dark:text-neutral-400">
                  No indexed swap tape returned for this pool yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-neutral-400">
                        <th className="px-5 py-2.5">Side</th>
                        <th className="px-4 py-2.5 text-right">ASE Size</th>
                        <th className="px-4 py-2.5 text-right">{selectedPool.symbol} Amount</th>
                        <th className="px-4 py-2.5">Trader</th>
                        <th className="px-4 py-2.5 text-right">Time</th>
                        <th className="px-5 py-2.5 text-right">Tx</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/10 dark:divide-white/10">
                      {trades.slice(0, 15).map((t, idx) => {
                        const tokenWei = t.side === 'buy' ? t.amountOutWei : t.amountInWei;
                        return (
                          <tr key={`${t.tx}-${idx}`} className="hover:bg-[#EFECE4]/40 dark:hover:bg-white/[0.02]">
                            <td className="px-5 py-2.5 font-medium">
                              <span
                                className={
                                  t.side === 'buy'
                                    ? 'text-[#18794E] dark:text-emerald-400'
                                    : 'text-[#D9481F] dark:text-[#EA582B]'
                                }
                              >
                                {t.side === 'buy' ? 'Buy' : 'Sell'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {t.aseAmount.toFixed(2)} ASE
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#57585C] dark:text-neutral-400">
                              {formatTokenUnits(tokenWei, selectedPool.decimals, 2)} {selectedPool.symbol}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[#57585C] dark:text-neutral-400">
                              {shortAddress(t.trader)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-[#57585C] dark:text-neutral-400">
                              {formatTimeAgo(t.ts)}
                            </td>
                            <td className="px-5 py-2.5 text-right">
                              <a
                                href={explorerTxUrl(t.tx)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                              >
                                <span>{t.tx.slice(0, 8)}…</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="border border-black/10 bg-white p-10 text-center text-sm text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17]">
            {poolsLoading ? 'Loading market pools…' : 'Select a pair above to inspect its chart.'}
          </div>
        )}
      </div>
    </div>
  );
}

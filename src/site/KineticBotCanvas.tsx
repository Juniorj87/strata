import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export type KineticModeId = 'dca' | 'grid' | 'twap' | 'risk-managed';

interface ModeSpec {
  id: KineticModeId;
  label: string;
  shortTitle: string;
  ruleSummary: string;
  metricLeft: string;
  metricRight: string;
  howToAnchor: string;
}

const MODES: ModeSpec[] = [
  {
    id: 'dca',
    label: 'DCA',
    shortTitle: 'Timed Accumulation',
    ruleSummary: 'Fires equal buys at exact clock intervals—absorbing dips without emotional timing.',
    metricLeft: 'Cadence: Fixed Cron Interval',
    metricRight: 'Capital: ASE Budget + Escrow',
    howToAnchor: '/how-to#dca',
  },
  {
    id: 'grid',
    label: 'Range Grid',
    shortTitle: 'Multi-Level Oscillation',
    ruleSummary: 'Places buy rungs below spot and sell rungs above—capturing sideways swings automatically.',
    metricLeft: 'Triggers: Upper & Lower Levels',
    metricRight: 'Capital: Dual ASE + Token Reserve',
    howToAnchor: '/how-to#grid',
  },
  {
    id: 'twap',
    label: 'TWAP Slicer',
    shortTitle: 'Low-Impact Slicing',
    ruleSummary: 'Splits a large sale into timed equal blocks so thinner liquidity pools absorb orders cleanly.',
    metricLeft: 'Execution: Equal 5-min Slices',
    metricRight: 'Capital: Token Inventory',
    howToAnchor: '/how-to#twap',
  },
  {
    id: 'risk-managed',
    label: 'Risk Shield',
    shortTitle: 'Peak-Tracking Exit Guard',
    ruleSummary: 'Tracks spot against Take-Profit, Stop-Loss, and a rising Trailing Drawdown ceiling.',
    metricLeft: 'Guards: TP · SL · Trailing Peak',
    metricRight: 'Action: Controlled Clip Exit',
    howToAnchor: '/how-to#risk-managed',
  },
];

interface Pulse {
  x: number;
  y: number;
  color: string;
  born: number;
  label: string;
}

export function KineticBotCanvas() {
  const { theme } = useTheme();
  const [activeMode, setActiveMode] = useState<KineticModeId>('grid');
  const [liveStatus, setLiveStatus] = useState<string>('Monitoring level crossings on Asentum');
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<KineticModeId>(activeMode);
  const hoverRef = useRef<number | null>(null);
  const themeRef = useRef(theme);

  useEffect(() => {
    modeRef.current = activeMode;
  }, [activeMode]);

  useEffect(() => {
    hoverRef.current = hoverRatio;
  }, [hoverRatio]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const pulses: Pulse[] = [];
    let lastTriggerBucket = -1;
    let lastGridBand = 0;
    let lastTwapSlice = -1;
    let lastRiskPhase = -1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(280, rect.width);
      height = Math.max(220, rect.height);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const waveY = (mode: KineticModeId, normX: number, t: number, padTop: number, plotH: number) => {
      const mid = padTop + plotH * 0.5;
      if (mode === 'dca') {
        const v =
          Math.sin(normX * 7.2 - t * 1.15) * 0.24 +
          Math.sin(normX * 15.0 - t * 2.0) * 0.08 -
          (normX - 0.5) * 0.16;
        return mid + v * plotH;
      }
      if (mode === 'grid') {
        const v =
          Math.sin(normX * 9.0 - t * 1.45) * 0.32 +
          Math.cos(normX * 17.0 - t * 0.9) * 0.09;
        return mid + v * plotH;
      }
      if (mode === 'twap') {
        const v =
          Math.sin(normX * 5.5 - t * 0.9) * 0.12 +
          Math.sin(normX * 13.0 - t * 1.5) * 0.05;
        return padTop + plotH * 0.34 + v * plotH;
      }
      const phase = ((normX + t * 0.12) % 1 + 1) % 1;
      const arch =
        phase < 0.62
          ? 0.22 - (phase / 0.62) * 0.46 + Math.sin(phase * 24) * 0.04
          : -0.24 + ((phase - 0.62) / 0.38) * 0.54 + Math.sin(phase * 26) * 0.04;
      return mid + arch * plotH;
    };

    const drawFrame = (nowMs: number) => {
      const t = prefersReduced ? 1.8 : nowMs * 0.001;
      const mode = modeRef.current;
      const isDark = themeRef.current === 'dark';

      const bg = isDark ? '#181815' : '#FFFFFF';
      const ink = isDark ? '#F2EFE9' : '#111214';
      const gridLine = isDark ? 'rgba(242, 239, 233, 0.07)' : 'rgba(17, 18, 20, 0.06)';
      const vermilion = isDark ? '#EA582B' : '#D9481F';
      const jade = isDark ? '#27B376' : '#18794E';
      const crimson = isDark ? '#EF5350' : '#C22727';
      const tagBg = isDark ? 'rgba(24, 24, 21, 0.92)' : 'rgba(255, 255, 255, 0.92)';
      const mutedInk = isDark ? 'rgba(242, 239, 233, 0.45)' : 'rgba(17, 18, 20, 0.45)';

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      const padX = 22;
      const padTop = 24;
      const padBottom = 34;
      const plotW = width - padX * 2;
      const plotH = height - padTop - padBottom;

      // Subtle architectural grid hairlines
      ctx.strokeStyle = gridLine;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(width - padX, y);
        ctx.stroke();
      }
      for (let j = 0; j <= 8; j++) {
        const x = padX + (plotW * j) / 8;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();
      }

      const pendingTags: { text: string; x: number; y: number; color: string }[] = [];
      const queueTag = (text: string, x: number, y: number, color: string) => {
        pendingTags.push({ text, x, y, color });
      };

      // Mode-specific reference geometry
      if (mode === 'grid') {
        const sellLevels = [0.16, 0.32];
        const buyLevels = [0.68, 0.84];

        sellLevels.forEach((lvl, idx) => {
          const y = padTop + plotH * lvl;
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isDark ? 'rgba(39, 179, 118, 0.45)' : 'rgba(24, 121, 78, 0.48)';
          ctx.beginPath();
          ctx.moveTo(padX, y);
          ctx.lineTo(width - padX, y);
          ctx.stroke();
          ctx.restore();

          queueTag(`SELL +${(2 - idx) * 3}%`, padX + 4, y - 4, jade);
        });

        buyLevels.forEach((lvl, idx) => {
          const y = padTop + plotH * lvl;
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = isDark ? 'rgba(234, 88, 43, 0.5)' : 'rgba(217, 72, 31, 0.52)';
          ctx.beginPath();
          ctx.moveTo(padX, y);
          ctx.lineTo(width - padX, y);
          ctx.stroke();
          ctx.restore();

          queueTag(`BUY -${(idx + 1) * 3}%`, padX + 4, y - 4, vermilion);
        });
      }

      if (mode === 'dca') {
        const slots = 7;
        const activeSlot = Math.floor((t * 0.85) % slots);
        for (let i = 0; i < slots; i++) {
          const x = padX + (plotW * (i + 0.5)) / slots;
          const isCurrent = i === activeSlot;
          const isFilled = i <= activeSlot;

          ctx.save();
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = isCurrent
            ? isDark
              ? 'rgba(234, 88, 43, 0.78)'
              : 'rgba(217, 72, 31, 0.75)'
            : isDark
              ? 'rgba(242, 239, 233, 0.14)'
              : 'rgba(17, 18, 20, 0.12)';
          ctx.beginPath();
          ctx.moveTo(x, padTop);
          ctx.lineTo(x, padTop + plotH);
          ctx.stroke();
          ctx.restore();

          const barH = isFilled ? 16 + (i % 3) * 3 : 8;
          ctx.fillStyle = isFilled
            ? isCurrent
              ? vermilion
              : isDark
                ? 'rgba(234, 88, 43, 0.48)'
                : 'rgba(217, 72, 31, 0.42)'
            : isDark
              ? 'rgba(242, 239, 233, 0.12)'
              : 'rgba(17, 18, 20, 0.08)';
          ctx.fillRect(x - 8, padTop + plotH - barH, 16, barH);
        }

        if (activeSlot !== lastTriggerBucket) {
          lastTriggerBucket = activeSlot;
          const tx = padX + (plotW * (activeSlot + 0.5)) / slots;
          const ty = waveY('dca', (activeSlot + 0.5) / slots, t, padTop, plotH);
          pulses.push({ x: tx, y: ty, color: vermilion, born: nowMs, label: 'BUY' });
          setLiveStatus(`Interval #${activeSlot + 1} reached · Scheduled buy executed`);
        }
      }

      if (mode === 'twap') {
        const slices = 8;
        const sweep = (t * 0.48) % slices;
        const completed = Math.floor(sweep);

        for (let i = 0; i < slices; i++) {
          const bx = padX + (plotW * i) / slices + 5;
          const bw = plotW / slices - 10;
          const maxBarH = plotH * 0.42;
          const baseBottom = padTop + plotH;

          const fillFactor = i < completed ? 1 : i === completed ? sweep - completed : 0;

          ctx.fillStyle = isDark ? 'rgba(242, 239, 233, 0.09)' : 'rgba(17, 18, 20, 0.06)';
          ctx.fillRect(bx, baseBottom - maxBarH, bw, maxBarH);

          if (fillFactor > 0) {
            ctx.fillStyle = i === completed ? vermilion : ink;
            ctx.fillRect(bx, baseBottom - maxBarH * fillFactor, bw, maxBarH * fillFactor);
          }

          ctx.fillStyle = mutedInk;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.fillText(`S${i + 1}`, bx + 2, baseBottom + 14);
        }

        if (completed !== lastTwapSlice) {
          lastTwapSlice = completed;
          const cx = padX + (plotW * (completed + 0.5)) / slices;
          const cy = waveY('twap', (completed + 0.5) / slices, t, padTop, plotH);
          pulses.push({ x: cx, y: cy, color: vermilion, born: nowMs, label: 'SLICE' });
          setLiveStatus(`Executing slice ${completed + 1} of ${slices} · Minimizing pool slippage`);
        }
      }

      if (mode === 'risk-managed') {
        const tpY = padTop + plotH * 0.18;
        const slY = padTop + plotH * 0.82;

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isDark ? 'rgba(39, 179, 118, 0.65)' : 'rgba(24, 121, 78, 0.65)';
        ctx.beginPath();
        ctx.moveTo(padX, tpY);
        ctx.lineTo(width - padX, tpY);
        ctx.stroke();

        ctx.strokeStyle = isDark ? 'rgba(239, 83, 80, 0.65)' : 'rgba(194, 39, 39, 0.65)';
        ctx.beginPath();
        ctx.moveTo(padX, slY);
        ctx.lineTo(width - padX, slY);
        ctx.stroke();
        ctx.restore();

        queueTag('TAKE PROFIT +25%', padX + 4, tpY - 4, jade);
        queueTag('STOP LOSS -10%', padX + 4, slY - 4, crimson);
      }

      // Draw continuous live market curve
      const samples = 110;
      ctx.beginPath();
      const pts: { x: number; y: number }[] = [];
      for (let s = 0; s <= samples; s++) {
        const nx = s / samples;
        const x = padX + nx * plotW;
        const y = waveY(mode, nx, t, padTop, plotH);
        pts.push({ x, y });
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Subtle trailing drawdown envelope for risk-managed
      if (mode === 'risk-managed') {
        let runningPeak = pts[0].y;
        ctx.beginPath();
        pts.forEach((p, idx) => {
          runningPeak = Math.min(runningPeak, p.y);
          const trailY = Math.min(padTop + plotH * 0.82, runningPeak + plotH * 0.18);
          if (idx === 0) ctx.moveTo(p.x, trailY);
          else ctx.lineTo(p.x, trailY);
        });
        ctx.strokeStyle = vermilion;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Leading live execution head
      const headNormX = hoverRef.current !== null ? hoverRef.current : 0.76;
      const headX = padX + headNormX * plotW;
      const headY = waveY(mode, headNormX, t, padTop, plotH);

      ctx.strokeStyle = isDark ? 'rgba(234, 88, 43, 0.42)' : 'rgba(217, 72, 31, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(headX, padTop);
      ctx.lineTo(headX, padTop + plotH);
      ctx.stroke();

      if (mode === 'grid') {
        const normY = (headY - padTop) / plotH;
        let band = 0;
        if (normY <= 0.32) band = 1;
        else if (normY >= 0.68) band = -1;
        if (band !== 0 && band !== lastGridBand) {
          lastGridBand = band;
          pulses.push({
            x: headX,
            y: headY,
            color: band > 0 ? jade : vermilion,
            born: nowMs,
            label: band > 0 ? 'SELL' : 'BUY',
          });
          setLiveStatus(
            band > 0
              ? 'Upper grid rung crossed · Sell leg filled'
              : 'Lower grid rung crossed · Buy leg filled',
          );
        } else if (normY > 0.38 && normY < 0.62) {
          lastGridBand = 0;
        }
      }

      if (mode === 'risk-managed') {
        const normY = (headY - padTop) / plotH;
        const phase = normY < 0.25 ? 1 : normY > 0.72 ? 2 : 0;
        if (phase !== 0 && phase !== lastRiskPhase) {
          lastRiskPhase = phase;
          pulses.push({
            x: headX,
            y: headY,
            color: phase === 1 ? jade : crimson,
            born: nowMs,
            label: phase === 1 ? 'TP' : 'STOP',
          });
          setLiveStatus(
            phase === 1
              ? 'Take-Profit zone touched · Locking gains'
              : 'Trailing threshold triggered · Capital protected',
          );
        } else if (phase === 0) {
          lastRiskPhase = 0;
        }
      }

      // Draw active kinetic pulses
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i];
        const age = (nowMs - p.born) / 1000;
        if (age > 1.35) {
          pulses.splice(i, 1);
          continue;
        }
        const radius = 5 + age * 22;
        const alpha = Math.max(0, 1 - age / 1.35);
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = alpha * 0.75;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Draw queued level tags cleanly above curve
      ctx.font = '500 10px "JetBrains Mono", monospace';
      pendingTags.forEach((tag) => {
        const metrics = ctx.measureText(tag.text);
        ctx.fillStyle = tagBg;
        ctx.fillRect(tag.x - 3, tag.y - 10, metrics.width + 6, 13);
        ctx.fillStyle = tag.color;
        ctx.fillText(tag.text, tag.x, tag.y);
      });

      // Live scanner dot
      ctx.fillStyle = vermilion;
      ctx.beginPath();
      ctx.arc(headX, headY, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = bg;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Axis footer stamp
      ctx.fillStyle = mutedInk;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText('ILLUSTRATIVE BOT TELEMETRY · ASENTUM CRON ENGINE', padX, height - 10);

      if (!prefersReduced) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const spec = MODES.find((m) => m.id === activeMode) || MODES[0];

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left - 22) / Math.max(1, rect.width - 44);
    setHoverRatio(Math.max(0.05, Math.min(0.95, nx)));
  };

  return (
    <div className="border border-black/15 bg-white dark:border-white/15 dark:bg-[#1C1C19]">
      {/* Mode selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 bg-[#EFECE4]/70 px-4 py-3 dark:border-white/10 dark:bg-[#232320]">
        <div className="flex flex-wrap items-center gap-1.5">
          {MODES.map((m) => {
            const active = m.id === activeMode;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setActiveMode(m.id);
                  setLiveStatus(`${m.shortTitle} simulation active`);
                }}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#141412]'
                    : 'bg-white text-[#57585C] border border-black/15 hover:text-[#111214] dark:bg-[#141412] dark:text-[#A8A49B] dark:border-white/15 dark:hover:text-[#F2EFE9]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B] tabular-nums">
          Interactive Simulation
        </span>
      </div>

      {/* Kinetic Canvas */}
      <div className="relative h-[250px] sm:h-[275px] w-full">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverRatio(null)}
          className="block h-full w-full cursor-crosshair"
        />
      </div>

      {/* Live Execution Readout */}
      <div className="border-t border-black/10 px-5 py-4 space-y-3 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-xs text-[#111214] dark:text-[#F2EFE9]">{liveStatus}</div>
          <Link
            to={spec.howToAnchor}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#D9481F] dark:text-[#EA582B] hover:underline"
          >
            <span>Inspect bot rules</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
          {spec.ruleSummary}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2.5 font-mono text-[11px] text-[#57585C] dark:border-white/10 dark:text-[#8E8A81]">
          <span>{spec.metricLeft}</span>
          <span>{spec.metricRight}</span>
        </div>
      </div>
    </div>
  );
}

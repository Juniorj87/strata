import React from 'react';
import { StrategyTemplateId } from '../lib/strategies';

export function TrajectoryGraphic({
  strategyId,
  className = 'w-full h-40',
}: {
  strategyId: StrategyTemplateId | string;
  className?: string;
}) {
  const strokeMain = 'currentColor';
  const accent = '#D9481F';
  const forest = '#18794E';

  switch (strategyId) {
    case 'dca':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="DCA timed purchases trajectory">
          <line x1="20" y1="112" x2="340" y2="112" stroke={strokeMain} strokeOpacity="0.16" strokeWidth="1" />
          <path
            d="M28 74 C70 50, 110 88, 160 66 C210 44, 260 76, 332 48"
            stroke={strokeMain}
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />
          {[42, 102, 162, 222, 282, 326].map((x, idx) => {
            const ys = [68, 66, 65, 56, 64, 50];
            return (
              <g key={x}>
                <line x1={x} y1="112" x2={x} y2={ys[idx]} stroke={accent} strokeOpacity="0.35" strokeDasharray="2 2" />
                <rect x={x - 5} y="96" width="10" height="16" fill={accent} fillOpacity={0.22 + idx * 0.12} />
                <circle cx={x} cy={ys[idx]} r="3.5" fill={accent} />
              </g>
            );
          })}
        </svg>
      );

    case 'grid':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Grid range levels trajectory">
          <line x1="24" y1="28" x2="336" y2="28" stroke={forest} strokeOpacity="0.55" strokeDasharray="4 4" />
          <line x1="24" y1="52" x2="336" y2="52" stroke={forest} strokeOpacity="0.35" strokeDasharray="4 4" />
          <line x1="24" y1="88" x2="336" y2="88" stroke={accent} strokeOpacity="0.4" strokeDasharray="4 4" />
          <line x1="24" y1="112" x2="336" y2="112" stroke={accent} strokeOpacity="0.65" strokeDasharray="4 4" />
          <polyline
            points="28,70 76,88 124,52 172,112 224,28 278,88 332,52"
            stroke={strokeMain}
            strokeWidth="1.75"
          />
          <circle cx="76" cy="88" r="4" fill={accent} />
          <circle cx="172" cy="112" r="4" fill={accent} />
          <circle cx="278" cy="88" r="4" fill={accent} />
          <circle cx="124" cy="52" r="4" fill={forest} />
          <circle cx="224" cy="28" r="4" fill={forest} />
        </svg>
      );

    case 'twap':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="TWAP equal timed slices trajectory">
          <line x1="24" y1="114" x2="336" y2="114" stroke={strokeMain} strokeOpacity="0.16" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const x = 40 + i * 38;
            const completed = i < 5;
            return (
              <g key={i}>
                <rect
                  x={x}
                  y="40"
                  width="22"
                  height="74"
                  fill={completed ? accent : strokeMain}
                  fillOpacity={completed ? 0.88 : 0.12}
                />
                <line x1={x + 11} y1="24" x2={x + 11} y2="34" stroke={strokeMain} strokeOpacity="0.4" />
              </g>
            );
          })}
        </svg>
      );

    case 'momentum-trader':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="TWAP drift momentum trajectory">
          <line x1="20" y1="114" x2="340" y2="114" stroke={strokeMain} strokeOpacity="0.16" />
          <path d="M28 106 Q170 100 332 48" stroke={strokeMain} strokeOpacity="0.3" strokeWidth="1.5" strokeDasharray="3 3" />
          <path d="M28 106 Q165 98 332 24" stroke={accent} strokeWidth="2" />
          <line x1="216" y1="20" x2="216" y2="114" stroke={forest} strokeOpacity="0.45" strokeDasharray="3 3" />
          <circle cx="216" cy="64" r="4.5" fill={forest} />
        </svg>
      );

    case 'mean-reversion':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Mean reversion dip trajectory">
          <rect x="24" y="48" width="312" height="44" fill={strokeMain} fillOpacity="0.05" />
          <line x1="24" y1="70" x2="336" y2="70" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />
          <line x1="24" y1="92" x2="336" y2="92" stroke={accent} strokeOpacity="0.6" strokeDasharray="2 3" />
          <path d="M28 66 C76 66, 92 106, 126 106 C164 106, 186 42, 224 42 C262 42, 276 98, 304 98 C320 98, 330 74, 336 68" stroke={strokeMain} strokeWidth="1.75" />
          <circle cx="126" cy="106" r="4.5" fill={accent} />
          <circle cx="304" cy="98" r="4.5" fill={accent} />
        </svg>
      );

    case 'limit-exit':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Take profit price target trajectory">
          <line x1="24" y1="42" x2="336" y2="42" stroke={forest} strokeWidth="1.5" strokeDasharray="4 4" />
          <path d="M28 110 C96 102, 166 84, 240 42" stroke={strokeMain} strokeWidth="2" />
          <path d="M240 42 C276 28, 304 44, 332 52" stroke={strokeMain} strokeOpacity="0.25" strokeDasharray="3 3" strokeWidth="1.5" />
          <circle cx="240" cy="42" r="5" fill={forest} />
        </svg>
      );

    case 'risk-managed':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Risk-managed protection bands trajectory">
          <line x1="24" y1="30" x2="336" y2="30" stroke={forest} strokeOpacity="0.65" strokeDasharray="4 4" />
          <line x1="24" y1="70" x2="336" y2="70" stroke={strokeMain} strokeOpacity="0.2" />
          <line x1="24" y1="110" x2="336" y2="110" stroke="#C22727" strokeOpacity="0.65" strokeDasharray="4 4" />
          <path d="M28 74 L96 50 L158 64 L216 30 L276 80 L330 110" stroke={strokeMain} strokeWidth="1.75" />
          <circle cx="216" cy="30" r="4.5" fill={forest} />
          <circle cx="330" cy="110" r="4.5" fill="#C22727" />
        </svg>
      );

    case 'scale':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Ascending scale-out ladder trajectory">
          {[30, 50, 70, 90, 110].map((y, idx) => (
            <g key={y}>
              <line x1="24" y1={y} x2="336" y2={y} stroke={strokeMain} strokeOpacity="0.14" strokeDasharray="3 3" />
              <rect x={80 + idx * 48} y={y - 4} width="24" height="8" fill={idx < 3 ? forest : accent} fillOpacity="0.85" />
            </g>
          ))}
          <path d="M28 118 L104 90 L188 70 L284 30" stroke={strokeMain} strokeWidth="1.5" />
        </svg>
      );

    case 'momentum-signal':
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Scheduled on-chain signal pulses">
          <line x1="24" y1="70" x2="336" y2="70" stroke={strokeMain} strokeOpacity="0.2" />
          {[56, 116, 176, 236, 296].map((x, idx) => {
            const up = idx === 1 || idx === 3 || idx === 4;
            const y = up ? 34 : 104;
            return (
              <g key={x}>
                <line x1={x} y1="70" x2={x} y2={y} stroke={up ? forest : accent} strokeWidth="2" />
                <circle cx={x} cy={y} r="4.5" fill={up ? forest : accent} />
              </g>
            );
          })}
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 360 140" fill="none" className={className} aria-label="Custom strategy contract execution">
          <rect x="34" y="28" width="292" height="84" stroke={strokeMain} strokeOpacity="0.22" strokeWidth="1.25" />
          <line x1="56" y1="54" x2="176" y2="54" stroke={accent} strokeWidth="2.2" />
          <line x1="56" y1="72" x2="256" y2="72" stroke={strokeMain} strokeOpacity="0.55" strokeWidth="2" />
          <line x1="56" y1="90" x2="212" y2="90" stroke={strokeMain} strokeOpacity="0.3" strokeWidth="2" />
        </svg>
      );
  }
}

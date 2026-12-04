import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { SiteShell } from './SiteShell';
import { AppLink } from '../ui/AppLink';
import { KineticBotCanvas } from './KineticBotCanvas';
import { CapabilityShowcase } from './CapabilityShowcase';

const BENEFITS = [
  {
    num: '01',
    title: 'Always awake without browser tabs',
    body: 'Once initialized, Asentum executes your bot directly inside the network Cron schedule. Close your browser, travel, or sleep—your rules keep running on time.',
    glyph: 'clock',
  },
  {
    num: '02',
    title: 'Mechanical discipline over impulse',
    body: 'Bots do not hesitate on dips or chase green candles. Dips, grid levels, timed slices, and trailing exits execute the moment your exact conditions are met.',
    glyph: 'wave',
  },
  {
    num: '03',
    title: 'Trading capital isolated from gas fees',
    body: 'Before signing, STRATA separates the ASE or tokens reserved for trades from the small refundable Cron gas escrow. Nothing is hidden or blended.',
    glyph: 'split',
  },
  {
    num: '04',
    title: 'Single-owner wallet custody',
    body: 'Every bot deploys as an isolated contract owned strictly by your Asentum wallet. Pause execution, inspect state, or withdraw every remaining asset anytime.',
    glyph: 'custody',
  },
] as const;

function BenefitKineticGlyph({ kind }: { kind: (typeof BENEFITS)[number]['glyph'] }) {
  if (kind === 'clock') {
    return (
      <svg viewBox="0 0 120 36" fill="none" className="h-9 w-28 text-[#111214] dark:text-[#F2EFE9]" aria-hidden="true">
        <line x1="6" y1="18" x2="114" y2="18" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" />
        {[20, 46, 72, 98].map((x) => (
          <line key={x} x1={x} y1="12" x2={x} y2="24" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1" />
        ))}
        <motion.circle
          cy="18"
          r="4"
          fill="#EA582B"
          initial={{ cx: 20 }}
          animate={{ cx: [20, 46, 72, 98, 20] }}
          transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>
    );
  }
  if (kind === 'wave') {
    return (
      <svg viewBox="0 0 120 36" fill="none" className="h-9 w-28 text-[#111214] dark:text-[#F2EFE9]" aria-hidden="true">
        <line x1="6" y1="10" x2="114" y2="10" stroke="#27B376" strokeOpacity="0.55" strokeDasharray="3 3" />
        <line x1="6" y1="26" x2="114" y2="26" stroke="#EA582B" strokeOpacity="0.55" strokeDasharray="3 3" />
        <motion.path
          d="M8 18 Q26 6, 44 18 T80 18 T112 18"
          stroke="currentColor"
          strokeWidth="1.5"
          initial={{ pathLength: 0.4, opacity: 0.55 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 2.2, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
        />
      </svg>
    );
  }
  if (kind === 'split') {
    return (
      <svg viewBox="0 0 120 36" fill="none" className="h-9 w-28 text-[#111214] dark:text-[#F2EFE9]" aria-hidden="true">
        <rect x="8" y="11" width="66" height="14" fill="currentColor" fillOpacity="0.88" />
        <motion.rect
          x="80"
          y="11"
          height="14"
          fill="#EA582B"
          initial={{ width: 28 }}
          animate={{ width: [28, 20, 28] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 36" fill="none" className="h-9 w-28 text-[#111214] dark:text-[#F2EFE9]" aria-hidden="true">
      <rect x="8" y="6" width="104" height="24" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
      <motion.rect
        y="12"
        width="12"
        height="12"
        fill="#EA582B"
        initial={{ x: 16 }}
        animate={{ x: [16, 92, 16] }}
        transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}
      />
    </svg>
  );
}

export function LandingPage() {
  return (
    <SiteShell>
      {/* 1. OPENING BROADSHEET WITH LIVE KINETIC SIMULATION */}
      <section className="mx-auto max-w-6xl px-6 pt-12 pb-16 lg:pt-18 lg:pb-24">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-8">
            <div className="space-y-4">
              <p className="text-sm font-medium text-[#D9481F] dark:text-[#EA582B]">
                Autonomous Trading Bots on Asentum
              </p>
              <h1
                className="font-display font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.5rem, 4.3vw, 3.85rem)', lineHeight: 1.05 }}
              >
                Your rules in motion. Without watching charts.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-[#57585C] dark:text-[#A8A49B] sm:text-lg">
                STRATA turns clear buying, grid, slicing, and exit protection rules into self-executing bots on the Asentum blockchain. Keep full wallet custody, separate trading capital from gas, and let the network work around the clock.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <AppLink
                to="/app"
                className="inline-flex items-center gap-2.5 bg-[#D9481F] px-7 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#BD3B16]"
              >
                <span>Open Bot Studio</span>
                <ArrowRight className="h-4 w-4" />
              </AppLink>
              <Link
                to="/how-to"
                className="inline-flex items-center gap-1.5 border-b border-black/30 pb-1 text-sm font-medium text-[#111214] transition-colors hover:border-[#D9481F] hover:text-[#D9481F] dark:border-white/30 dark:text-[#F2EFE9] dark:hover:border-[#EA582B] dark:hover:text-[#EA582B]"
              >
                <span>How every bot works</span>
              </Link>
            </div>

            {/* Editorial capability ledger */}
            <div className="grid grid-cols-3 gap-6 border-t border-black/15 pt-6 dark:border-white/10">
              <div>
                <div className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9] tabular-nums">
                  9 Bots
                </div>
                <p className="mt-1 text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Ready-made strategies plus custom JS logic
                </p>
              </div>
              <div>
                <div className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  24 / 7
                </div>
                <p className="mt-1 text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Scheduled on-chain via Asentum Cron
                </p>
              </div>
              <div>
                <div className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  100%
                </div>
                <p className="mt-1 text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Non-custodial ownership in your wallet
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <KineticBotCanvas />
          </div>
        </div>
      </section>

      {/* 2. WHAT YOU GAIN — CORE BENEFITS */}
      <section
        id="benefits"
        className="border-t border-black/15 bg-[#EFECE4]/70 py-20 lg:py-24 dark:border-white/10 dark:bg-[#1C1C19]"
      >
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-black/15 pb-8 dark:border-white/10">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">
                Why STRATA
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] [text-wrap:balance] sm:text-4xl">
                Built to give your strategy consistency, clarity, and control.
              </h2>
            </div>
            <Link
              to="/docs"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#111214] hover:text-[#D9481F] dark:text-[#F2EFE9] dark:hover:text-[#EA582B] shrink-0"
            >
              <span>Read technical docs</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
            {BENEFITS.map((item) => (
              <div
                key={item.num}
                className="border border-black/15 bg-white p-7 space-y-4 dark:border-white/10 dark:bg-[#141412]"
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                    {item.num}
                  </span>
                  <BenefitKineticGlyph kind={item.glyph} />
                </div>
                <h3 className="font-display text-xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. KINETIC BOT CAPABILITIES SHOWCASE */}
      <section
        id="capabilities"
        className="border-t border-black/15 bg-[#F7F5F0] py-20 lg:py-28 dark:border-white/10 dark:bg-[#141412]"
      >
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col gap-5 border-b border-black/15 pb-8 lg:flex-row lg:items-end lg:justify-between dark:border-white/10">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">
                Bot Capabilities
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] [text-wrap:balance] sm:text-4xl">
                Pick the behavior you want. See how it acts before deploying.
              </h2>
            </div>
            <Link
              to="/how-to"
              className="inline-flex items-center gap-2 border border-black/15 bg-white px-5 py-2.5 text-xs font-medium text-[#111214] transition-colors hover:border-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#F2EFE9] dark:hover:border-white/40 shrink-0"
            >
              <span>Explore all 9 bots step-by-step</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-10">
            <CapabilityShowcase />
          </div>
        </div>
      </section>

      {/* 4. THREE-STEP LIFECYCLE */}
      <section className="border-t border-black/15 bg-[#EFECE4]/70 py-20 lg:py-24 dark:border-white/10 dark:bg-[#1C1C19]">
        <div className="mx-auto max-w-6xl px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">
              Simple Workflow
            </p>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] sm:text-4xl">
              From clear intent to live autonomous bot.
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="border border-black/15 bg-white p-6 space-y-3 dark:border-white/10 dark:bg-[#141412]">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                STEP 01
              </span>
              <h3 className="font-display text-xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Select a bot &amp; define rules
              </h3>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Choose accumulation, range grid, TWAP slicing, or exit protection—or describe your goal to the built-in AI assistant and let it draft the parameters for you.
              </p>
            </div>
            <div className="border border-black/15 bg-white p-6 space-y-3 dark:border-white/10 dark:bg-[#141412]">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                STEP 02
              </span>
              <h3 className="font-display text-xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Review capital &amp; gas escrow
              </h3>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Inspect the exact trading capital and small Cron gas reserve separately before confirming from your Asentum wallet.
              </p>
            </div>
            <div className="border border-black/15 bg-white p-6 space-y-3 dark:border-white/10 dark:bg-[#141412]">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                STEP 03
              </span>
              <h3 className="font-display text-xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Step back or stop anytime
              </h3>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Asentum’s Cron Registry executes on schedule in the background. Pause or withdraw all remaining funds whenever you choose.
              </p>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-6 border-t border-black/15 pt-8 dark:border-white/10">
            <Link
              to="/how-to"
              className="inline-flex items-center gap-2 text-sm font-medium text-[#111214] hover:text-[#D9481F] dark:text-[#F2EFE9] dark:hover:text-[#EA582B]"
            >
              <span>Read the How-To breakdown for every bot</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/docs"
              className="inline-flex items-center gap-2 text-sm font-medium text-[#57585C] hover:text-[#111214] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
            >
              <span>Complete technical &amp; contract documentation</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. CLOSING INVITATION */}
      <section className="border-t border-black/15 bg-[#111214] py-20 text-[#F7F5F0] dark:border-white/10 dark:bg-[#0D0D0B]">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <h2 className="font-display text-3xl font-semibold tracking-tight [text-wrap:balance] sm:text-4xl">
            Stop babysitting charts. Put disciplined bots to work.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/70">
            Open the STRATA workspace to launch your first bot, or read the full bot-by-bot guide first.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <AppLink
              to="/app"
              className="inline-flex items-center gap-2.5 bg-[#D9481F] px-7 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[#BD3B16]"
            >
              <span>Open STRATA App</span>
              <ArrowRight className="h-4 w-4" />
            </AppLink>
            <Link
              to="/how-to"
              className="inline-flex items-center gap-2 border border-white/25 px-6 py-3.5 text-sm font-medium text-[#F7F5F0] transition-colors hover:bg-white/10"
            >
              <span>How Every Bot Works</span>
            </Link>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

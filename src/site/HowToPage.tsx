import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { SiteShell } from './SiteShell';
import { AppLink } from '../ui/AppLink';
import { TrajectoryGraphic } from '../ui/TrajectoryGraphic';
import {
  STRATEGIES,
  STRATEGY_CATEGORIES,
  StrategyCategory,
  StrategyTemplateId,
} from '../lib/strategies';

interface BotGuideDetails {
  bestFor: string;
  steps: string[];
  outcome: string;
}

const BOT_GUIDES: Record<StrategyTemplateId, BotGuideDetails> = {
  dca: {
    bestFor: 'Long-term accumulation during uncertain or sideways-to-volatile markets without guessing exact bottoms.',
    steps: [
      'You specify the ASE spend per interval, total ASE budget, and execution frequency (from 5 minutes to 24 hours).',
      'At each Cron tick, the contract verifies remaining budget and swaps your fixed ASE slice into the target asset with a 2% slippage cap.',
      'Once the cumulative spend reaches your total budget, the bot automatically pauses further buys until you top up or withdraw.',
    ],
    outcome: 'Builds a time-averaged entry price automatically without manual orders.',
  },
  grid: {
    bestFor: 'Range-bound or choppy markets where spot price oscillates repeatedly between support and resistance.',
    steps: [
      'When initialized, the contract snapshots current spot price and creates N buy rungs below and N sell rungs above spaced by your percentage step.',
      'You fund both ASE (for lower buy levels) and token inventory (for upper sell levels). The first check waits 5 minutes so you can finish token funding.',
      'Whenever spot price crosses an armed level on a 60-second check, the bot executes that buy or sell leg and tracks level state cleanly.',
    ],
    outcome: 'Turns sideways price swings into structured buy-low, sell-high trades automatically.',
  },
  twap: {
    bestFor: 'Exiting a larger token position without causing steep price impact on an AMM liquidity pool.',
    steps: [
      'You define the total token inventory to unwind and how many equal slices to divide it into (2 to 100 slices).',
      'After deploying and transferring your token allocation to the contract, the Cron Registry triggers one slice every 5 minutes.',
      'After the final slice clears into ASE, the contract automatically unregisters its schedule so no idle gas is spent.',
    ],
    outcome: 'Delivers smooth, predictable exit pricing across time with minimal slippage.',
  },
  'momentum-trader': {
    bestFor: 'Selling into sustained upward price acceleration while avoiding false single-block spikes.',
    steps: [
      'The bot reads the pool cumulative TWAP oracle on every check interval. The first two runs establish a clean price baseline.',
      'When upward TWAP drift between consecutive windows exceeds your threshold percentage, the contract sells one configured token clip.',
      'Execution continues within your total token allocation and pauses automatically once inventory is sold.',
    ],
    outcome: 'Captures verified trend strength mechanically instead of reacting to noise.',
  },
  'mean-reversion': {
    bestFor: 'Systematic dip buying when an asset temporarily trades below its recent equilibrium price.',
    steps: [
      'The contract initializes a rolling reference price from the live pool and checks spot price at your chosen interval.',
      'If spot drops below the rolling reference by your configured deviation percentage, the bot swaps one ASE slice into tokens.',
      'If price stays calm, the rolling reference gently adapts toward spot so the bot remains calibrated to current market levels.',
    ],
    outcome: 'Automates disciplined pullback entries without staring at intraday dips.',
  },
  'limit-exit': {
    bestFor: 'Hands-free profit taking when you already have a specific upside percentage target in mind.',
    steps: [
      'You enter the token quantity to sell and the percentage gain above current spot price that triggers execution.',
      'On each scheduled check, the contract compares live pool spot price against your locked target price.',
      'The moment spot reaches or exceeds your target, the contract sells the full allocation into ASE and stops permanently.',
    ],
    outcome: 'Acts like an on-chain scheduled take-profit order with full owner custody.',
  },
  'risk-managed': {
    bestFor: 'Protecting open token holdings simultaneously against downside drops, upside targets, and peak reversals.',
    steps: [
      'At initialization, the contract records your entry price basis and begins tracking the highest price observed since launch.',
      'On each scheduled check, it evaluates three guards: Stop-Loss below entry, Take-Profit above entry, and Trailing Drawdown below the highest peak.',
      'If any enabled rule triggers, the bot sells up to your configured clip size per run until the position is safely exited.',
    ],
    outcome: 'Automates comprehensive downside protection and trailing profit locks 24/7.',
  },
  scale: {
    bestFor: 'Selling gradually into a rally across multiple ascending price milestones instead of exiting all at once.',
    steps: [
      'You choose tokens sold per rung, number of levels (2–20), and the top percentage upside from current spot.',
      'The contract calculates evenly spaced ascending price triggers between spot and your top target.',
      'As spot climbs through each rung, that rung executes once and moves to filled—capturing higher average pricing if a rally extends.',
    ],
    outcome: 'Distributes profit taking smoothly across an entire upward move.',
  },
  'momentum-signal': {
    bestFor: 'Publishing verifiable on-chain market signals for monitoring, alerts, or downstream contracts without risking capital.',
    steps: [
      'This bot requires zero trading capital—only a small ASE deposit in the Cron gas escrow.',
      'At your sampling interval, it compares pool cumulative TWAP movement against your sensitivity threshold.',
      'It emits clean on-chain buy, sell, or hold Signal events visible in your strategy activity log and Asentum Explorer.',
    ],
    outcome: 'Continuous on-chain signal telemetry with zero token custody exposure.',
  },
  custom: {
    bestFor: 'Engineers and quantitative traders building bespoke rules beyond the 9 pre-built templates.',
    steps: [
      'Open Contract Studio inside the app to write or inspect Asentum JavaScript contract logic with instant syntax checks.',
      'Verify source integrity with deterministic BLAKE3 hashing before deployment.',
      'Deploy directly from your wallet and attach any Cron Registry millisecond schedule.',
    ],
    outcome: 'Unrestricted custom automation using the exact same non-custodial Asentum runtime.',
  },
};

function fundingBadgeText(type: string) {
  if (type === 'ase') return 'Funded in ASE';
  if (type === 'tokens') return 'Funded in Tokens';
  if (type === 'both') return 'Funded in ASE + Tokens';
  return 'Gas Escrow Only';
}

export function HowToPage() {
  const [selectedCategory, setSelectedCategory] = useState<StrategyCategory | 'All'>('All');

  const visibleStrategies =
    selectedCategory === 'All'
      ? STRATEGIES
      : STRATEGIES.filter((s) => s.category === selectedCategory);

  return (
    <SiteShell>
      {/* Opening Header */}
      <section className="mx-auto max-w-6xl px-6 pt-14 pb-12 border-b border-black/15 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">How It Works</p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] [text-wrap:balance] sm:text-5xl">
          How Every STRATA Bot Operates
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
          Every bot runs as an isolated smart contract owned exclusively by your Asentum wallet and triggered automatically by the network Cron Registry. Below is the exact breakdown for all 9 ready-made bots plus custom contracts.
        </p>

        {/* Shared 4-Step Execution Architecture */}
        <div className="mt-10 grid grid-cols-1 gap-6 border-t border-black/15 pt-8 sm:grid-cols-2 lg:grid-cols-4 dark:border-white/10">
          <div className="space-y-1.5">
            <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">01 · DEPLOY</span>
            <h2 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
              Isolated Contract
            </h2>
            <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
              Your wallet deploys a dedicated bot contract. Only your address has owner authority.
            </p>
          </div>
          <div className="space-y-1.5">
            <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">02 · SCHEDULE</span>
            <h2 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
              Capital + Cron Escrow
            </h2>
            <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
              Trading budget and refundable gas escrow are separated clearly at initialization.
            </p>
          </div>
          <div className="space-y-1.5">
            <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">03 · EXECUTE</span>
            <h2 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
              Autonomous Checks
            </h2>
            <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
              Asentum triggers your bot on schedule (60s minimum) even when you are offline.
            </p>
          </div>
          <div className="space-y-1.5">
            <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">04 · CONTROL</span>
            <h2 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
              Pause or Withdraw
            </h2>
            <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
              Stop at any time to reclaim remaining ASE, tokens, and unused gas escrow.
            </p>
          </div>
        </div>

        {/* Built-In AI Assistant Callout */}
        <div className="mt-8 border border-black/15 bg-white p-6 dark:border-white/15 dark:bg-[#1C1C19]">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1.5 max-w-2xl">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">BUILT-IN AI ASSISTANT</span>
              <h2 className="font-display text-lg font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Draft Strategies &amp; Check Bots in Plain Language
              </h2>
              <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Open <strong>AI</strong> in the app header (or use the <strong>AI Strategy Drafter</strong> in Create Bot) with your own free Google Gemini, Groq, or OpenRouter key. Describe a goal to auto-fill bot settings, or ask why an active bot hasn&apos;t traded yet—the assistant checks live on-chain prices and replies in any language.
              </p>
            </div>
            <AppLink
              to="/app/settings"
              className="inline-flex shrink-0 items-center gap-2 border border-black/15 bg-[#F7F5F0] px-4 py-2.5 text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#141412] dark:text-[#F2EFE9]"
            >
              <span>Configure Free AI Key</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </AppLink>
          </div>
        </div>
      </section>

      {/* Filter Bar + Two-Column Bot Reference */}
      <section className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/15 pb-6 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...STRATEGY_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#141412]'
                    : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <span className="font-mono text-xs text-[#57585C] dark:text-[#A8A49B] tabular-nums">
            Showing {visibleStrategies.length} of {STRATEGIES.length} strategies
          </span>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-12 lg:grid-cols-12">
          {/* Left Sticky Jump Index */}
          <aside className="hidden lg:block lg:col-span-3">
            <div className="sticky top-24 space-y-2 border-t border-black/15 pt-4 dark:border-white/10">
              <div className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9] mb-3">
                Bot Directory
              </div>
              <nav className="flex flex-col gap-1.5">
                {visibleStrategies.map((s, idx) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className="flex items-center gap-2.5 py-1 text-xs text-[#57585C] hover:text-[#D9481F] dark:text-[#A8A49B] dark:hover:text-[#EA582B] transition-colors"
                  >
                    <span className="font-mono text-[11px] tabular-nums text-[#D9481F] dark:text-[#EA582B]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate">{s.name}</span>
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          {/* Right Detailed Bot Chapters */}
          <div className="lg:col-span-9 space-y-16">
            {visibleStrategies.map((strategy, idx) => {
              const guide = BOT_GUIDES[strategy.id];
              return (
                <article
                  key={strategy.id}
                  id={strategy.id}
                  className="scroll-mt-24 border-t border-black/15 pt-10 space-y-8 dark:border-white/15"
                >
                  {/* Title & Category */}
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[#57585C] dark:text-[#A8A49B]">
                        <span className="text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span>{strategy.category}</span>
                        <span>·</span>
                        <span>{fundingBadgeText(strategy.fundingType)}</span>
                      </div>
                      <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9] sm:text-3xl">
                        {strategy.name}
                      </h2>
                      <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                        {strategy.plainExplanation}
                      </p>
                    </div>

                    <AppLink
                      to={
                        strategy.id === 'custom'
                          ? '/app/developer'
                          : `/app?strategy=${strategy.id}`
                      }
                      className="inline-flex items-center gap-2 bg-[#D9481F] px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#BD3B16] whitespace-nowrap shrink-0 self-start"
                    >
                      <span>Launch {strategy.shortLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </AppLink>
                  </div>

                  {/* Visual Trajectory Plate + Best For */}
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-12 items-stretch">
                    <div className="md:col-span-7 relative overflow-hidden border border-black/15 bg-white p-5 flex items-center dark:border-white/15 dark:bg-[#1C1C19]">
                      <motion.div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-px bg-[#D9481F]/35 dark:bg-[#EA582B]/40"
                        initial={{ left: '8%' }}
                        animate={{ left: ['8%', '92%', '8%'] }}
                        transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
                      />
                      <TrajectoryGraphic
                        strategyId={strategy.id}
                        className="w-full h-36 text-[#111214] dark:text-[#F2EFE9]"
                      />
                    </div>

                    <div className="md:col-span-5 border border-black/15 bg-[#EFECE4]/70 p-5 flex flex-col justify-between space-y-4 dark:border-white/10 dark:bg-[#1C1C19]">
                      <div>
                        <div className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">
                          When to use this bot
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                          {guide.bestFor}
                        </p>
                      </div>
                      <div className="border-t border-black/10 pt-3 dark:border-white/10">
                        <div className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">
                          Key advantage
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                          {guide.outcome}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Step-by-Step Execution Flow */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">
                      Step-by-step execution mechanics
                    </h3>
                    <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {guide.steps.map((step, stepIdx) => (
                        <li
                          key={stepIdx}
                          className="border border-black/15 bg-white p-4 space-y-2 dark:border-white/10 dark:bg-[#1C1C19]"
                        >
                          <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B] tabular-nums">
                            STEP {stepIdx + 1}
                          </div>
                          <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                            {step}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Parameters Table */}
                  {strategy.params.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9]">
                        Configurable parameters
                      </h3>
                      <div className="overflow-x-auto border-t border-b border-black/15 bg-white dark:border-white/15 dark:bg-[#1C1C19]">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-black/10 text-[#57585C] dark:border-white/10 dark:text-[#A8A49B]">
                              <th className="py-2.5 px-4 font-medium">Parameter</th>
                              <th className="py-2.5 px-4 font-medium">Default</th>
                              <th className="py-2.5 px-4 font-medium">What it controls</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/10 dark:divide-white/10">
                            {strategy.params.map((p) => {
                              const defaultDisplay =
                                p.type === 'select'
                                  ? p.options?.find((o) => o.value === p.defaultValue)?.label ||
                                    p.defaultValue
                                  : `${p.defaultValue}${p.unit ? ` ${p.unit}` : ''}`;
                              return (
                                <tr key={p.key}>
                                  <td className="py-3 px-4 font-medium text-[#111214] dark:text-[#F2EFE9] whitespace-nowrap">
                                    {p.label}
                                  </td>
                                  <td className="py-3 px-4 font-mono tabular-nums text-[#57585C] dark:text-[#A8A49B] whitespace-nowrap">
                                    {defaultDisplay}
                                  </td>
                                  <td className="py-3 px-4 text-[#57585C] dark:text-[#A8A49B]">
                                    {p.helper}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Execution & Escrow Footnote */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-4 text-xs text-[#57585C] dark:border-white/10 dark:text-[#A8A49B]">
                    <span>{strategy.executionNote}</span>
                    <span className="font-mono tabular-nums text-[#111214] dark:text-[#F2EFE9]">
                      Recommended gas escrow: {strategy.defaultEscrowAse} ASE (min{' '}
                      {strategy.minEscrowAse} ASE)
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLink } from '../ui/AppLink';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { TrajectoryGraphic } from '../ui/TrajectoryGraphic';
import { getStrategyDefinition, StrategyTemplateId } from '../lib/strategies';

interface CapabilityPillar {
  id: string;
  index: string;
  title: string;
  outcome: string;
  description: string;
  primaryBotId: StrategyTemplateId;
  includedBots: { id: StrategyTemplateId; label: string; tagline: string }[];
}

const CAPABILITY_PILLARS: CapabilityPillar[] = [
  {
    id: 'accumulate',
    index: '01',
    title: 'Accumulate Without Timing Anxiety',
    outcome: 'Build positions steadily across calm and volatile weeks.',
    description:
      'Instead of guessing the exact bottom, let automated rules deploy ASE on a reliable schedule—or step in automatically whenever spot price dips below a rolling average.',
    primaryBotId: 'dca',
    includedBots: [
      { id: 'dca', label: 'Dollar-Cost Averaging (DCA)', tagline: 'Fixed-interval buys until your ASE budget is invested.' },
      { id: 'mean-reversion', label: 'Mean Reversion', tagline: 'Buys only when spot dips below a rolling reference.' },
    ],
  },
  {
    id: 'range',
    index: '02',
    title: 'Harvest Sideways Market Swings',
    outcome: 'Turn choppy price ranges into structured buy-low, sell-high legs.',
    description:
      'Define evenly spaced buy rungs below spot and sell rungs above it. Whenever the pool moves across a rung, your bot executes that leg automatically while you are away.',
    primaryBotId: 'grid',
    includedBots: [
      { id: 'grid', label: 'Grid Trading', tagline: 'Two-sided levels spaced cleanly around market price.' },
    ],
  },
  {
    id: 'execute',
    index: '03',
    title: 'Exit Large Positions Cleanly',
    outcome: 'Avoid pushing the market against yourself with one oversized swap.',
    description:
      'Split token exits across timed slices or ascending price rungs so every sale clears into available pool liquidity with predictable, disciplined pacing.',
    primaryBotId: 'twap',
    includedBots: [
      { id: 'twap', label: 'TWAP Slicer', tagline: 'Breaks one allocation into equal 5-minute slices.' },
      { id: 'scale', label: 'Scale Out Ladder', tagline: 'Sells equal rungs as price climbs toward your target.' },
      { id: 'momentum-trader', label: 'Momentum Execution', tagline: 'Sells into verified upward TWAP acceleration.' },
    ],
  },
  {
    id: 'protect',
    index: '04',
    title: 'Guard Upside & Emit Signals',
    outcome: 'Lock profits, cap drawdowns, or publish on-chain triggers 24/7.',
    description:
      'Attach automated Stop-Loss, Take-Profit, and peak-tracking Trailing Drawdown rules—or run gas-only signal monitors and write your own custom JavaScript bot logic.',
    primaryBotId: 'risk-managed',
    includedBots: [
      { id: 'risk-managed', label: 'Risk-Managed Exit', tagline: 'Stop-Loss, Take-Profit, and Trailing Drawdown.' },
      { id: 'limit-exit', label: 'Take Profit Trigger', tagline: 'Single automated exit once upside target hits.' },
      { id: 'momentum-signal', label: 'TWAP Signal Feed', tagline: 'Zero-capital monitor publishing on-chain signals.' },
      { id: 'custom', label: 'Custom JS Strategy', tagline: 'Deploy custom scheduled JavaScript contracts.' },
    ],
  },
];

export function CapabilityShowcase() {
  const [selectedPillarId, setSelectedPillarId] = useState<string>('accumulate');
  const [previewBotId, setPreviewBotId] = useState<StrategyTemplateId>('dca');

  const activePillar =
    CAPABILITY_PILLARS.find((p) => p.id === selectedPillarId) || CAPABILITY_PILLARS[0];

  const activeBot = getStrategyDefinition(previewBotId);

  const handleSelectPillar = (pillar: CapabilityPillar) => {
    setSelectedPillarId(pillar.id);
    setPreviewBotId(pillar.primaryBotId);
  };

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      {/* Left Interactive Pillar Selector */}
      <div className="lg:col-span-5 divide-y divide-black/15 border-t border-b border-black/15 dark:divide-white/10 dark:border-white/10">
        {CAPABILITY_PILLARS.map((pillar) => {
          const isSelected = pillar.id === activePillar.id;
          return (
            <button
              key={pillar.id}
              type="button"
              onClick={() => handleSelectPillar(pillar)}
              className={`w-full px-5 py-5 text-left transition-colors ${
                isSelected
                  ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#141412]'
                  : 'bg-transparent text-[#111214] hover:bg-[#EFECE4] dark:text-[#F2EFE9] dark:hover:bg-[#1C1C19]'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isSelected
                        ? 'text-[#EA582B] dark:text-[#D9481F]'
                        : 'text-[#D9481F] dark:text-[#EA582B]'
                    }`}
                  >
                    {pillar.index}
                  </span>
                  <h3 className="mt-1 font-display text-lg font-semibold leading-snug">
                    {pillar.title}
                  </h3>
                  <p
                    className={`mt-1.5 text-xs leading-relaxed ${
                      isSelected
                        ? 'text-white/75 dark:text-[#141412]/75'
                        : 'text-[#57585C] dark:text-[#A8A49B]'
                    }`}
                  >
                    {pillar.outcome}
                  </p>
                </div>
                <ArrowRight
                  className={`mt-1 h-4 w-4 shrink-0 ${
                    isSelected
                      ? 'text-[#EA582B] dark:text-[#D9481F]'
                      : 'text-[#57585C] dark:text-[#A8A49B]'
                  }`}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Right Animated D3-style Vector Stage */}
      <div className="lg:col-span-7">
        <motion.div
          key={activePillar.id}
          initial={{ opacity: 0.7, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="border border-black/15 bg-white p-7 sm:p-8 space-y-6 dark:border-white/15 dark:bg-[#1C1C19]"
        >
          <div className="space-y-2">
            <div className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">
              Capability {activePillar.index} · {activeBot.category}
            </div>
            <h3 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
              {activeBot.name}
            </h3>
            <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
              {activePillar.description}
            </p>
          </div>

          {/* Animated Kinetic Trajectory Plate */}
          <div className="relative overflow-hidden border border-black/15 bg-[#F7F5F0] p-5 dark:border-white/10 dark:bg-[#141412]">
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-px bg-[#D9481F]/45 dark:bg-[#EA582B]/45"
              initial={{ left: '6%' }}
              animate={{ left: ['6%', '94%', '6%'] }}
              transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.div
              key={activeBot.id}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25 }}
            >
              <TrajectoryGraphic
                strategyId={activeBot.id}
                className="w-full h-36 text-[#111214] dark:text-[#F2EFE9]"
              />
            </motion.div>
            <div className="mt-2 flex items-center justify-between border-t border-black/10 pt-2.5 text-xs text-[#57585C] dark:border-white/10 dark:text-[#A8A49B]">
              <span>{activeBot.oneLiner}</span>
            </div>
          </div>

          {/* Bots inside this capability */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#57585C] dark:text-[#A8A49B]">
              Included bots in this capability
            </div>
            <div className="flex flex-wrap gap-2">
              {activePillar.includedBots.map((bot) => {
                const selected = bot.id === activeBot.id;
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => setPreviewBotId(bot.id)}
                    className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#141412]'
                        : 'border border-black/15 bg-[#F7F5F0] text-[#111214] hover:border-black/40 dark:border-white/15 dark:bg-[#141412] dark:text-[#F2EFE9] dark:hover:border-white/40'
                    }`}
                  >
                    {bot.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-black/10 pt-5 dark:border-white/10">
            <Link
              to={`/how-to#${activeBot.id}`}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#111214] hover:text-[#D9481F] dark:text-[#F2EFE9] dark:hover:text-[#EA582B]"
            >
              <span>How {activeBot.shortLabel} works</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            <AppLink
              to={
                activeBot.id === 'custom'
                  ? '/app/developer'
                  : `/app?strategy=${activeBot.id}`
              }
              className="inline-flex items-center gap-2 bg-[#D9481F] px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[#BD3B16]"
            >
              <span>Launch in App</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </AppLink>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AppLink } from '../ui/AppLink';
import { ArrowRight, Check, Copy, ExternalLink } from 'lucide-react';
import {
  ASEDEX_AMM,
  ASEPAD_API_URL,
  AURAS_AMM,
  CHAIN_ID,
  CRON_REGISTRY,
  CRON_REGISTRY_ASE1,
  DEFAULT_RPC_URL,
  EXPLORER_URL,
  NATIVE_TOKEN,
  STRATA_HUB,
} from '../lib/asentum';
import { STRATEGIES, StrategyTemplateId } from '../lib/strategies';

interface ContractSpec {
  id: StrategyTemplateId;
  signature: string;
  initValueRule: string;
  tickFrequency: string;
  gasLimit: string;
  events: string[];
  notes: string;
}

const CONTRACT_SPECS: ContractSpec[] = [
  {
    id: 'dca',
    signature: 'init(poolId, token, buySizeAseWei, totalBudgetAseWei, intervalSec, ammAddress)',
    initValueRule: 'totalBudgetAseWei + Cron Gas Escrow (min 0.01 ASE)',
    tickFrequency: '60s to 86,400s (user selected)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'DcaConfigured', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Auto-stops once spentAseWei >= totalBudgetAseWei.',
  },
  {
    id: 'grid',
    signature:
      'init(poolId, token, stepBps, levels, sellSizeWei, sellBudgetWei, buySizeAseWei, buyBudgetAseWei, decimals, ammAddress)',
    initValueRule: 'buyBudgetAseWei + Cron Gas Escrow (min 0.02 ASE)',
    tickFrequency: '60s checks (first check delayed 5 min for token funding)',
    gasLimit: '800,000',
    events: ['StrataDeploy', 'GridConfigured', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Requires follow-up ARC-20 token transfer equal to sellBudgetWei for upper sell rungs.',
  },
  {
    id: 'twap',
    signature: 'init(poolId, token, notionalWei, slices, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.01 ASE)',
    tickFrequency: '300s (5 minutes fixed per slice)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'Armed', 'Approved', 'Fill', 'Completed', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Requires ARC-20 token transfer equal to notionalWei; auto-completes after final slice.',
  },
  {
    id: 'momentum-trader',
    signature: 'init(poolId, token, thresholdBps, sizeWei, intervalSec, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.02 ASE)',
    tickFrequency: '60s to 3,600s (user selected)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'Fill', 'Stopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'First 2 ticks sample cumulative TWAP baseline before evaluating upward momentum.',
  },
  {
    id: 'mean-reversion',
    signature:
      'init(poolId, token, deviationBps, buySizeAseWei, totalBudgetAseWei, decimals, intervalSec, ammAddress)',
    initValueRule: 'totalBudgetAseWei + Cron Gas Escrow (min 0.02 ASE)',
    tickFrequency: '60s to 3,600s (user selected)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Compares spot price to rolling average and buys ASE slices when dip >= deviationBps.',
  },
  {
    id: 'limit-exit',
    signature: 'init(poolId, token, sizeWei, budgetWei, decimals, targetUpsideBps, intervalSec, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.01 ASE)',
    tickFrequency: '60s to 900s (user selected)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Sells sizeWei once spot >= entrySpot * (1 + targetUpsideBps / 10000), then auto-stops.',
  },
  {
    id: 'risk-managed',
    signature:
      'init(poolId, token, sizeWei, budgetWei, decimals, costBasisAseWeiPerToken, dailyLossLimitAseWei, stopLossBps, takeProfitBps, maxDrawdownBps, intervalSec, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.02 ASE)',
    tickFrequency: '300s (5 minutes)',
    gasLimit: '750,000',
    events: ['StrataDeploy', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Tracks highest observed price on every tick to enforce trailing maxDrawdownBps.',
  },
  {
    id: 'scale',
    signature:
      'init(poolId, token, budgetWei, sizePerLevelWei, decimals, targetUpsideBps, levels, intervalSec, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.02 ASE)',
    tickFrequency: '60s checks',
    gasLimit: '750,000',
    events: ['StrataDeploy', 'Fill', 'AutoStopped', 'Withdrawn', 'TokensWithdrawn'],
    notes: 'Computes evenly spaced ascending rungs up to targetUpsideBps and marks each rung once filled.',
  },
  {
    id: 'momentum-signal',
    signature: 'init(poolId, token, thresholdBps, intervalSec, ammAddress)',
    initValueRule: 'Cron Gas Escrow only (min 0.01 ASE)',
    tickFrequency: '60s to 900s (user selected)',
    gasLimit: '700,000',
    events: ['StrataDeploy', 'Signal', 'Stopped', 'Withdrawn'],
    notes: 'Read-only monitor emitting warmup, baseline, buy, sell, or hold Signal events.',
  },
];

const DOC_SECTIONS = [
  { id: 'overview', label: '01 · Architecture Overview' },
  { id: 'cron', label: '02 · Asentum Cron Registry' },
  { id: 'capital', label: '03 · Capital & Escrow Model' },
  { id: 'amm', label: '04 · AMM Routing & Slippage' },
  { id: 'contracts', label: '05 · Contract Reference (9 Bots)' },
  { id: 'custom-js', label: '06 · Custom JS & BLAKE3' },
  { id: 'troubleshooting', label: '07 · Errors & Recovery' },
  { id: 'registry', label: '08 · Verified Addresses' },
  { id: 'ai-copilot', label: '09 · AI Copilot & MCP' },
];

const TROUBLESHOOTING_ROWS = [
  {
    issue: 'only cron registry',
    cause: 'External account tried calling tick() directly instead of Asentum Cron.',
    fix: 'Only the system Cron Registry (0x000...006) can invoke tick(). Wait for the scheduled block or inspect Cron status.',
  },
  {
    issue: 'stop the strategy before withdrawing',
    cause: 'Owner attempted withdraw() or withdrawTokens() while the bot schedule is still active.',
    fix: 'Call stop() first from the owner wallet to cancel the active Cron job and unlock withdrawals.',
  },
  {
    issue: 'init value must cover ... plus cron escrow',
    cause: 'Attached ASE msg.value is below trading budget + minimum Cron gas reserve.',
    fix: 'Ensure wallet ASE balance covers both Trading Capital and Cron Gas Escrow plus tx fee.',
  },
  {
    issue: 'pool has no liquidity / quote is zero',
    cause: 'Selected AMM pool reserves are empty or insufficient for swap output > 0.',
    fix: 'Verify pool liquidity in Markets before deploying or pause until liquidity returns.',
  },
  {
    issue: 'Bot stopped unexpectedly / AutoStopped',
    cause: 'Budget exhausted, target reached, Cron escrow depleted, or owner emergency stop.',
    fix: 'Check Activity Log on the bot detail page for the exact reason field emitted in AutoStopped.',
  },
  {
    issue: 'Watch-Only mode blocks deployment',
    cause: 'Connected via Read-Only Watch Address without the Asentum browser extension.',
    fix: 'Connect the Asentum wallet extension to sign deploy, init, fund, top-up, stop, and withdraw transactions.',
  },
];

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 border border-black/15 bg-[#F7F5F0] px-2.5 py-1 font-mono text-[11px] text-[#57585C] transition-colors hover:text-[#111214] dark:border-white/15 dark:bg-[#141412] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
      title={`Copy ${label || value}`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[#18794E] dark:text-[#27B376]" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

export function GuideContent({ embedded = false }: { embedded?: boolean }) {
  const [selectedContractId, setSelectedContractId] = useState<StrategyTemplateId>('dca');
  const activeSpec =
    CONTRACT_SPECS.find((c) => c.id === selectedContractId) || CONTRACT_SPECS[0];
  const activeStrategy = STRATEGIES.find((s) => s.id === activeSpec.id) || STRATEGIES[0];

  return (
    <div
      className={
        embedded
          ? 'mx-auto max-w-5xl space-y-12'
          : 'mx-auto max-w-6xl px-6 py-14 space-y-14'
      }
    >
      {/* Header Banner */}
      <div className="border-b border-black/15 pb-8 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">
          STRATA Technical Documentation
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111214] dark:text-[#F2EFE9] sm:text-5xl">
          Architecture, Smart Contracts &amp; Asentum Runtime Reference
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
          Complete engineering and operational documentation for STRATA automated bots: isolated contract ownership, millisecond Cron Registry execution, AMM slippage protection, custom Asentum JavaScript VM development, and verified testnet addresses.
        </p>

        {!embedded && (
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <Link
              to="/how-to"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#D9481F] dark:text-[#EA582B] hover:underline"
            >
              <span>Want plain-language guides per bot? Open How It Works</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <AppLink
              to="/app/developer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#111214] dark:text-[#F2EFE9] hover:underline"
            >
              <span>Open Contract Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </AppLink>
          </div>
        )}
      </div>

      {/* Main Docs Grid: Sticky Sidebar + Long-form Reference */}
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <div className="lg:sticky lg:top-24 border-t border-black/15 pt-4 dark:border-white/10">
            <div className="text-xs font-semibold text-[#111214] dark:text-[#F2EFE9] mb-3">
              Documentation Sections
            </div>
            <nav className="flex flex-wrap gap-2 lg:flex-col lg:gap-1.5">
              {DOC_SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="border border-black/10 bg-white px-2.5 py-1 text-xs text-[#57585C] hover:text-[#D9481F] lg:border-0 lg:bg-transparent lg:px-0 lg:py-1 dark:border-white/10 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#EA582B] lg:dark:bg-transparent transition-colors"
                >
                  {sec.label}
                </a>
              ))}
            </nav>
          </div>
        </aside>

        <div className="lg:col-span-9 space-y-16">
          {/* 01. OVERVIEW & ARCHITECTURE */}
          <section id="overview" className="scroll-mt-24 space-y-6">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">01 · ARCHITECTURE</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                System Layers &amp; Isolated Contract Ownership
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Unlike pooled yield vaults or custodial bots that hold user balances in a shared contract, STRATA deploys an independent smart contract instance for every bot you create. Only your signing Asentum wallet holds <code className="font-mono text-xs">owner</code> privileges—no admin key, multisig, or backend server can move your funds or modify your rule.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4 border border-black/15 bg-white p-5 dark:border-white/15 dark:bg-[#1C1C19]">
              <div className="space-y-1 border-b pb-4 md:border-b-0 md:border-r md:pb-0 md:pr-4 border-black/10 dark:border-white/10">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">LAYER 1</div>
                <div className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Owner Wallet
                </div>
                <p className="text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Signs deploy, <code className="font-mono">init()</code>, token transfers, <code className="font-mono">stop()</code>, and withdrawals.
                </p>
              </div>
              <div className="space-y-1 border-b pb-4 md:border-b-0 md:border-r md:pb-0 md:pr-4 border-black/10 dark:border-white/10">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">LAYER 2</div>
                <div className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Bot Contract
                </div>
                <p className="text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Stores parameters, holds trading ASE / ARC-20 balance, enforces slippage, and exposes <code className="font-mono">tick()</code>.
                </p>
              </div>
              <div className="space-y-1 border-b pb-4 md:border-b-0 md:border-r md:pb-0 md:pr-4 border-black/10 dark:border-white/10">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">LAYER 3</div>
                <div className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Cron Registry
                </div>
                <p className="text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Protocol-level scheduler invoking <code className="font-mono">tick()</code> every interval using escrowed gas.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">LAYER 4</div>
                <div className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Spot AMM Pools
                </div>
                <p className="text-xs text-[#57585C] dark:text-[#A8A49B]">
                  Auras AMM &amp; AseDex execute atomic swaps and provide live spot &amp; TWAP quotes.
                </p>
              </div>
            </div>
          </section>

          {/* 02. CRON REGISTRY & SCHEDULING */}
          <section id="cron" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-5 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">02 · SCHEDULING ENGINE</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Asentum Runtime &amp; Cron Registry Mechanics
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Asentum Testnet (Chain ID <code className="font-mono text-xs">{CHAIN_ID}</code>, ~2-second blocks) executes scheduled calls natively via the precompiled Cron Registry (<code className="font-mono text-xs">{CRON_REGISTRY_ASE1}</code>). All STRATA contracts express timestamps and intervals in <strong>milliseconds</strong>, bounded between <code className="font-mono text-xs">60,000 ms</code> (60s) and <code className="font-mono text-xs">86,400,000 ms</code> (24h).
              </p>
            </div>

            <div className="border border-black/15 bg-[#181815] p-5 text-[#F2EFE9] overflow-x-auto dark:border-white/15">
              <div className="font-mono text-[11px] text-[#EA582B] mb-2">
                On-chain Cron Registration Pattern (used inside init())
              </div>
              <pre className="font-mono text-xs leading-relaxed">
{`const ms = intervalSec * 1000n;
const jobId = E('${CRON_REGISTRY}', { value: cronEscrowWei }).schedule(
  msg.contractAddress,               // target bot contract
  'tick',                            // scheduled entry point
  [],                                // arguments
  (chain.blockTimestamp + ms).toString(), // first run timestamp (ms)
  ms.toString(),                     // repeat cadence (ms)
  '0',                               // maxRuns ('0' = until stopped)
  '700000'                           // per-tick gas limit
);`}
              </pre>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
              <div className="border border-black/15 bg-white p-4 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">Strict Caller Guard</div>
                <p className="mt-1 text-[#57585C] dark:text-[#A8A49B]">
                  Every <code className="font-mono">tick()</code> asserts <code className="font-mono">msg.sender === CRON</code>, preventing external callers from forcing premature trades.
                </p>
              </div>
              <div className="border border-black/15 bg-white p-4 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">Dual Address Format</div>
                <p className="mt-1 text-[#57585C] dark:text-[#A8A49B]">
                  Addresses work across Bech32 (<code className="font-mono">ase1...</code>) and 20-byte EVM hex (<code className="font-mono">0x...</code>) seamlessly via SDK helpers.
                </p>
              </div>
              <div className="border border-black/15 bg-white p-4 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">Automatic Cancellation</div>
                <p className="mt-1 text-[#57585C] dark:text-[#A8A49B]">
                  When a strategy finishes its budget/target or the owner calls <code className="font-mono">stop()</code>, it calls <code className="font-mono">E(CRON).cancel(jobId)</code> automatically.
                </p>
              </div>
            </div>
          </section>

          {/* 03. CAPITAL ISOLATION & WITHDRAWAL */}
          <section id="capital" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-6 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">03 · CAPITAL &amp; ESCROW</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Fund Separation, Escrow Top-Ups &amp; Withdrawals
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Every bot cleanly isolates three buckets of capital. Unused Cron gas escrow returns automatically when the job cancels, and withdrawing remaining ASE or ARC-20 tokens always requires calling <code className="font-mono text-xs">stop()</code> first.
              </p>
            </div>

            <div className="overflow-x-auto border border-black/15 bg-white dark:border-white/15 dark:bg-[#1C1C19]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 bg-[#EFECE4]/60 text-[#57585C] dark:border-white/10 dark:bg-[#232320] dark:text-[#A8A49B]">
                    <th className="py-3 px-4 font-semibold">Bot Template</th>
                    <th className="py-3 px-4 font-semibold">Trading Capital</th>
                    <th className="py-3 px-4 font-semibold">Follow-up Token Tx</th>
                    <th className="py-3 px-4 font-semibold">Default Escrow</th>
                    <th className="py-3 px-4 font-semibold">Withdrawal Methods</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10 dark:divide-white/10">
                  {STRATEGIES.filter((s) => s.id !== 'custom').map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-medium text-[#111214] dark:text-[#F2EFE9] whitespace-nowrap">
                        {s.name}
                      </td>
                      <td className="py-3 px-4 text-[#57585C] dark:text-[#A8A49B]">
                        {s.fundingType === 'ase'
                          ? 'ASE at init()'
                          : s.fundingType === 'both'
                            ? 'ASE at init() + Tokens'
                            : s.fundingType === 'tokens'
                              ? 'ARC-20 Tokens'
                              : 'None (Signals only)'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#57585C] dark:text-[#A8A49B]">
                        {s.fundingType === 'tokens' || s.fundingType === 'both' ? 'Required' : 'No'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#111214] dark:text-[#F2EFE9]">
                        {s.defaultEscrowAse} ASE
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#57585C] dark:text-[#A8A49B]">
                        stop() → withdraw() / withdrawTokens()
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 04. AMM ROUTING & SLIPPAGE */}
          <section id="amm" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-5 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">04 · LIQUIDITY &amp; SWAPS</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                AMM Integration, Pool Validation &amp; Slippage Guard
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Bots execute directly against verified liquidity pools on <strong>Auras AMM</strong> or <strong>AseDex AMM</strong>. During <code className="font-mono text-xs">init()</code>, every template validates <code className="font-mono text-xs">assertAsePool()</code>—confirming the pool exists, has non-zero reserves, and pairs the target ARC-20 token directly with native ASE (<code className="font-mono text-xs">{NATIVE_TOKEN}</code>).
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  200 bps (2%) Atomic Slippage Guard
                </div>
                <p className="leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  Before every swap, the contract queries <code className="font-mono">E(amm).quote(poolId, tokenIn, amount)</code> and enforces <code className="font-mono">minOut = (expected * 9800n) / 10000n</code> inside <code className="font-mono">swapExactIn()</code>. If liquidity thins sharply, the trade reverts rather than absorbing excessive slippage.
                </p>
              </div>
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Cumulative TWAP Oracle Windows
                </div>
                <p className="leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  Momentum Execution and TWAP Signal bots track consecutive pool cumulative price readings over time, filtering out single-block anomalies before computing drift percentage in basis points.
                </p>
              </div>
            </div>
          </section>

          {/* 05. COMPLETE CONTRACT REFERENCE */}
          <section id="contracts" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-6 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">05 · CONTRACT INTERFACE</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Bot Smart Contract Reference (All 9 Templates)
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Select any template below to inspect its exact <code className="font-mono text-xs">init()</code> signature, Cron gas limit, emitted events, and read-only view methods.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CONTRACT_SPECS.map((spec) => {
                const st = STRATEGIES.find((s) => s.id === spec.id);
                const active = spec.id === activeSpec.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => setSelectedContractId(spec.id)}
                    className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#111214] text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#141412]'
                        : 'border border-black/15 bg-white text-[#57585C] hover:text-[#111214] dark:border-white/15 dark:bg-[#1C1C19] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {st?.shortLabel || spec.id}
                  </button>
                );
              })}
            </div>

            <div className="border border-black/15 bg-white p-6 space-y-5 dark:border-white/15 dark:bg-[#1C1C19]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-4 dark:border-white/10">
                <div>
                  <div className="font-display text-xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                    {activeStrategy.name}
                  </div>
                  <p className="mt-1 text-xs text-[#57585C] dark:text-[#A8A49B]">
                    {activeSpec.notes}
                  </p>
                </div>
                <Link
                  to={`/app?strategy=${activeSpec.id}`}
                  className="inline-flex items-center gap-1.5 bg-[#D9481F] px-4 py-2 text-xs font-medium text-white hover:bg-[#BD3B16]"
                >
                  <span>Open in Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div>
                <div className="text-[11px] font-medium text-[#57585C] dark:text-[#A8A49B] mb-1.5">
                  Initialization Signature
                </div>
                <div className="bg-[#181815] p-3.5 font-mono text-xs text-[#F2EFE9] overflow-x-auto">
                  {activeSpec.signature}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
                <div>
                  <div className="text-[#57585C] dark:text-[#A8A49B]">Required msg.value</div>
                  <div className="mt-1 font-mono text-[#111214] dark:text-[#F2EFE9]">
                    {activeSpec.initValueRule}
                  </div>
                </div>
                <div>
                  <div className="text-[#57585C] dark:text-[#A8A49B]">Schedule Cadence</div>
                  <div className="mt-1 font-mono text-[#111214] dark:text-[#F2EFE9]">
                    {activeSpec.tickFrequency}
                  </div>
                </div>
                <div>
                  <div className="text-[#57585C] dark:text-[#A8A49B]">Cron Tick Gas Limit</div>
                  <div className="mt-1 font-mono text-[#111214] dark:text-[#F2EFE9] tabular-nums">
                    {activeSpec.gasLimit}
                  </div>
                </div>
              </div>

              <div className="border-t border-black/10 pt-4 dark:border-white/10 space-y-2 text-xs">
                <div className="text-[#57585C] dark:text-[#A8A49B]">Emitted On-Chain Events</div>
                <div className="font-mono text-[#111214] dark:text-[#F2EFE9]">
                  {activeSpec.events.join(' · ')}
                </div>
                <div className="pt-2 text-[#57585C] dark:text-[#A8A49B]">
                  Standard Read Views:{' '}
                  <code className="font-mono text-[#111214] dark:text-[#F2EFE9]">
                    getStatus(), getConfig(), getOwner(), getTemplate()
                  </code>
                </div>
              </div>
            </div>
          </section>

          {/* 06. CUSTOM JS STRATEGY & BLAKE3 */}
          <section id="custom-js" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-5 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">06 · CUSTOM VM DEVELOPMENT</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Custom JavaScript Contracts &amp; BLAKE3 Verification
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                In Contract Studio (<code className="font-mono text-xs">/app/developer</code>), engineers can author custom strategies targeting the Asentum JavaScript VM. Every contract must return an object exposing <code className="font-mono text-xs">init</code>, <code className="font-mono text-xs">tick</code>, <code className="font-mono text-xs">stop</code>, <code className="font-mono text-xs">withdraw</code>, and <code className="font-mono text-xs">getStatus</code>.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">Asentum JS VM Globals</div>
                <ul className="space-y-1.5 text-[#57585C] dark:text-[#A8A49B] font-mono text-[11px]">
                  <li>storage.get / set / has — persistent KV contract state</li>
                  <li>msg.sender / msg.value / msg.contractAddress</li>
                  <li>chain.blockTimestamp — block timestamp in ms</li>
                  <li>E(targetAddr, &#123; value &#125;).method(...) — cross-contract call</li>
                  <li>emit(name, payload) &amp; assert(cond, msg)</li>
                </ul>
              </div>
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/10 dark:bg-[#1C1C19]">
                <div className="font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Deterministic BLAKE3 Source Hashing
                </div>
                <p className="leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  STRATA hashes contract UTF-8 source bytes with <code className="font-mono">BLAKE3</code> prior to deployment and compares deployed on-chain source against canonical template hashes so you can verify exactly which logic runs inside any strategy address.
                </p>
              </div>
            </div>
          </section>

          {/* 07. TROUBLESHOOTING */}
          <section id="troubleshooting" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-5 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">07 · DIAGNOSTICS</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Common Errors &amp; Recovery Actions
              </h2>
            </div>

            <div className="overflow-x-auto border border-black/15 bg-white dark:border-white/15 dark:bg-[#1C1C19]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 bg-[#EFECE4]/60 text-[#57585C] dark:border-white/10 dark:bg-[#232320] dark:text-[#A8A49B]">
                    <th className="py-3 px-4 font-semibold">Revert / State</th>
                    <th className="py-3 px-4 font-semibold">Cause</th>
                    <th className="py-3 px-4 font-semibold">Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10 dark:divide-white/10">
                  {TROUBLESHOOTING_ROWS.map((row) => (
                    <tr key={row.issue}>
                      <td className="py-3 px-4 font-mono text-[#D9481F] dark:text-[#EA582B] whitespace-nowrap">
                        {row.issue}
                      </td>
                      <td className="py-3 px-4 text-[#57585C] dark:text-[#A8A49B]">{row.cause}</td>
                      <td className="py-3 px-4 text-[#111214] dark:text-[#F2EFE9]">{row.fix}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 08. VERIFIED REGISTRY */}
          <section id="registry" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-5 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">08 · TESTNET REGISTRY</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                Verified Asentum Testnet Contracts &amp; Endpoints
              </h2>
            </div>

            <div className="overflow-x-auto border border-black/15 bg-white dark:border-white/15 dark:bg-[#1C1C19]">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-black/10 dark:divide-white/10">
                  {[
                    { label: 'Chain ID & RPC', value: `Chain ${CHAIN_ID} · ${DEFAULT_RPC_URL}`, copyVal: DEFAULT_RPC_URL },
                    { label: 'Cron Registry (Bech32)', value: CRON_REGISTRY_ASE1, copyVal: CRON_REGISTRY_ASE1 },
                    { label: 'Cron Registry (Hex)', value: CRON_REGISTRY, copyVal: CRON_REGISTRY },
                    { label: 'Auras AMM', value: AURAS_AMM, copyVal: AURAS_AMM },
                    { label: 'AseDex AMM', value: ASEDEX_AMM, copyVal: ASEDEX_AMM },
                    { label: 'AsePad Pool Index API', value: ASEPAD_API_URL, copyVal: ASEPAD_API_URL },
                    { label: 'Strata Hub', value: STRATA_HUB, copyVal: STRATA_HUB },
                    { label: 'Block Explorer', value: EXPLORER_URL, copyVal: EXPLORER_URL },
                  ].map((item) => (
                    <tr key={item.label}>
                      <td className="py-3 px-4 font-medium text-[#111214] dark:text-[#F2EFE9] whitespace-nowrap">
                        {item.label}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#57585C] dark:text-[#A8A49B] break-all">
                        {item.value}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <CopyButton value={item.copyVal} label={item.label} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 09. AI COPILOT & ASENTUM MCP */}
          <section id="ai-copilot" className="scroll-mt-24 border-t border-black/15 pt-10 space-y-6 dark:border-white/10">
            <div className="space-y-2">
              <span className="font-mono text-xs text-[#D9481F] dark:text-[#EA582B]">09 · AI ASSISTANT &amp; MCP</span>
              <h2 className="font-display text-2xl font-semibold text-[#111214] dark:text-[#F2EFE9]">
                STRATA AI Copilot (BYOK) &amp; Asentum MCP
              </h2>
              <p className="text-sm leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                STRATA includes a built-in AI assistant that works with your own free-tier API key (Google Gemini, Groq, OpenRouter, OpenAI, or local Ollama). Your key is stored strictly in your browser&apos;s <code className="font-mono text-xs">localStorage</code> and sent directly to your chosen provider—never to STRATA servers.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/15 dark:bg-[#1C1C19]">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">01 · DRAFT</div>
                <h3 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  AI Strategy Drafter
                </h3>
                <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  In the bot builder, describe your goal in plain words (e.g. &ldquo;Buy NOVA every 5 min with 10 ASE&rdquo;). The assistant selects the matching template, pool, parameters, and gas escrow automatically.
                </p>
              </div>
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/15 dark:bg-[#1C1C19]">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">02 · DIAGNOSE</div>
                <h3 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  1-Click Bot Checkup
                </h3>
                <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  Click <strong>Diagnose with AI</strong> on any bot detail page (or open <strong>AI</strong> in the header) to inspect live cron checks, why a bot hasn&apos;t traded yet, trigger prices, and remaining Gas Escrow.
                </p>
              </div>
              <div className="border border-black/15 bg-white p-5 space-y-2 dark:border-white/15 dark:bg-[#1C1C19]">
                <div className="font-mono text-[11px] text-[#D9481F] dark:text-[#EA582B]">03 · LIVE CHAIN</div>
                <h3 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  Multilingual &amp; Live RPC
                </h3>
                <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                  Replies in any language you type in, and automatically queries Asentum RPC &amp; Explorer for your connected wallet or any <code className="font-mono text-xs">ase1...</code> address mentioned in chat.
                </p>
              </div>
            </div>

            <div className="border border-black/15 bg-white p-5 space-y-3 dark:border-white/15 dark:bg-[#1C1C19]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-[#111214] dark:text-[#F2EFE9]">
                  External Coding Agents via @asentum/mcp
                </h3>
                <div className="flex items-center gap-4 text-xs">
                  <a
                    href="https://www.asentum.com/docs/guides/ai-agents-mcp"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#D9481F] hover:underline"
                  >
                    <span>MCP Guide</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href="https://www.asentum.com/docs/guides/mcp-other-clients"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#D9481F] hover:underline"
                  >
                    <span>Client Setup</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[#57585C] dark:text-[#A8A49B]">
                Developers using Claude Code, Cursor, VS Code Copilot, Windsurf, Codex CLI, Gemini CLI, Cline, or Zed can also plug in the official Asentum MCP server for local VM contract validation and chain reads:
              </p>
              <pre className="overflow-x-auto border border-black/10 bg-[#F7F5F0] p-3 font-mono text-xs dark:border-white/10 dark:bg-[#111210]">
{`# Claude Code:
claude mcp add asentum -- npx -y @asentum/mcp

# Cursor / Claude Desktop / Gemini CLI / Cline:
{ "mcpServers": { "asentum": { "command": "npx", "args": ["-y", "@asentum/mcp"] } } }`}
              </pre>
            </div>
          </section>

          {/* Footer CTA */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-black/15 pt-8 dark:border-white/10">
            <a
              href="https://www.asentum.com/docs/guides/scheduled-calls"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57585C] hover:text-[#111214] dark:text-[#A8A49B] dark:hover:text-[#F2EFE9]"
            >
              <span>Official Asentum Cron Documentation</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <AppLink
              to="/app"
              className="inline-flex items-center gap-2 bg-[#D9481F] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#BD3B16]"
            >
              <span>Open Bot Studio</span>
              <ArrowRight className="h-4 w-4" />
            </AppLink>
          </div>
        </div>
      </div>
    </div>
  );
}

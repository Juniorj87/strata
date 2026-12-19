import {
  ASEDEX_AMM,
  AURAS_AMM,
  computeBlake3Hex,
  CronJobRecord,
  fetchAccountDetails,
  fetchContractEvents,
  fetchContractSource,
  fetchCronJob,
  fetchTokenBalance,
  parseUnits,
  toAse1,
  toHexAddress,
  viewContract,
  withDeadline,
} from './asentum';
import { SPOT_CONTRACT_SOURCES } from './contracts';
import { MarketPool } from './venues';

export type StrategyCategory =
  | 'Accumulation'
  | 'Grid Trading'
  | 'Time-Based Trading'
  | 'Market Signals'
  | 'Risk Management'
  | 'Advanced';

export type StrategyTemplateId =
  | 'dca'
  | 'grid'
  | 'twap'
  | 'momentum-trader'
  | 'momentum-signal'
  | 'mean-reversion'
  | 'limit-exit'
  | 'risk-managed'
  | 'scale'
  | 'custom';

export type FundingRequirement = 'ase' | 'tokens' | 'both' | 'gas';

export interface StrategyParamDef {
  key: string;
  label: string;
  helper: string;
  unit?: string;
  type: 'number' | 'select';
  min?: number;
  max?: number;
  step?: string;
  defaultValue: string;
  options?: { label: string; value: string }[];
}

export interface StrategyDefinition {
  id: StrategyTemplateId;
  name: string;
  shortLabel: string;
  category: StrategyCategory;
  fundingType: FundingRequirement;
  oneLiner: string;
  plainExplanation: string;
  executionNote: string;
  minEscrowAse: string;
  defaultEscrowAse: string;
  defaultIntervalSec: number;
  params: StrategyParamDef[];
}

export const STRATEGY_CATEGORIES: StrategyCategory[] = [
  'Accumulation',
  'Grid Trading',
  'Time-Based Trading',
  'Market Signals',
  'Risk Management',
  'Advanced',
];

export const STRATEGIES: StrategyDefinition[] = [
  {
    id: 'dca',
    name: 'Dollar-Cost Averaging (DCA)',
    shortLabel: 'DCA',
    category: 'Accumulation',
    fundingType: 'ase',
    oneLiner: 'Buy a selected asset gradually over time instead of executing the entire amount at once.',
    plainExplanation:
      'Set how much ASE to spend per purchase, your total ASE budget, and how often to buy. Asentum runs each purchase automatically until your budget is spent.',
    executionNote:
      'Executes atomic ASE-to-token swaps on your selected venue with a 2% slippage guard. Unused funds can be withdrawn after stopping.',
    minEscrowAse: '0.01',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 3600,
    params: [
      {
        key: 'buySizeAse',
        label: 'Amount per purchase',
        helper: 'ASE spent on each scheduled buy.',
        unit: 'ASE',
        type: 'number',
        min: 0.01,
        step: '0.1',
        defaultValue: '5',
      },
      {
        key: 'totalBudgetAse',
        label: 'Total ASE budget',
        helper: 'Maximum ASE allocated for all scheduled buys combined.',
        unit: 'ASE',
        type: 'number',
        min: 0.05,
        step: '1',
        defaultValue: '50',
      },
      {
        key: 'intervalSec',
        label: 'Purchase frequency',
        helper: 'Minimum 60 seconds, maximum 24 hours.',
        type: 'select',
        defaultValue: '3600',
        options: [
          { label: 'Every 5 minutes', value: '300' },
          { label: 'Every 15 minutes', value: '900' },
          { label: 'Every 1 hour', value: '3600' },
          { label: 'Every 6 hours', value: '21600' },
          { label: 'Every 24 hours', value: '86400' },
        ],
      },
    ],
  },
  {
    id: 'grid',
    name: 'Grid Trading',
    shortLabel: 'Grid',
    category: 'Grid Trading',
    fundingType: 'both',
    oneLiner: 'Automatically trade within a configured price range using multiple price levels.',
    plainExplanation:
      'Places automated buy levels below the current pool price and sell levels above it. When price crosses a level, your strategy executes that leg.',
    executionNote:
      'Requires both ASE capital for buy levels and token inventory for sell levels. First check runs 5 minutes after activation so you can complete token funding.',
    minEscrowAse: '0.02',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 60,
    params: [
      {
        key: 'stepPct',
        label: 'Price step between levels',
        helper: 'Percentage spacing between adjacent buy and sell triggers.',
        unit: '%',
        type: 'number',
        min: 0.5,
        max: 25,
        step: '0.5',
        defaultValue: '3',
      },
      {
        key: 'levels',
        label: 'Grid levels per side',
        helper: 'Number of buy levels below and sell levels above current price (1–20).',
        type: 'number',
        min: 1,
        max: 20,
        step: '1',
        defaultValue: '4',
      },
      {
        key: 'buySizeAse',
        label: 'Buy size per level',
        helper: 'ASE spent whenever a lower buy level triggers.',
        unit: 'ASE',
        type: 'number',
        min: 0.1,
        step: '0.5',
        defaultValue: '5',
      },
      {
        key: 'sellSizeToken',
        label: 'Sell size per level',
        helper: 'Token amount sold whenever an upper sell level triggers.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '10',
      },
    ],
  },
  {
    id: 'twap',
    name: 'TWAP Slicer',
    shortLabel: 'TWAP',
    category: 'Time-Based Trading',
    fundingType: 'tokens',
    oneLiner: 'Divide a large token sale into smaller scheduled executions over time.',
    plainExplanation:
      'Breaks a single token position into equal timed slices sold every 5 minutes into ASE, reducing price impact on thinner pools.',
    executionNote:
      'Executes one slice every 300 seconds until all slices complete, then automatically stops its schedule.',
    minEscrowAse: '0.01',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 300,
    params: [
      {
        key: 'notionalToken',
        label: 'Total tokens to sell',
        helper: 'Total token inventory split across all timed slices.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '100',
      },
      {
        key: 'slices',
        label: 'Number of slices',
        helper: 'Equal timed executions (1–100), spaced 5 minutes apart.',
        type: 'number',
        min: 2,
        max: 100,
        step: '1',
        defaultValue: '10',
      },
    ],
  },
  {
    id: 'momentum-trader',
    name: 'Momentum Execution',
    shortLabel: 'Momentum',
    category: 'Market Signals',
    fundingType: 'tokens',
    oneLiner: 'React to configured market movement conditions using on-chain TWAP drift.',
    plainExplanation:
      'Compares consecutive cumulative average price windows on the pool and sells a fixed token amount when upward drift exceeds your threshold.',
    executionNote:
      'Monitors cumulative pool price on each interval. First two runs establish a baseline before evaluating momentum.',
    minEscrowAse: '0.02',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 300,
    params: [
      {
        key: 'thresholdPct',
        label: 'Momentum trigger threshold',
        helper: 'Minimum upward TWAP movement (%) required to execute a sell.',
        unit: '%',
        type: 'number',
        min: 0.1,
        max: 50,
        step: '0.5',
        defaultValue: '2.5',
      },
      {
        key: 'sizeToken',
        label: 'Trade size per trigger',
        helper: 'Token amount sold when momentum crosses your threshold.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '25',
      },
      {
        key: 'budgetToken',
        label: 'Total token allocation',
        helper: 'Total tokens transferred to the strategy contract.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '100',
      },
      {
        key: 'intervalSec',
        label: 'Check interval',
        helper: 'How often the contract samples TWAP.',
        type: 'select',
        defaultValue: '300',
        options: [
          { label: 'Every 1 minute', value: '60' },
          { label: 'Every 5 minutes', value: '300' },
          { label: 'Every 15 minutes', value: '900' },
          { label: 'Every 1 hour', value: '3600' },
        ],
      },
    ],
  },
  {
    id: 'mean-reversion',
    name: 'Mean Reversion',
    shortLabel: 'Mean Reversion',
    category: 'Market Signals',
    fundingType: 'ase',
    oneLiner: 'Execute buys automatically when spot price drops below a rolling reference value.',
    plainExplanation:
      'Tracks a rolling pool reference price and automatically buys a configured ASE slice whenever the market dips below your target deviation.',
    executionNote:
      'Uses ASE capital funded at initialization. Updates its rolling reference gently on every scheduled check.',
    minEscrowAse: '0.02',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 300,
    params: [
      {
        key: 'deviationPct',
        label: 'Dip deviation threshold',
        helper: 'Execute a buy when spot price drops this % below the reference price.',
        unit: '%',
        type: 'number',
        min: 0.5,
        max: 40,
        step: '0.5',
        defaultValue: '3',
      },
      {
        key: 'buySizeAse',
        label: 'Amount per buy',
        helper: 'ASE spent when a deviation buy triggers.',
        unit: 'ASE',
        type: 'number',
        min: 0.1,
        step: '0.5',
        defaultValue: '5',
      },
      {
        key: 'totalBudgetAse',
        label: 'Total ASE budget',
        helper: 'Maximum ASE reserved for mean reversion entries.',
        unit: 'ASE',
        type: 'number',
        min: 0.5,
        step: '1',
        defaultValue: '40',
      },
      {
        key: 'intervalSec',
        label: 'Check interval',
        helper: 'How often the contract compares spot price to the rolling reference.',
        type: 'select',
        defaultValue: '300',
        options: [
          { label: 'Every 1 minute', value: '60' },
          { label: 'Every 5 minutes', value: '300' },
          { label: 'Every 15 minutes', value: '900' },
          { label: 'Every 1 hour', value: '3600' },
        ],
      },
    ],
  },
  {
    id: 'limit-exit',
    name: 'Take Profit Trigger',
    shortLabel: 'Take Profit',
    category: 'Risk Management',
    fundingType: 'tokens',
    oneLiner: 'Watch the pool price on a schedule and sell tokens into ASE once your target price is reached.',
    plainExplanation:
      'Define an upside percentage target above the current pool price. When reached, the strategy sells your allocated tokens once and automatically stops.',
    executionNote:
      'Scheduled price trigger checked on-chain (not a resting order-book order). Stops immediately after filling.',
    minEscrowAse: '0.01',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 60,
    params: [
      {
        key: 'sizeToken',
        label: 'Tokens to sell at target',
        helper: 'Exact token amount sold once the target price is met.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '50',
      },
      {
        key: 'targetUpsidePct',
        label: 'Target price gain',
        helper: 'Percentage above the current spot price to trigger the exit.',
        unit: '%',
        type: 'number',
        min: 0.5,
        max: 400,
        step: '1',
        defaultValue: '15',
      },
      {
        key: 'intervalSec',
        label: 'Check interval',
        helper: 'How often the contract checks the pool price.',
        type: 'select',
        defaultValue: '60',
        options: [
          { label: 'Every 1 minute', value: '60' },
          { label: 'Every 5 minutes', value: '300' },
          { label: 'Every 15 minutes', value: '900' },
        ],
      },
    ],
  },
  {
    id: 'risk-managed',
    name: 'Risk-Managed Exit',
    shortLabel: 'Risk Managed',
    category: 'Risk Management',
    fundingType: 'tokens',
    oneLiner: 'Protect a token position with automated Stop-Loss, Take-Profit, and Max Drawdown rules.',
    plainExplanation:
      'Monitors pool spot price against your entry basis and peak price. If any configured protection rule triggers, it exits in controlled clips.',
    executionNote:
      'Spot sell-only protection contract. Evaluates stop-loss, take-profit, and peak-to-trough drawdown on each scheduled check.',
    minEscrowAse: '0.02',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 300,
    params: [
      {
        key: 'budgetToken',
        label: 'Total protected tokens',
        helper: 'Total token inventory protected by this strategy.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '100',
      },
      {
        key: 'sizeToken',
        label: 'Max tokens sold per run',
        helper: 'Clip size executed per interval once an exit rule triggers.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '50',
      },
      {
        key: 'stopLossPct',
        label: 'Stop-Loss below current price',
        helper: 'Exit if price drops by this % from entry basis (0 to disable).',
        unit: '%',
        type: 'number',
        min: 0,
        max: 90,
        step: '1',
        defaultValue: '10',
      },
      {
        key: 'takeProfitPct',
        label: 'Take-Profit above current price',
        helper: 'Exit if price rises by this % from entry basis (0 to disable).',
        unit: '%',
        type: 'number',
        min: 0,
        max: 400,
        step: '1',
        defaultValue: '25',
      },
      {
        key: 'maxDrawdownPct',
        label: 'Trailing max drawdown',
        helper: 'Exit if price drops this % below the highest seen price (0 to disable).',
        unit: '%',
        type: 'number',
        min: 0,
        max: 90,
        step: '1',
        defaultValue: '12',
      },
    ],
  },
  {
    id: 'scale',
    name: 'Scale Out Ladder',
    shortLabel: 'Scale Orders',
    category: 'Risk Management',
    fundingType: 'tokens',
    oneLiner: 'Split a token allocation into evenly spaced price-triggered sell levels as price rises.',
    plainExplanation:
      'Create a multi-level take-profit ladder between the current spot price and your upper target. Each level sells one equal slice as price climbs.',
    executionNote:
      'Scheduled price ladder checked on-chain. Requires token inventory funded to the deployed contract.',
    minEscrowAse: '0.02',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 60,
    params: [
      {
        key: 'sizePerLevelToken',
        label: 'Tokens per level',
        helper: 'Token amount sold at each ascending price rung.',
        unit: 'Tokens',
        type: 'number',
        min: 0.1,
        step: '1',
        defaultValue: '20',
      },
      {
        key: 'levels',
        label: 'Number of sell levels',
        helper: 'How many rungs in your scale-out ladder (1–20).',
        type: 'number',
        min: 2,
        max: 20,
        step: '1',
        defaultValue: '5',
      },
      {
        key: 'targetUpsidePct',
        label: 'Top target gain',
        helper: 'Percentage above current spot price for the highest sell rung.',
        unit: '%',
        type: 'number',
        min: 1,
        max: 400,
        step: '1',
        defaultValue: '30',
      },
    ],
  },
  {
    id: 'momentum-signal',
    name: 'TWAP Momentum Signal',
    shortLabel: 'Signal Feed',
    category: 'Market Signals',
    fundingType: 'gas',
    oneLiner: 'Publish verified buy, sell, or hold momentum signals on-chain without allocating trading funds.',
    plainExplanation:
      'A read-only monitor that compares cumulative TWAP price windows on schedule and emits on-chain Signal events for tracking or downstream contracts.',
    executionNote:
      'Requires only Cron gas escrow in ASE. Does not hold tokens or execute swaps.',
    minEscrowAse: '0.01',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 60,
    params: [
      {
        key: 'thresholdPct',
        label: 'Signal threshold',
        helper: 'Minimum TWAP change (%) to emit a buy or sell signal.',
        unit: '%',
        type: 'number',
        min: 0.1,
        max: 50,
        step: '0.5',
        defaultValue: '1.5',
      },
      {
        key: 'intervalSec',
        label: 'Sampling interval',
        helper: 'How often to sample pool cumulative TWAP.',
        type: 'select',
        defaultValue: '60',
        options: [
          { label: 'Every 1 minute', value: '60' },
          { label: 'Every 5 minutes', value: '300' },
          { label: 'Every 15 minutes', value: '900' },
        ],
      },
    ],
  },
  {
    id: 'custom',
    name: 'Custom JavaScript Strategy',
    shortLabel: 'Custom JS',
    category: 'Advanced',
    fundingType: 'gas',
    oneLiner: 'Write, verify, and deploy your own scheduled JavaScript smart contract directly on Asentum.',
    plainExplanation:
      'Full programmatic control in the Developer Center. Author custom contract logic using Asentum’s native JavaScript VM and Cron Registry.',
    executionNote:
      'Opens the Developer Center contract editor with syntax checks, BLAKE3 hashing, and direct deployment.',
    minEscrowAse: '0.01',
    defaultEscrowAse: '0.5',
    defaultIntervalSec: 300,
    params: [],
  },
];

export function getStrategyDefinition(id: string): StrategyDefinition {
  return STRATEGIES.find((s) => s.id === id) || STRATEGIES[0];
}

export interface StrategyBuildPlan {
  sourceCode: string;
  initArgs: string[];
  initValueWei: bigint;
  tradingCapitalWei: bigint;
  gasEscrowWei: bigint;
  tokenFundingWei: bigint;
  summaryLines: { label: string; value: string }[];
}

/**
 * Read a parameter that must be a positive finite number.
 *
 * The contract templates assert their own invariants on-chain (`init` reverts
 * with messages like "invalid buy size or total budget"), but the wallet only
 * learns that after the contract has already been deployed. Checking here
 * turns those reverts into a message next to the deploy button, before any
 * approval is requested.
 */
function requirePositive(value: string | undefined, field: string, fallback: string): number {
  const raw = value ?? fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${field} must be a positive number.`);
  }
  return n;
}

function requireRange(value: number, field: string, min: number, max: number, unit = ''): void {
  if (value < min || value > max) {
    throw new Error(`${field} must be between ${min}${unit} and ${max}${unit}.`);
  }
}

export function buildStrategyDeploymentPlan(
  strategy: StrategyDefinition,
  pool: MarketPool,
  paramValues: Record<string, string>,
  gasEscrowAseStr: string,
): StrategyBuildPlan {
  const sourceCode = SPOT_CONTRACT_SOURCES[strategy.id] || '';
  const gasEscrowWei = parseUnits(gasEscrowAseStr || strategy.defaultEscrowAse, 18);
  const amm = pool.ammAddress;
  const decimals = pool.decimals;

  switch (strategy.id) {
    case 'dca': {
      const buySizeAse = requirePositive(paramValues.buySizeAse, 'Amount per purchase', '5');
      const totalBudgetAse = requirePositive(paramValues.totalBudgetAse, 'Total ASE budget', '50');
      if (totalBudgetAse < buySizeAse) {
        throw new Error(
          `Total ASE budget (${totalBudgetAse} ASE) must be at least the amount per purchase (${buySizeAse} ASE).`,
        );
      }
      const intervalSecNum = Number(paramValues.intervalSec || '3600');
      requireRange(intervalSecNum, 'Purchase frequency', 60, 86400, 's');
      const buySizeWei = parseUnits(String(buySizeAse), 18);
      const totalBudgetWei = parseUnits(String(totalBudgetAse), 18);
      const intervalSec = String(intervalSecNum);
      const executions = Math.ceil(totalBudgetAse / buySizeAse);
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          buySizeWei.toString(),
          totalBudgetWei.toString(),
          intervalSec,
          amm,
        ],
        initValueWei: totalBudgetWei + gasEscrowWei,
        tradingCapitalWei: totalBudgetWei,
        gasEscrowWei,
        tokenFundingWei: 0n,
        summaryLines: [
          { label: 'Strategy', value: 'Dollar-Cost Averaging (DCA)' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Purchase size', value: `${buySizeAse} ASE per execution` },
          { label: 'Total trading budget', value: `${totalBudgetAse} ASE (~${executions} buys)` },
          { label: 'Frequency', value: formatIntervalHuman(Number(intervalSec)) },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'grid': {
      const stepBps = Math.round(requirePositive(paramValues.stepPct, 'Price step', '3') * 100);
      const levels = Math.round(requirePositive(paramValues.levels, 'Grid levels', '4'));
      requireRange(levels, 'Grid levels', 1, 20);
      requireRange(stepBps, 'Price step', 1, 5000, ' bps');
      if (stepBps * levels >= 10000) {
        throw new Error('Price step multiplied by grid levels must stay below 100%.');
      }
      const buySizeAse = requirePositive(paramValues.buySizeAse, 'Buy size per level', '5');
      const sellSizeToken = requirePositive(paramValues.sellSizeToken, 'Sell size per level', '10');
      const buySizeWei = parseUnits(String(buySizeAse), 18);
      const buyBudgetWei = buySizeWei * BigInt(levels);
      const sellSizeWei = parseUnits(String(sellSizeToken), decimals);
      const sellBudgetWei = sellSizeWei * BigInt(levels);
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          String(stepBps),
          String(levels),
          sellSizeWei.toString(),
          sellBudgetWei.toString(),
          buySizeWei.toString(),
          buyBudgetWei.toString(),
          String(decimals),
          amm,
        ],
        initValueWei: buyBudgetWei + gasEscrowWei,
        tradingCapitalWei: buyBudgetWei,
        gasEscrowWei,
        tokenFundingWei: sellBudgetWei,
        summaryLines: [
          { label: 'Strategy', value: 'Two-Sided Grid Trading' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Grid geometry', value: `${levels} levels per side · ${paramValues.stepPct || '3'}% spacing` },
          { label: 'ASE buy reserve', value: `${Number(paramValues.buySizeAse || '5') * levels} ASE (${paramValues.buySizeAse} per level)` },
          { label: 'Token sell inventory', value: `${Number(paramValues.sellSizeToken || '10') * levels} ${pool.symbol}` },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'twap': {
      const notionalToken = requirePositive(paramValues.notionalToken, 'Total tokens to sell', '100');
      const slicesNum = Math.round(requirePositive(paramValues.slices, 'Number of slices', '10'));
      requireRange(slicesNum, 'Number of slices', 1, 100);
      const notionalWei = parseUnits(String(notionalToken), decimals);
      const slices = String(slicesNum);
      return {
        sourceCode,
        initArgs: [pool.id, pool.tokenAddress, notionalWei.toString(), slices, amm],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: notionalWei,
        summaryLines: [
          { label: 'Strategy', value: 'TWAP Slicer (Token → ASE)' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Total sell allocation', value: `${paramValues.notionalToken || '100'} ${pool.symbol}` },
          { label: 'Execution slices', value: `${slices} slices · every 5 minutes` },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'momentum-trader': {
      const thresholdPct = requirePositive(paramValues.thresholdPct, 'Momentum trigger threshold', '2.5');
      const sizeToken = requirePositive(paramValues.sizeToken, 'Trade size per trigger', '25');
      const budgetToken = requirePositive(paramValues.budgetToken, 'Total token allocation', '100');
      if (budgetToken < sizeToken) {
        throw new Error(
          `Total token allocation (${budgetToken}) must be at least the trade size per trigger (${sizeToken}).`,
        );
      }
      const thresholdBps = Math.round(thresholdPct * 100);
      const sizeWei = parseUnits(String(sizeToken), decimals);
      const budgetWei = parseUnits(String(budgetToken), decimals);
      const intervalSec = String(Number(paramValues.intervalSec || '300'));
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          String(thresholdBps),
          sizeWei.toString(),
          intervalSec,
          amm,
        ],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: budgetWei,
        summaryLines: [
          { label: 'Strategy', value: 'Momentum Execution (Token → ASE)' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Trigger threshold', value: `+${paramValues.thresholdPct || '2.5'}% TWAP drift` },
          { label: 'Trade size / budget', value: `${paramValues.sizeToken || '25'} ${pool.symbol} per trigger · ${paramValues.budgetToken || '100'} ${pool.symbol} funded` },
          { label: 'Check frequency', value: formatIntervalHuman(Number(intervalSec)) },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'mean-reversion': {
      const deviationPct = requirePositive(paramValues.deviationPct, 'Dip deviation threshold', '3');
      const buySizeAse = requirePositive(paramValues.buySizeAse, 'Amount per buy', '5');
      const totalBudgetAse = requirePositive(paramValues.totalBudgetAse, 'Total ASE budget', '40');
      if (totalBudgetAse < buySizeAse) {
        throw new Error(
          `Total ASE budget (${totalBudgetAse} ASE) must be at least the amount per buy (${buySizeAse} ASE).`,
        );
      }
      const deviationBps = Math.round(deviationPct * 100);
      requireRange(deviationBps, 'Dip deviation threshold', 25, 5000, ' bps');
      const buySizeWei = parseUnits(String(buySizeAse), 18);
      const totalBudgetWei = parseUnits(String(totalBudgetAse), 18);
      const intervalSec = String(Number(paramValues.intervalSec || '300'));
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          String(deviationBps),
          buySizeWei.toString(),
          totalBudgetWei.toString(),
          String(decimals),
          intervalSec,
          amm,
        ],
        initValueWei: totalBudgetWei + gasEscrowWei,
        tradingCapitalWei: totalBudgetWei,
        gasEscrowWei,
        tokenFundingWei: 0n,
        summaryLines: [
          { label: 'Strategy', value: 'Mean Reversion (Dip Buyer)' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Entry deviation', value: `${paramValues.deviationPct || '3'}% below rolling reference` },
          { label: 'Trade size / budget', value: `${paramValues.buySizeAse || '5'} ASE per entry · ${paramValues.totalBudgetAse || '40'} ASE budget` },
          { label: 'Check frequency', value: formatIntervalHuman(Number(intervalSec)) },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'limit-exit': {
      const sizeToken = requirePositive(paramValues.sizeToken, 'Tokens to sell at target', '50');
      const targetUpsidePct = requirePositive(paramValues.targetUpsidePct, 'Target price gain', '15');
      const sizeWei = parseUnits(String(sizeToken), decimals);
      const upsideBps = Math.round(targetUpsidePct * 100);
      requireRange(upsideBps, 'Target price gain', 1, 40000, ' bps');
      const intervalSec = String(Number(paramValues.intervalSec || '60'));
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          sizeWei.toString(),
          sizeWei.toString(),
          String(decimals),
          String(upsideBps),
          intervalSec,
          amm,
        ],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: sizeWei,
        summaryLines: [
          { label: 'Strategy', value: 'Take Profit Trigger' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Exit target', value: `+${paramValues.targetUpsidePct || '15'}% above current spot` },
          { label: 'Sell allocation', value: `${paramValues.sizeToken || '50'} ${pool.symbol}` },
          { label: 'Check frequency', value: formatIntervalHuman(Number(intervalSec)) },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'risk-managed': {
      const sizeToken = requirePositive(paramValues.sizeToken, 'Max tokens sold per run', '50');
      const budgetToken = requirePositive(paramValues.budgetToken, 'Total protected tokens', '100');
      if (budgetToken < sizeToken) {
        throw new Error(
          `Total protected tokens (${budgetToken}) must be at least the amount sold per run (${sizeToken}).`,
        );
      }
      const sizeWei = parseUnits(String(sizeToken), decimals);
      const budgetWei = parseUnits(String(budgetToken), decimals);
      const rawSpotWei = parseUnits(
        pool.priceAsePerToken > 0 ? pool.priceAsePerToken.toFixed(18) : '0.001',
        18,
      );
      const spotWeiPerToken = rawSpotWei > 0n ? rawSpotWei : parseUnits('0.001', 18);
      const stopBps = Math.round(Number(paramValues.stopLossPct || '10') * 100);
      const tpBps = Math.round(Number(paramValues.takeProfitPct || '25') * 100);
      const ddBps = Math.round(Number(paramValues.maxDrawdownPct || '12') * 100);
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          sizeWei.toString(),
          budgetWei.toString(),
          String(decimals),
          spotWeiPerToken.toString(),
          '0',
          String(stopBps),
          String(tpBps),
          String(ddBps),
          '300',
          amm,
        ],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: budgetWei,
        summaryLines: [
          { label: 'Strategy', value: 'Risk-Managed Exit' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Protected inventory', value: `${paramValues.budgetToken || '100'} ${pool.symbol} (${paramValues.sizeToken || '50'} max per run)` },
          { label: 'Protection rules', value: `SL -${paramValues.stopLossPct || '10'}% · TP +${paramValues.takeProfitPct || '25'}% · DD -${paramValues.maxDrawdownPct || '12'}%` },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'scale': {
      const sizePerLevelToken = requirePositive(paramValues.sizePerLevelToken, 'Tokens per level', '20');
      const levels = Math.round(requirePositive(paramValues.levels, 'Number of sell levels', '5'));
      requireRange(levels, 'Number of sell levels', 1, 20);
      const targetUpsidePct = requirePositive(paramValues.targetUpsidePct, 'Top target gain', '30');
      const sizeWei = parseUnits(String(sizePerLevelToken), decimals);
      const budgetWei = sizeWei * BigInt(levels);
      const upsideBps = Math.round(targetUpsidePct * 100);
      return {
        sourceCode,
        initArgs: [
          pool.id,
          pool.tokenAddress,
          budgetWei.toString(),
          sizeWei.toString(),
          String(decimals),
          String(upsideBps),
          String(levels),
          '60',
          amm,
        ],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: budgetWei,
        summaryLines: [
          { label: 'Strategy', value: 'Scale Out Ladder' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Ladder rungs', value: `${levels} levels up to +${paramValues.targetUpsidePct || '30'}%` },
          { label: 'Total token allocation', value: `${Number(paramValues.sizePerLevelToken || '20') * levels} ${pool.symbol}` },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE` },
        ],
      };
    }

    case 'momentum-signal':
    default: {
      const thresholdPct = requirePositive(paramValues.thresholdPct, 'Signal threshold', '1.5');
      const thresholdBps = Math.round(thresholdPct * 100);
      const intervalSec = String(Number(paramValues.intervalSec || '60'));
      return {
        sourceCode,
        initArgs: [pool.id, pool.tokenAddress, String(thresholdBps), intervalSec, amm],
        initValueWei: gasEscrowWei,
        tradingCapitalWei: 0n,
        gasEscrowWei,
        tokenFundingWei: 0n,
        summaryLines: [
          { label: 'Strategy', value: 'TWAP Momentum Signal' },
          { label: 'Pair & Venue', value: `${pool.symbol} / ASE on ${pool.venue === 'auras' ? 'Auras AMM' : 'AseDex'}` },
          { label: 'Signal threshold', value: `${paramValues.thresholdPct || '1.5'}% TWAP move` },
          { label: 'Check frequency', value: formatIntervalHuman(Number(intervalSec)) },
          { label: 'Gas escrow', value: `${gasEscrowAseStr} ASE (no trading capital)` },
        ],
      };
    }
  }
}

export function formatIntervalHuman(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'One-shot';
  if (sec < 60) return `Every ${sec}s`;
  if (sec < 3600) return `Every ${Math.round(sec / 60)} min`;
  if (sec === 3600) return 'Every 1 hour';
  if (sec < 86400) return `Every ${Math.round(sec / 3600)} hours`;
  return 'Every 24 hours';
}

export type OnChainStrategyState = 'active' | 'scheduled' | 'completed' | 'stopped' | 'failed';

export interface OnChainStrategySnapshot {
  address: string;
  addressHex: string;
  template: string;
  owner: string;
  poolId: string;
  tokenAddress: string;
  ammAddress: string;
  venueName: string;
  status: OnChainStrategyState;
  stopped: boolean;
  jobId: string;
  cronJob: CronJobRecord | null;
  contractAseBalanceWei: string;
  contractTokenBalanceWei: string;
  sourceCode: string;
  codeHash: string;
  computedBlake3: string;
  hashVerified: boolean;
  rawStatus: Record<string, string>;
  rawConfig: Record<string, string>;
  events: {
    eventName: string;
    blockNumber: number;
    txHash: string;
    rawTopics: string[];
    data: string;
  }[];
}

const INSPECT_TIMEOUT_MS = 4500;
const SNAPSHOT_CACHE_TTL_MS = 15_000;

const snapshotCache = new Map<string, { at: number; value: OnChainStrategySnapshot }>();

export function getCachedStrategySnapshot(contractAddr: string): OnChainStrategySnapshot | null {
  try {
    const key = toAse1(contractAddr);
    const entry = snapshotCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > SNAPSHOT_CACHE_TTL_MS) return null;
    return entry.value;
  } catch {
    return null;
  }
}

export interface InspectStrategyOptions {
  includeEvents?: boolean;
  includeSource?: boolean;
}

export function getStrategyRuns(
  rawStatus: Record<string, string> | undefined,
  cronJob: CronJobRecord | null | undefined,
): number {
  const rs = rawStatus || {};
  const candidates = [
    cronJob?.runs,
    rs.ticks,
    rs.legs,
    rs.legsDone,
    rs.completedLevels,
  ];
  let best = 0;
  for (const raw of candidates) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > best) best = n;
  }
  return best;
}

export function getStrategyTradesCount(snap: OnChainStrategySnapshot): number {
  const rs = snap.rawStatus || {};
  if (snap.template === 'momentum-signal') return 0;
  if (snap.template === 'dca' || snap.template === 'mean-reversion') {
    const legs = Number(rs.legs || '0');
    return Number.isFinite(legs) && legs > 0 ? legs : 0;
  }
  if (snap.template === 'twap') {
    const done = Number(rs.legsDone || '0');
    return Number.isFinite(done) && done > 0 ? done : 0;
  }
  if (snap.template === 'scale') {
    const done = Number(rs.completedLevels || '0');
    return Number.isFinite(done) && done > 0 ? done : 0;
  }
  if (snap.template === 'grid') {
    const buys = Math.max(0, Number(rs.buyLevel || '1') - 1);
    const sells = Math.max(0, Number(rs.sellLevel || '1') - 1);
    const total = (Number.isFinite(buys) ? buys : 0) + (Number.isFinite(sells) ? sells : 0);
    if (total > 0) return total;
    const hasSpent = Number(rs.buySpentAseWei || '0') > 0 || Number(rs.sellSpentWei || '0') > 0;
    return hasSpent ? 1 : 0;
  }
  const hasVolume =
    Number(rs.earnedAseWei || rs.earned || '0') > 0 ||
    Number(rs.soldWei || rs.soldTokenWei || '0') > 0 ||
    Number(rs.spentAseWei || '0') > 0;
  if (!hasVolume) return 0;
  const legs = Number(rs.legs || '0');
  return Number.isFinite(legs) && legs > 0 ? legs : 1;
}

export async function inspectOnChainStrategy(
  contractAddr: string,
  options: InspectStrategyOptions = {},
): Promise<OnChainStrategySnapshot> {
  const { includeEvents = true, includeSource = true } = options;
  const ase1 = toAse1(contractAddr);
  const hex = toHexAddress(contractAddr);

  // Every read is deadline-bounded: a silent node used to leave the Active
  // Strategies and Strategy Detail pages loading forever.
  const [statusRes, configRes, accountRes, sourceRes] = await Promise.allSettled([
    withDeadline(viewContract<Record<string, string>>(ase1, 'getStatus', []), INSPECT_TIMEOUT_MS, {}),
    withDeadline(viewContract<Record<string, string>>(ase1, 'getConfig', []), INSPECT_TIMEOUT_MS, {}),
    withDeadline(fetchAccountDetails(ase1), INSPECT_TIMEOUT_MS, null),
    includeSource
      ? withDeadline(fetchContractSource(ase1), INSPECT_TIMEOUT_MS, '')
      : Promise.resolve(''),
  ]);

  const rawStatus =
    statusRes.status === 'fulfilled' && statusRes.value && typeof statusRes.value === 'object'
      ? statusRes.value
      : {};
  const rawConfig =
    configRes.status === 'fulfilled' && configRes.value && typeof configRes.value === 'object'
      ? configRes.value
      : {};

  const template = rawStatus.template || rawConfig.template || 'custom';
  const owner = rawStatus.owner ? toAse1(rawStatus.owner) : '';
  const poolId = rawStatus.poolId || rawConfig.poolId || '';
  const tokenAddress = rawStatus.token || rawConfig.token || '';
  const ammAddress = (rawStatus.ammAddress || rawConfig.ammAddress || AURAS_AMM).toLowerCase();
  const venueName =
    ammAddress === ASEDEX_AMM.toLowerCase()
      ? 'AseDex'
      : ammAddress === AURAS_AMM.toLowerCase()
        ? 'Auras AMM'
        : 'Custom Venue';

  const jobId = rawStatus.jobId || '';
  const stopped = rawStatus.stopped === 'true';

  const [cronJobRes, tokenBalRes, logsRes] = await Promise.allSettled([
    jobId ? fetchCronJob(jobId) : Promise.resolve(null),
    tokenAddress ? fetchTokenBalance(tokenAddress, ase1) : Promise.resolve(0n),
    // Bounded to the last 1,500 blocks with a hard deadline inside the helper;
    // the gateway does not answer wide eth_getLogs ranges.
    includeEvents ? fetchContractEvents(ase1, undefined, 1500) : Promise.resolve([]),
  ]);

  const cronJob = cronJobRes.status === 'fulfilled' ? cronJobRes.value : null;
  const contractAseBalanceWei =
    accountRes.status === 'fulfilled' && accountRes.value
      ? String((accountRes.value as { balance?: string }).balance || '0')
      : '0';
  const contractTokenBalanceWei =
    tokenBalRes.status === 'fulfilled' ? tokenBalRes.value.toString() : '0';

  const sourceCode = sourceRes.status === 'fulfilled' ? sourceRes.value : '';
  const codeHash =
    accountRes.status === 'fulfilled' && accountRes.value
      ? String((accountRes.value as { codeHash?: string }).codeHash || '')
      : '';
  const computedBlake3 = sourceCode ? computeBlake3Hex(sourceCode) : '';
  const hashVerified =
    Boolean(codeHash) &&
    Boolean(computedBlake3) &&
    codeHash.toLowerCase() === computedBlake3.toLowerCase();

  let status: OnChainStrategyState = 'active';
  const runs = getStrategyRuns(rawStatus, cronJob);
  if (stopped) {
    status = runs > 0 ? 'completed' : 'stopped';
  } else if (cronJob) {
    status = runs > 0 ? 'active' : 'scheduled';
  } else if (!rawStatus.owner) {
    status = 'failed';
  } else {
    status = 'completed';
  }

  const events =
    logsRes.status === 'fulfilled'
      ? logsRes.value.map((l) => ({
          eventName: l.topics?.[0] ? `Event ${l.topics[0].slice(0, 10)}` : 'Log',
          blockNumber: Number(l.blockNumber || 0),
          txHash: String(l.transactionHash || ''),
          rawTopics: l.topics || [],
          data: String(l.data || ''),
        }))
      : [];

  const snapshot: OnChainStrategySnapshot = {
    address: ase1,
    addressHex: hex,
    template,
    owner,
    poolId,
    tokenAddress,
    ammAddress,
    venueName,
    status,
    stopped,
    jobId,
    cronJob,
    contractAseBalanceWei,
    contractTokenBalanceWei,
    sourceCode: sourceCode || (snapshotCache.get(ase1)?.value.sourceCode ?? ''),
    codeHash,
    computedBlake3:
      computedBlake3 ||
      (snapshotCache.get(ase1)?.value.computedBlake3 ?? ''),
    hashVerified:
      hashVerified ||
      Boolean(
        codeHash &&
          snapshotCache.get(ase1)?.value.computedBlake3 &&
          codeHash.toLowerCase() === snapshotCache.get(ase1)!.value.computedBlake3.toLowerCase(),
      ),
    rawStatus,
    rawConfig,
    events: includeEvents ? events : (snapshotCache.get(ase1)?.value.events ?? []),
  };

  snapshotCache.set(ase1, { at: Date.now(), value: snapshot });
  return snapshot;
}

export function formatRuleSentence(
  strategyId: StrategyTemplateId | string,
  symbol: string,
  venueName: string,
  values: Record<string, string>,
): string {
  const sym = symbol || 'TOKEN';
  const venue = venueName || 'Auras AMM';

  switch (strategyId) {
    case 'dca': {
      const size = values.buySizeAse || '5';
      const total = values.totalBudgetAse || '50';
      const interval = formatIntervalHuman(Number(values.intervalSec || '3600')).toLowerCase();
      return `Spend ${size} ASE ${interval} to buy ${sym} on ${venue}, until ${total} ASE is invested.`;
    }
    case 'grid': {
      const levels = values.levels || '4';
      const step = values.stepPct || '3';
      const buy = values.buySizeAse || '5';
      const sell = values.sellSizeToken || '10';
      return `Place ${levels} buy levels (${buy} ASE each) and ${levels} sell levels (${sell} ${sym} each) spaced ${step}% apart on ${venue}.`;
    }
    case 'twap': {
      const total = values.notionalToken || '100';
      const slices = values.slices || '10';
      return `Sell ${total} ${sym} into ASE across ${slices} equal timed slices every 5 minutes on ${venue}.`;
    }
    case 'momentum-trader': {
      const pct = values.thresholdPct || '2.5';
      const size = values.sizeToken || '25';
      const budget = values.budgetToken || '100';
      return `Sell ${size} ${sym} (up to ${budget} ${sym}) whenever ${venue} average price rises by ${pct}% or more.`;
    }
    case 'mean-reversion': {
      const pct = values.deviationPct || '3';
      const buy = values.buySizeAse || '5';
      const budget = values.totalBudgetAse || '40';
      return `Buy ${sym} with ${buy} ASE (up to ${budget} ASE) whenever ${venue} spot price dips ${pct}% below its rolling average.`;
    }
    case 'limit-exit': {
      const size = values.sizeToken || '50';
      const upside = values.targetUpsidePct || '15';
      return `Sell ${size} ${sym} into ASE on ${venue} once spot price climbs ${upside}% above entry, then stop automatically.`;
    }
    case 'risk-managed': {
      const budget = values.budgetToken || '100';
      const sl = values.stopLossPct || '10';
      const tp = values.takeProfitPct || '25';
      const dd = values.maxDrawdownPct || '12';
      return `Protect ${budget} ${sym} on ${venue} with a -${sl}% stop-loss, +${tp}% take-profit, and -${dd}% trailing drawdown rule.`;
    }
    case 'scale': {
      const size = values.sizePerLevelToken || '20';
      const levels = values.levels || '5';
      const top = values.targetUpsidePct || '30';
      return `Sell ${size} ${sym} at each of ${levels} ascending price rungs up to +${top}% above current ${venue} spot price.`;
    }
    case 'momentum-signal': {
      const pct = values.thresholdPct || '1.5';
      const interval = formatIntervalHuman(Number(values.intervalSec || '60')).toLowerCase();
      return `Sample ${sym} / ASE TWAP ${interval} on ${venue} and publish on-chain buy or sell signals at ±${pct}% movement.`;
    }
    default:
      return `Execute custom scheduled JavaScript strategy logic natively on Asentum.`;
  }
}

export interface StrategyPnlSummary {
  hasTrades: boolean;
  pnlAse: number;
  pnlPct: number;
  realizedAse: number;
  /** True when only gross proceeds are known (cost basis is not on-chain). */
  proceedsOnly?: boolean;
  /** True when the result is the saved final figure of a finished bot. */
  final?: boolean;
}

const FINAL_PNL_KEY_PREFIX = 'strata.pnl.final.';

export function getFinalStrategyPnl(contractAddr: string): StrategyPnlSummary | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(`${FINAL_PNL_KEY_PREFIX}${toAse1(contractAddr)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StrategyPnlSummary;
    if (!parsed || !parsed.hasTrades || !Number.isFinite(parsed.pnlAse)) return null;
    return { ...parsed, final: true };
  } catch {
    return null;
  }
}

/** Store the final result of a bot once the owner starts withdrawing funds. */
export function saveFinalStrategyPnl(contractAddr: string, pnl: StrategyPnlSummary): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!pnl.hasTrades || !Number.isFinite(pnl.pnlAse)) return;
    const key = `${FINAL_PNL_KEY_PREFIX}${toAse1(contractAddr)}`;
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(
      key,
      JSON.stringify({
        hasTrades: true,
        pnlAse: pnl.pnlAse,
        pnlPct: pnl.pnlPct,
        realizedAse: pnl.realizedAse,
        proceedsOnly: pnl.proceedsOnly,
        savedAt: Date.now(),
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function safeBigInt(value: unknown): bigint {
  try {
    return BigInt(String(value ?? '0'));
  } catch {
    return 0n;
  }
}

function parseEventData(data: string | undefined): Record<string, unknown> | null {
  try {
    const raw = String(data || '').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) return JSON.parse(raw) as Record<string, unknown>;
    if (raw.startsWith('0x')) {
      const hex = raw.slice(2);
      if (hex.length % 2 !== 0) return null;
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      }
      const text = new TextDecoder().decode(bytes).trim();
      if (text.startsWith('{')) return JSON.parse(text) as Record<string, unknown>;
    }
  } catch {
    // ignore unparseable event payload
  }
  return null;
}

/** Sum token amounts from Fill events (buy: tokens received, sell: tokens sold). */
function sumFillTokenAmount(
  snap: OnChainStrategySnapshot,
  side: 'buy' | 'sell',
  tokenDecimals: number,
): number {
  const token = String(snap.tokenAddress || '').toLowerCase();
  if (!token) return 0;
  let totalWei = 0n;
  for (const ev of snap.events || []) {
    const parsed = parseEventData(ev.data);
    if (!parsed) continue;
    const tokenIn = String(parsed.tokenIn ?? '').toLowerCase();
    const tokenOut = String(parsed.tokenOut ?? '').toLowerCase();
    if (side === 'buy' && tokenOut === token) {
      totalWei += safeBigInt(parsed.amountOut);
    } else if (side === 'sell' && tokenIn === token) {
      totalWei += safeBigInt(parsed.amountIn);
    }
  }
  return Number(totalWei) / Math.pow(10, tokenDecimals || 18);
}

/**
 * Estimates strategy PnL (profit/loss in ASE and %) from on-chain state and live pool spot price.
 * Finished bots use their saved final result when funds were already withdrawn.
 */
export function computeStrategyPnl(
  snap: OnChainStrategySnapshot,
  spotPriceAse: number,
  tokenDecimals = 18,
): StrategyPnlSummary {
  const rs = snap.rawStatus || {};
  const rc = snap.rawConfig || {};
  const decimals = tokenDecimals || 18;
  const scale = Math.pow(10, decimals);
  const contractAse = Number(snap.contractAseBalanceWei || '0') / 1e18;
  const contractTok = Number(snap.contractTokenBalanceWei || '0') / scale;
  const inactive =
    snap.status === 'completed' || snap.status === 'stopped' || snap.status === 'failed';

  if (inactive) {
    const saved = getFinalStrategyPnl(snap.address);
    if (saved) return saved;
  }

  if (snap.template === 'dca' || snap.template === 'mean-reversion') {
    const spentAse = Number(rs.spentAseWei || '0') / 1e18;
    if (spentAse <= 0) {
      return { hasTrades: false, pnlAse: 0, pnlPct: 0, realizedAse: 0 };
    }
    // Tokens withdrawn by the owner are no longer in the contract;
    // recover the acquired amount from the last Fill events when possible.
    const acquiredTokens = contractTok > 0 ? contractTok : sumFillTokenAmount(snap, 'buy', decimals);
    if (acquiredTokens <= 0) {
      return { hasTrades: false, pnlAse: 0, pnlPct: 0, realizedAse: 0 };
    }
    const valAse = spotPriceAse > 0 ? acquiredTokens * spotPriceAse : spentAse;
    const pnlAse = valAse - spentAse;
    const pnlPct = (pnlAse / spentAse) * 100;
    return { hasTrades: true, pnlAse, pnlPct, realizedAse: 0 };
  }

  if (snap.template === 'grid') {
    const buySpent = Number(rs.buySpentAseWei || '0') / 1e18;
    const sellSpent = Number(rs.sellSpentWei || '0') / scale;
    if (buySpent <= 0 && sellSpent <= 0) {
      return { hasTrades: false, pnlAse: 0, pnlPct: 0, realizedAse: 0 };
    }
    const centerPx =
      Number(rs.centerPriceAseWei || rs.center || '0') / 1e18 || spotPriceAse;
    const initBuyBudget = Number(rc.buyBudgetAseWei || rs.buyBudgetAseWei || '0') / 1e18;
    const initSellBudget = Number(rc.sellBudgetWei || rs.sellBudgetWei || '0') / scale;
    const initTotalAse = initBuyBudget + initSellBudget * centerPx;
    const curTotalAse = contractAse + contractTok * (spotPriceAse || centerPx);
    if (initTotalAse <= 0) {
      return { hasTrades: false, pnlAse: 0, pnlPct: 0, realizedAse: 0 };
    }
    const pnlAse = curTotalAse - initTotalAse;
    const pnlPct = (pnlAse / initTotalAse) * 100;
    return { hasTrades: true, pnlAse, pnlPct, realizedAse: 0 };
  }

  // Sell-side strategies: twap, limit-exit, risk-managed, momentum-trader, scale
  const earnedAse = Number(rs.earnedAseWei || rs.earned || '0') / 1e18;
  let soldTokens = Number(rs.soldWei || rs.soldTokenWei || '0') / scale;
  if (soldTokens <= 0 && snap.template === 'twap') {
    const notional = Number(rc.notionalWei || rs.notionalWei || '0') / scale;
    const remaining = Number(rs.remainingTokenWei || '0') / scale;
    if (notional > remaining) soldTokens = notional - remaining;
  }
  if (soldTokens <= 0 && snap.template === 'momentum-trader') {
    soldTokens = sumFillTokenAmount(snap, 'sell', decimals);
  }

  if (earnedAse <= 0 && soldTokens <= 0) {
    return { hasTrades: false, pnlAse: 0, pnlPct: 0, realizedAse: 0 };
  }

  const storedRefPx =
    Number(rs.referencePriceAseWei || rs.costBasisAseWeiPerToken || rs.anchorPriceAseWei || '0') /
    1e18;
  let refPx = storedRefPx || spotPriceAse;

  if (snap.template === 'limit-exit') {
    const target = Number(rs.targetPriceAseWei || '0') / 1e18;
    const upsideBps = Number(rc.targetUpsideBps ?? rs.targetUpsideBps ?? '0');
    if (target > 0 && upsideBps > 0) {
      refPx = target / (1 + upsideBps / 10000);
    }
  } else if (snap.template === 'scale') {
    const start = Number(rs.startPriceAseWei || '0') / 1e18;
    if (start > 0) refPx = start;
  } else if (snap.template === 'risk-managed' && !storedRefPx) {
    const avgFill = soldTokens > 0 ? earnedAse / soldTokens : 0;
    const reason = String(rs.pendingExitReason || '');
    const tpBps = Number(rc.takeProfitBps ?? rs.takeProfitBps ?? '0');
    const slBps = Number(rc.stopLossBps ?? rs.stopLossBps ?? '0');
    if (avgFill > 0 && reason === 'take-profit' && tpBps > 0) {
      refPx = avgFill / (1 + tpBps / 10000);
    } else if (avgFill > 0 && reason === 'stop-loss' && slBps > 0 && slBps < 10000) {
      refPx = avgFill / (1 - slBps / 10000);
    }
  }

  const baselineAse = soldTokens > 0 && refPx > 0 ? soldTokens * refPx : 0;
  if (baselineAse <= 0) {
    // Cost basis is not available on-chain (for example momentum-trader without
    // recent Fill events): report gross ASE proceeds instead of a false zero.
    return {
      hasTrades: true,
      pnlAse: earnedAse,
      pnlPct: 0,
      realizedAse: earnedAse,
      proceedsOnly: true,
    };
  }
  const pnlAse = earnedAse - baselineAse;
  const pnlPct = (pnlAse / baselineAse) * 100;
  return { hasTrades: true, pnlAse, pnlPct, realizedAse: earnedAse };
}


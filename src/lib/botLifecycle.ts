import { AsentumProvider, toAse1, waitForConfirmation } from './asentum';
import { OnChainStrategySnapshot } from './strategies';

/**
 * Bot teardown — ported from the previous Strata client (`closeBot`).
 *
 * Stopping a strategy only halts its Cron schedule; the trading capital and any
 * token inventory stay inside the contract. Shutting a bot down for good is a
 * sequence: stop, pull the ASE out, pull the remaining tokens out. Each step is
 * a separate wallet approval and each is skipped when there is nothing to move,
 * so a bot that already stopped can still have its funds recovered.
 */

export type CloseBotStep = 'stop' | 'withdraw' | 'withdrawTokens';

export interface CloseBotStepResult {
  step: CloseBotStep;
  hash?: string;
  /** Why the step did not need to run, when it was skipped. */
  skipped?: string;
  error?: string;
}

export interface CloseBotResult {
  steps: CloseBotStepResult[];
  ok: boolean;
  /** ASE recovered by this teardown, as reported by the contract before each call. */
  withdrawnAseWei: bigint;
  withdrawnTokensWei: bigint;
}

export interface CloseBotParams {
  snapshot: OnChainStrategySnapshot;
  /** Owner address that receives the withdrawn funds. */
  ownerAddress: string;
  provider: AsentumProvider;
  onStep?: (result: CloseBotStepResult) => void;
  onStatus?: (message: string) => void;
}

const GAS_LIMIT_STOP = '350000';
const GAS_LIMIT_WITHDRAW = '250000';
const GAS_LIMIT_WITHDRAW_TOKENS = '300000';

async function submit(
  provider: AsentumProvider,
  params: { to: string; method: string; args: string[]; gasLimit: string },
): Promise<{ hash: string }> {
  const res = await provider.callContract(params);
  if (!res?.txHash) throw new Error(`${params.method} did not return a transaction hash.`);
  const receipt = await waitForConfirmation(res.txHash);
  if (!receipt.success) {
    throw new Error(receipt.error || `${params.method} reverted on-chain.`);
  }
  return { hash: res.txHash };
}

/**
 * Stop the bot (when still running) and withdraw everything it holds.
 *
 * The sequence is deliberately ordered: withdrawing requires a stopped
 * contract, so stop comes first and its failure aborts the rest instead of
 * signing transactions that would revert.
 */
export async function closeBot({
  snapshot,
  ownerAddress,
  provider,
  onStep,
  onStatus,
}: CloseBotParams): Promise<CloseBotResult> {
  const steps: CloseBotStepResult[] = [];
  let withdrawnAseWei = 0n;
  let withdrawnTokensWei = 0n;

  const record = (result: CloseBotStepResult) => {
    steps.push(result);
    onStep?.(result);
  };

  const owner = toAse1(ownerAddress || snapshot.owner || '');
  if (!owner) {
    throw new Error('Connect the owner wallet before closing this bot.');
  }
  if (snapshot.owner && toAse1(snapshot.owner) !== owner) {
    throw new Error('Only the owner wallet can close this bot and withdraw its funds.');
  }

  if (!snapshot.stopped) {
    onStatus?.('Step 1/3: stop the strategy and its Cron schedule…');
    try {
      const { hash } = await submit(
        provider,
        { to: snapshot.address, method: 'stop', args: [], gasLimit: GAS_LIMIT_STOP },
      );
      record({ step: 'stop', hash });
    } catch (err) {
      record({ step: 'stop', error: err instanceof Error ? err.message : 'Stop failed.' });
      return { steps, ok: false, withdrawnAseWei, withdrawnTokensWei };
    }
  } else {
    record({ step: 'stop', skipped: 'Strategy is already stopped.' });
  }

  const aseWei = BigInt(snapshot.contractAseBalanceWei || '0');
  if (aseWei > 0n) {
    onStatus?.('Step 2/3: withdraw the trading ASE to your wallet…');
    try {
      const { hash } = await submit(
        provider,
        {
          to: snapshot.address,
          method: 'withdraw',
          args: [owner, aseWei.toString()],
          gasLimit: GAS_LIMIT_WITHDRAW,
        },
      );
      withdrawnAseWei = aseWei;
      record({ step: 'withdraw', hash });
    } catch (err) {
      record({ step: 'withdraw', error: err instanceof Error ? err.message : 'Withdraw failed.' });
      return { steps, ok: false, withdrawnAseWei, withdrawnTokensWei };
    }
  } else {
    record({ step: 'withdraw', skipped: 'No ASE left in the contract.' });
  }

  const tokensWei = BigInt(snapshot.contractTokenBalanceWei || '0');
  if (snapshot.tokenAddress && tokensWei > 0n) {
    onStatus?.('Step 3/3: withdraw the remaining token inventory…');
    try {
      const { hash } = await submit(
        provider,
        {
          to: snapshot.address,
          method: 'withdrawTokens',
          args: [owner, tokensWei.toString()],
          gasLimit: GAS_LIMIT_WITHDRAW_TOKENS,
        },
      );
      withdrawnTokensWei = tokensWei;
      record({ step: 'withdrawTokens', hash });
    } catch (err) {
      record({
        step: 'withdrawTokens',
        error: err instanceof Error ? err.message : 'Token withdrawal failed.',
      });
      return { steps, ok: false, withdrawnAseWei, withdrawnTokensWei };
    }
  } else {
    record({ step: 'withdrawTokens', skipped: 'No token inventory left in the contract.' });
  }

  return { steps, ok: true, withdrawnAseWei, withdrawnTokensWei };
}

import { useMemo, useState } from 'react';
import { useAsync } from '../lib/hooks';
import { getCandles, getMarketPairs, timeframeById, type Candle } from '../lib/marketData';
import { loadPools, type LivePool, type LiveStrategy } from '../lib/registry';
import { simulateSpotStrategy, type SpotSimParams } from '../lib/strategySim';
import { fmtWei } from '../lib/format';
import { CandleChart } from './CandleChart';

function num(value: string | undefined | null, fallback = 0): number {
  const parsed = Number(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asBig(value: string | undefined | null): bigint {
  try { return BigInt(String(value ?? '0')); } catch { return 0n; }
}

/** Sim params rebuilt from the contract's own getConfig(), not from the page state. */
function simParamsFor(strategy: LiveStrategy, pool: LivePool | null): SpotSimParams {
  const cfg = strategy.rawConfig ?? {};
  const costBasisRaw = asBig(cfg.costBasisAseWeiPerToken);
  return {
    templateId: strategy.template,
    spotPrice: pool ? Number(pool.spot) / 1e18 : 0,
    thresholdBps: num(cfg.thresholdBps ?? cfg.stepBps, 120),
    levels: num(cfg.levels, 5),
    slices: num(cfg.slices, 5),
    intervalSec: num(cfg.intervalSec ?? strategy.intervalSec, 60),
    stopLossBps: num(cfg.stopLossBps, 0),
    takeProfitBps: num(cfg.takeProfitBps, 0),
    targetUpsideBps: num(cfg.targetUpsideBps, 0),
    costBasis: costBasisRaw > 0n ? Number(costBasisRaw) / 1e18 : 0,
    feeBps: pool ? num(pool.feeBps, 30) : 30,
  };
}

/**
 * Replays this bot's actual rules over indexed candles and puts the result next
 * to what the contract really executed in the same window.
 */
export function StrategyReplayPanel({ strategy }: { strategy: LiveStrategy }) {
  const tf = timeframeById('1h');
  const poolsState = useAsync(() => loadPools(), 60_000);
  const pairsState = useAsync(() => getMarketPairs(), 60_000);

  const venue = strategy.venue === 'asedex' ? 'asedex' : 'auras';
  const pool = useMemo(() => {
    const pools = poolsState.data ?? [];
    if (!strategy.poolId) return null;
    return pools.find((item) => item.id === strategy.poolId && (item.venue ?? 'auras') === venue)
      ?? pools.find((item) => item.id === strategy.poolId)
      ?? null;
  }, [poolsState.data, strategy.poolId, venue]);

  const pair = useMemo(() => {
    const pairs = pairsState.data ?? [];
    if (!strategy.poolId) return null;
    return pairs.find((item) => item.chainPoolId === strategy.poolId && item.dex === venue)
      ?? pairs.find((item) => item.chainPoolId === strategy.poolId)
      ?? null;
  }, [pairsState.data, strategy.poolId, venue]);

  const candlesState = useAsync<Candle[]>(
    () => (pair ? getCandles(pair, tf) : Promise.resolve([])),
    30_000,
    Boolean(pair),
    pair?.poolKey ?? 'none',
  );

  const params = useMemo(() => simParamsFor(strategy, pool), [strategy, pool]);
  const candles = useMemo(() => candlesState.data ?? [], [candlesState.data]);
  const sim = useMemo(() => simulateSpotStrategy(candles, params), [candles, params]);

  // Frozen at mount so the comparison window does not shift mid-render.
  const [mountedAt] = useState(() => Date.now());

  // What the contract itself did in the same trailing window. Only sells pay
  // ASE out; a buy's amountOut is token units, so it must not be added here.
  const actual = useMemo(() => {
    const from = mountedAt - 7 * 24 * 60 * 60 * 1000;
    const window = strategy.fillEvents.filter((event) => typeof event.timestamp === 'number' && event.timestamp >= from);
    const tokenAddress = (strategy.token ?? '').toLowerCase();
    const ase = window.reduce((sum, event) => {
      const sold = String(event.args.tokenIn ?? '').toLowerCase() === tokenAddress;
      if (!sold) return sum;
      return sum + asBig(String(event.args.amountOut ?? '0'));
    }, 0n);
    return { fills: window.length, ase };
  }, [strategy.fillEvents, strategy.token, mountedAt]);

  const totalFills = strategy.fillEvents.length;
  const cmpReturn = sim.estReturnPct;
  const cmpHold = sim.holdReturnPct;
  const cmpDelta = cmpReturn !== null && cmpHold !== null ? Number((cmpReturn - cmpHold).toFixed(2)) : null;

  if (!pair) {
    return (
      <div className="panel sim-panel">
        <div className="panel-head">
          <div>
            <span className="label">Replay on real candles</span>
            <p className="muted" style={{ marginTop: 3 }}>
              Re-running this bot&apos;s rules over indexed candles
            </p>
          </div>
          <span className="pill pill-ended">Pair not indexed</span>
        </div>
        <div className="panel-body muted">
          This bot&apos;s pool is not in the Auras/AseDex index yet, so there are no real candles to replay against.
        </div>
      </div>
    );
  }

  return (
    <div className="panel sim-panel">
      <div className="panel-head">
        <div>
          <span className="label">Replay on real candles</span>
          <p className="muted" style={{ marginTop: 3 }}>
            This contract&apos;s own settings re-run over indexed {tf.label} candles, next to what it actually executed
          </p>
        </div>
        <span className="pill">{pool?.symbol ?? strategy.symbol ?? 'pair'} · {tf.label}</span>
      </div>

      <CandleChart
        candles={candles}
        intervalSec={tf.seconds}
        height={240}
        symbol={pool?.symbol ?? strategy.symbol ?? 'TOKEN'}
        loading={candlesState.loading}
        error={candlesState.error}
        overlays={sim.overlays}
        markers={sim.markers}
        compact
      />

      <div className="sim-metrics">
        <div>
          <span>Rules replayed</span>
          <strong className="mono">{sim.candleCount >= 2 ? sim.fillsCount : '—'}</strong>
        </div>
        <div>
          <span>Replay return</span>
          <strong className={`mono ${cmpReturn === null ? '' : cmpReturn >= 0 ? 'up' : 'down'}`}>
            {cmpReturn === null ? '—' : `${cmpReturn >= 0 ? '+' : ''}${cmpReturn}%`}
          </strong>
        </div>
        <div>
          <span>Buy &amp; hold</span>
          <strong className={`mono ${cmpHold === null ? '' : cmpHold >= 0 ? 'up' : 'down'}`}>
            {cmpHold === null ? '—' : `${cmpHold >= 0 ? '+' : ''}${cmpHold}%`}
          </strong>
        </div>
        <div>
          <span>Replay vs hold</span>
          <strong className={`mono ${cmpDelta === null ? '' : cmpDelta >= 0 ? 'up' : 'down'}`}>
            {cmpDelta === null ? '—' : `${cmpDelta >= 0 ? '+' : ''}${cmpDelta}pp`}
          </strong>
        </div>
      </div>

      <div className="sim-metrics" style={{ marginTop: 0 }}>
        <div>
          <span>Actual fills · 7D</span>
          <strong className="mono">{actual.fills}</strong>
        </div>
        <div>
          <span>Actual ASE received · 7D</span>
          <strong className="mono">{fmtWei(actual.ase, 4)}</strong>
        </div>
        <div>
          <span>Actual fills · lifetime</span>
          <strong className="mono">{totalFills}</strong>
        </div>
        <div>
          <span>Sim max drawdown</span>
          <strong className="mono">{sim.candleCount >= 2 ? `-${sim.maxDrawdownPct}%` : '—'}</strong>
        </div>
      </div>

      <div className="sim-footnote">
        <span>{sim.summary}</span>
        {sim.estGasAse > 0 && <span className="mono">Est. gas ~{sim.estGasAse} ASE / run</span>}
      </div>
      <p className="muted" style={{ padding: '0 18px 16px', fontSize: 12 }}>
        The replay is a simulation on indexed AMM candles: it assumes every level and slice would have filled at the
        candle price with the pool fee, and it ignores queueing, gas and partial fills. Actual numbers come only from
        this contract&apos;s Fill events in the same trailing seven days.
      </p>
    </div>
  );
}

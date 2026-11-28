import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LiveStrategy } from '../lib/registry';
import { buildCloneStrategyUrl } from '../lib/strategyAudit';
import { isPerpTemplate } from '../lib/templates';
import { fmtAgeFrom, fmtDuration, fmtTimestamp, fmtWei, shortHash } from '../lib/format';
import { explorerAddressUrl } from '../lib/rpc';

function asBig(value: string | undefined | null): bigint {
  try { return BigInt(String(value ?? '0')); } catch { return 0n; }
}

/**
 * Public passport for one on-chain strategy.
 *
 * Every number here is derived from the contract account and its emitted
 * events, so the same page reads identically for the owner and for a stranger.
 * Nothing is entered by hand and nothing can be edited from the browser.
 */
export function StrategyPassport({ strategy }: { strategy: LiveStrategy }) {
  const [copied, setCopied] = useState(false);
  const isPerp = isPerpTemplate(strategy.template) || strategy.venue === 'asepad-perps';
  const forkUrl = buildCloneStrategyUrl(strategy);

  const record = useMemo(() => {
    const events = [...strategy.events, ...strategy.fillEvents];
    const stamps = events
      .map((event) => event.timestamp)
      .filter((value): value is number => typeof value === 'number' && value > 0);
    const firstAt = stamps.length > 0 ? Math.min(...stamps) : null;
    const lastAt = strategy.lastFillAt ?? (stamps.length > 0 ? Math.max(...stamps) : null);
    const armedAt = strategy.events.find((event) => event.name === 'Armed')?.timestamp ?? null;
    const ticks = strategy.events.filter((event) => event.name === 'Signal').length;
    const intervalSec = strategy.intervalSec ?? (strategy.cron ? Math.round(Number(strategy.cron.intervalSec) / 1000) : null);
    // Ticks the schedule called for between arming and the last observed event.
    const expectedTicks = armedAt !== null && intervalSec && lastAt !== null && lastAt > armedAt
      ? Math.floor((lastAt - armedAt) / 1000 / intervalSec)
      : null;
    const coverage = expectedTicks !== null && expectedTicks > 0 ? Math.round((ticks / expectedTicks) * 100) : null;
    const received = asBig(strategy.realisedWei);
    const spent = asBig(strategy.spentAseWei);
    const inventory = asBig(strategy.markValueAseWei ?? '0');
    return {
      firstAt,
      lastAt,
      armedAt,
      ticks,
      intervalSec,
      expectedTicks,
      coverage,
      received,
      spent,
      inventory,
      net: received + inventory - spent,
    };
  }, [strategy]);

  const shareUrl = typeof window === 'undefined' ? '' : `${window.location.origin}/strategies/${strategy.address}`;

  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="panel passport-panel">
      <div className="panel-head">
        <div>
          <span className="label">Proof of record</span>
          <p className="muted" style={{ marginTop: 3 }}>
            Read from the contract account and its events. Nothing here is reported by an operator or typed in.
          </p>
        </div>
        <span className={strategy.verified ? 'pill pill-live' : 'pill pill-ended'}>
          {strategy.verified ? 'Source hash matches' : 'Hash mismatch'}
        </span>
      </div>
      <div className="panel-body">
        <dl className="kv">
          <dt>Contract</dt>
          <dd className="break-value">
            <a className="link-arrow" href={explorerAddressUrl(strategy.address)} target="_blank" rel="noreferrer">
              {strategy.ase1}
            </a>
          </dd>
          <dt>Template</dt>
          <dd>{strategy.template}</dd>
          <dt>Pair</dt>
          <dd>{strategy.symbol ? `${strategy.symbol} / ASE` : 'pair not indexed'}</dd>
          <dt>Cadence</dt>
          <dd>{record.intervalSec ? `every ${fmtDuration(record.intervalSec)}` : 'not scheduled'}</dd>
          <dt>Source hash</dt>
          <dd className="mono break-value">{strategy.codeHash ? shortHash(strategy.codeHash) : '—'}</dd>
          <dt>Deploy block</dt>
          <dd className="mono">#{strategy.deployBlock.toLocaleString('en-US')}</dd>
          <dt>Armed at</dt>
          <dd>{fmtTimestamp(record.armedAt)}</dd>
        </dl>

        <dl className="kv" style={{ marginTop: 14 }}>
          <dt>Cron ticks indexed</dt>
          <dd>
            {record.ticks.toLocaleString('en-US')}
            {record.expectedTicks !== null && record.expectedTicks > 0 && (
              <span className="muted">
                {' · schedule called for ~'}{record.expectedTicks.toLocaleString('en-US')}
                {record.coverage !== null ? ` (${record.coverage >= 100 ? '100' : record.coverage}% seen)` : ''}
              </span>
            )}
          </dd>
          <dt>Fills executed</dt>
          <dd>{(strategy.trades || strategy.fillEvents.length).toLocaleString('en-US')}</dd>
          <dt>Last on-chain activity</dt>
          <dd>{fmtAgeFrom(record.lastAt)}</dd>
          {!isPerp && (
            <>
              <dt>ASE received</dt>
              <dd className="up">{fmtWei(record.received, 4)}</dd>
              <dt>ASE spent on buys</dt>
              <dd>{fmtWei(record.spent, 4)}</dd>
              <dt>Inventory value</dt>
              <dd>{fmtWei(record.inventory, 4)}</dd>
              <dt>Received + inventory − spent</dt>
              <dd className={record.net >= 0n ? 'up' : 'down'}>{fmtWei(record.net, 4)}</dd>
            </>
          )}
          {isPerp && (
            <>
              <dt>Vault collateral</dt>
              <dd>{fmtWei(asBig(strategy.perpPosition?.collateralWei), 4)}</dd>
              <dt>Unrealised PnL</dt>
              <dd className={asBig(strategy.perpPosition?.unrealisedPnlWei) >= 0n ? 'up' : 'down'}>
                {fmtWei(asBig(strategy.perpPosition?.unrealisedPnlWei), 4)}
              </dd>
            </>
          )}
        </dl>

        <p className="muted" style={{ marginTop: 14, fontSize: 12.5 }}>
          Tick counts come from indexed Signal events, so an explorer index that has not yet returned every event
          undercounts them; a capped history is marked on the page. The source hash row only proves that the code
          served by the network matches the hash stored in the account — it is not a security audit.
        </p>

        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" type="button" onClick={() => void copyLink()} disabled={!shareUrl}>
            {copied ? 'Link copied' : 'Copy public link'}
          </button>
          <Link className="btn btn-primary" to={forkUrl}>
            Copy this bot
          </Link>
        </div>
      </div>
    </div>
  );
}

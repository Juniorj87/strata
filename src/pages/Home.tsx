import { Link } from 'react-router-dom';
import { useWallet } from '@asentum/connect';
import { useAsync } from '../lib/hooks';
import { getHeads, isIndexerDown } from '../lib/rpc';
import { loadAseDexPools, loadPools } from '../lib/registry';
import { loadProtocol } from '../lib/protocol';
import { fmtAgeFrom, fmtNum } from '../lib/format';

/** The three ways in. One destination per job, nothing else on the row. */
const DOORS = [
  {
    to: '/advanced',
    title: 'Trade spot or perps',
    text: 'Live pools across Auras and AseDex, plus vault-margined Long and Short.',
    action: 'Open terminal',
  },
  {
    to: '/deploy',
    title: 'Deploy a bot',
    text: 'Set the rule, fund the schedule, sign once. The network runs it from then on.',
    action: 'Build a bot',
  },
  {
    to: '/portfolio',
    title: 'Track what you own',
    text: 'Balances, open positions and every contract you launched, in one place.',
    action: 'Open portfolio',
  },
];

/**
 * The mechanism, drawn once.
 *
 * Every line is a real leg of an execution: the protocol cron calls the
 * strategy contract, the contract reads the Auras TWAP, and if the rule passes
 * it settles a token leg into ASE — no keeper, no oracle, no server.
 */
function MechanismMap() {
  return (
    <svg className="sh-map" viewBox="0 0 1200 440" role="img" aria-labelledby="sh-map-title">
      <title id="sh-map-title">
        Execution path: the Asentum cron registry calls a Strata strategy contract, the contract reads the
        Auras TWAP price, and the settled amount arrives in ASE.
      </title>

      <g className="sh-map-orbits" aria-hidden="true">
        {[380, 560, 740].map((r) => (
          <circle key={r} cx="1100" cy="560" r={r} />
        ))}
      </g>

      <g className="sh-map-flows" aria-hidden="true">
        <path className="sh-flow is-cron" pathLength={1} d="M 100 330 C 240 330, 300 200, 450 200" />
        <path className="sh-flow is-twap" pathLength={1} d="M 450 200 C 600 200, 660 330, 790 330" />
        <path className="sh-flow is-settle" pathLength={1} d="M 790 330 C 930 330, 980 160, 1080 160" />
      </g>

      <g className="sh-map-nodes">
        <circle className="sh-node-dot is-cron" cx="100" cy="330" r="5" />
        <text className="sh-node-label" x="100" y="374">PROTOCOL CRON</text>
        <text className="sh-node-sub" x="100" y="395">calls on your interval</text>

        <g className="sh-node-ring">
          <circle className="sh-ring" cx="450" cy="200" r="18" />
          <circle className="sh-node-dot is-cron" cx="450" cy="200" r="6" />
        </g>
        <text className="sh-node-label" x="450" y="152">STRATEGY CONTRACT</text>
        <text className="sh-node-sub" x="450" y="173">source verified on-chain</text>

        <circle className="sh-node-dot is-twap" cx="790" cy="330" r="5" />
        <text className="sh-node-label" x="790" y="374">AURAS TWAP</text>
        <text className="sh-node-sub" x="790" y="395">read on every run</text>

        <circle className="sh-node-dot is-settle" cx="1080" cy="160" r="5" />
        <text className="sh-node-label" x="1080" y="112" textAnchor="middle">ASE SETTLEMENT</text>
        <text className="sh-node-sub" x="1080" y="133" textAnchor="middle">token → ASE, atomic</text>
      </g>
    </svg>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="sh-stat">
      <span className="sh-stat-label">{label}</span>
      <strong className="mono">{value}</strong>
      <small>{note}</small>
    </div>
  );
}

export function Home() {
  const wallet = useWallet();
  const heads = useAsync(() => getHeads(), 12_000);
  const pools = useAsync(() => loadPools(), 60_000);
  const asedex = useAsync(() => loadAseDexPools(), 60_000);
  const protocol = useAsync(() => loadProtocol(wallet.address ?? undefined), 30_000, true, wallet.address);
  const snapshot = protocol.data;
  const stats = snapshot?.stats;
  const verified = (snapshot?.strategies ?? []).filter((item) => item.verified);
  const active = verified.filter((item) => item.cron !== null && item.stopped !== true).length;
  const poolCount = (pools.data?.length ?? 0) + (asedex.data?.length ?? 0);
  const block = heads.data ? heads.data.finalized.toLocaleString('en-US') : '—';

  const indexOffline = Boolean(protocol.error) || isIndexerDown();
  const indexNote = protocol.error
    ? 'Explorer index offline · chain live'
    : !snapshot && protocol.loading
      ? 'Reading the index…'
      : snapshot?.stale
        ? `Cached snapshot · ${fmtAgeFrom(snapshot.at)}`
        : indexOffline
          ? 'Explorer index offline · chain live'
          : 'Live from the index';

  return (
    <div className="sh">
      {/* ---------- Hero ---------- */}
      <section className="sh-hero">
        <div className="wrap sh-hero-inner">
          <h1 className="sh-h1">
            A trading bot
            <br />
            <span className="sh-h1-accent">is just a contract.</span>
          </h1>

          <p className="sh-lede">
            Strata turns a rule — buy every hour, sell at a target, exit on a stop — into a contract your wallet
            owns and the Asentum network executes on schedule. No servers, no keepers, no custody.
          </p>

          <div className="sh-actions">
            <Link className="sh-btn is-solid" to="/deploy">
              Create a bot <span aria-hidden="true">→</span>
            </Link>
            <Link className="sh-btn is-line" to="/advanced">
              Open trading terminal
            </Link>
          </div>
        </div>

        <div className="sh-band">
          <div className="wrap sh-band-inner">
            <span className="mono">SPOT · PERPS · SCHEDULED STRATEGIES</span>
            <span className="mono sh-band-end">SCROLL ↓</span>
          </div>
        </div>
      </section>

      {/* ---------- The idea ---------- */}
      <section className="sh-sec sh-idea">
        <div className="wrap">
          <span className="sh-kicker">The idea</span>
          <h2 className="sh-h2">
            Nobody has to keep it
            <br />
            running for you.
          </h2>
          <div className="sh-cols">
            <div>
              <h3>A scheduled network call</h3>
              <p>
                Asentum Cron calls your contract on the interval you set. There is no process of yours to keep
                alive, nothing to restart, and no operator standing between your rule and the market.
              </p>
            </div>
            <div>
              <h3>Source you can read</h3>
              <p>
                Every template is deployed from the source this app ships. Its contract hash is checked against
                the chain before it is listed, so the bot that runs is the bot you inspected.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Mechanism ---------- */}
      <section className="sh-sec sh-mech">
        <div className="wrap">
          <span className="sh-kicker">The mechanism</span>
          <div className="sh-mech-head">
            <h2 className="sh-h2">
              One rule,
              <br />
              executed by the network.
            </h2>
            <div className="sh-mech-note">
              <p>
                On each run the contract reads the pool itself, decides with the rule you wrote, and settles in
                the same transaction. If the condition fails, nothing moves and the schedule waits for the next
                tick.
              </p>
              <Link className="sh-link" to="/how">
                How Strata works <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
          <div className="sh-map-wrap">
            <MechanismMap />
          </div>
          <ol className="sh-steps">
            <li>
              <span>01</span>
              <strong>Protocol cron</strong>
              <small>Calls your contract on the interval you set.</small>
            </li>
            <li>
              <span>02</span>
              <strong>Strategy contract</strong>
              <small>Reads the pool with the rule you wrote.</small>
            </li>
            <li>
              <span>03</span>
              <strong>Auras TWAP</strong>
              <small>The price comes from the pool, never a keeper.</small>
            </li>
            <li>
              <span>04</span>
              <strong>ASE settlement</strong>
              <small>The swap lands in your wallet in the same call.</small>
            </li>
          </ol>
        </div>
      </section>

      {/* ---------- Doors ---------- */}
      <section className="sh-sec sh-doors">
        <div className="wrap">
          <span className="sh-kicker">Three doors</span>
          <h2 className="sh-h2">Start where you are.</h2>
          <div className="sh-door-list">
            {DOORS.map((door, index) => (
              <Link key={door.to} to={door.to} className="sh-door">
                <span className="sh-door-body">
                  <span className="sh-door-num mono">0{index + 1}</span>
                  <strong>{door.title}</strong>
                  <small>{door.text}</small>
                </span>
                <span className="sh-door-go">
                  {door.action} <span aria-hidden="true">↗</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Live ---------- */}
      <section className="sh-sec sh-live-sec">
        <div className="wrap">
          <div className="sh-live-head">
            <span className="sh-kicker">Live on testnet</span>
            <span className={indexOffline && !snapshot?.stale ? 'sh-index is-off' : 'sh-index'}>{indexNote}</span>
          </div>
          <div className="sh-stats">
            <Stat label="Finalized block" value={block} note="Latest height" />
            <Stat label="Spot pools" value={poolCount > 0 ? fmtNum(poolCount) : '—'} note="Auras + AseDex" />
            <Stat
              label="Verified bots"
              value={stats ? fmtNum(stats.verifiedStrategies) : '—'}
              note="Source checked on-chain"
            />
            <Stat
              label="Active schedules"
              value={stats ? fmtNum(active) : '—'}
              note="Funded cron jobs"
            />
          </div>
          <Link className="sh-link sh-live-link" to="/activity">
            Every confirmed execution <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      {/* ---------- Close ---------- */}
      <section className="sh-sec sh-close">
        <div className="wrap">
          <h2 className="sh-h2 sh-close-title">
            You keep
            <br />
            the keys.
          </h2>
          <p className="sh-lede sh-close-lede">
            Strata never holds your funds. Spot bots run inside isolated contracts you own; perp bots talk
            straight to the AsePad vault. Stop, withdraw or inspect any of it whenever you want.
          </p>
          <div className="sh-actions">
            <Link className="sh-btn is-solid" to="/deploy">
              Create a bot <span aria-hidden="true">→</span>
            </Link>
            <Link className="sh-btn is-line" to="/strategies">
              Browse strategy templates
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

export default Home;

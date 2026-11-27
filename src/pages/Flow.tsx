import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsentum, useWallet } from '@asentum/connect';
import { useAsync } from '../lib/hooks';
import { CHAIN_ID, NETWORK } from '../lib/network';
import { loadPools, type LivePool } from '../lib/registry';
import { explorerTxUrl, toHexAddress } from '../lib/rpc';
import { fetchUserTokenHoldings, type UserTokenHolding } from '../lib/userStrategies';
import { fmtNum, formatUnits, parseUnits, shortHash } from '../lib/format';
import { ASE_TOKEN, swapTokens, type SwapToken } from '../lib/swap';
import { executeRoute, findRoute, routeLabel, type RouteQuote } from '../lib/router';
import {
  addLiquidity,
  amountsForNative,
  estimateShares,
  loadAurasLiquidityPool,
  readLpShares,
  type AurasLiquidityPool,
} from '../lib/liquidity';
import { TokenMark } from '../components/TokenMark';
import { InfoTip } from '../components/InfoTip';

/**
 * Flow — one guided path from a swap to a working pool position.
 *
 * Every step is a normal wallet transaction against the live Auras AMM. They
 * are deliberately not presented as one atomic bundle: Asentum has no PTB-style
 * multi-call, so the page keeps the order, the guards and the honest state of
 * each step instead of pretending they either all land or none do.
 */

const SLIPPAGE_BPS = 100;

type Preset = 'swap-lp' | 'lp-bot';

function balanceOf(holdings: UserTokenHolding[], token: SwapToken | null): bigint {
  if (!token) return 0n;
  if (token.isNative) {
    const native = holdings.find((item) => item.isNative);
    return native ? BigInt(native.balanceRaw) : 0n;
  }
  const match = holdings.find((item) => item.token.toLowerCase() === token.address.toLowerCase());
  return match ? BigInt(match.balanceRaw) : 0n;
}

function poolLabel(pool: LivePool): string {
  return `${pool.symbol} · pool #${pool.id}`;
}

export function Flow() {
  const wallet = useWallet();
  const client = useAsentum();
  const pools = useAsync(() => loadPools(), 60_000);

  const [preset, setPreset] = useState<Preset>('swap-lp');
  const [poolKey, setPoolKey] = useState('');
  const [swapEnabled, setSwapEnabled] = useState(true);
  const [swapAmount, setSwapAmount] = useState('');
  const [swapRoute, setSwapRoute] = useState<RouteQuote | null>(null);
  const [swapQuoting, setSwapQuoting] = useState(false);
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapStage, setSwapStage] = useState('');
  const [swapHash, setSwapHash] = useState('');
  const [swapError, setSwapError] = useState('');
  const [swapMessage, setSwapMessage] = useState('');
  const [receivedToken, setReceivedToken] = useState<bigint | null>(null);
  const [lpAmount, setLpAmount] = useState('');
  const [lpBusy, setLpBusy] = useState(false);
  const [lpStage, setLpStage] = useState('');
  const [lpHash, setLpHash] = useState('');
  const [lpError, setLpError] = useState('');
  const [lpMessage, setLpMessage] = useState('');
  const [mintedShares, setMintedShares] = useState<bigint | null>(null);
  const [holdings, setHoldings] = useState<UserTokenHolding[]>([]);
  const quoteRequest = useRef(0);

  // Only Auras pools are offered: addLiquidity below is the Auras AMM surface,
  // and AseDex has its own exchange contract.
  const aurasPools = useMemo(
    () => (pools.data ?? []).filter((pool) => {
      try {
        return BigInt(pool.reserveNative || '0') > 0n && BigInt(pool.reserveToken || '0') > 0n;
      } catch {
        return false;
      }
    }),
    [pools.data],
  );

  const universe = useMemo(() => swapTokens(aurasPools, []), [aurasPools]);

  const selectedPool = useMemo(
    () => aurasPools.find((pool) => `${pool.id}:${pool.token}` === poolKey) ?? null,
    [aurasPools, poolKey],
  );

  const token = useMemo(() => {
    if (!selectedPool) return null;
    return universe.tokens.find(
      (item) => item.poolId === selectedPool.id && item.address.toLowerCase() === selectedPool.token.toLowerCase(),
    ) ?? null;
  }, [selectedPool, universe.tokens]);

  const liquidity = useAsync<AurasLiquidityPool | null>(
    async () => {
      if (!selectedPool || !token) return null;
      return loadAurasLiquidityPool(selectedPool.id, selectedPool.symbol, token.decimals);
    },
    30_000,
    Boolean(selectedPool && token),
    `${poolKey}`,
  );

  const lpPosition = useAsync<bigint | null>(
    async () => {
      if (!liquidity.data || !wallet.address) return null;
      return readLpShares(liquidity.data.poolId, toHexAddress(wallet.address), liquidity.data.amm);
    },
    15_000,
    Boolean(liquidity.data && wallet.address),
    `${liquidity.data?.poolId ?? ''}|${wallet.address ?? ''}`,
  );

  useEffect(() => {
    if (!wallet.connected || !wallet.address) {
      setHoldings([]);
      return;
    }
    let active = true;
    fetchUserTokenHoldings(wallet.address, aurasPools, wallet.ase1Address)
      .then((items) => { if (active) setHoldings(items); })
      .catch(() => { /* balances keep their last known value */ });
    return () => { active = false; };
  }, [wallet.connected, wallet.address, wallet.ase1Address, aurasPools]);

  const refreshBalances = () => {
    if (!wallet.address) return;
    fetchUserTokenHoldings(wallet.address, aurasPools, wallet.ase1Address)
      .then(setHoldings)
      .catch(() => { /* next poll picks it up */ });
  };

  const swapAmountIn = useMemo(() => {
    try {
      return parseUnits(swapAmount || '0', ASE_TOKEN.decimals);
    } catch {
      return 0n;
    }
  }, [swapAmount]);

  useEffect(() => {
    const request = ++quoteRequest.current;
    if (!token || swapAmountIn <= 0n) {
      setSwapRoute(null);
      setSwapQuoting(false);
      return;
    }
    setSwapQuoting(true);
    const timer = window.setTimeout(() => {
      findRoute(ASE_TOKEN, token, swapAmountIn, { tokens: universe.tokens, slippageBps: SLIPPAGE_BPS })
        .then((next) => {
          if (quoteRequest.current !== request) return;
          setSwapRoute(next);
          setSwapError('');
        })
        .catch((err: unknown) => {
          if (quoteRequest.current !== request) return;
          setSwapRoute(null);
          setSwapError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (quoteRequest.current === request) setSwapQuoting(false);
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [token, swapAmountIn, universe.tokens]);

  const nativeBalance = balanceOf(holdings, ASE_TOKEN);
  const tokenBalance = balanceOf(holdings, token);
  const swapInsufficient = swapAmountIn > 0n && swapAmountIn > nativeBalance;

  const lpNativeWei = useMemo(() => {
    try {
      return parseUnits(lpAmount || '0', ASE_TOKEN.decimals);
    } catch {
      return 0n;
    }
  }, [lpAmount]);

  const lpAmounts = useMemo(
    () => (liquidity.data && lpNativeWei > 0n ? amountsForNative(liquidity.data, lpNativeWei) : null),
    [liquidity.data, lpNativeWei],
  );

  const lpShares = useMemo(
    () => (liquidity.data && lpAmounts ? estimateShares(liquidity.data, lpAmounts) : 0n),
    [liquidity.data, lpAmounts],
  );

  const lpNeedsMoreAse = Boolean(lpAmounts && lpAmounts.nativeWei > nativeBalance);
  const lpNeedsMoreToken = Boolean(lpAmounts && lpAmounts.tokenWei > tokenBalance);
  const lpBlocked = !liquidity.data || !lpAmounts || lpAmounts.tokenWei <= 0n;

  const switchPreset = (next: Preset) => {
    setPreset(next);
    setSwapEnabled(next === 'swap-lp');
  };

  const pickPool = (key: string) => {
    setPoolKey(key);
    setSwapAmount('');
    setSwapRoute(null);
    setSwapHash('');
    setSwapError('');
    setSwapMessage('');
    setReceivedToken(null);
    setLpAmount('');
    setLpHash('');
    setLpError('');
    setLpMessage('');
    setMintedShares(null);
  };

  const runSwap = async () => {
    if (!wallet.connected || !wallet.address || !token) return;
    setSwapBusy(true);
    setSwapError('');
    setSwapMessage('');
    setSwapHash('');
    try {
      const ownerHex = toHexAddress(wallet.address);
      setSwapStage('Refreshing the quote before you sign…');
      const fresh = await findRoute(ASE_TOKEN, token, swapAmountIn, {
        tokens: universe.tokens,
        slippageBps: SLIPPAGE_BPS,
      });
      if (fresh.minOut <= 0n) throw new Error('The fresh quote returned a zero minimum. Lower the amount and retry.');

      const result = await executeRoute({
        client,
        ownerHex,
        route: fresh,
        tokens: universe.tokens,
        slippageBps: SLIPPAGE_BPS,
        onStage: setSwapStage,
      });
      const received = result.received ?? fresh.amountOut;
      setReceivedToken(received);
      setSwapHash(result.hashes[result.hashes.length - 1] ?? '');
      setSwapMessage(
        `${formatUnits(received, token.decimals, 6)} ${token.symbol} received via ${routeLabel(fresh)}`,
      );
      setSwapStage('');
      setSwapAmount('');
      setSwapRoute(null);
      pools.refresh();
      refreshBalances();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setSwapError(/reject|denied|cancel|declin/i.test(raw)
        ? 'The wallet rejected the swap. Nothing was sent.'
        : /insufficient|balance/i.test(raw)
          ? 'Not enough ASE for this swap.'
          : raw);
    } finally {
      setSwapBusy(false);
      setSwapStage('');
    }
  };

  const runAddLiquidity = async () => {
    if (!wallet.connected || !wallet.address || !liquidity.data) return;
    setLpBusy(true);
    setLpError('');
    setLpMessage('');
    setLpHash('');
    setMintedShares(null);
    try {
      const pool = liquidity.data;
      const result = await addLiquidity({
        client,
        ownerHex: toHexAddress(wallet.address),
        pool,
        nativeWei: lpNativeWei,
        onStage: setLpStage,
      });
      setLpHash(result.hash);
      setMintedShares(result.shares);
      setLpMessage(
        result.shares !== null
          ? `Added ${formatUnits(result.shares, 18, 6)} LP shares to ${pool.tokenSymbol}/ASE.`
          : 'Liquidity added and confirmed on chain.',
      );
      setLpStage('');
      setLpAmount('');
      pools.refresh();
      liquidity.refresh();
      lpPosition.refresh();
      refreshBalances();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setLpError(/reject|denied|cancel|declin/i.test(raw)
        ? 'The wallet rejected the deposit. Nothing was sent.'
        : /insufficient|balance/i.test(raw)
          ? 'Not enough balance for this deposit. Check both ASE and the token side.'
          : raw);
    } finally {
      setLpBusy(false);
      setLpStage('');
    }
  };

  const swapActionLabel = (() => {
    if (!wallet.connected) return 'Connect wallet';
    if (!token) return 'Choose a pool first';
    if (swapAmountIn <= 0n) return 'Enter an ASE amount';
    if (swapQuoting) return 'Quoting…';
    if (swapInsufficient) return 'Not enough ASE';
    if (swapBusy) return swapStage || 'Swapping…';
    if (!swapRoute) return 'No route for this pool';
    return `Swap ASE for ${token.symbol}`;
  })();

  const lpActionLabel = (() => {
    if (!wallet.connected) return 'Connect wallet';
    if (!liquidity.data) return 'Reading the pool…';
    if (lpNativeWei <= 0n) return 'Enter the ASE side';
    if (lpBlocked) return 'Amount too small to pair';
    if (lpNeedsMoreAse) return 'Not enough ASE';
    if (lpNeedsMoreToken) return `Not enough ${liquidity.data.tokenSymbol}`;
    if (lpBusy) return lpStage || 'Adding liquidity…';
    return liquidity.data.tokenSymbol === token?.symbol
      ? `Approve ${liquidity.data.tokenSymbol} and add liquidity`
      : 'Add liquidity';
  })();

  const botHref = selectedPool && token
    ? `/deploy?pool=${encodeURIComponent(selectedPool.id)}&token=${encodeURIComponent(token.address)}&template=grid`
    : '/deploy';

  const stepState = (done: boolean, active: boolean) => {
    if (done) return <span className="status-badge live">Done</span>;
    if (active) return <span className="status-badge pending">Ready</span>;
    return <span className="status-badge off">Waiting</span>;
  };

  return (
    <>
      <section className="wrap detail-head swap-head">
        <div className="advanced-head">
          <div>
            <span className="label">Flow · {NETWORK.shortLabel}</span>
            <h1 className="detail-title">From a swap to a working pool position.</h1>
            <p className="section-note" style={{ marginTop: 8 }}>
              Choose a pool, swap what you need, add liquidity, then hand the pool to a bot.
              <InfoTip
                label="How this differs from a flash loan"
                text="Each step is a normal transaction signed in your wallet: swap, approve, deposit. Asentum has no atomic multi-call, so a later step can be retried without affecting the earlier ones."
              />
            </p>
            <div className="meta-strip">
              <span className="meta-strip-item">Network <strong>Asentum · {CHAIN_ID}</strong></span>
              <span className="meta-strip-item">Live Auras pools <strong className="mono">{fmtNum(aurasPools.length)}</strong></span>
              <span className="meta-strip-item">Slippage guard <strong className="mono">{(SLIPPAGE_BPS / 100).toFixed(1)}%</strong></span>
            </div>
          </div>
          <div className="advanced-head-actions">
            <div className="seg-tabs" style={{ marginTop: 0 }} role="tablist" aria-label="Flow preset">
              <button
                type="button"
                role="tab"
                aria-selected={preset === 'swap-lp'}
                className={preset === 'swap-lp' ? 'seg-tab active' : 'seg-tab'}
                onClick={() => switchPreset('swap-lp')}
              >
                Swap → Pool
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={preset === 'lp-bot'}
                className={preset === 'lp-bot' ? 'seg-tab active' : 'seg-tab'}
                onClick={() => switchPreset('lp-bot')}
              >
                Pool → Bot
              </button>
            </div>
            <Link className="btn btn-ghost btn-sm" to="/swap">
              Simple swap
            </Link>
          </div>
        </div>
      </section>

      <section className="wrap swap-page">
        <div className="swap-layout">
          <div className="swap-column">
            <div className="pipeline-steps">
              <article className="pipeline-step">
                <div className="pipeline-step-head">
                  <span className="pipeline-step-index mono">01</span>
                  <div>
                    <h2>Pick the pool</h2>
                    <p className="muted">Only Auras pools paired directly with ASE can take liquidity here.</p>
                  </div>
                  {stepState(Boolean(selectedPool), !selectedPool)}
                </div>
                <div className="pipeline-step-body">
                  <label className="label" htmlFor="flow-pool">Auras pool</label>
                  <select
                    id="flow-pool"
                    className="input"
                    value={poolKey}
                    onChange={(event) => pickPool(event.target.value)}
                  >
                    <option value="">Choose a pool</option>
                    {aurasPools.map((pool) => (
                      <option key={`${pool.id}:${pool.token}`} value={`${pool.id}:${pool.token}`}>
                        {poolLabel(pool)}
                      </option>
                    ))}
                  </select>

                  {selectedPool && (
                    <dl className="flow-stats">
                      <div>
                        <dt>Pool reserves</dt>
                        <dd className="mono">
                          {fmtNum(Number(formatUnits(selectedPool.reserveNative, 18, 2).replace(/,/g, '')))} ASE
                          {' · '}
                          {formatUnits(selectedPool.reserveToken, token?.decimals ?? 18, 2)} {selectedPool.symbol}
                        </dd>
                      </div>
                      <div>
                        <dt>Fee</dt>
                        <dd className="mono">{((Number(selectedPool.feeBps) || 30) / 100).toFixed(2)}%</dd>
                      </div>
                      <div>
                        <dt>Your LP shares</dt>
                        <dd className="mono">
                          {!wallet.connected
                            ? 'Connect to read'
                            : lpPosition.data === null
                              ? '—'
                              : formatUnits(lpPosition.data, 18, 6)}
                        </dd>
                      </div>
                    </dl>
                  )}

                  {liquidity.error && <p className="swap-note down">{liquidity.error}</p>}
                </div>
              </article>

              <article className="pipeline-step">
                <div className="pipeline-step-head">
                  <span className="pipeline-step-index mono">02</span>
                  <div>
                    <h2>Swap ASE for {token?.symbol ?? 'the token'}</h2>
                    <p className="muted">Optional. Skip it if you already hold the token you want to pair.</p>
                  </div>
                  {stepState(Boolean(receivedToken), swapEnabled && Boolean(selectedPool))}
                </div>
                <div className="pipeline-step-body">
                  <label className="flow-toggle">
                    <input
                      type="checkbox"
                      checked={swapEnabled}
                      onChange={(event) => setSwapEnabled(event.target.checked)}
                    />
                    Include a swap before the deposit
                  </label>

                  {swapEnabled && (
                    <>
                      <div className="flow-input-row">
                        <input
                          className="input"
                          value={swapAmount}
                          onChange={(event) => setSwapAmount(event.target.value.replace(/[^\d.]/g, ''))}
                          inputMode="decimal"
                          placeholder="0.0"
                          aria-label="ASE amount to swap"
                          disabled={!selectedPool}
                        />
                        <span className="flow-input-suffix">
                          <TokenMark symbol="ASE" isNative />
                          ASE
                        </span>
                      </div>
                      <p className="flow-hint">
                        Balance {formatUnits(nativeBalance, 18, 4)} ASE
                        {swapRoute && token && (
                          <> · receive at least <strong>{formatUnits(swapRoute.minOut, token.decimals, 6)} {token.symbol}</strong> via {routeLabel(swapRoute)}</>
                        )}
                      </p>

                      <button
                        type="button"
                        className={wallet.connected && swapRoute && !swapInsufficient && !swapBusy ? 'btn btn-primary flow-action' : 'btn btn-ghost flow-action'}
                        disabled={swapBusy || (wallet.connected && (!selectedPool || !swapRoute || swapInsufficient))}
                        onClick={() => {
                          if (!wallet.connected) wallet.openConnect();
                          else void runSwap();
                        }}
                      >
                        {swapActionLabel}
                      </button>

                      {swapError && <p className="swap-note down">{swapError}</p>}
                      {swapMessage && <p className="swap-note up">{swapMessage}</p>}
                      {swapHash && (
                        <p className="swap-note mono">
                          Transaction{' '}
                          <a className="link-arrow" href={explorerTxUrl(swapHash)} target="_blank" rel="noreferrer">
                            {shortHash(swapHash)} ↗
                          </a>
                        </p>
                      )}
                    </>
                  )}
                </div>
              </article>

              <article className="pipeline-step">
                <div className="pipeline-step-head">
                  <span className="pipeline-step-index mono">03</span>
                  <div>
                    <h2>Add liquidity</h2>
                    <p className="muted">
                      Enter the ASE side. The token side follows the pool ratio, and the AMM mints shares for both.
                    </p>
                  </div>
                  {stepState(Boolean(mintedShares || (lpPosition.data && lpPosition.data > 0n)), Boolean(liquidity.data))}
                </div>
                <div className="pipeline-step-body">
                  <div className="flow-input-row">
                    <input
                      className="input"
                      value={lpAmount}
                      onChange={(event) => setLpAmount(event.target.value.replace(/[^\d.]/g, ''))}
                      inputMode="decimal"
                      placeholder="0.0"
                      aria-label="ASE amount to deposit"
                      disabled={!liquidity.data}
                    />
                    <span className="flow-input-suffix">
                      <TokenMark symbol="ASE" isNative />
                      ASE
                    </span>
                  </div>

                  {liquidity.data && lpAmounts && lpAmounts.tokenWei > 0n && (
                    <dl className="flow-stats">
                      <div>
                        <dt>Pairs with</dt>
                        <dd className="mono">
                          {formatUnits(lpAmounts.tokenWei, liquidity.data.tokenDecimals, 6)} {liquidity.data.tokenSymbol}
                        </dd>
                      </div>
                      <div>
                        <dt>Estimated LP shares</dt>
                        <dd className="mono">{formatUnits(lpShares, 18, 6)}</dd>
                      </div>
                      <div>
                        <dt>Your balance</dt>
                        <dd className="mono">
                          {formatUnits(nativeBalance, 18, 4)} ASE · {formatUnits(tokenBalance, liquidity.data.tokenDecimals, 4)} {liquidity.data.tokenSymbol}
                        </dd>
                      </div>
                    </dl>
                  )}

                  <button
                    type="button"
                    className={wallet.connected && !lpBlocked && !lpNeedsMoreAse && !lpNeedsMoreToken && !lpBusy ? 'btn btn-primary flow-action' : 'btn btn-ghost flow-action'}
                    disabled={lpBusy || (wallet.connected && (lpBlocked || lpNeedsMoreAse || lpNeedsMoreToken))}
                    onClick={() => {
                      if (!wallet.connected) wallet.openConnect();
                      else void runAddLiquidity();
                    }}
                  >
                    {lpActionLabel}
                  </button>

                  <p className="flow-hint">
                    Shares are minted at the ratio the pool holds when the transaction lands. If the price moves
                    between this quote and confirmation, you receive fewer shares for the same deposit.
                  </p>

                  {lpError && <p className="swap-note down">{lpError}</p>}
                  {lpMessage && <p className="swap-note up">{lpMessage}</p>}
                  {lpHash && (
                    <p className="swap-note mono">
                      Transaction{' '}
                      <a className="link-arrow" href={explorerTxUrl(lpHash)} target="_blank" rel="noreferrer">
                        {shortHash(lpHash)} ↗
                      </a>
                    </p>
                  )}
                </div>
              </article>

              <article className="pipeline-step">
                <div className="pipeline-step-head">
                  <span className="pipeline-step-index mono">04</span>
                  <div>
                    <h2>Put a bot on this pool</h2>
                    <p className="muted">Open the bot builder with this pool, token and a grid template already selected.</p>
                  </div>
                  <span className="status-badge off">Optional</span>
                </div>
                <div className="pipeline-step-body">
                  <div className="flow-actions">
                    {selectedPool ? (
                      <Link className="btn btn-primary" to={botHref}>
                        Create a bot for this pool
                      </Link>
                    ) : (
                      <button type="button" className="btn btn-ghost" disabled>
                        Choose a pool first
                      </button>
                    )}
                    <Link className="btn btn-ghost" to="/strategies">
                      See running bots
                    </Link>
                  </div>
                  <p className="flow-hint">
                    The bot trades in the same pool you just funded, so its fills and your LP position share one
                    liquidity source.
                  </p>
                </div>
              </article>
            </div>
          </div>

          <aside className="swap-aside">
            <div className="swap-aside-block">
              <span className="label">Your path</span>
              <ol className="flow-summary">
                <li>
                  <span className="flow-summary-dot" data-state={selectedPool ? 'done' : 'idle'} />
                  <div>
                    <strong>{selectedPool ? `${selectedPool.symbol}/ASE pool #${selectedPool.id}` : 'No pool chosen'}</strong>
                    <span className="muted">Route and liquidity are read from chain.</span>
                  </div>
                </li>
                <li>
                  <span className="flow-summary-dot" data-state={receivedToken ? 'done' : swapEnabled && selectedPool ? 'next' : 'idle'} />
                  <div>
                    <strong>{receivedToken && token ? `${formatUnits(receivedToken, token.decimals, 4)} ${token.symbol} swapped` : 'Swap (optional)'}</strong>
                    <span className="muted">Adds the token side you deposit next.</span>
                  </div>
                </li>
                <li>
                  <span className="flow-summary-dot" data-state={mintedShares || (lpPosition.data && lpPosition.data > 0n) ? 'done' : receivedToken || !swapEnabled ? 'next' : 'idle'} />
                  <div>
                    <strong>{liquidity.data ? `${liquidity.data.tokenSymbol}/ASE deposit` : 'Liquidity deposit'}</strong>
                    <span className="muted">Approve once, then add both sides.</span>
                  </div>
                </li>
                <li>
                  <span className="flow-summary-dot" data-state={mintedShares || (lpPosition.data && lpPosition.data > 0n) ? 'next' : 'idle'} />
                  <div>
                    <strong>Bot on the pool</strong>
                    <span className="muted">Grid, DCA, TWAP or a signal strategy.</span>
                  </div>
                </li>
              </ol>
            </div>

            <div className="swap-aside-block">
              <span className="label">What this page never claims</span>
              <ul className="swap-checklist">
                <li>It is not one atomic transaction: swap, approval and deposit are separate signatures.</li>
                <li>It does not borrow: there is no lender on Asentum to flash-borrow ASE from.</li>
                <li>It never signs anything silently — every step waits for your wallet.</li>
              </ul>
            </div>

            <details className="soft-details">
              <summary>How the deposit is priced</summary>
              <div className="soft-details-body">
                <ul className="swap-checklist" style={{ marginBottom: 10 }}>
                  <li>The token side is the current reserve ratio of the pool, floored to the token decimals.</li>
                  <li>Shares are estimated from both sides and the pool&apos;s total shares.</li>
                  <li>The AMM mints the smaller proportional side, so a moved price means fewer shares.</li>
                  <li>LP shares stay in your wallet and are readable through the Auras contract.</li>
                </ul>
                <Link className="link-arrow" to="/how">Read the execution guide →</Link>
              </div>
            </details>
          </aside>
        </div>
      </section>
    </>
  );
}

export default Flow;

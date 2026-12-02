/**
 * Self-check for the routing engine. Pure quotes, no wallet and no network:
 * every pool is a fixture and every quote is the constant-product formula the
 * AMMs implement, so the assertions pin the routing behaviour itself.
 *
 * Run with: npm run test:routing
 */
import {
  findBestRoute,
  findSplitPlan,
  hopPriceImpactPct,
  listRouteAssets,
  NATIVE_ASSET,
  RouteAsset,
  SPLIT_MIN_GAIN_BPS,
  Sweep,
} from '../src/lib/routing';
import { MarketPool } from '../src/lib/venues';
import { NATIVE_TOKEN } from '../src/lib/asentum';

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const TOKEN_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const TOKEN_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function pool(over: Partial<MarketPool>): MarketPool {
  return {
    id: '1',
    venue: 'auras',
    ammAddress: '0x1111111111111111111111111111111111111111',
    tokenAddress: TOKEN_A,
    symbol: 'AAA',
    name: 'Token A',
    decimals: 18,
    reserveTokenWei: (1000n * 10n ** 18n).toString(),
    reserveNativeWei: (1000n * 10n ** 18n).toString(),
    feeBps: '30',
    priceAsePerToken: 1,
    price0Cumulative: '0',
    price1Cumulative: '0',
    lastTs: '0',
    ...over,
  } satisfies MarketPool;
}

/** Constant-product quote in wei, the way a CPMM without fees prices a swap. */
function cpmm(pool: MarketPool, tokenIn: string, amountInWei: bigint): bigint {
  const nativeIn = tokenIn.toLowerCase() === NATIVE_TOKEN.toLowerCase();
  const [reserveIn, reserveOut] = nativeIn
    ? [BigInt(pool.reserveNativeWei), BigInt(pool.reserveTokenWei)]
    : [BigInt(pool.reserveTokenWei), BigInt(pool.reserveNativeWei)];
  if (reserveIn <= 0n || reserveOut <= 0n) return 0n;
  return (amountInWei * reserveOut) / (reserveIn + amountInWei);
}

const sweep: Sweep = async (p, tokenIn, amountIn) => cpmm(p, tokenIn, amountIn);

const auras = pool({ id: '1', venue: 'auras', symbol: 'AAA' });
const asedex = pool({
  id: '7',
  venue: 'asedex',
  ammAddress: '0x2222222222222222222222222222222222222222',
  symbol: 'AAA',
  reserveNativeWei: (2000n * 10n ** 18n).toString(),
  reserveTokenWei: (1000n * 10n ** 18n).toString(),
});
const poolB = pool({
  id: '9',
  venue: 'asedex',
  tokenAddress: TOKEN_B,
  symbol: 'BBB',
  reserveNativeWei: (500n * 10n ** 18n).toString(),
  reserveTokenWei: (1000n * 10n ** 18n).toString(),
});

const assetA: RouteAsset = { address: TOKEN_A, symbol: 'AAA', decimals: 18, isNative: false };
const assetB: RouteAsset = { address: TOKEN_B, symbol: 'BBB', decimals: 18, isNative: false };

async function main() {
  console.log('listRouteAssets');
  const assets = listRouteAssets([auras, asedex, poolB]);
  check('ASE first', assets[0].address === NATIVE_ASSET.address);
  check('duplicate token collapsed', assets.filter((a) => a.address === TOKEN_A).length === 1);
  check('all assets listed', assets.length === 3, `got ${assets.length}`);

  console.log('findBestRoute (direct)');
  const direct = await findBestRoute(NATIVE_ASSET, assetA, 10n * 10n ** 18n, {
    pools: [auras, asedex],
    slippageBps: 100,
    sweep,
  });
  check('picked the deeper venue', direct.venues[0] === 'asedex', direct.venues.join(','));
  check('compared both pools', direct.compared === 2, String(direct.compared));
  check(
    'runner-up recorded',
    direct.runnerUp !== null && direct.runnerUp.amountOut < direct.amountOut,
  );
  check('minOut honours slippage', direct.minOut < direct.amountOut);
  check('impact is positive', direct.priceImpactPct > 0, String(direct.priceImpactPct));

  console.log('findBestRoute (token -> token)');
  const twoHop = await findBestRoute(assetA, assetB, 10n * 10n ** 18n, {
    pools: [auras, asedex, poolB],
    slippageBps: 100,
    sweep,
  });
  check('two hops', twoHop.hops.length === 2);
  check('first hop sells token A for ASE', twoHop.hops[0].tokenOut === NATIVE_TOKEN);
  check('second hop spends ASE for token B', twoHop.hops[1].tokenIn === NATIVE_TOKEN);
  check('final output is token B', twoHop.amountOut > 0n);
  check('venues recorded per hop', twoHop.venues.length === 2);

  console.log('failure handling');
  const flaky: Sweep = async (p, tokenIn, amountIn) => {
    if (p.venue === 'asedex') throw new Error('rpc down');
    return cpmm(p, tokenIn, amountIn);
  };
  const survive = await findBestRoute(NATIVE_ASSET, assetA, 10n * 10n ** 18n, {
    pools: [auras, asedex],
    slippageBps: 100,
    sweep: flaky,
  });
  check('a dead venue does not block the trade', survive.venues[0] === 'auras');

  let threw = false;
  try {
    await findBestRoute(NATIVE_ASSET, assetA, 10n ** 18n, {
      pools: [auras, asedex],
      slippageBps: 100,
      sweep: async () => {
        throw new Error('rpc down');
      },
    });
  } catch {
    threw = true;
  }
  check('all venues dead surfaces the RPC error', threw);

  console.log('findSplitPlan');
  const split = await findSplitPlan(NATIVE_ASSET, assetA, 100n * 10n ** 18n, {
    pools: [auras, asedex],
    slippageBps: 100,
    sweep,
  });
  check('split found for a fat order', split !== null);
  if (split) {
    check('split beats the single best pool', split.amountOut > split.singleBestOut);
    check(
      `gain above ${SPLIT_MIN_GAIN_BPS} bps`,
      split.gainBps >= SPLIT_MIN_GAIN_BPS,
      `${split.gainBps} bps`,
    );
    check('both venues used', new Set(split.legs.map((l) => l.pool.venue)).size === 2);
    check(
      'legs sum to the order',
      split.legs.reduce((s, l) => s + l.amountIn, 0n) === split.amountIn,
    );
  }

  const tiny = await findSplitPlan(NATIVE_ASSET, assetA, 10n ** 15n, {
    pools: [auras, asedex],
    slippageBps: 100,
    sweep,
  });
  check('no split when the gain is not worth a second signature', tiny === null);

  console.log('impact');
  const impact = hopPriceImpactPct(
    auras,
    NATIVE_TOKEN,
    100n * 10n ** 18n,
    cpmm(auras, NATIVE_TOKEN, 100n * 10n ** 18n),
  );
  check('impact matches the reserve ratio', Math.abs(impact - 9.09) < 0.5, `${impact.toFixed(2)}%`);

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall routing checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

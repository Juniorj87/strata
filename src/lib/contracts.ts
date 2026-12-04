import { ASEDEX_AMM, AURAS_AMM, CRON_REGISTRY, FEE_COLLECTOR_HEX, NATIVE_TOKEN } from './asentum';

export const SPOT_CONTRACT_SOURCES: Record<string, string> = {
  dca: `// Strata template: dca - recurring buy DCA for Auras AMM and AseDex.
// init(poolId, token, buySizeAseWei, totalBudgetAseWei, intervalSec, ammAddress)
// msg.value must include totalBudgetAseWei + cron escrow.
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const FEE_WALLET = '${FEE_COLLECTOR_HEX}';
const FEE_BPS = 25n; // 0.25%
const CRON_ESCROW = 700000n;
const SLIPPAGE_BPS = 200n;

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function assertAsePool(poolId, token, ammAddress) {
  const amm = ammAddress || (typeof storage !== 'undefined' && storage.get('ammAddress')) || AURAS_AMM;
  const p = asObject(E(amm).getPool(String(poolId)));
  assert(p && typeof p === 'object', 'AMM pool not found');
  const t = String(token).toLowerCase();
  const t0 = String(p.token0 || '').toLowerCase();
  const t1 = String(p.token1 || '').toLowerCase();
  assert((t0 === t && t1 === NATIVE) || (t1 === t && t0 === NATIVE), 'selected pool must pair this token directly with native ASE');
  const r0 = BigInt(p.reserve0 || '0');
  const r1 = BigInt(p.reserve1 || '0');
  assert(r0 > 0n && r1 > 0n, 'pool has no liquidity');
}

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

({
  init(poolId, token, buySizeAseWei, totalBudgetAseWei, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const size = BigInt(buySizeAseWei);
    const budget = BigInt(totalBudgetAseWei);
    const interval = BigInt(intervalSec);
    assert(size > 0n && budget >= size, 'invalid buy size or total budget');
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(msg.value >= budget + CRON_ESCROW, 'init value must cover ASE DCA budget plus cron escrow');
    const cronEscrow = msg.value - budget;
    const amm = ammAddress || AURAS_AMM;
    assertAsePool(poolId, token, amm);
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('buySizeAseWei', size.toString());
    storage.set('totalBudgetAseWei', budget.toString());
    storage.set('spentAseWei', '0');
    storage.set('legs', '0');
    storage.set('intervalSec', interval.toString());
    storage.set('stopped', 'false');
    const ms = interval * 1000n;
    const id = E(CRON, { value: cronEscrow }).schedule(
      msg.contractAddress,
      'tick',
      [],
      (chain.blockTimestamp + ms).toString(),
      ms.toString(),
      '0',
      '700000'
    );
    storage.set('jobId', String(id));
    emit('StrataDeploy', { owner: msg.sender, template: 'dca', poolId: String(poolId), intervalSec: interval.toString(), timestamp: chain.blockTimestamp.toString() });
    emit('DcaConfigured', { buySizeAseWei: size.toString(), totalBudgetAseWei: budget.toString(), jobId: String(id) });
    return String(id);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const spent = BigInt(storage.get('spentAseWei'));
    const budget = BigInt(storage.get('totalBudgetAseWei'));
    const size = BigInt(storage.get('buySizeAseWei'));
    const amount = size < budget - spent ? size : budget - spent;
    if (amount <= 0n) { stopCron('dca-budget-exhausted'); return 'stopped'; }
    const pool = storage.get('poolId');
    const fee = (amount * FEE_BPS) / 10000n;
    const swapAmount = amount - fee;
    assert(swapAmount > 0n, 'swap amount after fee is zero');
    if (fee > 0n) transfer(FEE_WALLET, fee);
    const expected = BigInt(E(ammAddress).quote(pool, NATIVE, swapAmount.toString()));
    assert(expected > 0n, 'buy quote is zero');
    const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
    const out = BigInt(E(ammAddress, { value: swapAmount }).swapExactIn(pool, NATIVE, swapAmount.toString(), minOut.toString()));
    const next = BigInt(storage.get('legs')) + 1n;
    storage.set('legs', next.toString());
    storage.set('spentAseWei', (spent + amount).toString());
    emit('Fill', {
      side: 'buy',
      poolId: pool,
      tokenIn: NATIVE,
      amountIn: swapAmount.toString(),
      feeWei: fee.toString(),
      feeWallet: FEE_WALLET,
      tokenOut: storage.get('token'),
      amountOut: out.toString(),
      leg: next.toString(),
      remainingBudgetAseWei: (budget - spent - amount).toString()
    });
    if (spent + amount >= budget) stopCron('dca-budget-exhausted');
    return out.toString();
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy before withdrawing ASE');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    emit('TokensWithdrawn', { token, to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'dca',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      buySizeAseWei: storage.get('buySizeAseWei'),
      totalBudgetAseWei: storage.get('totalBudgetAseWei'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'dca'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'dca',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      legs: storage.get('legs'),
      spentAseWei: storage.get('spentAseWei'),
      totalBudgetAseWei: storage.get('totalBudgetAseWei'),
      buySizeAseWei: storage.get('buySizeAseWei'),
      intervalSec: storage.get('intervalSec'),
      remainingBudgetAseWei: (BigInt(storage.get('totalBudgetAseWei') || '0') - BigInt(storage.get('spentAseWei') || '0')).toString(),
      ammAddress: storage.get('ammAddress')
    });
  }
});`,

  grid: `// Strata template: grid - two-sided inventory grid for Auras AMM and AseDex.
// init(poolId, token, stepBps, levels, sellSizeWei, sellBudgetWei, buySizeAseWei, buyBudgetAseWei, decimals, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const FEE_WALLET = '${FEE_COLLECTOR_HEX}';
const FEE_BPS = 25n; // 0.25%
const CRON_ESCROW = 800000n;
const SLIPPAGE_BPS = 200n;

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function readAsePrice(poolId, token, decimals, ammAddress) {
  const amm = ammAddress || (typeof storage !== 'undefined' && storage.get('ammAddress')) || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const reserve0 = BigInt(pool.reserve0 || '0');
  const reserve1 = BigInt(pool.reserve1 || '0');
  let tokenReserve;
  let aseReserve;
  if (token0 === asset && token1 === NATIVE) {
    tokenReserve = reserve0;
    aseReserve = reserve1;
  } else if (token1 === asset && token0 === NATIVE) {
    tokenReserve = reserve1;
    aseReserve = reserve0;
  } else {
    assert(false, 'selected pool must pair this token directly with native ASE');
  }
  assert(tokenReserve > 0n && aseReserve > 0n, 'pool has no liquidity');
  return (aseReserve * (10n ** BigInt(decimals))) / tokenReserve;
}

({
  init(poolId, token, stepBps, levels, sellSizeWei, sellBudgetWei, buySizeAseWei, buyBudgetAseWei, decimals, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const step = BigInt(stepBps);
    const count = BigInt(levels);
    const sell = BigInt(sellSizeWei);
    const sellBudget = BigInt(sellBudgetWei);
    const buy = BigInt(buySizeAseWei);
    const budget = BigInt(buyBudgetAseWei);
    const tokenDecimals = BigInt(decimals);
    assert(step > 0n && step <= 5000n, 'step must be 1..5000 bps');
    assert(count >= 1n && count <= 20n, 'levels must be 1..20');
    assert(step * count < 10000n, 'step multiplied by levels must stay below 10000 bps');
    assert(tokenDecimals >= 0n && tokenDecimals <= 18n, 'invalid token decimals');
    assert(sell > 0n && sellBudget >= sell * count && buy > 0n && budget >= buy * count, 'each side budget must cover every configured grid level');
    assert(msg.value >= budget + CRON_ESCROW, 'init value must cover ASE buy budget plus cron escrow');
    const cronEscrow = msg.value - budget;
    const amm = ammAddress || AURAS_AMM;
    const center = readAsePrice(poolId, token, Number(tokenDecimals), amm);
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('stepBps', step.toString());
    storage.set('levels', count.toString());
    storage.set('tokenDecimals', tokenDecimals.toString());
    storage.set('sellSizeWei', sell.toString());
    storage.set('sellBudgetWei', sellBudget.toString());
    storage.set('buySizeAseWei', buy.toString());
    storage.set('buyBudgetAseWei', budget.toString());
    storage.set('buySpentAseWei', '0');
    storage.set('sellSpentWei', '0');
    storage.set('sellFunded', 'false');
    storage.set('buyLevel', '1');
    storage.set('sellLevel', '1');
    storage.set('center', center.toString());
    storage.set('ticks', '0');
    storage.set('stopped', 'false');
    const interval = 60000n;
    const firstRunMs = interval > 300000n ? interval : 300000n;
    const id = E(CRON, { value: cronEscrow }).schedule(
      msg.contractAddress,
      'tick',
      [],
      (chain.blockTimestamp + firstRunMs).toString(),
      interval.toString(),
      '0',
      '800000'
    );
    storage.set('jobId', String(id));
    emit('StrataDeploy', { owner: msg.sender, template: 'grid', poolId: String(poolId), intervalSec: '60', timestamp: chain.blockTimestamp.toString() });
    emit('GridConfigured', { center: center.toString(), stepBps: step.toString(), levels: count.toString(), buyBudgetAseWei: budget.toString(), cronEscrowWei: cronEscrow.toString() });
    return String(id);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const price = readAsePrice(storage.get('poolId'), storage.get('token'), Number(storage.get('tokenDecimals')), ammAddress);
    const center = BigInt(storage.get('center'));
    const step = BigInt(storage.get('stepBps'));
    const levels = BigInt(storage.get('levels'));
    const buyLevel = BigInt(storage.get('buyLevel'));
    const sellLevel = BigInt(storage.get('sellLevel'));
    if (storage.get('sellFunded') !== 'true') {
      const initialSellBalance = BigInt(E(storage.get('token')).balanceOf(msg.contractAddress));
      const requiredSellBalance = BigInt(storage.get('sellBudgetWei'));
      if (initialSellBalance < requiredSellBalance) { stopCron('sell-inventory-underfunded'); return 'stopped'; }
      storage.set('sellFunded', 'true');
    }
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    if (buyLevel <= levels) {
      const trigger = (center * (10000n - step * buyLevel)) / 10000n;
      if (price <= trigger) {
        const spent = BigInt(storage.get('buySpentAseWei'));
        const budget = BigInt(storage.get('buyBudgetAseWei'));
        const amount = BigInt(storage.get('buySizeAseWei')) < budget - spent ? BigInt(storage.get('buySizeAseWei')) : budget - spent;
        if (amount <= 0n) { storage.set('buyLevel', (levels + 1n).toString()); }
        else {
          const fee = (amount * FEE_BPS) / 10000n;
          const swapAmount = amount - fee;
          assert(swapAmount > 0n, 'swap amount after fee is zero');
          if (fee > 0n) transfer(FEE_WALLET, fee);
          const expected = BigInt(E(ammAddress).quote(storage.get('poolId'), NATIVE, swapAmount.toString()));
          assert(expected > 0n, 'buy quote is zero');
          const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
          const out = BigInt(E(ammAddress, { value: swapAmount }).swapExactIn(storage.get('poolId'), NATIVE, swapAmount.toString(), minOut.toString()));
          storage.set('buySpentAseWei', (spent + amount).toString());
          storage.set('buyLevel', (buyLevel + 1n).toString());
          emit('Fill', { side: 'buy', poolId: storage.get('poolId'), tokenIn: NATIVE, amountIn: swapAmount.toString(), feeWei: fee.toString(), feeWallet: FEE_WALLET, tokenOut: storage.get('token'), amountOut: out.toString(), level: buyLevel.toString() });
          return out.toString();
        }
      }
    }
    if (sellLevel <= levels) {
      const trigger = (center * (10000n + step * sellLevel)) / 10000n;
      if (price >= trigger) {
        const token = storage.get('token');
        const requested = BigInt(storage.get('sellSizeWei'));
        const balance = BigInt(E(token).balanceOf(msg.contractAddress));
        const sellSpent = BigInt(storage.get('sellSpentWei') || '0');
        const sellRemaining = BigInt(storage.get('sellBudgetWei')) - sellSpent;
        const amount = [balance, requested, sellRemaining].reduce((a, b) => (b < a ? b : a));
        if (amount <= 0n) { stopCron('sell-inventory-exhausted'); return 'stopped'; }
        E(token).approve(ammAddress, amount.toString());
        const expected = BigInt(E(ammAddress).quote(storage.get('poolId'), token, amount.toString()));
        assert(expected > 0n, 'sell quote is zero');
        const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
        const out = BigInt(E(ammAddress).swapExactIn(storage.get('poolId'), token, amount.toString(), minOut.toString()));
        const fee = (out * FEE_BPS) / 10000n;
        const netOut = out - fee;
        if (fee > 0n) transfer(FEE_WALLET, fee);
        storage.set('sellSpentWei', (sellSpent + amount).toString());
        storage.set('sellLevel', (sellLevel + 1n).toString());
        emit('Fill', { side: 'sell', poolId: storage.get('poolId'), tokenIn: token, amountIn: amount.toString(), tokenOut: NATIVE, amountOut: netOut.toString(), feeWei: fee.toString(), feeWallet: FEE_WALLET, level: sellLevel.toString() });
        return netOut.toString();
      }
    }
    if (buyLevel > levels && sellLevel > levels) stopCron('all-grid-levels-filled');
    return '0';
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    emit('TokensWithdrawn', { token, to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'grid',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stepBps: storage.get('stepBps'),
      levels: storage.get('levels'),
      sellSizeWei: storage.get('sellSizeWei'),
      sellBudgetWei: storage.get('sellBudgetWei'),
      buySizeAseWei: storage.get('buySizeAseWei'),
      buyBudgetAseWei: storage.get('buyBudgetAseWei'),
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'grid'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'grid',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      center: storage.get('center'),
      buyLevel: storage.get('buyLevel'),
      sellLevel: storage.get('sellLevel'),
      levels: storage.get('levels'),
      buySpentAseWei: storage.get('buySpentAseWei') || '0',
      sellSpentWei: storage.get('sellSpentWei') || '0',
      ammAddress: storage.get('ammAddress')
    });
  }
});`,

  twap: `// Strata template: TWAP token-to-ASE slicer for Auras AMM and AseDex.
// init(poolId, token, notionalWei, slices, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const FEE_WALLET = '${FEE_COLLECTOR_HEX}';
const FEE_BPS = 25n; // 0.25%
const SLIPPAGE_BPS = 200n;

function cronJobExists(jobId) {
  const raw = E(CRON).getJob(jobId);
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'string') return JSON.parse(raw) !== null;
  return true;
}

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function assertAsePool(poolId, token, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  assert((token0 === asset && token1 === NATIVE) || (token1 === asset && token0 === NATIVE), 'selected pool must pair this token directly with native ASE');
  assert(BigInt(pool.reserve0 || '0') > 0n && BigInt(pool.reserve1 || '0') > 0n, 'pool has no liquidity');
}

function cancelFromTick(reason) {
  const jobId = storage.get('jobId');
  if (jobId && cronJobExists(jobId)) E(CRON).cancel(jobId);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: jobId || '' });
}

({
  init(poolId, token, notionalWei, slices, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const total = BigInt(notionalWei);
    const count = BigInt(slices);
    assert(total > 0n, 'notional must be positive');
    assert(count >= 1n && count <= 100n, 'slices must be 1..100');
    assert(total / count > 0n, 'notional is too small for selected slices');
    assert(msg.value >= 700000n, 'cron escrow must cover at least one run (700000 wei)');
    const amm = ammAddress || AURAS_AMM;
    assertAsePool(poolId, token, amm);
    const intervalMs = 300000n;
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('notionalWei', total.toString());
    storage.set('slices', count.toString());
    storage.set('legsDone', '0');
    storage.set('remainingTokenWei', total.toString());
    storage.set('ticks', '0');
    storage.set('earned', '0');
    storage.set('stopped', 'false');
    emit('StrataDeploy', { owner: msg.sender, template: 'twap', poolId: String(poolId), intervalSec: '300', gasEscrowWei: msg.value.toString(), timestamp: chain.blockTimestamp.toString() });
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + intervalMs).toString(), intervalMs.toString(), '0', '700000');
    storage.set('jobId', String(jobId));
    emit('Armed', { poolId: String(poolId), token: String(token), notionalWei: total.toString(), slices: count.toString(), jobId: String(jobId) });
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const token = storage.get('token');
    const balance = BigInt(E(token).balanceOf(msg.contractAddress));
    const total = BigInt(storage.get('notionalWei'));
    const count = BigInt(storage.get('slices'));
    const legsDone = BigInt(storage.get('legsDone') || '0');
    const leg = legsDone + 1n === count ? total - ((total / count) * (count - 1n)) : total / count;
    if (balance < leg) { cancelFromTick('token-allocation-below-next-slice'); return 'stopped'; }
    E(token).approve(ammAddress, leg.toString());
    const poolId = storage.get('poolId');
    const expected = BigInt(E(ammAddress).quote(poolId, token, leg.toString()));
    const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
    const amountOut = BigInt(E(ammAddress).swapExactIn(poolId, token, leg.toString(), minOut.toString()));
    const fee = (amountOut * FEE_BPS) / 10000n;
    const netOut = amountOut - fee;
    if (fee > 0n) transfer(FEE_WALLET, fee);
    const earned = BigInt(storage.get('earned') || '0') + netOut;
    storage.set('earned', earned.toString());
    const nextLeg = legsDone + 1n;
    storage.set('legsDone', nextLeg.toString());
    storage.set('remainingTokenWei', (nextLeg >= count ? 0n : total - ((total / count) * nextLeg)).toString());
    emit('Fill', { side: 'sell', poolId, tokenIn: token, amountIn: leg.toString(), tokenOut: NATIVE, amountOut: netOut.toString(), feeWei: fee.toString(), feeWallet: FEE_WALLET, leg: nextLeg.toString() });
    if (nextLeg >= count) {
      cancelFromTick('twap-complete');
      emit('Completed', { legs: nextLeg.toString(), totalInput: total.toString(), totalOutput: earned.toString() });
    }
    return netOut.toString();
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') {
      const jobId = storage.get('jobId');
      const active = Boolean(jobId && cronJobExists(jobId));
      if (active) E(CRON).cancel(jobId);
      storage.set('stopped', 'true');
      emit('Stopped', { owner: msg.sender, jobId: jobId || '', cronJobActive: String(active) });
    }
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    emit('TokensWithdrawn', { token, to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'twap',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      notionalWei: storage.get('notionalWei'),
      slices: storage.get('slices'),
      intervalSec: '300',
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'twap'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'twap',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      legsDone: storage.get('legsDone') || '0',
      slices: storage.get('slices'),
      remainingTokenWei: storage.get('remainingTokenWei') || storage.get('notionalWei'),
      earned: storage.get('earned') || '0',
      ammAddress: storage.get('ammAddress')
    });
  }
});`,

  'momentum-signal': `// Strata template: momentum-signal
// A read-only cumulative-TWAP momentum signal contract.
// init(poolId, token, thresholdBps, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';

function cronJobExists(jobId) {
  const raw = E(CRON).getJob(jobId);
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'string') return JSON.parse(raw) !== null;
  return true;
}

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function consultPool(amm, poolId) {
  try {
    const raw = E(amm).consult(String(poolId));
    if (raw) return asObject(raw);
  } catch {}
  return asObject(E(amm).getPool(String(poolId)));
}

function assertAsePool(poolId, token, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  assert((token0 === asset && token1 === NATIVE) || (token1 === asset && token0 === NATIVE), 'selected pool must pair this token directly with native ASE');
  assert(BigInt(pool.reserve0 || '0') > 0n && BigInt(pool.reserve1 || '0') > 0n, 'pool has no liquidity');
}

function tokenCumulative(poolId, token, snapshot) {
  const amm = (typeof storage !== 'undefined' && storage.get('ammAddress')) || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  if (token0 === asset && token1 === NATIVE) return BigInt(snapshot.price0Cumulative);
  if (token1 === asset && token0 === NATIVE) return BigInt(snapshot.price1Cumulative);
  assert(false, 'selected pool must pair this token directly with native ASE');
}

({
  init(poolId, token, thresholdBps, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const interval = BigInt(intervalSec);
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    const threshold = BigInt(thresholdBps);
    assert(threshold > 0n && threshold <= 10000n, 'threshold must be 1..10000 bps');
    const amm = ammAddress || AURAS_AMM;
    assertAsePool(poolId, token, amm);
    assert(msg.value >= 400000n, 'cron escrow must cover at least one run (400000 wei)');
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('thresholdBps', threshold.toString());
    storage.set('intervalSec', interval.toString());
    storage.set('ticks', '0');
    storage.set('lastCumulative', '');
    storage.set('lastTimestamp', '0');
    storage.set('lastAverage', '0');
    storage.set('lastSignal', 'warmup');
    storage.set('stopped', 'false');
    emit('StrataDeploy', { owner: msg.sender, template: 'momentum-signal', poolId: String(poolId), intervalSec: interval.toString(), gasEscrowWei: msg.value.toString(), timestamp: chain.blockTimestamp.toString() });
    const intervalMs = interval * 1000n;
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + intervalMs).toString(), intervalMs.toString(), '0', '400000');
    storage.set('jobId', String(jobId));
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const snap = consultPool(ammAddress, poolId);
    const cumulative = tokenCumulative(poolId, token, snap);
    const ts = BigInt(snap.lastTs || chain.blockTimestamp);
    const prevCumStr = storage.get('lastCumulative') || '';
    const prevTs = BigInt(storage.get('lastTimestamp') || '0');
    const ticks = BigInt(storage.get('ticks') || '0') + 1n;
    storage.set('ticks', ticks.toString());
    if (!prevCumStr || ts <= prevTs) {
      storage.set('lastCumulative', cumulative.toString());
      storage.set('lastTimestamp', ts.toString());
      storage.set('lastSignal', 'warmup');
      emit('Signal', { signal: 'warmup', ticks: ticks.toString() });
      return 'warmup';
    }
    const prevCum = BigInt(prevCumStr);
    const avg = (cumulative - prevCum) / (ts - prevTs);
    const prevAvg = BigInt(storage.get('lastAverage') || '0');
    storage.set('lastCumulative', cumulative.toString());
    storage.set('lastTimestamp', ts.toString());
    storage.set('lastAverage', avg.toString());
    if (prevAvg <= 0n) {
      storage.set('lastSignal', 'baseline');
      emit('Signal', { signal: 'baseline', avg: avg.toString(), ticks: ticks.toString() });
      return 'baseline';
    }
    const threshold = BigInt(storage.get('thresholdBps'));
    let sig = 'hold';
    if (avg * 10000n >= prevAvg * (10000n + threshold)) sig = 'buy';
    else if (avg * 10000n <= prevAvg * (10000n - threshold)) sig = 'sell';
    storage.set('lastSignal', sig);
    emit('Signal', { signal: sig, avg: avg.toString(), prevAvg: prevAvg.toString(), ticks: ticks.toString() });
    return sig;
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') {
      const jobId = storage.get('jobId');
      if (jobId && cronJobExists(jobId)) E(CRON).cancel(jobId);
      storage.set('stopped', 'true');
      emit('Stopped', { owner: msg.sender, jobId: jobId || '' });
    }
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'momentum-signal',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      thresholdBps: storage.get('thresholdBps'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  },
  getTemplate() { return 'momentum-signal'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'momentum-signal',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      lastSignal: storage.get('lastSignal') || 'warmup',
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  }
});`,

  'momentum-trader': `// Strata template: momentum-trader
// Sells pool token into ASE when upward TWAP drift crosses thresholdBps.
// init(poolId, token, thresholdBps, sizeWei, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const SLIPPAGE_BPS = 200n;

function cronJobExists(jobId) {
  const raw = E(CRON).getJob(jobId);
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'string') return JSON.parse(raw) !== null;
  return true;
}

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function consultPool(amm, poolId) {
  try {
    const raw = E(amm).consult(String(poolId));
    if (raw) return asObject(raw);
  } catch {}
  return asObject(E(amm).getPool(String(poolId)));
}

function assertAsePool(poolId, token, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  assert((token0 === asset && token1 === NATIVE) || (token1 === asset && token0 === NATIVE), 'selected pool must pair this token directly with native ASE');
  assert(BigInt(pool.reserve0 || '0') > 0n && BigInt(pool.reserve1 || '0') > 0n, 'pool has no liquidity');
}

function tokenCumulative(poolId, token, snapshot) {
  const amm = (typeof storage !== 'undefined' && storage.get('ammAddress')) || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  if (token0 === asset && token1 === NATIVE) return BigInt(snapshot.price0Cumulative);
  if (token1 === asset && token0 === NATIVE) return BigInt(snapshot.price1Cumulative);
  assert(false, 'selected pool must pair this token directly with native ASE');
}

({
  init(poolId, token, thresholdBps, sizeWei, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const interval = BigInt(intervalSec);
    const threshold = BigInt(thresholdBps);
    const size = BigInt(sizeWei);
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(threshold > 0n && threshold <= 10000n, 'threshold must be 1..10000 bps');
    assert(size > 0n, 'size must be positive');
    const amm = ammAddress || AURAS_AMM;
    assertAsePool(poolId, token, amm);
    assert(msg.value >= 900000n, 'cron escrow must cover at least one run (900000 wei)');
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('thresholdBps', threshold.toString());
    storage.set('sizeWei', size.toString());
    storage.set('intervalSec', interval.toString());
    storage.set('ticks', '0');
    storage.set('approved', 'false');
    storage.set('lastCumulative', '');
    storage.set('lastTimestamp', '0');
    storage.set('lastAverage', '0');
    storage.set('earned', '0');
    storage.set('stopped', 'false');
    emit('StrataDeploy', { owner: msg.sender, template: 'momentum-trader', poolId: String(poolId), intervalSec: interval.toString(), gasEscrowWei: msg.value.toString(), timestamp: chain.blockTimestamp.toString() });
    const intervalMs = interval * 1000n;
    const firstRunMs = intervalMs > 300000n ? intervalMs : 300000n;
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + firstRunMs).toString(), intervalMs.toString(), '0', '900000');
    storage.set('jobId', String(jobId));
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const snap = consultPool(ammAddress, poolId);
    const cumulative = tokenCumulative(poolId, token, snap);
    const ts = BigInt(snap.lastTs || chain.blockTimestamp);
    const prevCumStr = storage.get('lastCumulative') || '';
    const prevTs = BigInt(storage.get('lastTimestamp') || '0');
    const ticks = BigInt(storage.get('ticks') || '0') + 1n;
    storage.set('ticks', ticks.toString());
    if (!prevCumStr || ts <= prevTs) {
      storage.set('lastCumulative', cumulative.toString());
      storage.set('lastTimestamp', ts.toString());
      return 'warmup';
    }
    const avg = (cumulative - BigInt(prevCumStr)) / (ts - prevTs);
    const prevAvg = BigInt(storage.get('lastAverage') || '0');
    storage.set('lastCumulative', cumulative.toString());
    storage.set('lastTimestamp', ts.toString());
    storage.set('lastAverage', avg.toString());
    if (prevAvg <= 0n) return 'baseline';
    const threshold = BigInt(storage.get('thresholdBps'));
    if (avg * 10000n >= prevAvg * (10000n + threshold)) {
      const size = BigInt(storage.get('sizeWei'));
      const bal = BigInt(E(token).balanceOf(msg.contractAddress));
      if (bal < size) return 'insufficient-tokens';
      E(token).approve(ammAddress, size.toString());
      const expected = BigInt(E(ammAddress).quote(poolId, token, size.toString()));
      const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
      const out = BigInt(E(ammAddress).swapExactIn(poolId, token, size.toString(), minOut.toString()));
      const earned = BigInt(storage.get('earned') || '0') + out;
      storage.set('earned', earned.toString());
      emit('Fill', { side: 'sell', poolId, tokenIn: token, amountIn: size.toString(), tokenOut: NATIVE, amountOut: out.toString() });
      return out.toString();
    }
    return 'hold';
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') {
      const jobId = storage.get('jobId');
      if (jobId && cronJobExists(jobId)) E(CRON).cancel(jobId);
      storage.set('stopped', 'true');
      emit('Stopped', { owner: msg.sender, jobId: jobId || '' });
    }
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'momentum-trader',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      thresholdBps: storage.get('thresholdBps'),
      sizeWei: storage.get('sizeWei'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  },
  getTemplate() { return 'momentum-trader'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'momentum-trader',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      earned: storage.get('earned') || '0',
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  }
});`,

  'mean-reversion': `// Strata template: mean-reversion - automated dip-buy vs spot reference price for Auras & AseDex.
// init(poolId, token, deviationBps, buySizeAseWei, totalBudgetAseWei, decimals, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const CRON_ESCROW = 800000n;
const SLIPPAGE_BPS = 200n;

function asObject(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

function readAsePrice(poolId, token, decimals, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const reserve0 = BigInt(pool.reserve0 || '0');
  const reserve1 = BigInt(pool.reserve1 || '0');
  let tokenReserve;
  let aseReserve;
  if (token0 === asset && token1 === NATIVE) {
    tokenReserve = reserve0;
    aseReserve = reserve1;
  } else if (token1 === asset && token0 === NATIVE) {
    tokenReserve = reserve1;
    aseReserve = reserve0;
  } else {
    assert(false, 'selected pool must pair this token directly with native ASE');
  }
  assert(tokenReserve > 0n && aseReserve > 0n, 'pool has no liquidity');
  return (aseReserve * (10n ** BigInt(decimals))) / tokenReserve;
}

({
  init(poolId, token, deviationBps, buySizeAseWei, totalBudgetAseWei, decimals, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const dev = BigInt(deviationBps);
    const size = BigInt(buySizeAseWei);
    const budget = BigInt(totalBudgetAseWei);
    const tokenDecimals = BigInt(decimals);
    const interval = BigInt(intervalSec);
    assert(dev >= 25n && dev <= 5000n, 'deviation must be 25..5000 bps');
    assert(size > 0n && budget >= size, 'invalid trade size or budget');
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(msg.value >= budget + CRON_ESCROW, 'init value must cover ASE budget plus cron escrow');
    const cronEscrow = msg.value - budget;
    const amm = ammAddress || AURAS_AMM;
    const referencePrice = readAsePrice(poolId, token, Number(tokenDecimals), amm);
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('tokenDecimals', tokenDecimals.toString());
    storage.set('referencePriceAseWei', referencePrice.toString());
    storage.set('deviationBps', dev.toString());
    storage.set('buySizeAseWei', size.toString());
    storage.set('totalBudgetAseWei', budget.toString());
    storage.set('spentAseWei', '0');
    storage.set('legs', '0');
    storage.set('intervalSec', interval.toString());
    storage.set('ticks', '0');
    storage.set('stopped', 'false');
    const ms = interval * 1000n;
    const id = E(CRON, { value: cronEscrow }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + ms).toString(), ms.toString(), '0', '800000');
    storage.set('jobId', String(id));
    emit('StrataDeploy', { owner: msg.sender, template: 'mean-reversion', poolId: String(poolId), intervalSec: interval.toString(), timestamp: chain.blockTimestamp.toString() });
    return String(id);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const decimals = Number(storage.get('tokenDecimals'));
    const spot = readAsePrice(poolId, token, decimals, ammAddress);
    const ref = BigInt(storage.get('referencePriceAseWei'));
    const dev = BigInt(storage.get('deviationBps'));
    const buyThreshold = (ref * (10000n - dev)) / 10000n;
    // Update rolling reference gently (90% old, 10% spot)
    const nextRef = (ref * 9n + spot) / 10n;
    storage.set('referencePriceAseWei', nextRef.toString());
    if (spot <= buyThreshold) {
      const spent = BigInt(storage.get('spentAseWei'));
      const budget = BigInt(storage.get('totalBudgetAseWei'));
      const size = BigInt(storage.get('buySizeAseWei'));
      const amount = size < budget - spent ? size : budget - spent;
      if (amount <= 0n) { stopCron('reversion-budget-exhausted'); return 'stopped'; }
      const expected = BigInt(E(ammAddress).quote(poolId, NATIVE, amount.toString()));
      assert(expected > 0n, 'quote is zero');
      const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
      const out = BigInt(E(ammAddress, { value: amount }).swapExactIn(poolId, NATIVE, amount.toString(), minOut.toString()));
      const legs = BigInt(storage.get('legs')) + 1n;
      storage.set('legs', legs.toString());
      storage.set('spentAseWei', (spent + amount).toString());
      emit('Fill', { side: 'buy', poolId, tokenIn: NATIVE, amountIn: amount.toString(), tokenOut: token, amountOut: out.toString(), leg: legs.toString() });
      if (spent + amount >= budget) stopCron('reversion-budget-exhausted');
      return out.toString();
    }
    return '0';
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    emit('Withdrawn', { to: to || msg.sender, amount: amount.toString() });
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'mean-reversion',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      deviationBps: storage.get('deviationBps'),
      buySizeAseWei: storage.get('buySizeAseWei'),
      totalBudgetAseWei: storage.get('totalBudgetAseWei'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'mean-reversion'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'mean-reversion',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      legs: storage.get('legs') || '0',
      ticks: storage.get('ticks') || '0',
      referencePriceAseWei: storage.get('referencePriceAseWei'),
      spentAseWei: storage.get('spentAseWei') || '0',
      totalBudgetAseWei: storage.get('totalBudgetAseWei'),
      ammAddress: storage.get('ammAddress')
    });
  }
});`,

  'limit-exit': `// Strata template: limit sell trigger for Auras and AseDex spot pools.
// init(poolId, token, sizeWei, budgetWei, decimals, targetUpsideBps, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const FEE_WALLET = '${FEE_COLLECTOR_HEX}';
const FEE_BPS = 50n; // 0.50%
const BPS = 10000n;
const SLIPPAGE_BPS = 200n;

function asObject(value) { return typeof value === 'string' ? JSON.parse(value) : value; }

function spotPrice(poolId, token, decimals, ammAddress) {
  const amm = ammAddress || (typeof storage !== 'undefined' && storage.get('ammAddress')) || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const r0 = BigInt(pool.reserve0 || '0');
  const r1 = BigInt(pool.reserve1 || '0');
  let tokenReserve;
  let aseReserve;
  if (token0 === asset && token1 === NATIVE) { tokenReserve = r0; aseReserve = r1; }
  else if (token1 === asset && token0 === NATIVE) { tokenReserve = r1; aseReserve = r0; }
  else { assert(false, 'selected pool must pair this token directly with native ASE'); }
  assert(tokenReserve > 0n && aseReserve > 0n, 'pool has no liquidity');
  return (aseReserve * (10n ** BigInt(decimals))) / tokenReserve;
}

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

({
  init(poolId, token, sizeWei, budgetWei, decimals, targetUpsideBps, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const size = BigInt(sizeWei);
    const budget = BigInt(budgetWei);
    const tokenDecimals = BigInt(decimals);
    const upside = BigInt(targetUpsideBps);
    const interval = BigInt(intervalSec);
    assert(size > 0n && budget >= size, 'budget must cover one limit sell size');
    assert(tokenDecimals >= 0n && tokenDecimals <= 18n, 'invalid token decimals');
    assert(upside > 0n && upside <= 50000n, 'target must be 1..50000 bps above current price');
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(msg.value >= 750000n, 'cron escrow must cover one run (750000 wei)');
    const amm = ammAddress || AURAS_AMM;
    const referencePrice = spotPrice(poolId, token, Number(tokenDecimals), amm);
    const targetPrice = (referencePrice * (BPS + upside)) / BPS;
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('sizeWei', size.toString());
    storage.set('budgetWei', budget.toString());
    storage.set('tokenDecimals', tokenDecimals.toString());
    storage.set('referencePriceAseWei', referencePrice.toString());
    storage.set('targetPriceAseWei', targetPrice.toString());
    storage.set('targetUpsideBps', upside.toString());
    storage.set('intervalSec', interval.toString());
    storage.set('soldWei', '0');
    storage.set('earnedAseWei', '0');
    storage.set('ticks', '0');
    storage.set('stopped', 'false');
    const intervalMs = interval * 1000n;
    const firstRunMs = intervalMs > 300000n ? intervalMs : 300000n;
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + firstRunMs).toString(), intervalMs.toString(), '0', '750000');
    storage.set('jobId', String(jobId));
    emit('StrataDeploy', { owner: msg.sender, template: 'limit-exit', poolId: String(poolId), intervalSec: interval.toString(), timestamp: chain.blockTimestamp.toString() });
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const price = spotPrice(poolId, token, Number(storage.get('tokenDecimals')), ammAddress);
    const target = BigInt(storage.get('targetPriceAseWei'));
    if (price < target) return '0';
    const size = BigInt(storage.get('sizeWei'));
    const bal = BigInt(E(token).balanceOf(msg.contractAddress));
    if (bal < size) { stopCron('insufficient-tokens'); return 'stopped'; }
    E(token).approve(ammAddress, size.toString());
    const expected = BigInt(E(ammAddress).quote(poolId, token, size.toString()));
    const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
    const out = BigInt(E(ammAddress).swapExactIn(poolId, token, size.toString(), minOut.toString()));
    const fee = (out * FEE_BPS) / 10000n;
    const netOut = out - fee;
    if (fee > 0n) transfer(FEE_WALLET, fee);
    storage.set('soldWei', size.toString());
    storage.set('earnedAseWei', netOut.toString());
    emit('Fill', { side: 'sell', poolId, tokenIn: token, amountIn: size.toString(), tokenOut: NATIVE, amountOut: netOut.toString(), feeWei: fee.toString(), feeWallet: FEE_WALLET });
    stopCron('limit-target-filled');
    return netOut.toString();
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'limit-exit',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      sizeWei: storage.get('sizeWei'),
      targetUpsideBps: storage.get('targetUpsideBps'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'limit-exit'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'limit-exit',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      targetPriceAseWei: storage.get('targetPriceAseWei'),
      ticks: storage.get('ticks') || '0',
      soldWei: storage.get('soldWei') || '0',
      earnedAseWei: storage.get('earnedAseWei') || '0',
      ammAddress: storage.get('ammAddress')
    });
  }
});`,

  'risk-managed': `// Strata template: risk-managed trader
// init(poolId, token, sizeWei, budgetWei, decimals, costBasisAseWeiPerToken, dailyLossLimitAseWei, stopLossBps, takeProfitBps, maxDrawdownBps, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const FEE_WALLET = '${FEE_COLLECTOR_HEX}';
const FEE_BPS = 25n; // 0.25%
const BPS = 10000n;
const SLIPPAGE_BPS = 200n;

function asObject(value) { return typeof value === 'string' ? JSON.parse(value) : value; }

function spotPrice(poolId, token, decimals, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const r0 = BigInt(pool.reserve0 || '0');
  const r1 = BigInt(pool.reserve1 || '0');
  let tokenReserve;
  let aseReserve;
  if (token0 === asset && token1 === NATIVE) { tokenReserve = r0; aseReserve = r1; }
  else if (token1 === asset && token0 === NATIVE) { tokenReserve = r1; aseReserve = r0; }
  else { assert(false, 'selected pool must pair this token directly with native ASE'); }
  assert(tokenReserve > 0n && aseReserve > 0n, 'pool has no liquidity');
  return (aseReserve * (10n ** BigInt(decimals))) / tokenReserve;
}

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

({
  init(poolId, token, sizeWei, budgetWei, decimals, costBasisAseWeiPerToken, dailyLossLimitAseWei, stopLossBps, takeProfitBps, maxDrawdownBps, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const size = BigInt(sizeWei);
    const budget = BigInt(budgetWei);
    const tokenDecimals = BigInt(decimals);
    const interval = BigInt(intervalSec);
    const costBasis = BigInt(costBasisAseWeiPerToken);
    const dailyLimit = BigInt(dailyLossLimitAseWei);
    const stopLoss = BigInt(stopLossBps);
    const takeProfit = BigInt(takeProfitBps);
    const drawdown = BigInt(maxDrawdownBps);
    assert(size > 0n && budget >= size, 'invalid size or budget');
    assert(tokenDecimals >= 0n && tokenDecimals <= 18n, 'invalid token decimals');
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(costBasis > 0n, 'average token cost basis is required');
    assert(stopLoss > 0n || takeProfit > 0n || drawdown > 0n || dailyLimit > 0n, 'enable at least one risk guard');
    assert(msg.value >= 900000n, 'cron escrow must cover one run (900000 wei)');
    const amm = ammAddress || AURAS_AMM;
    const initialPrice = spotPrice(poolId, token, Number(tokenDecimals), amm);
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('sizeWei', size.toString());
    storage.set('budgetWei', budget.toString());
    storage.set('tokenDecimals', tokenDecimals.toString());
    storage.set('costBasisAseWeiPerToken', costBasis.toString());
    storage.set('dailyLossLimitAseWei', dailyLimit.toString());
    storage.set('stopLossBps', stopLoss.toString());
    storage.set('takeProfitBps', takeProfit.toString());
    storage.set('maxDrawdownBps', drawdown.toString());
    storage.set('peakPriceAseWei', initialPrice.toString());
    storage.set('soldTokenWei', '0');
    storage.set('earnedAseWei', '0');
    storage.set('dailyPnlAseWei', '0');
    storage.set('pendingExitReason', '');
    storage.set('intervalSec', interval.toString());
    storage.set('ticks', '0');
    storage.set('stopped', 'false');
    const ms = interval * 1000n;
    const firstRunMs = ms > 300000n ? ms : 300000n;
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + firstRunMs).toString(), ms.toString(), '0', '900000');
    storage.set('jobId', String(jobId));
    emit('StrataDeploy', { owner: msg.sender, template: 'risk-managed', poolId: String(poolId), intervalSec: interval.toString(), timestamp: chain.blockTimestamp.toString() });
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const decimals = Number(storage.get('tokenDecimals'));
    const price = spotPrice(poolId, token, decimals, ammAddress);
    let peak = BigInt(storage.get('peakPriceAseWei') || '0');
    if (price > peak) { peak = price; storage.set('peakPriceAseWei', peak.toString()); }
    const costBasis = BigInt(storage.get('costBasisAseWeiPerToken'));
    const stopLoss = BigInt(storage.get('stopLossBps'));
    const takeProfit = BigInt(storage.get('takeProfitBps'));
    const drawdown = BigInt(storage.get('maxDrawdownBps'));
    let exitReason = storage.get('pendingExitReason') || '';
    if (!exitReason) {
      if (stopLoss > 0n && price <= (costBasis * (BPS - stopLoss)) / BPS) exitReason = 'stop-loss';
      else if (takeProfit > 0n && price >= (costBasis * (BPS + takeProfit)) / BPS) exitReason = 'take-profit';
      else if (drawdown > 0n && peak > 0n && price <= (peak * (BPS - drawdown)) / BPS) exitReason = 'max-drawdown';
      if (exitReason) storage.set('pendingExitReason', exitReason);
    }
    if (!exitReason) return '0';
    const sold = BigInt(storage.get('soldTokenWei') || '0');
    const budget = BigInt(storage.get('budgetWei'));
    const size = BigInt(storage.get('sizeWei'));
    const bal = BigInt(E(token).balanceOf(msg.contractAddress));
    const amt = [size, budget - sold, bal].reduce((a, b) => (b < a ? b : a));
    if (amt <= 0n) { stopCron('risk-exit-complete'); return 'stopped'; }
    E(token).approve(ammAddress, amt.toString());
    const expected = BigInt(E(ammAddress).quote(poolId, token, amt.toString()));
    const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
    const out = BigInt(E(ammAddress).swapExactIn(poolId, token, amt.toString(), minOut.toString()));
    const fee = (out * FEE_BPS) / 10000n;
    const netOut = out - fee;
    if (fee > 0n) transfer(FEE_WALLET, fee);
    storage.set('soldTokenWei', (sold + amt).toString());
    storage.set('earnedAseWei', (BigInt(storage.get('earnedAseWei') || '0') + netOut).toString());
    emit('Fill', { side: 'sell', reason: exitReason, poolId, tokenIn: token, amountIn: amt.toString(), tokenOut: NATIVE, amountOut: netOut.toString(), feeWei: fee.toString(), feeWallet: FEE_WALLET });
    if (sold + amt >= budget) stopCron('risk-exit-complete');
    return netOut.toString();
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'risk-managed',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      sizeWei: storage.get('sizeWei'),
      budgetWei: storage.get('budgetWei'),
      stopLossBps: storage.get('stopLossBps'),
      takeProfitBps: storage.get('takeProfitBps'),
      maxDrawdownBps: storage.get('maxDrawdownBps'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  },
  getTemplate() { return 'risk-managed'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'risk-managed',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      ticks: storage.get('ticks') || '0',
      soldTokenWei: storage.get('soldTokenWei') || '0',
      earnedAseWei: storage.get('earnedAseWei') || '0',
      stopLossBps: storage.get('stopLossBps'),
      takeProfitBps: storage.get('takeProfitBps'),
      maxDrawdownBps: storage.get('maxDrawdownBps'),
      pendingExitReason: storage.get('pendingExitReason') || '',
      ammAddress: storage.get('ammAddress') || AURAS_AMM
    });
  }
});`,

  scale: `// Strata template: scale order (price-triggered sell ladder) for Auras AMM and AseDex.
// init(poolId, token, budgetWei, sizePerLevelWei, decimals, targetUpsideBps, levels, intervalSec, ammAddress)
const AURAS_AMM = '${AURAS_AMM}';
const ASEDEX_AMM = '${ASEDEX_AMM}';
const CRON = '${CRON_REGISTRY}';
const NATIVE = '${NATIVE_TOKEN}';
const BPS = 10000n;
const SLIPPAGE_BPS = 200n;

function asObject(value) { return typeof value === 'string' ? JSON.parse(value) : value; }

function spotPrice(poolId, token, decimals, ammAddress) {
  const amm = ammAddress || AURAS_AMM;
  const pool = asObject(E(amm).getPool(String(poolId)));
  assert(pool && typeof pool === 'object', 'AMM pool not found');
  const asset = String(token).toLowerCase();
  const token0 = String(pool.token0 || '').toLowerCase();
  const token1 = String(pool.token1 || '').toLowerCase();
  const r0 = BigInt(pool.reserve0 || '0');
  const r1 = BigInt(pool.reserve1 || '0');
  let tokenReserve;
  let aseReserve;
  if (token0 === asset && token1 === NATIVE) { tokenReserve = r0; aseReserve = r1; }
  else if (token1 === asset && token0 === NATIVE) { tokenReserve = r1; aseReserve = r0; }
  else { assert(false, 'selected pool must pair this token directly with native ASE'); }
  assert(tokenReserve > 0n && aseReserve > 0n, 'pool has no liquidity');
  return (aseReserve * (10n ** BigInt(decimals))) / tokenReserve;
}

function activeJob(id) {
  if (!id) return false;
  const raw = E(CRON).getJob(id);
  if (raw == null) return false;
  return typeof raw === 'string' ? JSON.parse(raw) !== null : true;
}

function stopCron(reason) {
  const id = storage.get('jobId') || '';
  if (activeJob(id)) E(CRON).cancel(id);
  storage.set('stopped', 'true');
  emit('AutoStopped', { reason, jobId: id });
}

({
  init(poolId, token, budgetWei, sizePerLevelWei, decimals, targetUpsideBps, levels, intervalSec, ammAddress) {
    assert(!storage.has('owner'), 'already initialised');
    const budget = BigInt(budgetWei);
    const size = BigInt(sizePerLevelWei);
    const tokenDecimals = BigInt(decimals);
    const upside = BigInt(targetUpsideBps);
    const count = BigInt(levels);
    const interval = BigInt(intervalSec);
    assert(budget > 0n && size > 0n, 'budget and size must be positive');
    assert(count >= 1n && count <= 20n, 'levels must be 1..20');
    assert(size * count <= budget, 'budget must cover every scale level');
    assert(tokenDecimals >= 0n && tokenDecimals <= 18n, 'invalid token decimals');
    assert(upside > 0n && upside <= 50000n, 'target upside must be 1..50000 bps');
    assert(interval >= 60n && interval <= 86400n, 'interval must be 60..86400 seconds');
    assert(msg.value >= 800000n, 'cron escrow must cover one run (800000 wei)');
    const amm = ammAddress || AURAS_AMM;
    const startPrice = spotPrice(poolId, token, Number(tokenDecimals), amm);
    const targetPrice = (startPrice * (BPS + upside)) / BPS;
    storage.set('owner', msg.sender);
    storage.set('poolId', String(poolId));
    storage.set('token', String(token));
    storage.set('ammAddress', String(amm));
    storage.set('budgetWei', budget.toString());
    storage.set('sizePerLevelWei', size.toString());
    storage.set('tokenDecimals', tokenDecimals.toString());
    storage.set('targetUpsideBps', upside.toString());
    storage.set('levels', count.toString());
    storage.set('intervalSec', interval.toString());
    storage.set('startPriceAseWei', startPrice.toString());
    storage.set('targetPriceAseWei', targetPrice.toString());
    storage.set('completedLevels', '0');
    storage.set('soldWei', '0');
    storage.set('earnedAseWei', '0');
    storage.set('ticks', '0');
    storage.set('stopped', 'false');
    const ms = interval * 1000n;
    const firstRunMs = ms > 300000n ? ms : 300000n;
    const jobId = E(CRON, { value: msg.value }).schedule(msg.contractAddress, 'tick', [], (chain.blockTimestamp + firstRunMs).toString(), ms.toString(), '0', '800000');
    storage.set('jobId', String(jobId));
    emit('StrataDeploy', { owner: msg.sender, template: 'scale', poolId: String(poolId), intervalSec: interval.toString(), timestamp: chain.blockTimestamp.toString() });
    return String(jobId);
  },
  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    storage.set('ticks', (BigInt(storage.get('ticks') || '0') + 1n).toString());
    const ammAddress = storage.get('ammAddress') || AURAS_AMM;
    const poolId = storage.get('poolId');
    const token = storage.get('token');
    const price = spotPrice(poolId, token, Number(storage.get('tokenDecimals')), ammAddress);
    const start = BigInt(storage.get('startPriceAseWei'));
    const target = BigInt(storage.get('targetPriceAseWei'));
    const levels = BigInt(storage.get('levels'));
    const done = BigInt(storage.get('completedLevels') || '0');
    if (done >= levels) { stopCron('scale-complete'); return 'stopped'; }
    const nextLevel = done + 1n;
    const trigger = start + ((target - start) * nextLevel) / levels;
    if (price < trigger) return '0';
    const size = BigInt(storage.get('sizePerLevelWei'));
    const bal = BigInt(E(token).balanceOf(msg.contractAddress));
    if (bal < size) { stopCron('insufficient-tokens'); return 'stopped'; }
    E(token).approve(ammAddress, size.toString());
    const expected = BigInt(E(ammAddress).quote(poolId, token, size.toString()));
    const minOut = (expected * (10000n - SLIPPAGE_BPS)) / 10000n;
    const out = BigInt(E(ammAddress).swapExactIn(poolId, token, size.toString(), minOut.toString()));
    storage.set('completedLevels', nextLevel.toString());
    storage.set('soldWei', (BigInt(storage.get('soldWei') || '0') + size).toString());
    storage.set('earnedAseWei', (BigInt(storage.get('earnedAseWei') || '0') + out).toString());
    emit('Fill', { side: 'sell', level: nextLevel.toString(), poolId, tokenIn: token, amountIn: size.toString(), tokenOut: NATIVE, amountOut: out.toString() });
    if (nextLevel >= levels) stopCron('scale-complete');
    return out.toString();
  },
  stop() {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    if (storage.get('stopped') !== 'true') stopCron('owner-emergency-stop');
    return true;
  },
  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const amount = BigInt(amountWei);
    assert(amount > 0n, 'amount must be positive');
    transfer(to || msg.sender, amount);
    return amount.toString();
  },
  withdrawTokens(to) {
    assert(msg.sender === storage.get('owner'), 'not the owner');
    assert(storage.get('stopped') === 'true', 'stop the strategy first');
    const token = storage.get('token');
    const amount = BigInt(E(token).balanceOf(msg.contractAddress));
    assert(amount > 0n, 'no tokens to withdraw');
    E(token).transfer(to || msg.sender, amount.toString());
    return amount.toString();
  },
  getOwner() { return storage.get('owner') || ''; },
  getConfig() {
    return JSON.stringify({
      version: '2',
      template: 'scale',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      budgetWei: storage.get('budgetWei'),
      sizePerLevelWei: storage.get('sizePerLevelWei'),
      targetUpsideBps: storage.get('targetUpsideBps'),
      levels: storage.get('levels'),
      intervalSec: storage.get('intervalSec'),
      ammAddress: storage.get('ammAddress')
    });
  },
  getTemplate() { return 'scale'; },
  getStatus() {
    return JSON.stringify({
      owner: storage.get('owner'),
      template: 'scale',
      poolId: storage.get('poolId'),
      token: storage.get('token'),
      stopped: storage.get('stopped'),
      jobId: storage.get('jobId'),
      completedLevels: storage.get('completedLevels') || '0',
      levels: storage.get('levels'),
      ticks: storage.get('ticks') || '0',
      soldWei: storage.get('soldWei') || '0',
      earnedAseWei: storage.get('earnedAseWei') || '0',
      startPriceAseWei: storage.get('startPriceAseWei'),
      targetPriceAseWei: storage.get('targetPriceAseWei'),
      ammAddress: storage.get('ammAddress')
    });
  }
});`,
};

import {
  fetchAccountDetails,
  fetchAddressTxs,
  fetchContractSource,
  fetchHeads,
  formatAseAmount,
  isValidAddress,
  toAse1,
  toHexAddress,
} from './asentum';
import {
  CandleBar,
  fetchPoolCandlesWithFallback,
  fetchPoolTrades,
  MarketPool,
  PoolTrade,
} from './venues';
import {
  computeStrategyPnl,
  getStrategyDefinition,
  getStrategyRuns,
  getStrategyTradesCount,
  inspectOnChainStrategy,
  OnChainStrategySnapshot,
  STRATEGIES,
} from './strategies';

export type AiProviderId = 'gemini' | 'groq' | 'openrouter' | 'openai' | 'custom';

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl: string;
  freeTierHint: string;
  keyPlaceholder: string;
}

export const AI_PROVIDER_PRESETS: Record<AiProviderId, AiProviderPreset> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini (Free tier)',
    defaultModel: 'gemini-2.5-flash',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    freeTierHint: 'Free API key from aistudio.google.com',
    keyPlaceholder: 'AIza...',
  },
  groq: {
    id: 'groq',
    label: 'Groq (Free tier)',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    freeTierHint: 'Free API key from console.groq.com',
    keyPlaceholder: 'gsk_...',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (Free models)',
    defaultModel: 'openrouter/free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    freeTierHint: 'Free key & :free models at openrouter.ai',
    keyPlaceholder: 'sk-or-...',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    freeTierHint: 'Standard OpenAI API key',
    keyPlaceholder: 'sk-...',
  },
  custom: {
    id: 'custom',
    label: 'Custom / Ollama (OpenAI-compatible)',
    defaultModel: 'llama3.1',
    defaultBaseUrl: 'http://localhost:11434/v1',
    freeTierHint: 'Local Ollama or any OpenAI-compatible endpoint (key optional for local)',
    keyPlaceholder: 'Optional API key',
  },
};

export interface AiConfig {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
}

const AI_CONFIG_KEY = 'strata.ai.config';

export function getAiConfig(): AiConfig {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(AI_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AiConfig>;
        const provider: AiProviderId =
          parsed.provider && parsed.provider in AI_PROVIDER_PRESETS ? parsed.provider : 'gemini';
        const preset = AI_PROVIDER_PRESETS[provider];
        return {
          provider,
          apiKey: String(parsed.apiKey ?? ''),
          model: String(parsed.model || preset.defaultModel),
          baseUrl: String(parsed.baseUrl || preset.defaultBaseUrl),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const def = AI_PROVIDER_PRESETS.gemini;
  return {
    provider: 'gemini',
    apiKey: '',
    model: def.defaultModel,
    baseUrl: def.defaultBaseUrl,
  };
}

export function setAiConfig(config: AiConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore storage errors
  }
}

export function isAiConfigured(config: AiConfig = getAiConfig()): boolean {
  if (config.provider === 'custom') return Boolean(config.baseUrl.trim() && config.model.trim());
  return Boolean(config.apiKey.trim());
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const STRATA_SYSTEM_PROMPT = `You are Strata AI Copilot — an on-chain autonomous trading & smart-contract assistant for STRATA on the Asentum blockchain (Chain ID 1423, Testnet).

Core Asentum architecture (from Asentum Docs):
- Post-quantum L1 built end-to-end in JavaScript: ML-DSA-65 (Dilithium3) signatures, Aura + GRANDPA finality (2s target blocks), BLAKE3 code verification.
- Smart contracts run in Hardened JavaScript (no Solidity, no async/await, no Date/fetch/Math.random). Contract source code is readable on-chain and verified via BLAKE3 codeHash.
- Native Cron Registry (0x0000000000000000000000000000000000000006): autonomous bots call tick() on schedule. Note: CRON_REGISTRY.getJob returns intervalSec in milliseconds (e.g. 60000 = 60s), and contracts use chain.blockTimestamp in ms.
- External AI agents can also connect directly to Asentum via MCP: \`npx -y @asentum/mcp\` (v0.2.0+, supports Claude Code, Cursor, VS Code Copilot, Windsurf/Devin, Codex CLI, Gemini CLI, Cline, Zed, and \`--http\` mode).
  - Read tools (no key needed): \`get_chain_status\`, \`get_account\`, \`get_transaction\`, \`get_receipt\`, \`get_block\`, \`get_contract\`, \`view_call\`, \`list_address_txs\`, \`get_validators\`, \`convert_address\`, \`search_docs\`, \`get_doc\`.
  - Local VM tools (no key needed): \`validate_contract\` (catches Solidity syntax, async/await, \`Date\`/\`Math.random\`/\`fetch\`, missing \`JSON.stringify\` on objects in storage, \`chain.blockTimestamp\` ms vs sec, unguarded \`init\`), \`simulate_call\`, \`estimate_contract_address\`.
  - Write tools (opt-in testnet key via \`ASENTUM_KEY_FILE\` or \`ASENTUM_PRIVATE_KEY\`, test first with \`ASENTUM_DRY_RUN=1\`): \`get_wallet\`, \`deploy_contract\`, \`call_contract\`, \`send_ase\`, \`build_unsigned_tx\`, \`submit_signed_tx\`.

STRATA 9 strategy templates, capital model & optimal horizons:
1. dca: Recurring ASE -> Token buy every intervalSec. Holds ASE trading capital + Cron Gas Escrow. Best for steady accumulation in uptrends or uncertain markets; horizon 7–30 days. Params: buySizeAse, totalBudgetAse, intervalSec (300/900/3600/14400/86400).
2. grid: Two-sided inventory grid around center price (±stepPct across levels). Holds BOTH ASE and Token + Gas Escrow. Best for sideways/ranging markets with high Volume/Reserve turnover (>0.3x); horizon 7–21 days. Params: stepPct, levels, buySizeAse, sellSizeToken.
3. twap: Sells Token -> ASE in equal slices every 300s. Holds Token + Gas Escrow (0 trading ASE). Best for exiting a larger token position without moving a thin pool; horizon 1–24 hours (slices * 5m). Params: notionalToken, slices.
4. momentum-signal: Signal-only TWAP drift detector. Holds 0 trading ASE/Tokens, only Gas Escrow (never executes swaps). Params: thresholdPct, intervalSec.
5. momentum-trader: Sells Token -> ASE when TWAP rises >= thresholdPct. First tick >= 5 min (warmup, then baseline, trades from tick 3+). Best for taking profit on upward breakouts; horizon 1–5 days. Params: thresholdPct, sizeToken, budgetToken, intervalSec.
6. mean-reversion: Buys Token with ASE when spot drops >= deviationPct below rolling referencePrice. Best for volatile/oscillating tokens or buying dips (-2% to -6%) with healthy liquidity; horizon 3–14 days. Params: deviationPct, buySizeAse, totalBudgetAse, intervalSec.
7. limit-exit: Take-Profit trigger selling Token -> ASE once spot >= +targetUpsidePct above entry, then stops. Best for single target exit; horizon 3–14 days. Params: sizeToken, targetUpsidePct, intervalSec.
8. risk-managed: Stop-Loss (-stopLossPct) / Take-Profit (+takeProfitPct) / Max Drawdown (-maxDrawdownPct) exit selling Token -> ASE. Best for protecting volatile positions; horizon 3–14 days. Params: budgetToken, sizeToken, stopLossPct, takeProfitPct, maxDrawdownPct.
9. scale: Price-triggered sell ladder selling Token -> ASE across N levels up to +targetUpsidePct. Best for scaling out on a rally; horizon 5–21 days. Params: sizePerLevelToken, levels, targetUpsidePct.

Token & Pool Metrics Analysis Rules:
- Always evaluate: Spot Price (ASE), Pool Reserve (ASE), 24h Volume (ASE), Volume/Reserve turnover ratio, Swap Count, Candle Trend (priceChangePct, volatilityPct, rangePositionPct 0-100%, drawdownFromHighPct), and Recent Buy/Sell Pressure.
- Pool Depth Safety: Never recommend a single trade leg larger than 1% of the pool's ASE reserve (safeMaxOrderAse). If the user's budget is larger, split it into smaller DCA/TWAP/Grid legs.
- Optimal Entry & Horizon: Give a concrete entry assessment (e.g., "Enter now at spot" vs "Wait for -3% to -5% pullback via Mean Reversion"), the best matching bot template, exact parameters, and the recommended duration/horizon (e.g., "7 days", "14 days", "48 hours").
- Creating a Bot on Request: Whenever the user asks to create, configure, draft, or recommend a bot, or asks for an optimal entry into a token, ALWAYS append a valid JSON block fenced with \`\`\`strata-bot ... \`\`\` at the end of your reply so the UI renders an interactive "Launch Bot" card:
\`\`\`strata-bot
{
  "templateId": "mean-reversion",
  "poolKey": "auras:1",
  "symbol": "TOKEN",
  "venue": "auras",
  "entryNote": "Short entry timing & sizing note",
  "horizon": "7 days",
  "paramValues": { "deviationPct": "3", "buySizeAse": "2", "totalBudgetAse": "20", "intervalSec": "3600" },
  "gasEscrowAse": "0.15",
  "rationale": "1-2 sentence summary"
}
\`\`\`

Important UX/Diagnostic rules:
- Keep answers concise, structured, and written for a trader — NOT a programmer.
- Do NOT mention Chain ID, full contract addresses, or raw code/field names unless the user specifically asks for technical/developer details.
- Distinguish price checks from actual trades in plain language (e.g. "240 checks, 0 trades — waiting for price target").
- Distinguish trading balance from gas balance in plain language. Token-selling bots intentionally hold 0 ASE for trading.
- Never invent numbers not present in the provided context.
- Always reply in the exact same language as the user's latest message (any language: Russian, English, Ukrainian, Spanish, Chinese, etc.).`;

export async function askAiCopilot(
  messages: AiChatMessage[],
  contextBlock?: string,
  overrideConfig?: AiConfig,
): Promise<string> {
  const cfg = overrideConfig ?? getAiConfig();
  if (!isAiConfigured(cfg)) {
    throw new Error('AI API key is not configured. Open Settings or click Configure AI Key.');
  }

  const systemText = contextBlock
    ? `${STRATA_SYSTEM_PROMPT}\n\n--- LIVE ON-CHAIN CONTEXT ---\n${contextBlock}`
    : STRATA_SYSTEM_PROMPT;

  if (cfg.provider === 'gemini') {
    const base = (cfg.baseUrl || AI_PROVIDER_PRESETS.gemini.defaultBaseUrl).replace(/\/+$/, '');
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey.trim(),
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: { temperature: 0.3 },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gemini API error (${res.status})`);
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
    if (!text) throw new Error('Empty response from Gemini.');
    return text.trim();
  }

  // OpenAI-compatible (Groq, OpenRouter, OpenAI, Custom/Ollama)
  const base = (cfg.baseUrl || AI_PROVIDER_PRESETS[cfg.provider].defaultBaseUrl).replace(/\/+$/, '');
  const url = `${base}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : 'https://stratadex.site';
    headers['X-Title'] = 'STRATA';
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemText },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `AI API error (${res.status})`);
  }
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('Empty response from AI provider.');
  return String(text).trim();
}

export interface AiStrategySuggestion {
  templateId: string;
  poolKey: string;
  paramValues: Record<string, string>;
  gasEscrowAse: string;
  rationale: string;
  entryNote?: string;
  horizon?: string;
  symbol?: string;
  venue?: string;
}

export interface TokenAnalysisMetrics {
  poolKey: string;
  symbol: string;
  name: string;
  venue: string;
  poolId: string;
  spotPriceAse: number;
  reserveAse: number;
  volume24hAse: number;
  turnoverRatio: number;
  swapCount: number;
  feeBps: number;
  safeMaxOrderAse: number;
  priceChangePct: number | null;
  volatilityPct: number | null;
  rangePositionPct: number | null;
  drawdownFromHighPct: number | null;
  recentBuyCount: number;
  recentSellCount: number;
  buyPressurePct: number | null;
  regime: 'accumulation' | 'uptrend' | 'sideways-high-vol' | 'pullback' | 'thin-liquidity';
}

const PENDING_AI_DRAFT_KEY = 'strata.ai.pendingDraft';

export function savePendingAiBotDraft(draft: AiStrategySuggestion): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(PENDING_AI_DRAFT_KEY, JSON.stringify(draft));
    }
  } catch {
    // ignore storage errors
  }
}

export function consumePendingAiBotDraft(): AiStrategySuggestion | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(PENDING_AI_DRAFT_KEY);
      if (!raw) return null;
      window.sessionStorage.removeItem(PENDING_AI_DRAFT_KEY);
      return JSON.parse(raw) as AiStrategySuggestion;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function parseBotBlueprintFromReply(text: string): {
  cleanText: string;
  blueprint: AiStrategySuggestion | null;
} {
  const match = text.match(/```strata-bot\s*([\s\S]*?)```/i);
  if (!match) return { cleanText: text, blueprint: null };
  const cleanText = text.replace(match[0], '').trim();
  try {
    const parsed = JSON.parse(match[1].trim()) as Partial<AiStrategySuggestion>;
    const def = getStrategyDefinition(String(parsed.templateId || 'dca'));
    const mergedParams: Record<string, string> = {};
    for (const p of def.params) {
      const v = parsed.paramValues?.[p.key];
      mergedParams[p.key] = v != null && String(v).trim() !== '' ? String(v) : p.defaultValue;
    }
    return {
      cleanText,
      blueprint: {
        templateId: def.id,
        poolKey: String(parsed.poolKey || ''),
        symbol: parsed.symbol ? String(parsed.symbol) : undefined,
        venue: parsed.venue ? String(parsed.venue) : undefined,
        entryNote: parsed.entryNote ? String(parsed.entryNote) : undefined,
        horizon: parsed.horizon ? String(parsed.horizon) : undefined,
        paramValues: mergedParams,
        gasEscrowAse: String(parsed.gasEscrowAse || def.defaultEscrowAse),
        rationale: String(parsed.rationale || 'Configured by Strata AI Copilot.'),
      },
    };
  } catch {
    return { cleanText, blueprint: null };
  }
}

export function computeTokenMetrics(
  pool: MarketPool,
  candles: CandleBar[] = [],
  trades: PoolTrade[] = [],
): TokenAnalysisMetrics {
  const reserveAse = Number(pool.reserveNativeWei || '0') / 1e18;
  const volume24hAse = Number(pool.volume24hAse || 0);
  const turnoverRatio = reserveAse > 0 ? volume24hAse / reserveAse : 0;
  const swapCount = Number(pool.swapCount || 0);
  const feeBps = Number(pool.feeBps || 30);
  // 1% of pool ASE reserve per leg keeps price impact < ~1%
  const safeMaxOrderAse = Math.max(0.25, Number((reserveAse * 0.01).toFixed(2)));

  let priceChangePct: number | null = null;
  let volatilityPct: number | null = null;
  let rangePositionPct: number | null = null;
  let drawdownFromHighPct: number | null = null;

  if (candles.length >= 2) {
    const recent = candles.slice(-24);
    const first = recent[0];
    const last = recent[recent.length - 1];
    const high = Math.max(...recent.map((c) => c.high));
    const low = Math.min(...recent.map((c) => c.low));
    if (first.open > 0) {
      priceChangePct = Number((((last.close - first.open) / first.open) * 100).toFixed(2));
    }
    if (low > 0) {
      volatilityPct = Number((((high - low) / low) * 100).toFixed(2));
    }
    if (high > low) {
      rangePositionPct = Number((((pool.priceAsePerToken - low) / (high - low)) * 100).toFixed(1));
    }
    if (high > 0) {
      drawdownFromHighPct = Number((((pool.priceAsePerToken - high) / high) * 100).toFixed(2));
    }
  }

  let recentBuyCount = 0;
  let recentSellCount = 0;
  for (const t of trades.slice(0, 30)) {
    if (t.side === 'buy') recentBuyCount += 1;
    else recentSellCount += 1;
  }
  const totalTrades = recentBuyCount + recentSellCount;
  const buyPressurePct = totalTrades > 0 ? Math.round((recentBuyCount / totalTrades) * 100) : null;

  let regime: TokenAnalysisMetrics['regime'] = 'accumulation';
  if (reserveAse < 25) {
    regime = 'thin-liquidity';
  } else if (drawdownFromHighPct !== null && drawdownFromHighPct <= -5) {
    regime = 'pullback';
  } else if (turnoverRatio >= 0.35 && (volatilityPct === null || volatilityPct >= 4)) {
    regime = 'sideways-high-vol';
  } else if (priceChangePct !== null && priceChangePct >= 5 && (buyPressurePct === null || buyPressurePct >= 55)) {
    regime = 'uptrend';
  }

  return {
    poolKey: `${pool.venue}:${pool.id}`,
    symbol: pool.symbol,
    name: pool.name,
    venue: pool.venue,
    poolId: pool.id,
    spotPriceAse: pool.priceAsePerToken,
    reserveAse: Number(reserveAse.toFixed(2)),
    volume24hAse: Number(volume24hAse.toFixed(2)),
    turnoverRatio: Number(turnoverRatio.toFixed(2)),
    swapCount,
    feeBps,
    safeMaxOrderAse,
    priceChangePct,
    volatilityPct,
    rangePositionPct,
    drawdownFromHighPct,
    recentBuyCount,
    recentSellCount,
    buyPressurePct,
    regime,
  };
}

function findMatchingPools(text: string, pools: MarketPool[]): MarketPool[] {
  const lower = text.toLowerCase();
  const tokens = lower.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2);
  const scored: { pool: MarketPool; score: number }[] = [];

  for (const p of pools) {
    let score = 0;
    const sym = p.symbol.toLowerCase();
    const name = p.name.toLowerCase();
    if (tokens.includes(sym)) score += 100;
    else if (sym.length >= 3 && lower.includes(sym)) score += 60;
    if (name.length >= 4 && lower.includes(name)) score += 40;
    if (lower.includes(p.tokenAddress.toLowerCase())) score += 120;
    if (lower.includes(`#${p.id}`) || lower.includes(`${p.venue}:${p.id}`)) score += 90;
    if (score > 0) {
      const reserve = Number(p.reserveNativeWei || '0') / 1e18;
      scored.push({ pool: p, score: score + Math.min(20, reserve / 100) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.pool);
}

async function fetchPoolMetricsWithTimeout(pool: MarketPool): Promise<TokenAnalysisMetrics> {
  const timeout = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
    Promise.race([p, new Promise<T>((res) => setTimeout(() => res(fallback), 2500))]);

  const [candlesRes, trades] = await Promise.all([
    timeout(fetchPoolCandlesWithFallback(pool).catch(() => ({ candles: [] as CandleBar[] })), { candles: [] as CandleBar[] }),
    timeout(fetchPoolTrades(pool.ammAddress, pool.id).catch(() => []), []),
  ]);
  return computeTokenMetrics(pool, candlesRes.candles, trades);
}

export function recommendBotForToken(
  metrics: TokenAnalysisMetrics,
  userGoal = '',
): AiStrategySuggestion {
  const lower = userGoal.toLowerCase();
  const wantsSell = /\b(sell|exit|take profit|продат|выйти|фикс|тейк|слить)\b/i.test(lower);
  const wantsGrid = /\b(grid|сетк|боковик|диапазон)\b/i.test(lower);
  const wantsDca = /\b(dca|накоп|регуляр|лесенк)\b/i.test(lower);
  const wantsRisk = /\b(stop|protect|risk|стоп|защит|риск)\b/i.test(lower);

  const legAse = Math.min(5, Math.max(0.5, Number((metrics.safeMaxOrderAse * 0.8).toFixed(2))));
  const totalBudget = Number((legAse * 8).toFixed(2));
  const safeTokenLeg =
    metrics.spotPriceAse > 0
      ? Math.max(1, Math.round(legAse / metrics.spotPriceAse))
      : 20;

  if (wantsSell || wantsRisk) {
    if (wantsRisk || metrics.regime === 'uptrend' || (metrics.volatilityPct ?? 0) > 8) {
      return {
        templateId: 'risk-managed',
        poolKey: metrics.poolKey,
        symbol: metrics.symbol,
        venue: metrics.venue,
        entryNote: `Protect position around ${metrics.spotPriceAse.toPrecision(4)} ASE; split exits <= ${legAse} ASE per leg to limit slippage.`,
        horizon: '3–10 days',
        paramValues: {
          budgetToken: String(safeTokenLeg * 4),
          sizeToken: String(safeTokenLeg),
          stopLossPct: '10',
          takeProfitPct: '25',
          maxDrawdownPct: '12',
        },
        gasEscrowAse: '0.2',
        rationale: `Risk-Managed Exit protects ${metrics.symbol} against sudden pullbacks while capturing +25% upside across 3–10 days.`,
      };
    }
    return {
      templateId: 'twap',
      poolKey: metrics.poolKey,
      symbol: metrics.symbol,
      venue: metrics.venue,
      entryNote: `Split exit into slices <= ${legAse} ASE (~${safeTokenLeg} ${metrics.symbol}) so pool impact stays under 1%.`,
      horizon: '1–4 hours',
      paramValues: {
        notionalToken: String(safeTokenLeg * 6),
        slices: '6',
      },
      gasEscrowAse: '0.15',
      rationale: `TWAP Exit spreads the sell across 6 timed slices (30 min total) to avoid moving the ${metrics.reserveAse} ASE pool.`,
    };
  }

  if (wantsGrid || (metrics.regime === 'sideways-high-vol' && !wantsDca)) {
    return {
      templateId: 'grid',
      poolKey: metrics.poolKey,
      symbol: metrics.symbol,
      venue: metrics.venue,
      entryNote: `Enter around current spot ${metrics.spotPriceAse.toPrecision(4)} ASE; requires both ASE and ${metrics.symbol} inventory.`,
      horizon: '7–21 days',
      paramValues: {
        stepPct: metrics.volatilityPct && metrics.volatilityPct > 10 ? '4' : '2.5',
        levels: '4',
        buySizeAse: String(legAse),
        sellSizeToken: String(safeTokenLeg),
      },
      gasEscrowAse: '0.25',
      rationale: `${metrics.symbol} shows active turnover (${metrics.turnoverRatio}x reserve). A 4-level Grid captures spread over 7–21 days.`,
    };
  }

  if (!wantsDca && (metrics.regime === 'pullback' || (metrics.rangePositionPct !== null && metrics.rangePositionPct > 70))) {
    const dev = metrics.rangePositionPct !== null && metrics.rangePositionPct > 75 ? '4' : '3';
    return {
      templateId: 'mean-reversion',
      poolKey: metrics.poolKey,
      symbol: metrics.symbol,
      venue: metrics.venue,
      entryNote:
        metrics.rangePositionPct !== null && metrics.rangePositionPct > 75
          ? `Price is near local high (${metrics.rangePositionPct}% of range) — wait for -${dev}% pullback instead of market buying.`
          : `Enter on -${dev}% dips below rolling average; max ${legAse} ASE per leg (<1% pool depth).`,
      horizon: '5–14 days',
      paramValues: {
        deviationPct: dev,
        buySizeAse: String(legAse),
        totalBudgetAse: String(totalBudget),
        intervalSec: '3600',
      },
      gasEscrowAse: '0.15',
      rationale: `Mean Reversion avoids buying local tops and accumulates ${metrics.symbol} automatically on -${dev}% dips over 5–14 days.`,
    };
  }

  const intervalSec = metrics.reserveAse < 30 ? '14400' : '3600';
  const horizon = intervalSec === '14400' ? '14–30 days' : '7–14 days';
  return {
    templateId: 'dca',
    poolKey: metrics.poolKey,
    symbol: metrics.symbol,
    venue: metrics.venue,
    entryNote: `Start DCA now with ${legAse} ASE per leg (<= 1% of ${metrics.reserveAse} ASE pool reserve) to minimize slippage.`,
    horizon,
    paramValues: {
      buySizeAse: String(legAse),
      totalBudgetAse: String(totalBudget),
      intervalSec,
    },
    gasEscrowAse: '0.15',
    rationale: `DCA smooths entry into ${metrics.symbol} (${metrics.reserveAse} ASE liquidity, ${metrics.volume24hAse} ASE 24h vol) over ${horizon}.`,
  };
}

export async function answerWithLocalQuantEngine(
  promptText: string,
  pools: MarketPool[],
): Promise<string> {
  const isRu = /[а-яА-ЯёЁ]/.test(promptText);
  if (pools.length === 0) {
    return isRu
      ? 'Пулы ещё загружаются или недоступны. Откройте вкладку Markets или повторите запрос через пару секунд.'
      : 'Live pools are still loading or unavailable. Try again in a moment.';
  }

  const matched = findMatchingPools(promptText, pools);
  const targetPool =
    matched[0] ||
    [...pools].sort((a, b) => (b.volume24hAse || 0) - (a.volume24hAse || 0))[0];

  const metrics = await fetchPoolMetricsWithTimeout(targetPool);
  const rec = recommendBotForToken(metrics, promptText);
  const def = getStrategyDefinition(rec.templateId);

  const lines = isRu
    ? [
        `📊 **Анализ токена ${metrics.symbol}** (${metrics.venue === 'auras' ? 'Auras AMM' : 'AseDex'} · Pool #${metrics.poolId})`,
        `• Спот: \`${metrics.spotPriceAse.toPrecision(5)} ASE\` | Ликвидность: \`${metrics.reserveAse} ASE\` | Объём 24ч: \`${metrics.volume24hAse} ASE\` (оборот ${metrics.turnoverRatio}x)`,
        metrics.priceChangePct !== null
          ? `• Динамика: \`${metrics.priceChangePct > 0 ? '+' : ''}${metrics.priceChangePct}%\` | Волатильность: \`${metrics.volatilityPct}%\` | Позиция в диапазоне: \`${metrics.rangePositionPct ?? '—'}%\``
          : `• Сделок в пуле: \`${metrics.swapCount}\` | Безопасный размер ордера (<1% пула): до \`${metrics.safeMaxOrderAse} ASE\``,
        metrics.buyPressurePct !== null
          ? `• Давление покупателей: \`${metrics.buyPressurePct}%\` (${metrics.recentBuyCount} покупок / ${metrics.recentSellCount} продаж)`
          : '',
        '',
        `🎯 **Оптимальный вход:** ${rec.entryNote}`,
        `🤖 **Рекомендуемый бот:** ${def.name} · **Срок:** ${rec.horizon}`,
        `💡 ${rec.rationale}`,
      ]
    : [
        `📊 **${metrics.symbol} Token Analysis** (${metrics.venue === 'auras' ? 'Auras AMM' : 'AseDex'} · Pool #${metrics.poolId})`,
        `• Spot: \`${metrics.spotPriceAse.toPrecision(5)} ASE\` | Liquidity: \`${metrics.reserveAse} ASE\` | 24h Vol: \`${metrics.volume24hAse} ASE\` (${metrics.turnoverRatio}x turnover)`,
        metrics.priceChangePct !== null
          ? `• Change: \`${metrics.priceChangePct > 0 ? '+' : ''}${metrics.priceChangePct}%\` | Volatility: \`${metrics.volatilityPct}%\` | Range pos: \`${metrics.rangePositionPct ?? '—'}%\``
          : `• Swaps: \`${metrics.swapCount}\` | Safe leg size (<1% pool): up to \`${metrics.safeMaxOrderAse} ASE\``,
        metrics.buyPressurePct !== null
          ? `• Buy pressure: \`${metrics.buyPressurePct}%\` (${metrics.recentBuyCount} buys / ${metrics.recentSellCount} sells)`
          : '',
        '',
        `🎯 **Optimal Entry:** ${rec.entryNote}`,
        `🤖 **Recommended Bot:** ${def.name} · **Horizon:** ${rec.horizon}`,
        `💡 ${rec.rationale}`,
      ];

  return `${lines.filter(Boolean).join('\n')}\n\n\`\`\`strata-bot\n${JSON.stringify(rec, null, 2)}\n\`\`\``;
}

export async function suggestStrategyWithAi(
  userGoal: string,
  pools: MarketPool[],
  overrideConfig?: AiConfig,
): Promise<AiStrategySuggestion> {
  const matchedByGoal = findMatchingPools(userGoal, pools);
  const candidatePool = matchedByGoal[0] || pools[0];
  const metrics = candidatePool ? await fetchPoolMetricsWithTimeout(candidatePool) : null;
  const quantBaseline = metrics ? recommendBotForToken(metrics, userGoal) : null;

  if (!isAiConfigured(overrideConfig) && quantBaseline) {
    return quantBaseline;
  }

  const templatesDesc = STRATEGIES.filter((s) => s.id !== 'custom').map((s) => ({
    id: s.id,
    name: s.name,
    defaultEscrowAse: s.defaultEscrowAse,
    params: s.params.map((p) => ({
      key: p.key,
      label: p.label,
      defaultValue: p.defaultValue,
      options: p.options?.map((o) => `${o.value} (${o.label})`),
    })),
  }));

  const poolList = Array.from(new Set([...matchedByGoal, ...pools])).slice(0, 30);
  const poolsDesc = poolList.map((p) => ({
    poolKey: `${p.venue}:${p.id}`,
    symbol: p.symbol,
    venue: p.venue,
    priceAsePerToken: p.priceAsePerToken,
    reserveAse: Number((Number(p.reserveNativeWei || '0') / 1e18).toFixed(2)),
    volume24hAse: Number((p.volume24hAse || 0).toFixed(2)),
  }));

  const prompt = `User goal: "${userGoal}"

Available templates:
${JSON.stringify(templatesDesc)}

Matched token metrics & quant baseline:
${JSON.stringify({ metrics, quantBaseline })}

Available live pools:
${JSON.stringify(poolsDesc)}

Return ONLY valid JSON (no markdown fences) matching:
{
  "templateId": "<one of template ids>",
  "poolKey": "<matching poolKey from available pools>",
  "paramValues": { "<paramKey>": "<string value>" },
  "gasEscrowAse": "<string number >= template min>",
  "entryNote": "<1 sentence on optimal entry price/timing & safe leg size>",
  "horizon": "<recommended bot duration e.g. 7–14 days>",
  "rationale": "<2-3 sentences in the exact same language as User goal explaining why these parameters fit, optimal entry, and horizon>"
}`;

  try {
    const raw = await askAiCopilot([{ role: 'user', content: prompt }], undefined, overrideConfig);
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<AiStrategySuggestion>;
    const def = getStrategyDefinition(String(parsed.templateId || 'dca'));
    const mergedParams: Record<string, string> = {};
    for (const p of def.params) {
      const v = parsed.paramValues?.[p.key];
      mergedParams[p.key] = v != null && String(v).trim() !== '' ? String(v) : p.defaultValue;
    }
    const matchedPool =
      pools.find((p) => `${p.venue}:${p.id}` === parsed.poolKey) || candidatePool || pools[0];
    return {
      templateId: def.id,
      poolKey: matchedPool ? `${matchedPool.venue}:${matchedPool.id}` : String(parsed.poolKey || ''),
      symbol: matchedPool?.symbol,
      venue: matchedPool?.venue,
      entryNote: parsed.entryNote ? String(parsed.entryNote) : quantBaseline?.entryNote,
      horizon: parsed.horizon ? String(parsed.horizon) : quantBaseline?.horizon,
      paramValues: mergedParams,
      gasEscrowAse: String(parsed.gasEscrowAse || def.defaultEscrowAse),
      rationale: String(parsed.rationale || 'Strategy parameters configured.'),
    };
  } catch (err) {
    if (quantBaseline) return quantBaseline;
    throw err;
  }
}

export function buildBotDiagnosticContext(
  snap: OnChainStrategySnapshot,
  pool: MarketPool | null,
): string {
  const def = getStrategyDefinition(snap.template);
  const runs = getStrategyRuns(snap.rawStatus, snap.cronJob);
  const trades = getStrategyTradesCount(snap);
  const pnl = pool ? computeStrategyPnl(snap, pool.priceAsePerToken, pool.decimals) : null;
  return JSON.stringify(
    {
      contractAddress: snap.address,
      template: snap.template,
      templateName: def.name,
      venue: snap.venueName,
      poolSymbol: pool?.symbol || 'Unknown',
      currentSpotPriceAse: pool?.priceAsePerToken ?? null,
      status: snap.status,
      stopped: snap.stopped,
      cronChecks: runs,
      executedTrades: trades,
      contractAseBalance: formatAseAmount(snap.contractAseBalanceWei, 4),
      contractTokenBalanceWei: snap.contractTokenBalanceWei,
      cronEscrowAse: snap.cronJob ? formatAseAmount(snap.cronJob.escrow, 4) : null,
      cronIntervalSec: snap.rawConfig.intervalSec || snap.cronJob?.intervalSec || null,
      pnl: pnl?.hasTrades ? { pnlAse: pnl.pnlAse, pnlPct: pnl.pnlPct } : 'No trades yet',
      rawConfig: snap.rawConfig,
      rawStatus: snap.rawStatus,
    },
    null,
    2,
  );
}

export function buildPortfolioDiagnosticContext(
  snapshots: OnChainStrategySnapshot[],
  pools: MarketPool[],
): string {
  const items = snapshots.slice(0, 15).map((snap) => {
    const pool =
      pools.find(
        (p) =>
          p.id === snap.poolId &&
          p.tokenAddress.toLowerCase() === snap.tokenAddress.toLowerCase(),
      ) || null;
    return {
      address: snap.address,
      template: snap.template,
      pair: pool ? `${pool.symbol}/ASE (${snap.venueName})` : `Pool#${snap.poolId}`,
      spotAse: pool?.priceAsePerToken ?? null,
      status: snap.status,
      checks: getStrategyRuns(snap.rawStatus, snap.cronJob),
      trades: getStrategyTradesCount(snap),
      contractAse: formatAseAmount(snap.contractAseBalanceWei, 4),
      escrowAse: snap.cronJob ? formatAseAmount(snap.cronJob.escrow, 4) : '0',
      rawConfig: snap.rawConfig,
      rawStatus: snap.rawStatus,
    };
  });
  return JSON.stringify({ botsCount: snapshots.length, bots: items }, null, 2);
}

/** Extract ase1... or 0x...40-hex addresses mentioned in user text. */
export function extractAddressesFromText(text: string): string[] {
  const matches = text.match(/(?:ase1[a-z0-9]{10,}|0x[a-fA-F0-9]{40})/gi) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    if (isValidAddress(m)) {
      unique.add(toAse1(m));
    }
  }
  return Array.from(unique);
}

/**
 * MCP-style live on-chain context builder: queries Asentum RPC + Explorer
 * for chain status, account details, recent txs, discovered bot contracts,
 * and live DEX pools for either an address mentioned in chat or the connected wallet.
 */
export async function buildAsentumLiveContext(options: {
  promptText: string;
  connectedAddress: string | null;
  trackedStrategyAddresses: string[];
  pools: MarketPool[];
}): Promise<string> {
  const mentioned = extractAddressesFromText(options.promptText);
  const targetAddress = mentioned[0] || options.connectedAddress;

  const [headsRes, accountRes, txsRes] = await Promise.allSettled([
    fetchHeads(),
    targetAddress ? fetchAccountDetails(targetAddress) : Promise.resolve(null),
    targetAddress ? fetchAddressTxs(targetAddress, 50) : Promise.resolve([]),
  ]);

  const heads = headsRes.status === 'fulfilled' ? headsRes.value : null;
  const account = accountRes.status === 'fulfilled' ? accountRes.value : null;
  const txs = txsRes.status === 'fulfilled' ? txsRes.value : [];

  const isContract = Boolean(
    account?.codeHash && !/^0x0+$/i.test(account.codeHash) && !/^0+$/i.test(account.codeHash),
  );

  const candidateContracts = new Set<string>();
  if (!mentioned[0]) {
    for (const addr of options.trackedStrategyAddresses) {
      if (isValidAddress(addr)) candidateContracts.add(toAse1(addr));
    }
  }
  if (isContract && targetAddress) {
    candidateContracts.add(toAse1(targetAddress));
  }
  for (const tx of txs) {
    if (tx.contract_created && isValidAddress(tx.contract_created)) {
      candidateContracts.add(toAse1(tx.contract_created));
    }
  }
  for (const addr of mentioned.slice(1)) {
    candidateContracts.add(addr);
  }

  const contractList = Array.from(candidateContracts).slice(0, 12);
  const snapResults = await Promise.allSettled(
    contractList.map((addr) =>
      inspectOnChainStrategy(addr, { includeEvents: false, includeSource: false }),
    ),
  );
  const snaps: OnChainStrategySnapshot[] = snapResults
    .filter((r): r is PromiseFulfilledResult<OnChainStrategySnapshot> => r.status === 'fulfilled')
    .map((r) => r.value);

  let inspectedContractSource: string | null = null;
  if (isContract && targetAddress && snaps.length === 0) {
    inspectedContractSource = await fetchContractSource(targetAddress).catch(() => null);
  }

  const matchedPools = findMatchingPools(options.promptText, options.pools).slice(0, 2);
  const matchedTokenAnalysis = await Promise.all(
    matchedPools.map(async (pool) => {
      const metrics = await fetchPoolMetricsWithTimeout(pool);
      return {
        metrics,
        quantRecommendation: recommendBotForToken(metrics, options.promptText),
      };
    }),
  );

  const payload: Record<string, unknown> = {
    chain: heads
      ? {
          chainId: 1423,
          tipBlock: Number(heads.tip),
          finalizedBlock: Number(heads.finalized),
          finalityLag: Number(heads.tip) - Number(heads.finalized),
        }
      : { chainId: 1423 },
    targetWallet: targetAddress
      ? {
          ase1: toAse1(targetAddress),
          hex: toHexAddress(targetAddress),
          balanceAse: account?.balance ? formatAseAmount(account.balance, 4) : '0',
          nonce: account?.nonce ?? null,
          isContract,
          recentTxCount: txs.length,
          recentTxs: txs.slice(0, 8).map((t) => ({
            hash: t.hash,
            method: t.method || (t.contract_created ? 'deploy' : 'transfer/call'),
            status: t.status,
            to: t.to_addr ? toAse1(t.to_addr) : null,
            contractCreated: t.contract_created ? toAse1(t.contract_created) : null,
            timestamp: t.timestamp,
          })),
        }
      : null,
    bots: snaps.map((snap) => {
      const pool =
        options.pools.find(
          (p) =>
            p.id === snap.poolId &&
            p.tokenAddress.toLowerCase() === snap.tokenAddress.toLowerCase(),
        ) || null;
      return {
        address: snap.address,
        template: snap.template,
        pair: pool ? `${pool.symbol}/ASE (${snap.venueName})` : `Pool#${snap.poolId}`,
        spotAse: pool?.priceAsePerToken ?? null,
        status: snap.status,
        stopped: snap.stopped,
        cronChecks: getStrategyRuns(snap.rawStatus, snap.cronJob),
        executedTrades: getStrategyTradesCount(snap),
        contractAse: formatAseAmount(snap.contractAseBalanceWei, 4),
        escrowAse: snap.cronJob ? formatAseAmount(snap.cronJob.escrow, 4) : '0',
        rawConfig: snap.rawConfig,
        rawStatus: snap.rawStatus,
      };
    }),
    livePoolsCount: options.pools.length,
    matchedTokenAnalysis,
    topPools: [...options.pools]
      .sort((a, b) => Number(BigInt(b.reserveNativeWei || '0') - BigInt(a.reserveNativeWei || '0')))
      .slice(0, 15)
      .map((p) => ({
        poolKey: `${p.venue}:${p.id}`,
        symbol: p.symbol,
        venue: p.venue,
        poolId: p.id,
        priceAse: p.priceAsePerToken,
        reserveAse: Number((Number(p.reserveNativeWei || '0') / 1e18).toFixed(2)),
        volume24hAse: Number((p.volume24hAse || 0).toFixed(2)),
        swapCount: Number(p.swapCount || 0),
      })),
  };

  if (inspectedContractSource) {
    payload.contractSourcePreview = inspectedContractSource.slice(0, 2500);
  }

  return JSON.stringify(payload, null, 2);
}

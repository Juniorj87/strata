import { formatAseAmount } from './asentum';
import { MarketPool } from './venues';
import {
  computeStrategyPnl,
  getStrategyDefinition,
  getStrategyRuns,
  getStrategyTradesCount,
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
- External AI agents can also connect directly to Asentum via MCP: \`npx -y @asentum/mcp\` (supports Claude Code, Cursor, Codex, Gemini CLI, Windsurf, Cline, Zed, OpenClaw; read/simulate/validate need no key).

STRATA 9 strategy templates & capital model:
1. dca: Recurring ASE -> Token buy every intervalSec. Holds ASE trading capital + Cron Gas Escrow.
2. grid: Two-sided inventory grid around center price (±stepBps). Holds both ASE and Token + Gas Escrow.
3. twap: Sells Token -> ASE in equal slices every 300s. Holds Token + Gas Escrow (0 trading ASE).
4. momentum-signal: Signal-only TWAP drift detector. Holds 0 trading ASE/Tokens, only Gas Escrow (never executes swaps).
5. momentum-trader: Sells Token -> ASE when TWAP rises >= thresholdBps. First tick >= 5 min (warmup, then baseline, trades from tick 3+).
6. mean-reversion: Buys Token with ASE when spot drops >= deviationBps below rolling referencePrice.
7. limit-exit: Take-Profit trigger selling Token -> ASE once spot >= targetPrice. First tick >= 5 min.
8. risk-managed: Stop-Loss / Take-Profit / Max Drawdown exit selling Token -> ASE. First tick >= 5 min.
9. scale: Price-triggered sell ladder selling Token -> ASE across N levels up to +targetUpsidePct. First tick >= 5 min.

Important UX/Diagnostic rules:
- Always distinguish Cron Checks (ticks) from Executed Trades (legs/swaps). A bot with 50 checks and 0 trades is healthy and waiting for its price trigger!
- Always distinguish Contract Trading ASE (capital for buys) from Cron Gas Escrow (gas for cron ticks). Token-selling bots intentionally have 0 Contract ASE.
- Never invent on-chain numbers not present in the provided context. Reply in the same language as the user (Russian or English), concisely and practically.`;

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
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
}

export async function suggestStrategyWithAi(
  userGoal: string,
  pools: MarketPool[],
  overrideConfig?: AiConfig,
): Promise<AiStrategySuggestion> {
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

  const poolsDesc = pools.slice(0, 30).map((p) => ({
    poolKey: `${p.venue}:${p.id}`,
    symbol: p.symbol,
    venue: p.venue,
    priceAsePerToken: p.priceAsePerToken,
    reserveAse: Number(p.reserveNativeWei || '0') / 1e18,
  }));

  const prompt = `User goal: "${userGoal}"

Available templates:
${JSON.stringify(templatesDesc)}

Available live pools (top 30):
${JSON.stringify(poolsDesc)}

Return ONLY valid JSON (no markdown fences) matching:
{
  "templateId": "<one of template ids>",
  "poolKey": "<matching poolKey from available pools>",
  "paramValues": { "<paramKey>": "<string value>" },
  "gasEscrowAse": "<string number >= template min>",
  "rationale": "<2-3 sentences in user's language explaining why these parameters fit and what triggers trades>"
}`;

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
    pools.find((p) => `${p.venue}:${p.id}` === parsed.poolKey) || pools[0];
  return {
    templateId: def.id,
    poolKey: matchedPool ? `${matchedPool.venue}:${matchedPool.id}` : String(parsed.poolKey || ''),
    paramValues: mergedParams,
    gasEscrowAse: String(parsed.gasEscrowAse || def.defaultEscrowAse),
    rationale: String(parsed.rationale || 'Strategy parameters configured.'),
  };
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

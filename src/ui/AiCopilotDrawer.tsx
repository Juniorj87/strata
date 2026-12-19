import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Clock, Loader2, Send, Settings, Sparkles, Target, Trash2, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import {
  AI_PROVIDER_PRESETS,
  AiChatMessage,
  AiConfig,
  AiProviderId,
  AiStrategySuggestion,
  answerWithLocalQuantEngine,
  askAiCopilot,
  buildAsentumLiveContext,
  extractAddressesFromText,
  getAiConfig,
  isAiConfigured,
  parseBotBlueprintFromReply,
  savePendingAiBotDraft,
  setAiConfig,
} from '../lib/aiCopilot';
import { getStrategyDefinition } from '../lib/strategies';
import { isAppSubdomain } from '../lib/domains';
import { fetchLivePools, MarketPool } from '../lib/venues';

export function openAiCopilotDrawer(prefillPrompt?: string): void {
  window.dispatchEvent(
    new CustomEvent('strata:open-ai', { detail: { prompt: prefillPrompt || '' } }),
  );
}

export function AiCopilotDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { address, strategies } = useWallet();
  const [cfg, setCfg] = useState<AiConfig>(() => getAiConfig());
  const [configured, setConfigured] = useState(() => isAiConfigured());
  const [showSetup, setShowSetup] = useState(false);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const latest = getAiConfig();
      setCfg(latest);
      const ok = isAiConfigured(latest);
      setConfigured(ok);
    }
  }, [open]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt) setInput(detail.prompt);
    };
    window.addEventListener('strata:open-ai', onOpen);
    return () => window.removeEventListener('strata:open-ai', onOpen);
  }, []);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading]);

  if (!open) return null;

  const handleSaveQuickKey = (e: React.FormEvent) => {
    e.preventDefault();
    const next: AiConfig = {
      ...cfg,
      apiKey: cfg.apiKey.trim(),
      model: cfg.model.trim() || AI_PROVIDER_PRESETS[cfg.provider].defaultModel,
      baseUrl: cfg.baseUrl.trim() || AI_PROVIDER_PRESETS[cfg.provider].defaultBaseUrl,
    };
    setAiConfig(next);
    setCfg(next);
    const ok = isAiConfigured(next);
    setConfigured(ok);
    if (ok) {
      setShowSetup(false);
      setError('');
    }
  };

  const handleLaunchBlueprint = (blueprint: AiStrategySuggestion) => {
    savePendingAiBotDraft(blueprint);
    window.dispatchEvent(new CustomEvent('strata:apply-ai-draft', { detail: blueprint }));
    onClose();
    navigate(isAppSubdomain() ? '/create' : '/app');
  };

  const sendPrompt = async (text: string, includeLiveBots = false) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setError('');
    const nextHistory: AiChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const hasAiKey = isAiConfigured();
      if (!hasAiKey) {
        const pools: MarketPool[] = await fetchLivePools().catch(() => []);
        const reply = await answerWithLocalQuantEngine(trimmed, pools);
        setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
        return;
      }

      let contextBlock: string | undefined;
      const hasAddressInMsg = extractAddressesFromText(trimmed).length > 0;
      const looksLikeChainOrBotQuery =
        includeLiveBots ||
        hasAddressInMsg ||
        Boolean(address) ||
        /bot|trade|pnl|escrow|wallet|pool|chain|block|tx|why|create|entry|token|dca|grid|twap|horizon|почему|бот|сдел|торг|кошел|баланс|пул|проверь|статус|создай|сделай|вход|токен|срок|метрик|анализ/i.test(
          trimmed,
        );

      if (looksLikeChainOrBotQuery) {
        const pools: MarketPool[] = await fetchLivePools().catch(() => []);
        contextBlock = await buildAsentumLiveContext({
          promptText: trimmed,
          connectedAddress: address,
          trackedStrategyAddresses: strategies.map((s) => s.address),
          pools,
        });
      }

      const reply = await askAiCopilot(nextHistory, contextBlock);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      const isOverloaded = /high demand|rate limit|429|503|overloaded|quota/i.test(msg);
      setError(
        isOverloaded
          ? `${msg} Tip: retry in a few seconds or switch to Groq / OpenRouter in Settings.`
          : msg,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-black/15 bg-[#F7F5F0] text-[#111214] shadow-2xl dark:border-white/15 dark:bg-[#111210] dark:text-[#F2EFE9]"
        onClick={(e) => e.stopPropagation()}
        aria-label="Strata AI Copilot"
      >
        <div className="flex items-center justify-between border-b border-black/10 px-4 py-3.5 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#D9481F]" />
            <div>
              <div className="font-display text-sm font-semibold">STRATA AI Copilot</div>
              <div className="text-[11px] text-[#57585C] dark:text-neutral-400">
                {configured ? `${AI_PROVIDER_PRESETS[cfg.provider].label} · ${cfg.model}` : 'Built-in Quant Engine · Optional BYOK'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowSetup((s) => !s)}
              className="p-1.5 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
              title="Configure AI Key"
            >
              <Settings className="h-4 w-4" />
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="p-1.5 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
                title="Clear chat"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#57585C] hover:text-[#111214] dark:text-neutral-400 dark:hover:text-white"
              aria-label="Close AI Copilot"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showSetup && (
          <form
            onSubmit={handleSaveQuickKey}
            className="border-b border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#1A1A17] space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Bring Your Own Key (stored locally)</span>
              <Link to="/app/settings" onClick={onClose} className="text-[11px] text-[#D9481F] hover:underline">
                Full settings
              </Link>
            </div>
            <select
              value={cfg.provider}
              onChange={(e) => {
                const provider = e.target.value as AiProviderId;
                const p = AI_PROVIDER_PRESETS[provider];
                setCfg((prev) => ({
                  ...prev,
                  provider,
                  model: p.defaultModel,
                  baseUrl: p.defaultBaseUrl,
                }));
              }}
              className="w-full border border-black/15 bg-[#F7F5F0] px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#111210]"
            >
              {Object.values(AI_PROVIDER_PRESETS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              type="password"
              value={cfg.apiKey}
              onChange={(e) => setCfg((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder={`${AI_PROVIDER_PRESETS[cfg.provider].keyPlaceholder} (${AI_PROVIDER_PRESETS[cfg.provider].freeTierHint})`}
              className="w-full border border-black/15 bg-[#F7F5F0] px-2.5 py-1.5 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
            />
            <button
              type="submit"
              className="w-full bg-[#D9481F] py-1.5 text-xs font-medium text-white hover:bg-[#BD3B16]"
            >
              Save Key in Browser
            </button>
          </form>
        )}

        <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 && (
            <div className="space-y-3 text-xs text-[#57585C] dark:text-neutral-400">
              <p>
                Ask me to analyze any token&apos;s liquidity, volume, volatility &amp; optimal entry, recommend the best bot &amp; duration, and draft it for 1-click launch.
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => sendPrompt('Проанализируй самый активный токен: дай оптимальный вход, подходящего бота и на какой срок его запускать.', true)}
                  className="border border-[#D9481F]/40 bg-[#D9481F]/5 px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:bg-[#D9481F]/10 dark:text-[#F2EFE9]"
                >
                  Analyze top token → optimal entry, bot &amp; horizon
                </button>
                <button
                  type="button"
                  onClick={() => sendPrompt('Check all my active bots: why are some not trading yet, and should I change anything?', true)}
                  className="border border-black/15 bg-white px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  Diagnose my bots — why no trades yet?
                </button>
                <button
                  type="button"
                  onClick={() => sendPrompt('Explain the difference between Contract ASE, Token Balance, and Gas Escrow in plain English.', false)}
                  className="border border-black/15 bg-white px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  Explain Contract ASE vs Gas Escrow
                </button>
              </div>
            </div>
          )}

          {messages.map((m, idx) => {
            if (m.role === 'user') {
              return (
                <div
                  key={idx}
                  className="ml-6 border border-[#D9481F]/30 bg-[#D9481F]/10 p-3 text-xs whitespace-pre-wrap leading-relaxed text-[#111214] dark:text-[#F2EFE9]"
                >
                  {m.content}
                </div>
              );
            }
            const { cleanText, blueprint } = parseBotBlueprintFromReply(m.content);
            const blueprintDef = blueprint ? getStrategyDefinition(blueprint.templateId) : null;
            return (
              <div
                key={idx}
                className="mr-4 border border-black/10 bg-white p-3 text-xs leading-relaxed text-[#111214] dark:border-white/10 dark:bg-[#1A1A17] dark:text-[#F2EFE9] space-y-3"
              >
                <div className="whitespace-pre-wrap">{cleanText}</div>
                {blueprint && blueprintDef && (
                  <div className="border border-[#D9481F]/35 bg-[#F7F5F0] p-3 dark:bg-[#111210] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[#D9481F]">
                        <Bot className="h-3.5 w-3.5" />
                        <span>{blueprintDef.name}</span>
                        {blueprint.symbol && (
                          <span className="font-mono text-[#111214] dark:text-[#F2EFE9]">
                            · {blueprint.symbol}/ASE
                          </span>
                        )}
                      </div>
                      {blueprint.horizon && (
                        <span className="inline-flex items-center gap-1 bg-black/5 px-2 py-0.5 font-mono text-[10px] text-[#57585C] dark:bg-white/10 dark:text-neutral-300">
                          <Clock className="h-3 w-3" />
                          {blueprint.horizon}
                        </span>
                      )}
                    </div>

                    {blueprint.entryNote && (
                      <div className="flex items-start gap-1.5 text-[11px] text-[#57585C] dark:text-neutral-300">
                        <Target className="h-3.5 w-3.5 shrink-0 text-[#D9481F] mt-0.5" />
                        <span>{blueprint.entryNote}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(blueprint.paramValues).map(([k, v]) => (
                        <span
                          key={k}
                          className="border border-black/10 bg-white px-2 py-0.5 font-mono text-[10px] dark:border-white/10 dark:bg-[#1A1A17]"
                        >
                          {k}: {v}
                        </span>
                      ))}
                      <span className="border border-black/10 bg-white px-2 py-0.5 font-mono text-[10px] dark:border-white/10 dark:bg-[#1A1A17]">
                        escrow: {blueprint.gasEscrowAse} ASE
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLaunchBlueprint(blueprint)}
                      className="flex w-full items-center justify-center gap-1.5 bg-[#D9481F] px-3 py-2 text-xs font-medium text-white hover:bg-[#BD3B16]"
                    >
                      <span>Create &amp; Launch Bot in Studio</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="mr-4 flex items-center gap-2 border border-black/10 bg-white p-3 text-xs text-[#57585C] dark:border-white/10 dark:bg-[#1A1A17] dark:text-neutral-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D9481F]" />
              <span>Analyzing on-chain state…</span>
            </div>
          )}

          {error && (
            <div className="border border-[#C22727]/30 bg-[#C22727]/10 p-3 text-xs text-[#C22727] dark:text-red-400">
              {error}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="border-t border-black/10 bg-white p-3 dark:border-white/10 dark:bg-[#1A1A17]"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AI about your bots or Asentum…"
              className="flex-1 border border-black/15 bg-[#F7F5F0] px-3 py-2 text-xs focus:outline-none dark:border-white/15 dark:bg-[#111210]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center bg-[#D9481F] p-2 text-white hover:bg-[#BD3B16] disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Settings, Sparkles, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useWallet } from '../context/WalletContext';
import {
  AI_PROVIDER_PRESETS,
  AiChatMessage,
  AiConfig,
  AiProviderId,
  askAiCopilot,
  buildPortfolioDiagnosticContext,
  getAiConfig,
  isAiConfigured,
  setAiConfig,
} from '../lib/aiCopilot';
import { inspectOnChainStrategy, OnChainStrategySnapshot } from '../lib/strategies';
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
  const { address, strategies } = useWallet();
  const [cfg, setCfg] = useState<AiConfig>(() => getAiConfig());
  const [configured, setConfigured] = useState(() => isAiConfigured());
  const [showSetup, setShowSetup] = useState(() => !isAiConfigured());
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
      if (!ok) setShowSetup(true);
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

  const sendPrompt = async (text: string, includeLiveBots = false) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    if (!isAiConfigured()) {
      setShowSetup(true);
      setError('Add your free-tier API key first.');
      return;
    }

    setError('');
    const nextHistory: AiChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      let contextBlock: string | undefined;
      if (includeLiveBots || /bot|trade|pnl|escrow|why|почему|бот|сдел|торг/i.test(trimmed)) {
        const [poolsRes, snapsRes] = await Promise.allSettled([
          fetchLivePools(),
          Promise.allSettled(
            strategies
              .slice(0, 12)
              .map((s) => inspectOnChainStrategy(s.address, { includeEvents: false, includeSource: false })),
          ),
        ]);
        const pools: MarketPool[] = poolsRes.status === 'fulfilled' ? poolsRes.value : [];
        const snaps: OnChainStrategySnapshot[] =
          snapsRes.status === 'fulfilled'
            ? snapsRes.value
                .filter((r): r is PromiseFulfilledResult<OnChainStrategySnapshot> => r.status === 'fulfilled')
                .map((r) => r.value)
            : [];
        contextBlock = buildPortfolioDiagnosticContext(snaps, pools);
        if (address) {
          contextBlock = `Wallet: ${address}\n${contextBlock}`;
        }
      }

      const reply = await askAiCopilot(nextHistory, contextBlock);
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI request failed.');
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
                {configured ? `${AI_PROVIDER_PRESETS[cfg.provider].label} · ${cfg.model}` : 'BYOK · Free tier supported'}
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
                Ask anything about your live bots, why a strategy hasn&apos;t traded yet, pool prices, Gas Escrow, or Asentum Hardened JS &amp; MCP.
              </p>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => sendPrompt('Проверь все мои активные боты: почему какие-то не торгуют и что нужно поменять?', true)}
                  className="border border-black/15 bg-white px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  Diagnose my bots (почему не торгуют?)
                </button>
                <button
                  type="button"
                  onClick={() => sendPrompt('Объясни разницу между Contract ASE, Token Balance и Gas Escrow в Strata.', false)}
                  className="border border-black/15 bg-white px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  Explain Contract ASE vs Gas Escrow
                </button>
                <button
                  type="button"
                  onClick={() => sendPrompt('Как подключить внешнего AI-агента к Asentum через @asentum/mcp?', false)}
                  className="border border-black/15 bg-white px-3 py-2 text-left text-xs font-medium text-[#111214] hover:border-[#D9481F] dark:border-white/15 dark:bg-[#1A1A17] dark:text-[#F2EFE9]"
                >
                  How to connect @asentum/mcp to Claude / Cursor
                </button>
              </div>
            </div>
          )}

          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`border p-3 text-xs whitespace-pre-wrap leading-relaxed ${
                m.role === 'user'
                  ? 'ml-6 border-[#D9481F]/30 bg-[#D9481F]/10 text-[#111214] dark:text-[#F2EFE9]'
                  : 'mr-4 border-black/10 bg-white text-[#111214] dark:border-white/10 dark:bg-[#1A1A17] dark:text-[#F2EFE9]'
              }`}
            >
              {m.content}
            </div>
          ))}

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

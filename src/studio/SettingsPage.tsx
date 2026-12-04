import React, { useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Moon, RotateCcw, Sparkles, Sun, Upload, XCircle } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import {
  AI_PROVIDER_PRESETS,
  AiConfig,
  AiProviderId,
  askAiCopilot,
  getAiConfig,
  setAiConfig,
} from '../lib/aiCopilot';
import {
  CHAIN_ID,
  DEFAULT_RPC_URL,
  EXPLORER_URL,
  fetchHeads,
  getConfiguredRpcUrl,
  isValidAddress,
  setConfiguredRpcUrl,
  toAse1,
} from '../lib/asentum';

export function SettingsPage() {
  const { theme, toggleTheme } = useTheme();
  const { mode, address, strategies, addTrackedStrategy, heads } = useWallet();

  const [rpcInput, setRpcInput] = useState(getConfiguredRpcUrl());
  const [rpcStatus, setRpcStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingRpc, setTestingRpc] = useState(false);
  const [importMessage, setImportMessage] = useState('');

  const [aiCfg, setAiCfg] = useState<AiConfig>(() => getAiConfig());
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingAi, setTestingAi] = useState(false);

  const handleAiProviderChange = (provider: AiProviderId) => {
    const preset = AI_PROVIDER_PRESETS[provider];
    setAiCfg((prev) => ({
      ...prev,
      provider,
      model: preset.defaultModel,
      baseUrl: preset.defaultBaseUrl,
    }));
    setAiStatus(null);
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiStatus(null);
    const cleaned: AiConfig = {
      ...aiCfg,
      apiKey: aiCfg.apiKey.trim(),
      model: aiCfg.model.trim() || AI_PROVIDER_PRESETS[aiCfg.provider].defaultModel,
      baseUrl: aiCfg.baseUrl.trim() || AI_PROVIDER_PRESETS[aiCfg.provider].defaultBaseUrl,
    };
    setAiConfig(cleaned);
    if (cleaned.provider !== 'custom' && !cleaned.apiKey) {
      setAiStatus({ ok: true, message: 'Cleared API key from browser storage.' });
      return;
    }
    setTestingAi(true);
    try {
      const reply = await askAiCopilot(
        [{ role: 'user', content: 'Reply with exactly: OK' }],
        undefined,
        cleaned,
      );
      setAiStatus({ ok: true, message: `Connected and saved (${cleaned.model}). Reply: ${reply.slice(0, 40)}` });
    } catch (err) {
      setAiStatus({
        ok: false,
        message: `Saved locally, but test failed: ${err instanceof Error ? err.message : 'network error'}`,
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleSaveRpc = async (e: React.FormEvent) => {
    e.preventDefault();
    setRpcStatus(null);
    const trimmed = rpcInput.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^/]+/i.test(trimmed)) {
      setRpcStatus({ ok: false, message: 'Enter a valid http:// or https:// RPC URL.' });
      return;
    }

    setTestingRpc(true);
    try {
      const h = await fetchHeads(trimmed);
      setConfiguredRpcUrl(trimmed);
      setRpcStatus({
        ok: true,
        message: `Connected and saved. Tip block: ${Number(h.tip).toLocaleString()}.`,
      });
    } catch (err) {
      setRpcStatus({
        ok: false,
        message: `Could not reach RPC (${err instanceof Error ? err.message : 'network error'}).`,
      });
    } finally {
      setTestingRpc(false);
    }
  };

  const handleResetRpc = () => {
    setConfiguredRpcUrl('');
    setRpcInput(DEFAULT_RPC_URL);
    setRpcStatus({ ok: true, message: `Reset to default RPC (${DEFAULT_RPC_URL}).` });
  };

  const handleExport = () => {
    const payload = JSON.stringify({ account: address, strategies }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strata-strategies-${address ? address.slice(0, 12) : 'backup'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportMessage('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!address) {
      setImportMessage('Connect a wallet or Watch address first.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed?.strategies) ? parsed.strategies : Array.isArray(parsed) ? parsed : [];
      let count = 0;
      for (const item of list) {
        if (item?.address && isValidAddress(String(item.address))) {
          addTrackedStrategy({
            address: toAse1(String(item.address)),
            template: String(item.template || 'custom'),
            pairLabel: String(item.pairLabel || 'Imported Strategy'),
            venueName: String(item.venueName || 'Auras AMM'),
            createdAt: Number(item.createdAt || Date.now()),
          });
          count++;
        }
      }
      setImportMessage(`Imported ${count} strategy record(s).`);
    } catch {
      setImportMessage('Invalid JSON backup file.');
    }
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="border-b border-black/10 pb-6 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Preferences</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">
          Network &amp; Settings
        </h1>
      </div>

      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold">Asentum Testnet RPC</h2>
            <p className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
              Chain ID {CHAIN_ID} · Tip block {heads ? heads.tip.toLocaleString() : 'Connecting…'}
            </p>
          </div>
          <a
            href={EXPLORER_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#D9481F] hover:underline"
          >
            <span>Open Explorer</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <form onSubmit={handleSaveRpc} className="space-y-3">
          <input
            type="url"
            value={rpcInput}
            onChange={(e) => setRpcInput(e.target.value)}
            placeholder={DEFAULT_RPC_URL}
            className="w-full border border-black/15 bg-[#F7F5F0] px-3.5 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={testingRpc}
              className="bg-[#D9481F] px-4 py-2 text-xs font-medium text-white hover:bg-[#BD3B16] disabled:opacity-50"
            >
              {testingRpc ? 'Testing…' : 'Test & Save RPC'}
            </button>
            <button
              type="button"
              onClick={handleResetRpc}
              className="inline-flex items-center gap-1.5 border border-black/15 px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Default</span>
            </button>
          </div>
        </form>

        {rpcStatus && (
          <div
            className={`flex items-start gap-2 text-xs ${
              rpcStatus.ok
                ? 'text-[#18794E] dark:text-emerald-400'
                : 'text-[#C22727] dark:text-red-400'
            }`}
          >
            {rpcStatus.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
            <span>{rpcStatus.message}</span>
          </div>
        )}
      </section>

      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Workspace Theme</h2>
          <p className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
            Using {theme === 'light' ? 'Alabaster Light' : 'Obsidian Dark'} inside the STRATA workspace.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="inline-flex items-center gap-2 border border-black/15 bg-[#F7F5F0] px-4 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:bg-[#111210] dark:hover:bg-white/5"
        >
          {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          <span>Switch to {theme === 'light' ? 'Dark' : 'Light'} Mode</span>
        </button>
      </section>

      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Tracked Strategy Backup</h2>
          <p className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
            Export or restore tracked contract addresses ({mode === 'disconnected' ? 'disconnected' : `${strategies.length} tracked`}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            disabled={!address || strategies.length === 0}
            className="inline-flex items-center gap-1.5 border border-black/15 px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] disabled:opacity-40 dark:border-white/15 dark:hover:bg-white/5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 border border-black/15 px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5">
            <Upload className="h-3.5 w-3.5" />
            <span>Import JSON</span>
            <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
          </label>
        </div>

        {importMessage && <p className="text-xs text-[#D9481F]">{importMessage}</p>}
      </section>

      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#D9481F]" />
              <span>AI Copilot (BYOK · Free Tier Friendly)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#57585C] dark:text-neutral-400">
              Your API key stays in your browser&apos;s localStorage and calls your chosen provider directly.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveAi} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400 mb-1">
                Provider
              </label>
              <select
                value={aiCfg.provider}
                onChange={(e) => handleAiProviderChange(e.target.value as AiProviderId)}
                className="w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 text-xs dark:border-white/15 dark:bg-[#111210]"
              >
                {Object.values(AI_PROVIDER_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400 mb-1">
                Model
              </label>
              <input
                type="text"
                value={aiCfg.model}
                onChange={(e) => setAiCfg((prev) => ({ ...prev, model: e.target.value }))}
                placeholder={AI_PROVIDER_PRESETS[aiCfg.provider].defaultModel}
                className="w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400 mb-1">
              API Key <span className="font-normal">({AI_PROVIDER_PRESETS[aiCfg.provider].freeTierHint})</span>
            </label>
            <input
              type="password"
              value={aiCfg.apiKey}
              onChange={(e) => setAiCfg((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder={AI_PROVIDER_PRESETS[aiCfg.provider].keyPlaceholder}
              autoComplete="off"
              className="w-full border border-black/15 bg-[#F7F5F0] px-3.5 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
            />
          </div>

          {aiCfg.provider === 'custom' && (
            <div>
              <label className="block text-xs font-medium text-[#57585C] dark:text-neutral-400 mb-1">
                OpenAI-Compatible Base URL
              </label>
              <input
                type="url"
                value={aiCfg.baseUrl}
                onChange={(e) => setAiCfg((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder="http://localhost:11434/v1"
                className="w-full border border-black/15 bg-[#F7F5F0] px-3.5 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={testingAi}
              className="bg-[#D9481F] px-4 py-2 text-xs font-medium text-white hover:bg-[#BD3B16] disabled:opacity-50"
            >
              {testingAi ? 'Testing…' : 'Test & Save AI Key'}
            </button>
            <button
              type="button"
              onClick={() => {
                const cleared = { ...aiCfg, apiKey: '' };
                setAiCfg(cleared);
                setAiConfig(cleared);
                setAiStatus({ ok: true, message: 'API key cleared.' });
              }}
              className="border border-black/15 px-3.5 py-2 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5"
            >
              Clear Key
            </button>
          </div>
        </form>

        {aiStatus && (
          <div
            className={`flex items-start gap-2 text-xs ${
              aiStatus.ok ? 'text-[#18794E] dark:text-emerald-400' : 'text-[#C22727] dark:text-red-400'
            }`}
          >
            {aiStatus.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
            <span>{aiStatus.message}</span>
          </div>
        )}

        <div className="border-t border-black/10 pt-3 dark:border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-[#57585C] dark:text-neutral-400">
              External AI Agents (Asentum MCP v0.2.0)
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <a
                href="https://www.asentum.com/docs/guides/ai-agents-mcp"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#D9481F] hover:underline"
              >
                <span>MCP Guide</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://www.asentum.com/docs/guides/mcp-other-clients"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#D9481F] hover:underline"
              >
                <span>Other Clients</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          <p className="text-xs text-[#57585C] dark:text-neutral-400">
            STRATA AI Copilot already queries Asentum RPC &amp; Explorer live in your browser. For local coding agents
            (Claude Code, Cursor, VS Code, Windsurf, Codex CLI, Gemini CLI, Cline, Zed) with local VM validation &amp;
            simulation:
          </p>
          <pre className="overflow-x-auto border border-black/10 bg-[#F7F5F0] px-3 py-2 font-mono text-[11px] leading-relaxed dark:border-white/10 dark:bg-[#111210]">
{`# Claude Code / CLI:
claude mcp add asentum -- npx -y @asentum/mcp

# Codex CLI:
codex mcp add asentum -- npx -y @asentum/mcp

# Cursor / Claude Desktop / Gemini CLI / Cline (mcpServers JSON):
{ "mcpServers": { "asentum": { "command": "npx", "args": ["-y", "@asentum/mcp"] } } }

# Shared HTTP mode:
npx -y @asentum/mcp --http 3333`}
          </pre>
        </div>
      </section>
    </div>
  );
}

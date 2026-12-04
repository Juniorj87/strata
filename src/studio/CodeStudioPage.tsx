import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Code2,
  ExternalLink,
  FileCode,
  Play,
  Rocket,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  ASEDEX_AMM,
  AURAS_AMM,
  computeBlake3Hex,
  CRON_REGISTRY,
  CRON_REGISTRY_ASE1,
  explorerAddressUrl,
  explorerTxUrl,
  fetchAccountDetails,
  fetchContractSource,
  isValidAddress,
  NATIVE_TOKEN,
  parseUnits,
  toAse1,
  waitForConfirmation,
} from '../lib/asentum';
import { SPOT_CONTRACT_SOURCES } from '../lib/contracts';
import { STRATEGIES } from '../lib/strategies';

const STARTER_CONTRACT = `// Custom Asentum Scheduled Strategy Contract
const CRON = '${CRON_REGISTRY}';

({
  init(intervalSec) {
    assert(!storage.has('owner'), 'already initialized');
    const sec = BigInt(intervalSec || '300');
    assert(sec >= 60n && sec <= 86400n, 'interval must be 60..86400s');
    assert(msg.value >= 10000000000000000n, 'attach at least 0.01 ASE for gas escrow');

    storage.set('owner', msg.sender);
    storage.set('intervalSec', sec.toString());
    storage.set('ticks', '0');
    storage.set('stopped', 'false');

    const intervalMs = sec * 1000n;
    const jobId = E(CRON, { value: msg.value }).schedule(
      msg.contractAddress,
      'tick',
      [],
      (chain.blockTimestamp + intervalMs).toString(),
      intervalMs.toString(),
      '0',
      '500000'
    );
    storage.set('jobId', String(jobId));
    emit('StrategyInitialized', { owner: msg.sender, jobId: String(jobId) });
    return String(jobId);
  },

  tick() {
    assert(msg.sender === CRON, 'only cron registry');
    assert(storage.get('stopped') !== 'true', 'strategy stopped');
    const next = BigInt(storage.get('ticks') || '0') + 1n;
    storage.set('ticks', next.toString());
    emit('Tick', { count: next.toString(), ts: chain.blockTimestamp.toString() });
    return next.toString();
  },

  stop() {
    assert(msg.sender === storage.get('owner'), 'owner only');
    const jobId = storage.get('jobId') || '';
    if (jobId) {
      E(CRON).cancel(jobId);
    }
    storage.set('stopped', 'true');
    return true;
  },

  withdraw(to, amountWei) {
    assert(msg.sender === storage.get('owner'), 'owner only');
    assert(storage.get('stopped') === 'true', 'stop before withdrawing');
    const amt = BigInt(amountWei);
    assert(amt > 0n, 'invalid amount');
    transfer(to || msg.sender, amt.toString());
    return amt.toString();
  },

  getStatus() {
    return {
      template: 'custom',
      owner: storage.get('owner') || '',
      jobId: storage.get('jobId') || '',
      ticks: storage.get('ticks') || '0',
      stopped: storage.get('stopped') || 'false',
    };
  },
})`;

// CSP-safe static syntax & Hardened JS validator (no eval / new Function)
function validateContractSyntax(source: string): { ok: true } | { ok: false; error: string } {
  const trimmed = source.trim();
  if (!trimmed) return { ok: false, error: 'Contract source is empty.' };

  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle || inDouble || inTemplate) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === '`') inTemplate = false;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '`') {
      inTemplate = true;
    } else if (ch === '(') {
      paren++;
    } else if (ch === ')') {
      paren--;
      if (paren < 0) return { ok: false, error: 'Unexpected closing parenthesis ")".' };
    } else if (ch === '{') {
      brace++;
    } else if (ch === '}') {
      brace--;
      if (brace < 0) return { ok: false, error: 'Unexpected closing brace "}".' };
    } else if (ch === '[') {
      bracket++;
    } else if (ch === ']') {
      bracket--;
      if (bracket < 0) return { ok: false, error: 'Unexpected closing bracket "]".' };
    }
  }

  if (inSingle || inDouble || inTemplate) return { ok: false, error: 'Unterminated string literal.' };
  if (inBlockComment) return { ok: false, error: 'Unterminated block comment.' };
  if (paren !== 0 || brace !== 0 || bracket !== 0) {
    return { ok: false, error: 'Unbalanced parentheses, braces, or brackets.' };
  }
  if (!/\(\s*\{[\s\S]*\}\s*\)\s*;?\s*$/.test(trimmed)) {
    return { ok: false, error: 'Asentum contracts must end with a parenthesized object literal: ({ ... }).' };
  }
  if (/\b(async\s+\w+|await\b|pragma\s+solidity|export\s+default|import\s+.*from)\b/.test(trimmed)) {
    return { ok: false, error: 'Hardened JS contracts cannot use async/await, import/export, or Solidity syntax.' };
  }
  return { ok: true };
}

export function CodeStudioPage() {
  const { mode, address, addTrackedStrategy, recordActivity, updateActivityStatus, setWalletModalOpen } =
    useWallet();

  const [selectedTemplate, setSelectedTemplate] = useState('starter');
  const [sourceCode, setSourceCode] = useState(STARTER_CONTRACT);
  const [syntaxResult, setSyntaxResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [deploying, setDeploying] = useState(false);
  const [deployedContract, setDeployedContract] = useState('');
  const [deployTxHash, setDeployTxHash] = useState('');
  const [deployError, setDeployError] = useState('');

  const [initMethod, setInitMethod] = useState('init');
  const [initArgsJson, setInitArgsJson] = useState('["300"]');
  const [initValueAse, setInitValueAse] = useState('0.1');
  const [callingInit, setCallingInit] = useState(false);
  const [initResult, setInitResult] = useState('');

  const [inspectAddr, setInspectAddr] = useState('');
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [inspectReport, setInspectReport] = useState<{
    address: string;
    onChainCodeHash: string;
    onChainSource: string;
    computedHash: string;
    matchesChain: boolean;
    matchesEditor: boolean;
  } | null>(null);

  const editorBlake3 = useMemo(() => computeBlake3Hex(sourceCode), [sourceCode]);

  const handleLoadTemplate = (id: string) => {
    setSelectedTemplate(id);
    setSyntaxResult(null);
    if (id === 'starter') {
      setSourceCode(STARTER_CONTRACT);
      setInitArgsJson('["300"]');
    } else if (SPOT_CONTRACT_SOURCES[id]) {
      setSourceCode(SPOT_CONTRACT_SOURCES[id]);
    }
  };

  // Strictly parse-only syntax validation — CSP-safe, never executes user JS
  const runSyntaxCheck = () => {
    const check = validateContractSyntax(sourceCode);
    if (check.ok) {
      setSyntaxResult({
        ok: true,
        message: 'Valid Hardened JS contract structure. Ready for BLAKE3 digest and deployment.',
      });
    } else {
      setSyntaxResult({
        ok: false,
        message: check.error,
      });
    }
  };

  const handleDeploy = async () => {
    setDeployError('');
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setDeployError('Deploying contracts requires the Asentum Wallet browser extension.');
      return;
    }
    const check = validateContractSyntax(sourceCode);
    if (!check.ok) {
      setDeployError(`Fix syntax errors before deploying: ${check.error}`);
      return;
    }

    setDeploying(true);
    try {
      const res = await window.asentum.deployContract({ source: sourceCode });
      setDeployTxHash(res.txHash);
      recordActivity({
        hash: res.txHash,
        type: 'deploy',
        description: `Deploy custom JS contract (${sourceCode.length} bytes)`,
        contractAddress: res.contractAddress ? toAse1(res.contractAddress) : undefined,
        status: 'pending',
      });
      const receipt = await waitForConfirmation(res.txHash, {
        onIncluded: () => updateActivityStatus(res.txHash, 'included'),
      });
      if (!receipt.success) {
        updateActivityStatus(res.txHash, 'failed', receipt.error || 'Deploy failed');
        throw new Error(receipt.error || 'Deployment failed on-chain');
      }
      const contractAddr = toAse1(res.contractAddress || receipt.recipient || '');
      updateActivityStatus(res.txHash, 'finalized');
      if (contractAddr) {
        setDeployedContract(contractAddr);
        addTrackedStrategy({
          address: contractAddr,
          template: 'custom',
          pairLabel: 'Custom JS Contract',
          venueName: 'Custom',
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Contract deployment failed.');
    } finally {
      setDeploying(false);
    }
  };

  const handleCallInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeployError('');
    setInitResult('');
    if (!deployedContract || !isValidAddress(deployedContract)) {
      setDeployError('Enter or deploy a valid contract address first.');
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setDeployError('Signing contract calls requires the Asentum Wallet browser extension.');
      return;
    }
    let parsedArgs: string[] = [];
    try {
      const raw = JSON.parse(initArgsJson || '[]');
      if (!Array.isArray(raw)) throw new Error('Arguments must be a JSON array');
      parsedArgs = raw.map((x) => String(x));
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Invalid JSON arguments array');
      return;
    }

    setCallingInit(true);
    try {
      const valueWei =
        initValueAse && Number(initValueAse) > 0 ? parseUnits(initValueAse, 18).toString() : '0';
      const res = await window.asentum.callContract({
        to: toAse1(deployedContract),
        method: initMethod.trim() || 'init',
        args: parsedArgs,
        value: valueWei,
        gasLimit: '900000',
      });
      recordActivity({
        hash: res.txHash,
        type: 'init',
        description: `Call ${initMethod}(...) on custom contract`,
        contractAddress: toAse1(deployedContract),
        status: 'pending',
      });
      const receipt = await waitForConfirmation(res.txHash);
      if (!receipt.success) {
        updateActivityStatus(res.txHash, 'failed', receipt.error || 'Call failed');
        throw new Error(receipt.error || 'Contract call reverted');
      }
      updateActivityStatus(res.txHash, 'finalized');
      setInitResult(`Confirmed in block ${receipt.blockNumber ?? 'latest'}. Tx: ${res.txHash}`);
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Contract call failed.');
    } finally {
      setCallingInit(false);
    }
  };

  const handleVerifyOnChain = async (e: React.FormEvent) => {
    e.preventDefault();
    setInspectError('');
    setInspectReport(null);
    if (!isValidAddress(inspectAddr)) {
      setInspectError('Enter a valid Asentum contract address (ase1... or 0x...).');
      return;
    }
    setInspectLoading(true);
    try {
      const clean = toAse1(inspectAddr.trim());
      const [acct, src] = await Promise.all([
        fetchAccountDetails(clean),
        fetchContractSource(clean),
      ]);
      const onChainCodeHash = String(acct.codeHash || '');
      const computedHash = src ? computeBlake3Hex(src) : '';
      setInspectReport({
        address: clean,
        onChainCodeHash,
        onChainSource: src,
        computedHash,
        matchesChain:
          Boolean(onChainCodeHash) &&
          Boolean(computedHash) &&
          onChainCodeHash.toLowerCase() === computedHash.toLowerCase(),
        matchesEditor:
          Boolean(onChainCodeHash) &&
          onChainCodeHash.toLowerCase() === editorBlake3.toLowerCase(),
      });
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Unable to fetch on-chain contract code.');
    } finally {
      setInspectLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-black/10 pb-6 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Advanced</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">Contract Studio</h1>
        <p className="mt-1 text-sm text-[#57585C] dark:text-neutral-400">
          Write, validate, hash, deploy, and inspect custom JavaScript contracts on Asentum Testnet.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 border border-black/10 bg-white dark:border-white/10 dark:bg-[#1A1A17]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 px-5 py-3.5 dark:border-white/10">
            <div className="flex items-center gap-2">
              <FileCode className="h-4 w-4 text-[#D9481F]" />
              <select
                value={selectedTemplate}
                onChange={(e) => handleLoadTemplate(e.target.value)}
                aria-label="Load contract template"
                className="border border-black/15 bg-[#F7F5F0] px-2.5 py-1 text-xs font-medium dark:border-white/15 dark:bg-[#111210]"
              >
                <option value="starter">Starter Scheduled Contract</option>
                {STRATEGIES.filter((s) => s.id !== 'custom').map((s) => (
                  <option key={s.id} value={s.id}>
                    Template: {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runSyntaxCheck}
                className="inline-flex items-center gap-1.5 border border-black/15 px-3 py-1.5 text-xs font-medium hover:bg-[#EFECE4] dark:border-white/15 dark:hover:bg-white/5"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Check Syntax</span>
              </button>
              <button
                type="button"
                onClick={handleDeploy}
                disabled={deploying}
                className="inline-flex items-center gap-1.5 bg-[#D9481F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#BD3B16] disabled:opacity-50"
              >
                <Rocket className="h-3.5 w-3.5" />
                <span>{deploying ? 'Deploying…' : 'Deploy Contract'}</span>
              </button>
            </div>
          </div>

          <textarea
            value={sourceCode}
            onChange={(e) => {
              setSourceCode(e.target.value);
              setSyntaxResult(null);
            }}
            spellCheck={false}
            rows={20}
            className="w-full resize-y bg-[#111210] p-4 font-mono text-xs leading-relaxed text-[#F2EFE9] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/10 bg-[#F7F5F0] px-5 py-3 text-xs dark:border-white/10 dark:bg-[#111210]">
            <div className="font-mono text-[#57585C] dark:text-neutral-400 break-all">
              BLAKE3: {editorBlake3}
            </div>
            <div className="tabular-nums text-[#57585C]">
              {new TextEncoder().encode(sourceCode).length.toLocaleString()} bytes
            </div>
          </div>
        </div>

        <div className="space-y-6">
          {syntaxResult && (
            <div
              className={`border p-4 text-xs flex items-start gap-2.5 ${
                syntaxResult.ok
                  ? 'border-[#18794E]/40 bg-[#18794E]/10 text-[#18794E] dark:text-emerald-300'
                  : 'border-[#C22727]/40 bg-[#C22727]/10 text-[#C22727] dark:text-red-300'
              }`}
            >
              {syntaxResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{syntaxResult.message}</span>
            </div>
          )}

          {deployError && (
            <div className="border border-[#C22727]/40 bg-[#C22727]/10 p-4 text-xs text-[#C22727] dark:text-red-300">
              {deployError}
            </div>
          )}

          <form
            onSubmit={handleCallInit}
            className="border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-[#1A1A17] space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-semibold">Initialize / Call</h2>
              <p className="mt-1 text-xs text-[#57585C] dark:text-neutral-400">
                Call <code className="font-mono">init(...)</code> after deployment to attach ASE and register Cron.
              </p>
            </div>

            {deployTxHash && (
              <div className="text-xs">
                <span className="text-[#57585C]">Deploy tx: </span>
                <a
                  href={explorerTxUrl(deployTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                >
                  <span>{deployTxHash.slice(0, 14)}…</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium">Contract Address</label>
              <input
                type="text"
                value={deployedContract}
                onChange={(e) => setDeployedContract(e.target.value)}
                placeholder="ase1..."
                className="mt-1 w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium">Method</label>
                <input
                  type="text"
                  value={initMethod}
                  onChange={(e) => setInitMethod(e.target.value)}
                  className="mt-1 w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Attached ASE</label>
                <input
                  type="text"
                  value={initValueAse}
                  onChange={(e) => setInitValueAse(e.target.value)}
                  className="mt-1 w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 font-mono text-xs tabular-nums dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium">Arguments (JSON array)</label>
              <input
                type="text"
                value={initArgsJson}
                onChange={(e) => setInitArgsJson(e.target.value)}
                placeholder='["300"]'
                className="mt-1 w-full border border-black/15 bg-[#F7F5F0] px-3 py-2 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
              />
            </div>

            <button
              type="submit"
              disabled={callingInit}
              className="flex w-full items-center justify-center gap-1.5 bg-[#111214] py-2.5 text-xs font-medium text-[#F7F5F0] hover:bg-black/80 disabled:opacity-50 dark:bg-[#F2EFE9] dark:text-[#111210]"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{callingInit ? 'Submitting Call…' : 'Send Contract Call'}</span>
            </button>

            {initResult && (
              <div className="text-xs text-[#18794E] dark:text-emerald-400 break-all">
                {initResult}{' '}
                {deployedContract && (
                  <Link
                    to={`/app/strategy/${toAse1(deployedContract)}`}
                    className="underline ml-1 font-medium"
                  >
                    Open Strategy
                  </Link>
                )}
              </div>
            )}
          </form>

          <div className="border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-[#1A1A17] space-y-2.5 text-xs text-[#57585C] dark:text-neutral-400">
            <h2 className="font-display text-sm font-semibold text-[#111214] dark:text-[#F2EFE9]">
              Asentum VM Reference
            </h2>
            <div>
              <strong>Cron:</strong> <code className="font-mono">{CRON_REGISTRY_ASE1}</code>
            </div>
            <div>
              <strong>Units:</strong> <code className="font-mono">blockTimestamp</code> &amp; intervals are in milliseconds.
            </div>
            <div>
              <strong>Auras AMM:</strong> <code className="font-mono break-all">{AURAS_AMM}</code>
            </div>
            <div>
              <strong>AseDex AMM:</strong> <code className="font-mono break-all">{ASEDEX_AMM}</code>
            </div>
            <div>
              <strong>Native ASE:</strong> <code className="font-mono break-all">{NATIVE_TOKEN}</code>
            </div>
          </div>
        </div>
      </div>

      {/* On-chain BLAKE3 Code Hash Verifier */}
      <section className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#18794E] dark:text-emerald-400" />
            <span>On-Chain Source &amp; BLAKE3 Verifier</span>
          </h2>
          <p className="text-xs text-[#57585C] dark:text-neutral-400">
            Fetch any deployed contract’s code via <code className="font-mono">eth_getCode</code> and match its BLAKE3 hash against the network’s <code className="font-mono">codeHash</code>.
          </p>
        </div>

        <form onSubmit={handleVerifyOnChain} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57585C]" />
            <input
              type="text"
              value={inspectAddr}
              onChange={(e) => setInspectAddr(e.target.value)}
              placeholder="Contract address to inspect (ase1... or 0x...)"
              className="w-full border border-black/15 bg-[#F7F5F0] py-2 pl-9 pr-3 font-mono text-xs dark:border-white/15 dark:bg-[#111210]"
            />
          </div>
          <button
            type="submit"
            disabled={inspectLoading}
            className="bg-[#111214] px-5 py-2 text-xs font-medium text-[#F7F5F0] dark:bg-[#F2EFE9] dark:text-[#111210]"
          >
            {inspectLoading ? 'Inspecting…' : 'Inspect & Verify'}
          </button>
        </form>

        {inspectError && <p className="text-xs text-[#C22727] dark:text-red-400">{inspectError}</p>}

        {inspectReport && (
          <div className="border border-black/10 bg-[#F7F5F0] p-4 text-xs dark:border-white/10 dark:bg-[#111210] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a
                href={explorerAddressUrl(inspectReport.address)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
              >
                <span>{inspectReport.address}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <span
                className={
                  inspectReport.matchesChain
                    ? 'font-medium text-[#18794E] dark:text-emerald-400'
                    : 'font-medium text-[#C22727] dark:text-red-400'
                }
              >
                {inspectReport.matchesChain
                  ? 'On-chain BLAKE3 Verified'
                  : 'No verifiable source on-chain'}
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#57585C] dark:text-neutral-400 space-y-1 break-all">
              <div>Account codeHash: {inspectReport.onChainCodeHash || '—'}</div>
              <div>Computed BLAKE3:  {inspectReport.computedHash || '—'}</div>
            </div>
            {inspectReport.onChainSource && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    On-Chain Source ({inspectReport.onChainSource.length.toLocaleString()} bytes)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSourceCode(inspectReport.onChainSource)}
                    className="text-[#D9481F] hover:underline"
                  >
                    Load into Editor
                  </button>
                </div>
                <pre className="max-h-60 overflow-auto bg-[#111210] p-3 font-mono text-[11px] text-[#F2EFE9]">
                  {inspectReport.onChainSource}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

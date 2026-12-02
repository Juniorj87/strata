import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RotateCcw,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatTokenUnits,
  parseUnits,
  shortAddress,
  toAse1,
} from '../lib/asentum';
import {
  Arc20Params,
  Arc20Verification,
  clearTokenDraft,
  deployArc20,
  initArc20,
  loadTokenDraft,
  saveTokenDraft,
  TokenDraft,
  tokenFactoryError,
  verifyArc20,
} from '../lib/tokenFactory';

type StepState = 'idle' | 'active' | 'done' | 'error';

interface Step {
  key: string;
  label: string;
  detail: string;
  state: StepState;
}

const INITIAL_STEPS: Step[] = [
  {
    key: 'deploy',
    label: 'Deploy the contract',
    detail: 'Uploads the ARC-20 source; the wallet signs a deploy.',
    state: 'idle',
  },
  {
    key: 'init',
    label: 'Initialise supply',
    detail: 'Calls init once and mints the fixed supply to your wallet.',
    state: 'idle',
  },
  {
    key: 'verify',
    label: 'Verify on chain',
    detail: 'Reads name, symbol, decimals and supply back from state.',
    state: 'idle',
  },
];

function updateStep(steps: Step[], key: string, state: StepState): Step[] {
  return steps.map((step) => (step.key === key ? { ...step, state } : step));
}

export function CreateTokenPage() {
  const { mode, address, recordActivity, updateActivityStatus, setWalletModalOpen } = useWallet();

  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [decimals, setDecimals] = useState('18');
  const [supply, setSupply] = useState('');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [steps, setSteps] = useState<Step[]>(INITIAL_STEPS);
  const [contractAddress, setContractAddress] = useState('');
  const [deployTx, setDeployTx] = useState('');
  const [initTx, setInitTx] = useState('');
  const [verified, setVerified] = useState<Arc20Verification | null>(null);
  const [draft, setDraft] = useState<TokenDraft | null>(null);

  useEffect(() => {
    const saved = loadTokenDraft();
    if (!saved) return;
    setDraft(saved);
    setName(saved.params.name);
    setSymbol(saved.params.symbol);
    setDecimals(String(saved.params.decimals));
    setSupply(rawToDecimal(saved.params.supplyRaw, saved.params.decimals));
    setContractAddress(saved.address);
    setDeployTx(saved.deployTxHash);
    setSteps((current) => updateStep(current, 'deploy', 'done'));
  }, []);

  const parsedSupply = useMemo(() => {
    try {
      const dec = Number(decimals);
      if (!Number.isInteger(dec) || dec < 0 || dec > 18) return null;
      return parseUnits(supply || '0', dec);
    } catch {
      return null;
    }
  }, [supply, decimals]);

  const formError = useMemo(() => {
    if (!name.trim()) return 'Enter a token name.';
    if (name.trim().length > 64) return 'Name must be 64 characters or fewer.';
    if (!/^[A-Za-z0-9]{1,16}$/.test(symbol.trim())) return 'Symbol must be 1–16 letters or digits.';
    if (!parsedSupply || parsedSupply <= 0n) return 'Enter a total supply greater than zero.';
    const dec = Number(decimals);
    if (!Number.isInteger(dec) || dec < 0 || dec > 18) return 'Decimals must be 0–18.';
    return '';
  }, [name, symbol, parsedSupply, decimals]);

  const params: Arc20Params | null = parsedSupply
    ? {
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        decimals: Number(decimals),
        supplyRaw: parsedSupply.toString(),
      }
    : null;
  const locked = Boolean(draft) || Boolean(verified);
  const supplyDisplay =
    parsedSupply !== null && /^\d+$/.test(decimals)
      ? formatTokenUnits(parsedSupply, Number(decimals), 6)
      : '—';

  const run = async () => {
    if (!address) {
      setWalletModalOpen(true);
      return;
    }
    if (mode !== 'extension' || !window.asentum) {
      setError('Watch mode is read-only. Connect the Asentum Wallet extension to deploy a token.');
      return;
    }
    if (!params || formError || busy) return;

    const provider = window.asentum;
    setBusy(true);
    setError('');
    setVerified(null);
    setStage('Starting deployment…');

    let tokenAddress = contractAddress;
    let deployHash = deployTx;
    try {
      if (!tokenAddress) {
        setSteps((current) => updateStep(current, 'deploy', 'active'));
        const deployed = await deployArc20(provider, params, setStage);
        tokenAddress = deployed.address;
        deployHash = deployed.txHash;
        setContractAddress(tokenAddress);
        setDeployTx(deployHash);
        recordActivity({
          hash: deployHash,
          type: 'deploy',
          description: `Deploy ${params.symbol} token contract`,
          contractAddress: tokenAddress,
          status: 'pending',
        });
        updateActivityStatus(deployHash, 'finalized');
        setSteps((current) => updateStep(updateStep(current, 'deploy', 'done'), 'init', 'active'));
        const nextDraft: TokenDraft = {
          address: tokenAddress,
          deployTxHash: deployHash,
          params,
          owner: address,
          createdAt: Date.now(),
          status: 'deployed',
        };
        saveTokenDraft(nextDraft);
        setDraft(nextDraft);
      } else {
        setSteps((current) => updateStep(current, 'init', 'active'));
      }

      let initHash = '';
      try {
        initHash = await initArc20(provider, tokenAddress, params, setStage);
      } catch (initError) {
        // A retry after a lost receipt finds the contract already initialised.
        // Treat that as success only when chain state actually holds the supply.
        const existing = await verifyArc20(tokenAddress, address).catch(() => null);
        if (!existing || !/^\d+$/.test(existing.totalSupply) || BigInt(existing.totalSupply) <= 0n) {
          throw initError;
        }
      }
      setInitTx(initHash);
      if (initHash) {
        recordActivity({
          hash: initHash,
          type: 'init',
          description: `Initialise ${params.symbol} supply`,
          contractAddress: tokenAddress,
          status: 'pending',
        });
        updateActivityStatus(initHash, 'finalized');
      }
      setSteps((current) => updateStep(updateStep(current, 'init', 'done'), 'verify', 'active'));

      setStage('Reading the token back from chain state…');
      const check = await verifyArc20(tokenAddress, address);
      const matches =
        check.name === params.name &&
        check.symbol === params.symbol &&
        check.decimals === String(params.decimals) &&
        check.totalSupply === params.supplyRaw;
      if (!matches) {
        throw new Error(
          'The deployed contract state does not match the requested token. Inspect it before using it.',
        );
      }
      setVerified(check);
      setSteps((current) => updateStep(current, 'verify', 'done'));
      clearTokenDraft();
      setDraft(null);
      setStage('');
    } catch (err) {
      setError(tokenFactoryError(err));
      setSteps((current) =>
        current.map((step) => (step.state === 'active' ? { ...step, state: 'error' } : step)),
      );
      setStage('');
      // A deployed contract stays recoverable: initialise the same address
      // instead of deploying a second token.
      if (tokenAddress && address) {
        const pending: TokenDraft = {
          address: tokenAddress,
          deployTxHash: deployHash,
          params: params!,
          owner: address,
          createdAt: Date.now(),
          status: 'deployed',
        };
        saveTokenDraft(pending);
        setDraft(pending);
      }
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    if (busy) return;
    clearTokenDraft();
    setDraft(null);
    setName('');
    setSymbol('');
    setDecimals('18');
    setSupply('');
    setContractAddress('');
    setDeployTx('');
    setInitTx('');
    setVerified(null);
    setError('');
    setStage('');
    setSteps(INITIAL_STEPS);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-black/10 pb-6 dark:border-white/10">
        <p className="text-xs font-medium text-[#D9481F] dark:text-[#EA582B]">Asentum Standard</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight">Create a Token</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#57585C] dark:text-neutral-400">
          Deploy a fixed-supply ARC-20 token contract, initialise the supply, and verify the metadata
          directly on chain. No owner mint, tax, blacklist or pause.
        </p>
      </div>

      {draft && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <div>
            <div className="font-medium">A token contract is deployed but not initialised</div>
            <div className="mt-0.5 font-mono text-[11px]">
              {toAse1(draft.address)} · supply still 0
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              href={explorerAddressUrl(draft.address)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono underline"
            >
              Explorer <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={reset}
              disabled={busy}
              className="inline-flex items-center gap-1 border border-amber-600/40 px-3 py-1.5 font-medium hover:bg-amber-500/10 disabled:opacity-45"
            >
              <RotateCcw className="h-3 w-3" /> Start over
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          <section className="space-y-5 border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17]">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Token name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={locked}
                  placeholder="Asentum Dollar"
                  maxLength={64}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 text-sm focus:border-[#D9481F] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Symbol</label>
                <input
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  disabled={locked}
                  placeholder="ASD"
                  maxLength={16}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 font-mono text-sm uppercase focus:border-[#D9481F] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Decimals</label>
                <input
                  type="number"
                  min="0"
                  max="18"
                  step="1"
                  value={decimals}
                  onChange={(e) => setDecimals(e.target.value)}
                  disabled={locked}
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums focus:border-[#D9481F] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Total supply</label>
                <input
                  value={supply}
                  onChange={(e) => setSupply(e.target.value.replace(/[^\d.]/g, ''))}
                  disabled={locked}
                  inputMode="decimal"
                  placeholder="1000000"
                  className="mt-1.5 w-full border border-black/15 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums focus:border-[#D9481F] focus:outline-none disabled:opacity-60 dark:border-white/15 dark:bg-[#111210]"
                />
              </div>
            </div>
            <p className="text-[11px] text-[#57585C] dark:text-neutral-400">
              The whole supply is minted to the wallet that initialises the contract. Symbols are
              1–16 letters or digits; decimals 18 is the ARC-20 default.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">Deployment steps</h2>
            <div className="divide-y divide-black/10 border border-black/10 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#1A1A17]">
              {steps.map((step) => (
                <div key={step.key} className="flex items-start gap-3 px-5 py-4 text-xs">
                  <span className="mt-0.5">
                    {step.state === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-[#18794E] dark:text-emerald-400" />
                    ) : step.state === 'error' ? (
                      <XCircle className="h-4 w-4 text-[#C22727] dark:text-red-400" />
                    ) : step.state === 'active' ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#D9481F]" />
                    ) : (
                      <span className="block h-4 w-4 rounded-full border border-black/20 dark:border-white/25" />
                    )}
                  </span>
                  <div>
                    <div className="font-medium">{step.label}</div>
                    <p className="mt-0.5 text-[#57585C] dark:text-neutral-400">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="lg:col-span-5">
          <div className="border border-black/10 bg-white p-6 dark:border-white/10 dark:bg-[#1A1A17] lg:sticky lg:top-24 space-y-5">
            <div className="text-xs font-medium text-[#57585C] dark:text-neutral-400">
              Token preview
            </div>
            <div className="divide-y divide-black/10 border-t border-b border-black/10 text-xs dark:divide-white/10 dark:border-white/10">
              <SummaryRow label="Standard">ARC-20 (fixed supply)</SummaryRow>
              <SummaryRow label="Name">{name.trim() || '—'}</SummaryRow>
              <SummaryRow label="Symbol">{symbol.trim() || '—'}</SummaryRow>
              <SummaryRow label="Decimals">{decimals || '—'}</SummaryRow>
              <SummaryRow label="Total supply">
                {supplyDisplay} {symbol.trim()}
              </SummaryRow>
            </div>

            {formError && !locked && (
              <p className="border border-black/10 bg-[#F7F5F0] p-3 text-[11px] text-[#57585C] dark:border-white/10 dark:bg-[#111210] dark:text-neutral-400">
                {formError}
              </p>
            )}

            {!address ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#BD3B16]"
              >
                <Wallet className="h-4 w-4" />
                <span>Connect Wallet to Deploy</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void run()}
                disabled={busy || Boolean(formError)}
                className="flex w-full items-center justify-center gap-2 bg-[#D9481F] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#BD3B16] disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                <span>
                  {busy
                    ? stage || 'Working…'
                    : verified
                      ? 'Token verified'
                      : draft
                        ? 'Initialise deployed contract'
                        : 'Deploy & Initialise Token'}
                </span>
              </button>
            )}

            {(stage || error) && (
              <p className={`text-xs ${error ? 'text-[#C22727] dark:text-red-400' : 'text-[#57585C] dark:text-neutral-400'}`}>
                {error || stage}
              </p>
            )}

            {(contractAddress || deployTx || initTx) && (
              <div className="space-y-1.5 border-t border-black/10 pt-4 text-xs dark:border-white/10">
                {contractAddress && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#57585C] dark:text-neutral-400">Contract</span>
                    <a
                      href={explorerAddressUrl(contractAddress)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                    >
                      {shortAddress(toAse1(contractAddress))} <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
                {deployTx && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#57585C] dark:text-neutral-400">Deployment</span>
                    <a
                      href={explorerTxUrl(deployTx)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                    >
                      {deployTx.slice(0, 10)}… <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
                {initTx && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#57585C] dark:text-neutral-400">Initialisation</span>
                    <a
                      href={explorerTxUrl(initTx)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#D9481F] hover:underline"
                    >
                      {initTx.slice(0, 10)}… <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            )}

            {verified && (
              <div className="border border-[#18794E]/30 bg-[#18794E]/10 p-3 text-[11px] text-[#18794E] dark:text-emerald-300">
                {verified.name} · {verified.symbol} · {verified.decimals} decimals · supply{' '}
                {formatTokenUnits(verified.totalSupply, Number(verified.decimals) || 0, 6)} · your
                balance {formatTokenUnits(verified.deployerBalance, Number(verified.decimals) || 0, 6)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <span className="text-[#57585C] dark:text-neutral-400">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  );
}

function rawToDecimal(raw: string, decimals: number): string {
  try {
    const value = BigInt(raw);
    const base = 10n ** BigInt(decimals);
    const whole = value / base;
    const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole.toString();
  } catch {
    return '';
  }
}

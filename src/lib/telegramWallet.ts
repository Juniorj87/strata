import { ase1ArgsToHex } from '@asentum/sdk';
import { type AsentumProvider, toAse1, toHexAddress } from './asentum';

export const TELEGRAM_BOT_API = 'https://wallet.asentum.com';
export const TELEGRAM_BOT_USERNAME = 'AsentumBot';
export const TELEGRAM_BOT_URL = `https://t.me/${TELEGRAM_BOT_USERNAME}`;
export const TELEGRAM_SESSION_STORAGE_KEY = 'strata.telegram.session';

const SIGN_TIMEOUT_MS = 5 * 60 * 1000;
const SIGN_POLL_MS = 2000;

export interface TelegramBotSession {
  sessionId: string;
  code: string;
  expiresAt?: number;
  botUsername: string;
}

export interface SavedTelegramSession {
  sessionId: string;
  address: string;
}

export interface TelegramSessionStatus {
  status: string;
  address?: string;
}

export class TelegramSessionExpiredError extends Error {
  constructor(message = 'Your Telegram wallet session expired. Reconnect to continue.') {
    super(message);
    this.name = 'TelegramSessionExpiredError';
  }
}

export function loadSavedTelegramSession(): SavedTelegramSession | null {
  try {
    const raw = window.localStorage.getItem(TELEGRAM_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedTelegramSession>;
    if (
      typeof parsed?.sessionId === 'string' &&
      parsed.sessionId.trim() &&
      typeof parsed?.address === 'string' &&
      parsed.address.trim()
    ) {
      return { sessionId: parsed.sessionId.trim(), address: parsed.address.trim() };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveTelegramSession(session: SavedTelegramSession): void {
  try {
    window.localStorage.setItem(TELEGRAM_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function clearTelegramSession(): void {
  try {
    window.localStorage.removeItem(TELEGRAM_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function createTelegramSession(dappName = 'Strata'): Promise<TelegramBotSession> {
  const res = await fetch(`${TELEGRAM_BOT_API}/api/sessions/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      dappOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      dappName,
    }),
  });
  if (!res.ok) {
    throw new Error(`Could not start Telegram wallet pairing (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    sessionId?: string;
    code?: string;
    expiresAt?: number | string;
    botUsername?: string;
  };
  if (!data?.sessionId || !data?.code) {
    throw new Error('Telegram wallet server returned an invalid pairing session.');
  }
  let expiresAt: number | undefined;
  if (typeof data.expiresAt === 'number' && Number.isFinite(data.expiresAt)) {
    expiresAt = data.expiresAt;
  } else if (typeof data.expiresAt === 'string') {
    const parsed = Date.parse(data.expiresAt);
    if (Number.isFinite(parsed)) expiresAt = parsed;
  }
  const botUsername =
    typeof data.botUsername === 'string' && data.botUsername.trim()
      ? data.botUsername.trim().replace(/^@/, '')
      : TELEGRAM_BOT_USERNAME;
  return {
    sessionId: String(data.sessionId),
    code: String(data.code),
    expiresAt,
    botUsername,
  };
}

export async function getTelegramSessionStatus(sessionId: string): Promise<TelegramSessionStatus> {
  const res = await fetch(`${TELEGRAM_BOT_API}/api/sessions/${encodeURIComponent(sessionId)}`);
  if (res.status === 404 || res.status === 410) {
    return { status: 'expired' };
  }
  if (!res.ok) {
    throw new Error(`Telegram session status failed (HTTP ${res.status}).`);
  }
  return (await res.json()) as TelegramSessionStatus;
}

interface BotSignResponse {
  status: string;
  txHash?: string;
  contractAddress?: string;
  address?: string;
  publicKey?: string;
  signature?: string;
  error?: string;
}

async function requestBotSign(
  sessionId: string,
  payload: Record<string, unknown>,
  onSessionExpired?: () => void,
): Promise<BotSignResponse> {
  const createRes = await fetch(
    `${TELEGRAM_BOT_API}/api/sessions/${encodeURIComponent(sessionId)}/sign-request`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => '');
    if (createRes.status === 404 || createRes.status === 410 || /session|expired|revoked/i.test(text)) {
      onSessionExpired?.();
      throw new TelegramSessionExpiredError();
    }
    throw new Error(`Telegram sign request failed (HTTP ${createRes.status})${text ? `: ${text}` : ''}`);
  }

  const { requestId } = (await createRes.json()) as { requestId?: string };
  if (!requestId) {
    throw new Error('Telegram wallet server did not return a request ID.');
  }

  const pollUrl = `${TELEGRAM_BOT_API}/api/sessions/${encodeURIComponent(sessionId)}/sign-requests/${encodeURIComponent(requestId)}`;
  return new Promise<BotSignResponse>((resolve, reject) => {
    const deadline = Date.now() + SIGN_TIMEOUT_MS;
    let done = false;
    let inFlight = false;

    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      fn();
    };

    const tick = async () => {
      if (done || inFlight) return;
      if (Date.now() >= deadline) {
        finish(() =>
          reject(new Error(`Telegram approval timed out after 5 minutes. Approve the request in @${TELEGRAM_BOT_USERNAME} and try again.`)),
        );
        return;
      }
      inFlight = true;
      try {
        const res = await fetch(pollUrl);
        if (res.status === 404 || res.status === 410) {
          onSessionExpired?.();
          finish(() => reject(new TelegramSessionExpiredError('Sign request no longer exists. Reconnect your Telegram wallet.')));
          return;
        }
        if (!res.ok) return;
        const status = (await res.json()) as BotSignResponse;
        if (status.status === 'approved') {
          finish(() => resolve(status));
        } else if (status.status === 'rejected') {
          finish(() => reject(new Error(status.error || 'Request rejected in Telegram wallet.')));
        } else if (status.status === 'expired') {
          finish(() =>
            reject(new Error('Telegram approval expired after 5 minutes. Try again and confirm sooner.')),
          );
        }
      } catch {
        // transient network error: keep polling until deadline
      } finally {
        inFlight = false;
      }
    };

    const timer = setInterval(tick, SIGN_POLL_MS);
  });
}

export function createTelegramProvider(
  sessionId: string,
  address: string,
  onSessionExpired?: () => void,
): AsentumProvider {
  const ase1 = toAse1(address);

  return {
    async connect() {
      return { address: ase1 };
    },
    async getAddress() {
      return ase1;
    },
    async disconnect() {
      clearTelegramSession();
    },
    async isUnlocked() {
      return true;
    },
    async callContract({ to, method, args, value = '0', gasLimit }) {
      const limitNum = gasLimit != null ? Number(gasLimit) : NaN;
      const gas = Number.isSafeInteger(limitNum) && limitNum > 0 ? { gasLimit: String(limitNum) } : {};
      const res = await requestBotSign(
        sessionId,
        {
          type: 'contract_call',
          to: toHexAddress(to),
          method,
          args: ase1ArgsToHex(args),
          value: String(value),
          ...gas,
        },
        onSessionExpired,
      );
      if (!res.txHash) {
        throw new Error('Telegram wallet did not return a transaction hash.');
      }
      return { txHash: res.txHash };
    },
    async deployContract({ source }) {
      const res = await requestBotSign(
        sessionId,
        {
          type: 'contract_deploy',
          source,
        },
        onSessionExpired,
      );
      if (!res.txHash) {
        throw new Error('Telegram wallet did not return a deployment transaction hash.');
      }
      return { txHash: res.txHash, contractAddress: res.contractAddress || undefined };
    },
    async sendTransfer({ to, amount, toName }) {
      const res = await requestBotSign(
        sessionId,
        {
          type: 'transfer',
          to: toHexAddress(to),
          amount: String(amount),
          ...(toName ? { toName } : {}),
        },
        onSessionExpired,
      );
      if (!res.txHash) {
        throw new Error('Telegram wallet did not return a transfer hash.');
      }
      return { txHash: res.txHash };
    },
    async signMessage(message: string) {
      const res = await requestBotSign(
        sessionId,
        {
          type: 'sign_message',
          message,
        },
        onSessionExpired,
      );
      if (typeof res.signature !== 'string' || typeof res.publicKey !== 'string') {
        throw new Error('Telegram wallet did not return a message signature.');
      }
      return {
        address: toAse1(res.address || ase1),
        publicKey: res.publicKey,
        signature: res.signature,
      };
    },
  };
}

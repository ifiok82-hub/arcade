import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

const VERCEL_BACKEND_ORIGIN = 'https://arcade-rho-two.vercel.app';
const PINET_APP_URL = 'https://apppiarcadegamin2281.pinet.com';
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_AUTH_TIMEOUT_MS = 10_000;
export const CHALLENGE_PRODUCT_ID = 'metro-runner-3d-challenge';

const VITE_ENV = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
const PI_NETWORK_MODE = String(VITE_ENV?.VITE_PI_NETWORK || 'testnet').toLowerCase();
export const PI_SANDBOX_MODE =
  PI_NETWORK_MODE === 'mainnet'
    ? false
    : String(VITE_ENV?.VITE_PI_SANDBOX ?? 'true').toLowerCase() !== 'false';

export function getPiApiUrl(apiPath: string): string {
  const normalized = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.pinet.com') || host === 'pinet.com') {
      return `${VERCEL_BACKEND_ORIGIN}${normalized}`;
    }
  }
  return normalized;
}

interface PiSDKPaymentData {
  amount: number;
  memo: string;
  metadata: Record<string, unknown>;
}

interface PiSDKPaymentCallbacks {
  onReadyForServerApproval: (paymentId: string) => void;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: unknown) => void;
}

interface PiIncompletePayment {
  identifier?: string;
  transaction?: { txid?: string } | null;
  status?: {
    developer_approved?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
}

interface PiSDKWindow extends Window {
  __piDone?: boolean;
  __authBusy?: boolean;
  __pendingPayment?: string | null;
  __pendingPaymentTxid?: string | null;
  Pi?: {
    init: (config: { version: string; sandbox?: boolean }) => Promise<void> | void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void,
    ) => Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
    createPayment: (paymentData: PiSDKPaymentData, callbacks: PiSDKPaymentCallbacks) => void;
  };
}

let paymentsScopeGranted = false;

// Session tokens & verified identity live strictly in memory (never localStorage/sessionStorage)
let inMemoryAppStudioToken: string | null = null;
let inMemoryBackendSessionToken: string | null = null;
let inMemoryAccessToken: string | null = null;
let inMemoryVerifiedUser: { uid: string; username: string } | null = null;

let challengeRecoveredHandler: (() => void) | null = null;

export function setOnChallengeRecovered(handler: (() => void) | null): void {
  challengeRecoveredHandler = handler;
}

export function getSessionToken(): string | null {
  return inMemoryBackendSessionToken || inMemoryAppStudioToken;
}

export function getVerifiedPiUser(): { uid: string; username: string } | null {
  return inMemoryVerifiedUser;
}

export function clearPiSessionMemory(): void {
  inMemoryAppStudioToken = null;
  inMemoryBackendSessionToken = null;
  inMemoryAccessToken = null;
  inMemoryVerifiedUser = null;
  paymentsScopeGranted = false;
  if (typeof window !== 'undefined') {
    const win = window as PiSDKWindow;
    win.__authBusy = false;
    win.__pendingPayment = null;
    win.__pendingPaymentTxid = null;
  }
}

export function detectPiBrowser(): {
  hasWindowPi: boolean;
  isPiBrowser: boolean;
  userAgent: string;
  origin: string;
} {
  if (typeof window === 'undefined') {
    return { hasWindowPi: false, isPiBrowser: false, userAgent: '', origin: '' };
  }
  const win = window as PiSDKWindow;
  const userAgent = navigator.userAgent || '';
  const hasWindowPi = Boolean(win.Pi);
  const isPiBrowser = /PiBrowser|Pi Network/i.test(userAgent) || hasWindowPi;
  const origin = window.location.origin || '';
  return { hasWindowPi, isPiBrowser, userAgent, origin };
}

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

/**
 * Initializes Pi SDK synchronously & strictly ONCE using window.__piDone guard.
 * Passes { version: "2.0", sandbox: true } on Testnet (false on Mainnet).
 * Calling synchronously guarantees no await breaks user-gesture popup activation.
 */
export function initPiSdkOnce(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as PiSDKWindow;
  if (win.__piDone) return true;
  if (!win.Pi) return false;
  try {
    void win.Pi.init({ version: '2.0', sandbox: PI_SANDBOX_MODE });
    win.__piDone = true;
    console.log('[PiAuth] Pi.init completed once:', { version: '2.0', sandbox: PI_SANDBOX_MODE });
    return true;
  } catch (err) {
    console.error('[PiAuth] Pi.init error:', err);
    return false;
  }
}

function clearIncompletePaymentInBackground(payment: PiIncompletePayment): void {
  const paymentId = payment?.identifier;
  if (!paymentId) return;
  if (payment.status?.cancelled || payment.status?.user_cancelled || payment.status?.developer_completed) {
    return;
  }

  const txid = payment.transaction?.txid;
  const endpoint = txid ? '/api/payments/complete' : '/api/payments/approve';
  const body = txid ? { paymentId, txid } : { paymentId };

  void fetch(getPiApiUrl(endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(inMemoryBackendSessionToken
        ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
        : {}),
    },
    body: JSON.stringify(body),
  })
    .then(async (res) => {
      if (!res.ok) return;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) return;
      const data = (await res.json().catch(() => ({}))) as {
        granted?: boolean;
        product?: string;
      };
      if (data.granted && data.product === CHALLENGE_PRODUCT_ID && challengeRecoveredHandler) {
        challengeRecoveredHandler();
      }
    })
    .catch((err) => {
      console.warn('[PiAuth] Background incomplete payment handler error:', err);
    });
}

/**
 * Strictly SYNC, NON-BLOCKING handler for Pi.authenticate.
 * Never awaits, never throws, returns immediately while clearing stuck payments in background.
 */
function onIncompletePaymentFound(p: unknown): void {
  try {
    const payment = p as PiIncompletePayment | null | undefined;
    const win = window as PiSDKWindow;
    win.__pendingPayment = payment && payment.identifier ? payment.identifier : null;
    win.__pendingPaymentTxid = payment?.transaction?.txid ?? null;
    if (payment?.identifier) {
      clearIncompletePaymentInBackground(payment);
    }
  } catch {
    // Never throw inside Pi SDK callback
  }
}

async function exchangeBackendSession(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(getPiApiUrl('/api/pi/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) return null;
    const payload = (await res.json().catch(() => null)) as { sessionToken?: string } | null;
    return payload?.sessionToken || null;
  } catch (err) {
    console.warn('[PiAuth] /api/pi/auth/login unavailable:', err);
    return null;
  }
}

async function resumePayment(paymentId: string, txid?: string | null): Promise<void> {
  if (!paymentId) return;
  const win = window as PiSDKWindow;
  try {
    const endpoint = txid ? '/api/payments/complete' : '/api/payments/approve';
    const body = txid ? { paymentId, txid } : { paymentId };
    const res = await fetch(getPiApiUrl(endpoint), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(inMemoryBackendSessionToken
          ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
          : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) return;
    const data = (await res.json().catch(() => ({}))) as {
      granted?: boolean;
      product?: string;
    };
    win.__pendingPayment = null;
    win.__pendingPaymentTxid = null;
    if (data.granted && data.product === CHALLENGE_PRODUCT_ID && challengeRecoveredHandler) {
      challengeRecoveredHandler();
    }
  } catch (err) {
    console.warn('[PiAuth] Pending payment resume failed safely:', err);
  }
}

function buildDiagnosticsSuffix(): string {
  const { hasWindowPi, userAgent, origin } = detectPiBrowser();
  const shortUa = userAgent.slice(0, 80);
  return `Pi exists: ${hasWindowPi} | Sandbox: ${PI_SANDBOX_MODE} | Origin: ${origin} | UA: ${shortUa}`;
}

/**
 * Tap-only Pi Sign-In (Popup 1):
 * - Calls Pi.authenticate(['username', 'payments'], onIncompletePaymentFound)
 *   SYNCHRONOUSLY in the button click stack (no await before authenticate!).
 * - Guarded by window.__authBusy and 10-second timeout.
 */
export async function signInWithPi(onStatus?: (msg: string) => void): Promise<PiUser> {
  const win = window as PiSDKWindow;
  if (win.__authBusy) {
    throw new Error('Sign-in is already waiting for Pi popup.');
  }

  const diag = detectPiBrowser();
  console.log('[PiAuth] signInWithPi:', {
    ...diag,
    piDone: Boolean(win.__piDone),
    sandbox: PI_SANDBOX_MODE,
  });

  if (!navigator.onLine) {
    throw new Error('Offline mode active. Reconnect inside Pi Browser to sign in with Pi.');
  }

  if (!win.Pi) {
    throw new Error(
      `Pi SDK missing - open in Pi Browser (${PINET_APP_URL}). ${buildDiagnosticsSuffix()}`,
    );
  }

  // Ensure Pi.init ran once synchronously before calling authenticate
  if (!win.__piDone) {
    initPiSdkOnce();
  }

  win.__authBusy = true;
  onStatus?.('Waiting for Pi popup - approve in Pi Browser...');

  let timer: number | undefined;
  try {
    // Trigger Pi.authenticate IMMEDIATELY without any prior await
    const authPromise = win.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        win.__authBusy = false;
        reject(
          new Error(
            `Pi did not answer - open ${PINET_APP_URL} in Pi Browser. ${buildDiagnosticsSuffix()}`,
          ),
        );
      }, PI_AUTH_TIMEOUT_MS);
    });

    const auth = await Promise.race([authPromise, timeoutPromise]);
    if (timer !== undefined) window.clearTimeout(timer);

    if (!auth || typeof auth.accessToken !== 'string' || !auth.accessToken.trim()) {
      throw new Error('No accessToken');
    }

    const cleanAccessToken = auth.accessToken.trim();
    paymentsScopeGranted = true;
    inMemoryAccessToken = cleanAccessToken;

    onStatus?.('Verifying with App Studio...');
    const appStudioRes = await fetch(APP_STUDIO_LOGIN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: cleanAccessToken }),
    });

    if (!appStudioRes.ok) {
      throw new Error(`App Studio login failed: ${appStudioRes.status}`);
    }

    const appStudioData = (await appStudioRes.json().catch(() => null)) as {
      sessionToken?: string;
      user?: { uid?: string; username?: string };
    } | null;

    if (
      !appStudioData ||
      !appStudioData.sessionToken ||
      !appStudioData.user?.uid ||
      !appStudioData.user?.username
    ) {
      throw new Error('Invalid App Studio response');
    }

    inMemoryAppStudioToken = appStudioData.sessionToken;
    inMemoryVerifiedUser = {
      uid: appStudioData.user.uid.trim(),
      username: appStudioData.user.username.trim().replace(/^@/, ''),
    };

    inMemoryBackendSessionToken = await exchangeBackendSession(cleanAccessToken);

    if (win.__pendingPayment) {
      void resumePayment(win.__pendingPayment, win.__pendingPaymentTxid).catch(() => {});
    }

    return {
      uid: inMemoryVerifiedUser.uid,
      username: inMemoryVerifiedUser.username,
      mode: 'pi',
    };
  } catch (err) {
    if (timer !== undefined) window.clearTimeout(timer);
    const e = err as { message?: string; code?: string | number } | null;
    const msg = e?.message || String(err);
    const code = e?.code ?? 'none';
    console.error('PI AUTH ERROR:', msg, err);

    if (
      msg.includes('Pi did not answer') ||
      msg.includes('Pi SDK missing - open in Pi Browser') ||
      msg.includes('Offline mode active.')
    ) {
      throw new Error(msg);
    }
    throw new Error(`Sign-in failed: ${msg} (code: ${code}). ${buildDiagnosticsSuffix()}`);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
    win.__authBusy = false;
  }
}

export async function logoutPiSession(): Promise<void> {
  const token = inMemoryBackendSessionToken;
  clearPiSessionMemory();
  if (!token || !navigator.onLine) return;
  try {
    await fetch(getPiApiUrl('/api/pi/auth/logout'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Ignore network logout errors
  }
}

/**
 * Payment Popup 2 — Metro Runner 3D Challenge (0.1 Testnet π):
 * - Calls Pi.createPayment SYNCHRONOUSLY inside button tap (no prior await!).
 * - onReadyForServerApproval calls POST /api/payments/approve.
 * - onReadyForServerCompletion calls POST /api/payments/complete and unlocks ONLY when completed === true.
 */
export function payMetroRunnerChallenge(): Promise<{
  paymentId: string;
  txid: string;
  completed: boolean;
}> {
  if (!navigator.onLine) {
    return Promise.reject(new Error('Internet connection required for 0.1 Testnet π Challenge.'));
  }
  const win = window as PiSDKWindow;
  if (!win.Pi) {
    return Promise.reject(new Error(`Pi SDK missing - open in Pi Browser (${PINET_APP_URL}).`));
  }
  if (!inMemoryAppStudioToken || !inMemoryVerifiedUser || !paymentsScopeGranted) {
    return Promise.reject(new Error('Sign in first'));
  }

  if (!win.__piDone) {
    initPiSdkOnce();
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    win.Pi!.createPayment(
      {
        amount: 0.1,
        memo: 'Metro Runner 3D Challenge',
        metadata: {
          product: CHALLENGE_PRODUCT_ID,
          game: 'Metro Runner 3D',
          type: 'challenge',
        },
      },
      {
        onReadyForServerApproval: async (paymentId: string) => {
          try {
            if (!inMemoryBackendSessionToken && inMemoryAccessToken) {
              inMemoryBackendSessionToken = await exchangeBackendSession(inMemoryAccessToken);
            }
            const res = await fetch(getPiApiUrl('/api/payments/approve'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(inMemoryBackendSessionToken
                  ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
                  : {}),
              },
              body: JSON.stringify({ paymentId }),
            });
            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              console.warn('approve backend returned HTTP', res.status, errBody);
            }
          } catch (e) {
            console.log('approve backend missing', e);
          }
        },
        onReadyForServerCompletion: async (paymentId: string, txid: string) => {
          try {
            if (!inMemoryBackendSessionToken && inMemoryAccessToken) {
              inMemoryBackendSessionToken = await exchangeBackendSession(inMemoryAccessToken);
            }
            const r = await fetch(getPiApiUrl('/api/payments/complete'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(inMemoryBackendSessionToken
                  ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
                  : {}),
              },
              body: JSON.stringify({ paymentId, txid }),
            });
            const ct = (r.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('application/json')) {
              if (!settled) {
                settled = true;
                reject(new Error('Payment sent, backend must verify - check Blockexplorer'));
              }
              return;
            }
            const o = (await r.json().catch(() => ({}))) as {
              completed?: boolean;
              error?: string;
            };
            if (r.ok && o.completed) {
              if (!settled) {
                settled = true;
                resolve({ paymentId, txid, completed: true });
              }
            } else {
              if (!settled) {
                settled = true;
                reject(
                  new Error(o.error || 'Payment sent, backend must verify - check Blockexplorer'),
                );
              }
            }
          } catch {
            if (!settled) {
              settled = true;
              reject(new Error('Payment sent, backend must verify - check Blockexplorer'));
            }
          }
        },
        onCancel: (paymentId: string) => {
          if (inMemoryBackendSessionToken) {
            void fetch(getPiApiUrl('/api/pi/cancel'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${inMemoryBackendSessionToken}`,
              },
              body: JSON.stringify({ paymentId }),
              keepalive: true,
            }).catch(() => {});
          }
          if (!settled) {
            settled = true;
            reject(new Error('Payment cancelled'));
          }
        },
        onError: (error: Error, payment?: unknown) => {
          const incomplete = payment as PiIncompletePayment | undefined;
          if (incomplete?.identifier) {
            void resumePayment(incomplete.identifier, incomplete.transaction?.txid).catch(() => {});
          }
          if (!settled) {
            settled = true;
            reject(new Error(`Payment error: ${error?.message || String(error)}`));
          }
        },
      },
    );
  });
}

export async function syncRunsToServer(
  runs: RunRecord[],
  _user: PiUser | null,
): Promise<string[]> {
  if (!navigator.onLine || runs.length === 0) return [];

  const syncedIds: string[] = [];
  for (const run of runs) {
    const durationMs = run.durationMs || 12000;
    const nonce = run.nonce || createNonce();
    const gameplayHash =
      run.gameplayHash ||
      createGameplayHash({
        gameId: run.gameId,
        score: run.score,
        coins: run.coins,
        durationMs,
        date: run.date,
        nonce,
      });

    try {
      const res = await fetch(getPiApiUrl('/api/leaderboard'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(inMemoryBackendSessionToken
            ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
            : {}),
        },
        body: JSON.stringify({
          id: run.id,
          gameId: run.gameId,
          score: run.score,
          metricLabel: run.metricLabel,
          date: run.date,
          durationMs,
          nonce,
          gameplayHash,
          tournamentEntry: Boolean(run.tournamentEntry),
        }),
      });
      if (res.ok || res.status === 409) {
        syncedIds.push(run.id);
      }
    } catch {
      break;
    }
  }
  return syncedIds;
}

export async function fetchGlobalLeaderboard(
  gameId?: GameId,
  tournamentOnly = false,
): Promise<LeaderboardEntry[]> {
  const params = new URLSearchParams();
  if (gameId) params.set('gameId', gameId);
  if (tournamentOnly) params.set('tournamentOnly', '1');
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(getPiApiUrl(`/api/leaderboard${qs}`));
  if (!res.ok) {
    throw new Error('Failed to load Pi Pioneers leaderboard');
  }
  const data = (await res.json()) as { entries: LeaderboardEntry[] };
  return data.entries || [];
}

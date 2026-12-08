import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

const VERCEL_BACKEND_ORIGIN = 'https://arcade-rho-two.vercel.app';
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_AUTH_TIMEOUT_MS = 15_000;
export const CHALLENGE_PRODUCT_ID = 'metro-runner-3d-challenge';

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
}

interface PiSDKWindow extends Window {
  __piInitDone?: boolean;
  __piInitPromise?: Promise<void>;
  __pendingPayment?: string | null;
  __pendingPaymentTxid?: string | null;
  Pi?: {
    init: (config: { version: string }) => Promise<void> | void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void,
    ) => Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
    createPayment: (paymentData: PiSDKPaymentData, callbacks: PiSDKPaymentCallbacks) => void;
  };
}

let __authBusy = false;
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
    win.__pendingPayment = null;
    win.__pendingPaymentTxid = null;
  }
}

export function detectPiBrowser(): {
  hasWindowPi: boolean;
  isPiBrowser: boolean;
  userAgent: string;
} {
  if (typeof window === 'undefined') {
    return { hasWindowPi: false, isPiBrowser: false, userAgent: '' };
  }
  const win = window as PiSDKWindow;
  const userAgent = navigator.userAgent || '';
  const hasWindowPi = Boolean(win.Pi);
  const isPiBrowser = /PiBrowser|Pi Network/i.test(userAgent) || hasWindowPi;
  return { hasWindowPi, isPiBrowser, userAgent };
}

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

/**
 * Strictly single-use Pi SDK initialization guarded on window.__piInitDone.
 * Never passes sandbox. Never re-initializes on tap or in a useEffect loop.
 */
export async function ensurePiInit(): Promise<void> {
  if (typeof window === 'undefined') throw new Error('Window unavailable');
  const win = window as PiSDKWindow;
  if (win.__piInitDone) return;
  if (!win.Pi) {
    throw new Error('Pi SDK not loaded');
  }
  if (!win.__piInitPromise) {
    win.__piInitPromise = Promise.resolve(win.Pi.init({ version: '2.0' }))
      .then(() => {
        win.__piInitDone = true;
      })
      .catch((err) => {
        win.__piInitPromise = undefined;
        throw err;
      });
  }
  await win.__piInitPromise;
}

/**
 * Strictly SYNC, NON-BLOCKING handler for Pi.authenticate.
 * Never awaits, never fetches, never throws.
 */
function onIncompletePaymentFound(p: unknown): void {
  try {
    const payment = p as PiIncompletePayment | null | undefined;
    const win = window as PiSDKWindow;
    win.__pendingPayment = payment && payment.identifier ? payment.identifier : null;
    win.__pendingPaymentTxid = payment?.transaction?.txid ?? null;
  } catch {
    // Never throw inside Pi SDK callback
  }
}

async function parseJsonApiResponse<T extends Record<string, unknown>>(
  res: Response,
  fallbackError: string,
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (res.status === 404 || !contentType.includes('application/json')) {
    throw new Error('Backend not deployed yet');
  }
  const payload = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!payload || typeof payload !== 'object') {
    throw new Error('Backend not deployed yet');
  }
  if (!res.ok) {
    throw new Error(payload.error || `${fallbackError} (HTTP ${res.status})`);
  }
  return payload;
}

async function resumePayment(paymentId: string, txid?: string | null): Promise<void> {
  if (!paymentId) return;
  const win = window as PiSDKWindow;
  try {
    if (!inMemoryBackendSessionToken) {
      console.warn('[PiAuth] Skipping pending payment resume because backend session is not active.');
      return;
    }
    const res = await fetch(getPiApiUrl('/api/pi/resume'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inMemoryBackendSessionToken}`,
      },
      body: JSON.stringify({
        paymentId,
        ...(txid ? { txid } : {}),
      }),
    });
    if (!res.ok) {
      console.warn('[PiAuth] Pending payment resume returned HTTP', res.status);
      return;
    }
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

async function exchangeBackendSession(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(getPiApiUrl('/api/pi/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken }),
    });
    const payload = await parseJsonApiResponse<{ sessionToken?: string }>(
      res,
      'Backend session exchange failed',
    );
    return payload.sessionToken || null;
  } catch (err) {
    console.warn('[PiAuth] /api/pi/auth/login unavailable or returned error:', err);
    return null;
  }
}

/**
 * Tap-only Pi Sign-In:
 * - Never auto-called on page load.
 * - Checks window.Pi + Pi Browser immediately (no 15s wait in Chrome).
 * - Initializes Pi SDK strictly once via ensurePiInit().
 * - Uses sync non-blocking onIncompletePaymentFound().
 * - Verifies accessToken directly with Pi App Studio and exchanges backend session.
 * - Resumes any pending incomplete payment ONLY AFTER auth succeeds, non-blocking.
 */
export async function signInWithPi(onStatus?: (msg: string) => void): Promise<PiUser> {
  if (__authBusy) {
    throw new Error('Sign-in is already waiting for Pi Browser response.');
  }

  const win = window as PiSDKWindow;
  const { hasWindowPi, isPiBrowser, userAgent } = detectPiBrowser();
  console.log('[PiAuth] signInWithPi:', {
    hasWindowPi,
    isPiBrowser,
    userAgent,
    initDone: Boolean(win.__piInitDone),
    origin: typeof window !== 'undefined' ? window.location.origin : '',
  });

  if (!navigator.onLine) {
    throw new Error('Offline mode active. Reconnect inside Pi Browser to sign in with Pi.');
  }

  if (!win.Pi) {
    throw new Error(
      'Open this exact URL in Pi Browser, not Chrome: https://arcade-rho-two.vercel.app',
    );
  }

  __authBusy = true;
  onStatus?.('Waiting for Pi popup - approve in Pi Browser...');

  let timer: number | undefined;
  try {
    await ensurePiInit();

    const authPromise = win.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        __authBusy = false;
        reject(
          new Error(
            'Pi did not answer. Are you in Pi Browser? URL must be https://arcade-rho-two.vercel.app - close Chrome, open Pi Browser, paste URL.',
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

    // Exchange backend HMAC session token for /api/pi/payments/* (does not block login if backend not deployed yet)
    inMemoryBackendSessionToken = await exchangeBackendSession(cleanAccessToken);

    // AFTER login succeeds, resume any incomplete payment non-blockingly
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
      msg.includes('Open this exact URL in Pi Browser') ||
      msg.includes('Pi did not answer.') ||
      msg.includes('Offline mode active.')
    ) {
      throw new Error(msg);
    }
    throw new Error(`Sign-in failed: ${msg} - Code: ${code} - Tap again in Pi Browser.`);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
    __authBusy = false;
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
 * User-to-App Pi Testnet Payment ONLY for Metro Runner 3D Challenge (0.1 Testnet π):
 * - Never calls Pi.createPayment unless verified session exists.
 * - Never removes Pi's Share popup.
 */
export async function payMetroRunnerChallenge(): Promise<{
  paymentId: string;
  txid: string;
  granted: boolean;
}> {
  if (!navigator.onLine) {
    throw new Error('Internet connection required for 0.1 Testnet π Challenge.');
  }
  const win = window as PiSDKWindow;
  if (!win.Pi) {
    throw new Error(
      'Open this exact URL in Pi Browser, not Chrome: https://arcade-rho-two.vercel.app',
    );
  }
  if (!inMemoryAppStudioToken || !inMemoryVerifiedUser || !paymentsScopeGranted) {
    throw new Error('Tap "Sign in with Pi" first before starting the 0.1 Testnet π Challenge.');
  }

  await ensurePiInit();

  if (!inMemoryBackendSessionToken && inMemoryAccessToken) {
    inMemoryBackendSessionToken = await exchangeBackendSession(inMemoryAccessToken);
  }
  if (!inMemoryBackendSessionToken) {
    throw new Error('Backend not deployed yet');
  }

  let createRes: Response;
  try {
    createRes = await fetch(getPiApiUrl('/api/pi/payments/create'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inMemoryBackendSessionToken}`,
      },
      body: JSON.stringify({ product: CHALLENGE_PRODUCT_ID }),
    });
  } catch {
    throw new Error('Backend not deployed yet');
  }

  const order = await parseJsonApiResponse<{
    paymentId?: string;
    amount?: number;
    memo?: string;
    metadata?: Record<string, unknown>;
  }>(createRes, 'Unable to create Pi Testnet payment');

  if (
    typeof order.amount !== 'number' ||
    typeof order.memo !== 'string' ||
    !order.metadata ||
    typeof order.metadata !== 'object'
  ) {
    throw new Error('Payment backend returned an invalid Challenge order.');
  }

  const localOrderId = order.paymentId;

  return new Promise((resolve, reject) => {
    let settled = false;

    win.Pi!.createPayment(
      {
        amount: order.amount!,
        memo: order.memo!,
        metadata: order.metadata!,
      },
      {
        onReadyForServerApproval: async (paymentId: string) => {
          try {
            let res: Response;
            try {
              res = await fetch(getPiApiUrl('/api/pi/payments/approve'), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${inMemoryBackendSessionToken}`,
                },
                body: JSON.stringify({ paymentId }),
              });
            } catch {
              throw new Error('Backend not deployed yet');
            }
            await parseJsonApiResponse<{ approved?: boolean }>(res, 'Server payment approval failed');
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Server payment approval failed'));
            }
          }
        },
        onReadyForServerCompletion: async (paymentId: string, txid: string) => {
          try {
            let res: Response;
            try {
              res = await fetch(getPiApiUrl('/api/pi/payments/complete'), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${inMemoryBackendSessionToken}`,
                },
                body: JSON.stringify({ paymentId, txid }),
              });
            } catch {
              throw new Error('Backend not deployed yet');
            }
            const completed = await parseJsonApiResponse<{
              completed?: boolean;
              granted?: boolean;
            }>(res, 'Server payment completion failed');

            if (!completed.completed) {
              throw new Error('Payment completion was not confirmed by the server.');
            }
            if (!settled) {
              settled = true;
              resolve({ paymentId, txid, granted: Boolean(completed.granted) });
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Server payment completion failed'));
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
              body: JSON.stringify({ paymentId: paymentId || localOrderId }),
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
            reject(error?.message ? error : new Error('Pi Testnet payment error'));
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

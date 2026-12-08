import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

const VERCEL_BACKEND_ORIGIN = 'https://arcade-rho-two.vercel.app';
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
  status?: {
    developer_approved?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
}

interface PiSDKWindow extends Window {
  Pi?: {
    init: (config: { version: string }) => Promise<void> | void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void,
    ) => Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
    createPayment: (paymentData: PiSDKPaymentData, callbacks: PiSDKPaymentCallbacks) => void;
  };
}

let piInitialized = false;
let piInitPromise: Promise<boolean> | null = null;
let authInProgress = false;
let paymentsScopeGranted = false;

// Session token & verified identity live strictly in memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;
let inMemoryVerifiedUser: { uid: string; username: string } | null = null;

// Buffered incomplete payments discovered during Pi.authenticate before server session token is ready
const pendingIncompletePayments: PiIncompletePayment[] = [];
let challengeRecoveredHandler: (() => void) | null = null;

export function setOnChallengeRecovered(handler: (() => void) | null): void {
  challengeRecoveredHandler = handler;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function getVerifiedPiUser(): { uid: string; username: string } | null {
  return inMemoryVerifiedUser;
}

export function clearPiSessionMemory(): void {
  inMemorySessionToken = null;
  inMemoryVerifiedUser = null;
  paymentsScopeGranted = false;
  pendingIncompletePayments.length = 0;
}

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

async function waitForPiObject(timeoutMs = 2000): Promise<PiSDKWindow['Pi'] | null> {
  if (typeof window === 'undefined') return null;
  const win = window as PiSDKWindow;
  if (win.Pi) return win.Pi;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 100));
    if (win.Pi) return win.Pi;
  }
  return null;
}

/**
 * Initializes the Pi SDK with { version: "2.0" }. Never calls Pi.authenticate on load.
 */
export async function initPiSdk(forceRetry = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (forceRetry) {
    piInitialized = false;
    piInitPromise = null;
  }
  if (piInitialized) return true;
  if (!piInitPromise) {
    piInitPromise = (async () => {
      try {
        const pi = await waitForPiObject(forceRetry ? 1500 : 2000);
        if (!pi) {
          piInitPromise = null;
          return false;
        }
        await pi.init({ version: '2.0' });
        piInitialized = true;
        return true;
      } catch {
        piInitPromise = null;
        return false;
      }
    })();
  }
  return piInitPromise;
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

async function resumeIncompletePayment(payment: PiIncompletePayment): Promise<void> {
  const paymentId = payment?.identifier;
  if (!paymentId || !inMemorySessionToken) return;
  if (payment.status?.cancelled || payment.status?.user_cancelled || payment.status?.developer_completed) {
    return;
  }

  try {
    const res = await fetch(getPiApiUrl('/api/pi/resume'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inMemorySessionToken}`,
      },
      body: JSON.stringify({
        paymentId,
        txid: payment.transaction?.txid,
      }),
    });
    if (!res.ok) return;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) return;
    const data = (await res.json().catch(() => ({}))) as {
      granted?: boolean;
      product?: string;
    };
    if (data.granted && data.product === CHALLENGE_PRODUCT_ID && challengeRecoveredHandler) {
      challengeRecoveredHandler();
    }
  } catch {
    // Non-blocking recovery; next sign-in will retry if still open
  }
}

function flushIncompletePayments(): void {
  if (!inMemorySessionToken || pendingIncompletePayments.length === 0) return;
  const queued = pendingIncompletePayments.splice(0, pendingIncompletePayments.length);
  for (const payment of queued) {
    void resumeIncompletePayment(payment);
  }
}

function onIncompletePaymentFound(incompletePayment: unknown): void {
  const payment = incompletePayment as PiIncompletePayment;
  if (!payment?.identifier) return;
  if (inMemorySessionToken) {
    void resumeIncompletePayment(payment);
  } else {
    pendingIncompletePayments.push(payment);
  }
}

/**
 * Tap-only Pi Sign-In:
 * - Never run on mount; strictly triggered by user tap.
 * - Guards against concurrent attempts via authInProgress.
 * - Races Pi.authenticate against a 15-second timeout.
 * - Exchanges ONLY accessToken with POST /api/pi/auth/login.
 */
export async function signInWithPi(): Promise<PiUser> {
  if (authInProgress) {
    throw new Error('Pi sign-in is already in progress. Please finish or wait up to 15s.');
  }
  if (!navigator.onLine) {
    throw new Error('Offline mode active. Reconnect inside Pi Browser to sign in with Pi.');
  }

  authInProgress = true;
  try {
    const initialized = await initPiSdk();
    const win = window as PiSDKWindow;
    if (!initialized || !win.Pi) {
      throw new Error('Pi SDK not loaded. Open in Pi Browser');
    }

    let timeoutHandle: number | undefined;
    const authResult = await Promise.race([
      win.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound),
      new Promise<never>((_, reject) => {
        timeoutHandle = window.setTimeout(() => {
          reject(new Error('Pi sign-in timed out after 15 seconds. Tap Try Pi Sign In Again.'));
        }, PI_AUTH_TIMEOUT_MS);
      }),
    ]).finally(() => {
      if (timeoutHandle !== undefined) {
        window.clearTimeout(timeoutHandle);
      }
    });

    const accessToken = authResult?.accessToken;
    if (typeof accessToken !== 'string' || !accessToken.trim()) {
      throw new Error('Pi authentication did not return a valid access token.');
    }

    paymentsScopeGranted = true;

    let res: Response;
    try {
      res = await fetch(getPiApiUrl('/api/pi/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: accessToken.trim() }),
      });
    } catch {
      throw new Error('Backend not deployed yet');
    }

    const payload = await parseJsonApiResponse<{
      sessionToken?: string;
      user?: { uid?: string; username?: string };
    }>(res, 'Pi login verification failed');

    if (!payload.sessionToken || !payload.user?.uid || !payload.user?.username) {
      throw new Error('Pi login backend returned an incomplete verified session.');
    }

    inMemorySessionToken = payload.sessionToken;
    inMemoryVerifiedUser = {
      uid: payload.user.uid,
      username: payload.user.username,
    };

    // Non-blocking recovery of any incomplete payments surfaced during Pi.authenticate
    flushIncompletePayments();

    return {
      uid: payload.user.uid,
      username: payload.user.username,
      mode: 'pi',
    };
  } finally {
    authInProgress = false;
  }
}

export async function logoutPiSession(): Promise<void> {
  const token = inMemorySessionToken;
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
 * 1) Requires verified Pi session in memory.
 * 2) Calls POST /api/pi/payments/create { product: "metro-runner-3d-challenge" }.
 * 3) Calls Pi.createPayment(order, callbacks) — never removes Pi's Share popup.
 * 4) Approve callback -> POST /api/pi/payments/approve { paymentId }.
 * 5) Complete callback -> POST /api/pi/payments/complete { paymentId, txid }.
 */
export async function payMetroRunnerChallenge(): Promise<{
  paymentId: string;
  txid: string;
  granted: boolean;
}> {
  if (!navigator.onLine) {
    throw new Error('Internet connection required for 0.1 Testnet π Challenge.');
  }
  const initialized = await initPiSdk();
  const win = window as PiSDKWindow;
  if (!initialized || !win.Pi) {
    throw new Error('Pi SDK not loaded. Open in Pi Browser');
  }
  if (!inMemorySessionToken || !inMemoryVerifiedUser || !paymentsScopeGranted) {
    throw new Error('Tap "Sign in with Pi" first before starting the 0.1 Testnet π Challenge.');
  }

  let createRes: Response;
  try {
    createRes = await fetch(getPiApiUrl('/api/pi/payments/create'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${inMemorySessionToken}`,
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
                  Authorization: `Bearer ${inMemorySessionToken}`,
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
                  Authorization: `Bearer ${inMemorySessionToken}`,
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
          if (inMemorySessionToken) {
            void fetch(getPiApiUrl('/api/pi/cancel'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${inMemorySessionToken}`,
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
          if (incomplete?.identifier && inMemorySessionToken) {
            void resumeIncompletePayment(incomplete);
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
          ...(inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {}),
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

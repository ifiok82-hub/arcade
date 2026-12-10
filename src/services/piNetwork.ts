import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

export const VERCEL_APP_URL = 'https://arcade-rho-two.vercel.app';
const PI_APPROVE_URL = `${VERCEL_APP_URL}/api/pi/payments/approve`;
const PI_COMPLETE_URL = `${VERCEL_APP_URL}/api/pi/payments/complete`;
const PI_RESUME_URL = `${VERCEL_APP_URL}/api/pi/resume`;
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
export const CHALLENGE_PRODUCT_ID = 'metro-runner-3d-challenge';

export function piLog(...args: unknown[]): void {
  console.log('[Pi]', ...args);
}

export class PiNotRealBrowserError extends Error {
  constructor(message = 'Not Pi Browser') {
    super(message);
    this.name = 'PiNotRealBrowserError';
  }
}

export function getPiApiUrl(apiPath: string): string {
  const normalized = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.pinet.com') || host === 'pinet.com') {
      return `${VERCEL_APP_URL}${normalized}`;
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
  onReadyForServerApproval: (paymentId: string) => void | Promise<void>;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void | Promise<void>;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: unknown) => void;
}

interface PiIncompletePayment {
  identifier?: string;
  transaction?: { txid?: string } | null;
}

interface PiSDKWindow extends Window {
  __piDone?: boolean;
  __pendingPayment?: string | null;
  __pendingPaymentTxid?: string | null;
  __piSignIn?: (e?: Event) => boolean;
  __piPay?: (e?: Event) => boolean;
  Pi?: {
    init: (config: { version: string; sandbox?: boolean }) => Promise<void> | void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void,
    ) => Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
    createPayment: (
      paymentData: PiSDKPaymentData,
      callbacks: PiSDKPaymentCallbacks,
    ) => Promise<unknown> | void;
  };
}

// Session tokens & verified identity live strictly in memory (never localStorage/sessionStorage)
let inMemoryAppStudioToken: string | null = null;
let inMemoryBackendSessionToken: string | null = null;
let inMemoryVerifiedUser: { uid: string; username: string } | null = null;

let challengeRecoveredHandler: (() => void) | null = null;
let externalSignInHandler: ((e?: Event) => void) | null = null;
let externalPayHandler: ((e?: Event) => void) | null = null;

export function setOnChallengeRecovered(handler: (() => void) | null): void {
  challengeRecoveredHandler = handler;
}

export function setGlobalPiButtonHandlers(handlers: {
  onSignIn?: (e?: Event) => void;
  onPay?: (e?: Event) => void;
}): void {
  externalSignInHandler = handlers.onSignIn ?? null;
  externalPayHandler = handlers.onPay ?? null;
  bindAllPiButtons();
}

export function bindAllPiButtons(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const win = window as PiSDKWindow;
  try {
    document.querySelectorAll<HTMLButtonElement>('.pi-signin-btn').forEach((btn) => {
      btn.disabled = false;
      btn.removeEventListener('click', win.__piSignIn as EventListener);
      btn.addEventListener('click', win.__piSignIn as EventListener);
      btn.onclick = win.__piSignIn || null;
      btn.setAttribute('onclick', 'window.__piSignIn && window.__piSignIn(event);return false;');
    });
    document.querySelectorAll<HTMLButtonElement>('.pi-pay-btn').forEach((btn) => {
      btn.disabled = false;
      btn.removeEventListener('click', win.__piPay as EventListener);
      btn.addEventListener('click', win.__piPay as EventListener);
      btn.onclick = win.__piPay || null;
      btn.setAttribute('onclick', 'window.__piPay && window.__piPay(event);return false;');
    });
  } catch (err) {
    piLog('Button bind error', err);
  }
}

// Define global handlers FIRST at module evaluation time before any Pi.init or React mount
if (typeof window !== 'undefined') {
  const win = window as PiSDKWindow;
  win.__piSignIn = function globalPiSignIn(e?: Event): boolean {
    try {
      if (e) {
        const ev = e as Event & { __piHandled?: boolean };
        if (ev.__piHandled) return false;
        ev.__piHandled = true;
        ev.preventDefault?.();
      }
      if (externalSignInHandler) {
        externalSignInHandler(e);
      } else {
        void signInWithPi().catch((err) => {
          piLog('Auth failed', err);
          if (typeof document !== 'undefined') {
            document.querySelectorAll<HTMLButtonElement>('.pi-signin-btn').forEach((b) => {
              b.textContent = 'Sign in with Pi';
              b.disabled = false;
            });
          }
        });
      }
    } catch (err) {
      piLog('Global signin error', err);
    }
    return false;
  };

  win.__piPay = function globalPiPay(e?: Event): boolean {
    try {
      if (e) {
        const ev = e as Event & { __piHandled?: boolean };
        if (ev.__piHandled) return false;
        ev.__piHandled = true;
        ev.preventDefault?.();
      }
      if (externalPayHandler) {
        externalPayHandler(e);
      } else {
        void payMetroRunnerChallenge().catch((err) => {
          piLog('Payment error', err);
        });
      }
    } catch (err) {
      piLog('Global pay error', err);
    }
    return false;
  };
}

export function getSessionToken(): string | null {
  return inMemoryAppStudioToken;
}

export function getVerifiedPiUser(): { uid: string; username: string } | null {
  return inMemoryVerifiedUser;
}

export function clearPiSessionMemory(): void {
  inMemoryAppStudioToken = null;
  inMemoryBackendSessionToken = null;
  inMemoryVerifiedUser = null;
  if (typeof window !== 'undefined') {
    const win = window as PiSDKWindow;
    win.__pendingPayment = null;
    win.__pendingPaymentTxid = null;
  }
}

export function detectPiBrowser(): {
  hasWindowPi: boolean;
  isRealPiBrowser: boolean;
  isWebView: boolean;
  userAgent: string;
  origin: string;
} {
  if (typeof window === 'undefined') {
    return { hasWindowPi: false, isRealPiBrowser: false, isWebView: false, userAgent: '', origin: '' };
  }
  const win = window as PiSDKWindow;
  const userAgent = navigator.userAgent || '';
  const hasWindowPi = Boolean(win.Pi);
  const isRealPiBrowser = /PiBrowser/i.test(userAgent);
  const isWebView = /\bwv\b/i.test(userAgent);
  const origin = window.location.origin || '';
  return { hasWindowPi, isRealPiBrowser, isWebView, userAgent, origin };
}

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

/**
 * Initializes Pi SDK ONCE ON PAGE LOAD ONLY (silently to console):
 * await Pi.init({ version: "2.0", sandbox: true }) guarded by window.__piDone.
 * NEVER called inside tap handlers. NEVER shown on screen.
 */
export async function initPiOnPageLoad(): Promise<'ready' | 'missing'> {
  if (typeof window === 'undefined') return 'missing';
  const win = window as PiSDKWindow;
  const diag = detectPiBrowser();
  if (!win.Pi) {
    piLog('Pi SDK missing', diag);
    return 'missing';
  }
  if (win.__piDone) {
    return 'ready';
  }
  try {
    await win.Pi.init({ version: '2.0', sandbox: true });
    win.__piDone = true;
    piLog('Pi ready', diag);
  } catch (err) {
    win.__piDone = false;
    piLog('Pi.init error', err, diag);
  }
  return win.__piDone ? 'ready' : 'missing';
}

/**
 * Strictly SYNC, NON-BLOCKING handler for Pi.authenticate.
 * Never awaits, never fetches, never throws — returns immediately so Pi.authenticate resolves cleanly.
 */
function onIncompletePaymentFound(p: unknown): void {
  try {
    const payment = p as PiIncompletePayment | null | undefined;
    const win = window as PiSDKWindow;
    win.__pendingPayment = payment && payment.identifier ? payment.identifier : null;
    win.__pendingPaymentTxid = payment?.transaction?.txid ?? null;
    piLog('Incomplete payment recorded', win.__pendingPayment);
  } catch {
    // Never throw inside Pi SDK callback
  }
}

async function exchangeBackendSession(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(`${VERCEL_APP_URL}/api/pi/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) return null;
    const payload = (await res.json().catch(() => null)) as { sessionToken?: string } | null;
    return payload?.sessionToken || null;
  } catch (err) {
    piLog('Backend session exchange unavailable', err);
    return null;
  }
}

async function resumePayment(paymentId: string, txid?: string | null): Promise<void> {
  if (!paymentId) return;
  const win = window as PiSDKWindow;
  try {
    const res = await fetch(PI_RESUME_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(inMemoryBackendSessionToken
          ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
          : {}),
      },
      body: JSON.stringify(txid ? { paymentId, txid } : { paymentId }),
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
    piLog('Pending payment resume failed', err);
  }
}

/**
 * Tap-only Pi Sign-In (Popup 1):
 * - Logs ONLY via piLog() to console, never to screen.
 * - NEVER blocked by authInProgress or disabled button state.
 * - Calls Pi.authenticate(['username'], onIncompletePaymentFound) SYNCHRONOUSLY
 *   on every tap with NO await, NO fetch, NO setTimeout, NO Pi.init before it.
 * - Exchanges accessToken with App Studio AFTER Pi.authenticate resolves.
 * - Resumes any pending payment AFTER auth succeeds in a separate non-blocking try/catch.
 */
export function signInWithPi(): Promise<PiUser> {
  piLog('TAP signin');
  const diag = detectPiBrowser();
  piLog('Env', diag);

  if (!diag.isRealPiBrowser) {
    piLog('Not Pi Browser', diag.userAgent);
    return Promise.reject(new PiNotRealBrowserError('Not Pi Browser'));
  }

  if (!navigator.onLine) {
    piLog('Offline');
    return Promise.reject(new Error('Offline'));
  }

  const win = window as PiSDKWindow;
  if (!win.Pi) {
    piLog('Pi SDK missing');
    return Promise.reject(new Error('Pi SDK missing'));
  }

  let rawAuthPromise: Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
  try {
    rawAuthPromise = win.Pi.authenticate(['username'], onIncompletePaymentFound);
  } catch (syncErr) {
    piLog('Auth failed', syncErr);
    return Promise.reject(syncErr instanceof Error ? syncErr : new Error(String(syncErr)));
  }

  return rawAuthPromise
    .then(async (auth) => {
      if (!auth || typeof auth.accessToken !== 'string' || !auth.accessToken.trim()) {
        throw new Error('No accessToken');
      }

      const cleanAccessToken = auth.accessToken.trim();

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
        throw new Error('Invalid App Studio');
      }

      inMemoryAppStudioToken = appStudioData.sessionToken;
      inMemoryVerifiedUser = {
        uid: appStudioData.user.uid.trim(),
        username: appStudioData.user.username.trim().replace(/^@/, ''),
      };

      piLog('Signed in', inMemoryVerifiedUser.username);
      inMemoryBackendSessionToken = await exchangeBackendSession(cleanAccessToken);

      if (win.__pendingPayment) {
        try {
          void resumePayment(win.__pendingPayment, win.__pendingPaymentTxid).catch(() => {});
        } catch {
          // Never block login on pending resume
        }
      }

      return {
        uid: inMemoryVerifiedUser.uid,
        username: inMemoryVerifiedUser.username,
        mode: 'pi' as const,
      };
    })
    .catch((err) => {
      piLog('Auth failed', err);
      throw err instanceof Error ? err : new Error(String(err));
    });
}

export async function logoutPiSession(): Promise<void> {
  const token = inMemoryBackendSessionToken;
  clearPiSessionMemory();
  if (!token || !navigator.onLine) return;
  try {
    await fetch(`${VERCEL_APP_URL}/api/pi/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Ignore network logout errors
  }
}

/**
 * Payment Popup 2 — Metro Runner 3D Challenge (0.1 Testnet π):
 * - Non-async so Pi.createPayment runs SYNCHRONOUSLY inside button tap (zero prior await!).
 * - All logs go strictly to console via piLog().
 * - onReadyForServerApproval calls absolute https://arcade-rho-two.vercel.app/api/pi/payments/approve.
 * - onReadyForServerCompletion calls absolute https://arcade-rho-two.vercel.app/api/pi/payments/complete.
 */
export function payMetroRunnerChallenge(): Promise<{
  paymentId: string;
  txid: string;
  completed: boolean;
}> {
  if (!inMemoryAppStudioToken || !inMemoryVerifiedUser) {
    piLog('Sign in first');
    return Promise.reject(new Error('Sign in first'));
  }
  const diag = detectPiBrowser();
  if (!diag.isRealPiBrowser) {
    piLog('Not Pi Browser', diag.userAgent);
    return Promise.reject(new PiNotRealBrowserError('Not Pi Browser'));
  }
  if (!navigator.onLine) {
    piLog('Offline during payment');
    return Promise.reject(new Error('Offline'));
  }
  const win = window as PiSDKWindow;
  if (!win.Pi) {
    piLog('Pi SDK missing');
    return Promise.reject(new Error('Pi SDK missing'));
  }

  piLog('TAP payMetroRunnerChallenge');

  return new Promise((resolve, reject) => {
    let settled = false;

    try {
      const payCall = win.Pi!.createPayment(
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
            piLog('Approving', paymentId);
            try {
              const r = await fetch(PI_APPROVE_URL, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(inMemoryBackendSessionToken
                    ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
                    : {}),
                },
                body: JSON.stringify({ paymentId }),
              });
              const o = (await r.json().catch(() => ({}))) as {
                ok?: boolean;
                approved?: boolean;
                error?: string;
              };
              piLog('APPROVE', r.status, o);
              if (!r.ok || !o.approved) {
                const err = new Error(`Approve failed: ${o.error || r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
            } catch (err) {
              const approveErr =
                err instanceof Error ? err : new Error(`Approve failed: ${String(err)}`);
              piLog('APPROVE ERROR', approveErr);
              if (!settled) {
                settled = true;
                reject(approveErr);
              }
              throw approveErr;
            }
          },
          onReadyForServerCompletion: async (paymentId: string, txid: string) => {
            piLog('Completing', paymentId, txid);
            try {
              const r = await fetch(PI_COMPLETE_URL, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(inMemoryBackendSessionToken
                    ? { Authorization: `Bearer ${inMemoryBackendSessionToken}` }
                    : {}),
                },
                body: JSON.stringify({ paymentId, txid }),
              });
              const o = (await r.json().catch(() => ({}))) as {
                completed?: boolean;
                error?: string;
              };
              piLog('COMPLETE', r.status, o);
              if (!r.ok || !o.completed) {
                const err = new Error(`Complete failed: ${o.error || r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
              piLog('Payment verified', paymentId, txid);
              if (!settled) {
                settled = true;
                resolve({ paymentId, txid, completed: true });
              }
            } catch (err) {
              const completeErr =
                err instanceof Error ? err : new Error(`Complete failed: ${String(err)}`);
              piLog('COMPLETE ERROR', completeErr);
              if (!settled) {
                settled = true;
                reject(completeErr);
              }
              throw completeErr;
            }
          },
          onCancel: (paymentId: string) => {
            piLog('Payment cancelled', paymentId);
            if (inMemoryBackendSessionToken) {
              void fetch(`${VERCEL_APP_URL}/api/pi/cancel`, {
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
            piLog('Payment error', error, payment);
            const incomplete = payment as PiIncompletePayment | undefined;
            if (incomplete?.identifier) {
              void resumePayment(incomplete.identifier, incomplete.transaction?.txid).catch(
                () => {},
              );
            }
            if (!settled) {
              settled = true;
              reject(error instanceof Error ? error : new Error(String(error)));
            }
          },
        },
      );
      if (payCall && typeof (payCall as Promise<unknown>).catch === 'function') {
        void (payCall as Promise<unknown>).catch((err: unknown) => {
          piLog('Payment promise rejected', err);
          if (!settled) {
            settled = true;
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      }
    } catch (syncErr) {
      piLog('Payment sync throw', syncErr);
      if (!settled) {
        settled = true;
        reject(syncErr instanceof Error ? syncErr : new Error(String(syncErr)));
      }
    }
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

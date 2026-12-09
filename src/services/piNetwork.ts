import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

export const VERCEL_APP_URL = 'https://arcade-rho-two.vercel.app';
const PI_APPROVE_URL = `${VERCEL_APP_URL}/api/pi/payments/approve`;
const PI_COMPLETE_URL = `${VERCEL_APP_URL}/api/pi/payments/complete`;
const PI_RESUME_URL = `${VERCEL_APP_URL}/api/pi/resume`;
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_AUTH_TIMEOUT_MS = 10_000;
export const CHALLENGE_PRODUCT_ID = 'metro-runner-3d-challenge';

export const NOT_REAL_PI_BROWSER_MESSAGE =
  'STOP - You are NOT in Pi Browser. - This is a WebView/Chrome WebView, Pi popups can NEVER appear here. Close this completely, do NOT tap Sign in again here, open the REAL Pi Browser app (purple Pi icon from Play Store), then in Pi Browser type https://arcade-rho-two.vercel.app/ and tap Sign in.';

export function buildNotRealPiBrowserMessage(ua: string): string {
  return `STOP - You are NOT in Pi Browser. UA = ${ua} - This is a WebView/Chrome WebView, Pi popups can NEVER appear here. Close this completely, do NOT tap Sign in again here, open the REAL Pi Browser app (purple Pi icon from Play Store), then in Pi Browser type https://arcade-rho-two.vercel.app/ and tap Sign in.`;
}

export class PiNotRealBrowserError extends Error {
  constructor(message = NOT_REAL_PI_BROWSER_MESSAGE) {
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
  __authBusy?: boolean;
  __pendingPayment?: string | null;
  __pendingPaymentTxid?: string | null;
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

let paymentsScopeGranted = false;

// Session tokens & verified identity live strictly in memory (never localStorage/sessionStorage)
let inMemoryAppStudioToken: string | null = null;
let inMemoryBackendSessionToken: string | null = null;
let inMemoryVerifiedUser: { uid: string; username: string } | null = null;

let challengeRecoveredHandler: (() => void) | null = null;

export function setOnChallengeRecovered(handler: (() => void) | null): void {
  challengeRecoveredHandler = handler;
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

export function isSandboxHostname(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1';
}

/**
 * Initializes Pi SDK ONCE ON PAGE LOAD ONLY:
 * - On live HTTPS (arcade-rho-two.vercel.app / pinet.com) inside real mobile Pi Browser,
 *   sandbox MUST be false so sdk.minepi.com connects to the Pi Browser native bridge rather than sandbox.minepi.com.
 * - On localhost/127.0.0.1, sandbox is true.
 */
export async function initPiOnPageLoad(): Promise<'ready' | 'missing'> {
  if (typeof window === 'undefined') return 'missing';
  const win = window as PiSDKWindow;
  if (!win.Pi) return 'missing';
  if (win.__piDone) return 'ready';
  win.__piDone = true;
  const sandbox = isSandboxHostname();
  try {
    await win.Pi.init({ version: '2.0', sandbox });
    console.log('[PiAuth] Pi.init completed on page load:', { version: '2.0', sandbox });
  } catch (err) {
    win.__piDone = false;
    console.error('[PiAuth] Pi.init on page load failed:', err);
  }
  return 'ready';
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
    console.warn('[PiAuth] /api/pi/auth/login unavailable:', err);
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
    console.warn('[PiAuth] Pending payment resume failed safely:', err);
  }
}

function buildDiagnosticsSuffix(): string {
  const { hasWindowPi, isRealPiBrowser, isWebView, userAgent, origin } = detectPiBrowser();
  return `Pi exists: ${hasWindowPi} | isRealPiBrowser: ${isRealPiBrowser} | isWebView: ${isWebView} | Sandbox: ${isSandboxHostname()} | Origin: ${origin} | UA: ${userAgent}`;
}

/**
 * Tap-only Pi Sign-In (Popup 1):
 * - Calls Pi.authenticate(['username', 'payments'], onIncompletePaymentFound) SYNCHRONOUSLY
 *   as the FIRST SDK call in the tap handler with NO await, NO fetch, NO setTimeout, NO Pi.init before it.
 * - Exchanges accessToken with App Studio AFTER Pi.authenticate resolves.
 * - Resumes any pending payment AFTER auth succeeds in a separate non-blocking try/catch.
 */
export function signInWithPi(): Promise<PiUser> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isRealPiBrowser = /PiBrowser/i.test(ua);
  if (!isRealPiBrowser) {
    return Promise.reject(new PiNotRealBrowserError(buildNotRealPiBrowserMessage(ua)));
  }

  const win = window as PiSDKWindow;
  if (win.__authBusy) {
    return Promise.reject(new Error('Sign-in is already waiting for Pi popup.'));
  }

  if (!navigator.onLine) {
    return Promise.reject(
      new Error('Offline mode active. Reconnect inside Pi Browser to sign in with Pi.'),
    );
  }

  if (!win.Pi) {
    return Promise.reject(new Error(`Pi SDK missing. ${buildDiagnosticsSuffix()}`));
  }

  win.__authBusy = true;

  // CRITICAL: Invoke Pi.authenticate SYNCHRONOUSLY with ZERO prior await / fetch / setTimeout / Pi.init
  let rawAuthPromise: Promise<{ accessToken: string; user?: { uid?: string; username?: string } }>;
  try {
    rawAuthPromise = win.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound);
  } catch (syncErr) {
    win.__authBusy = false;
    const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
    return Promise.reject(new Error(`Sign-in failed: ${msg}. ${buildDiagnosticsSuffix()}`));
  }

  let timer: number | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      win.__authBusy = false;
      reject(new Error(`Pi sign-in timed out after 10s. ${buildDiagnosticsSuffix()}`));
    }, PI_AUTH_TIMEOUT_MS);
  });

  return Promise.race([rawAuthPromise, timeoutPromise])
    .then(async (auth) => {
      if (timer !== undefined) window.clearTimeout(timer);

      if (!auth || typeof auth.accessToken !== 'string' || !auth.accessToken.trim()) {
        throw new Error('No accessToken');
      }

      const cleanAccessToken = auth.accessToken.trim();
      paymentsScopeGranted = true;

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
      if (timer !== undefined) window.clearTimeout(timer);
      const e = err as { message?: string; code?: string | number } | null;
      const msg = e?.message || String(err);
      const code = e?.code ?? 'none';
      console.error('PI AUTH ERROR:', msg, err);

      if (msg.includes('Pi exists:') || msg.includes('Offline mode active.')) {
        throw new Error(msg);
      }
      throw new Error(`Sign-in failed: ${msg} (code: ${code}). ${buildDiagnosticsSuffix()}`);
    })
    .finally(() => {
      if (timer !== undefined) window.clearTimeout(timer);
      win.__authBusy = false;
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
 * - onReadyForServerApproval calls absolute https://arcade-rho-two.vercel.app/api/pi/payments/approve.
 * - onReadyForServerCompletion calls absolute https://arcade-rho-two.vercel.app/api/pi/payments/complete.
 */
export function payMetroRunnerChallenge(
  onStatus?: (msg: string) => void,
): Promise<{
  paymentId: string;
  txid: string;
  completed: boolean;
}> {
  if (!inMemoryAppStudioToken || !inMemoryVerifiedUser || !paymentsScopeGranted) {
    return Promise.reject(new Error('Sign in first'));
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (!/PiBrowser/i.test(ua)) {
    return Promise.reject(new PiNotRealBrowserError(buildNotRealPiBrowserMessage(ua)));
  }
  if (!navigator.onLine) {
    return Promise.reject(new Error('Internet connection required for 0.1 Testnet π Challenge.'));
  }
  const win = window as PiSDKWindow;
  if (!win.Pi) {
    return Promise.reject(new Error(`Pi SDK missing. ${buildDiagnosticsSuffix()}`));
  }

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
            onStatus?.(`Approving ${paymentId}...`);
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
              const ct = (r.headers.get('content-type') || '').toLowerCase();
              if (!ct.includes('application/json')) {
                console.log('APPROVE', r.status, 'non-JSON');
                const err = new Error(`Approve failed: ${r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
              const o = (await r.json().catch(() => ({}))) as {
                ok?: boolean;
                approved?: boolean;
                error?: string;
              };
              console.log('APPROVE', r.status, o);
              if (!r.ok || !o.approved) {
                const err = new Error(`Approve failed: ${o.error || r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
              onStatus?.('Approved, waiting for wallet...');
            } catch (err) {
              const approveErr =
                err instanceof Error ? err : new Error(`Approve failed: ${String(err)}`);
              console.error('APPROVE ERROR:', approveErr);
              if (!settled) {
                settled = true;
                reject(approveErr);
              }
              throw approveErr;
            }
          },
          onReadyForServerCompletion: async (paymentId: string, txid: string) => {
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
              const ct = (r.headers.get('content-type') || '').toLowerCase();
              if (!ct.includes('application/json')) {
                console.log('COMPLETE', r.status, 'non-JSON');
                const err = new Error(`Complete failed: ${r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
              const o = (await r.json().catch(() => ({}))) as {
                completed?: boolean;
                error?: string;
              };
              console.log('COMPLETE', r.status, o);
              if (!r.ok || !o.completed) {
                const err = new Error(`Complete failed: ${o.error || r.status}`);
                if (!settled) {
                  settled = true;
                  reject(err);
                }
                throw err;
              }
              if (!settled) {
                settled = true;
                resolve({ paymentId, txid, completed: true });
              }
            } catch (err) {
              const completeErr =
                err instanceof Error ? err : new Error(`Complete failed: ${String(err)}`);
              console.error('COMPLETE ERROR:', completeErr);
              if (!settled) {
                settled = true;
                reject(completeErr);
              }
              throw completeErr;
            }
          },
          onCancel: (paymentId: string) => {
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
            const incomplete = payment as PiIncompletePayment | undefined;
            if (incomplete?.identifier) {
              void resumePayment(incomplete.identifier, incomplete.transaction?.txid).catch(
                () => {},
              );
            }
            if (!settled) {
              settled = true;
              reject(new Error(`Payment error: ${error?.message || String(error)}`));
            }
          },
        },
      );
      if (payCall && typeof (payCall as Promise<unknown>).catch === 'function') {
        void (payCall as Promise<unknown>).catch((err: unknown) => {
          if (!settled) {
            settled = true;
            const msg = err instanceof Error ? err.message : String(err);
            reject(new Error(`Payment error: ${msg}`));
          }
        });
      }
    } catch (syncErr) {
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

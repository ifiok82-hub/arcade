import { createGameplayHash, createNonce } from './integrity';
import type { AuthoritativePiOffer } from '../game/catalog';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

const VERCEL_BACKEND_ORIGIN = 'https://arcade-rho-two.vercel.app';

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
let paymentsScopeGranted = false;

// Session token & verified identity live strictly in memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;
let inMemoryVerifiedUser: { uid: string; username: string } | null = null;

// Buffered incomplete payments discovered during Pi.authenticate before server session token is issued
const pendingIncompletePayments: PiIncompletePayment[] = [];
let entitlementRecoveredHandler: ((entitlement: AuthoritativePiOffer) => void) | null = null;

export function setOnEntitlementRecovered(
  handler: ((entitlement: AuthoritativePiOffer) => void) | null,
): void {
  entitlementRecoveredHandler = handler;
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

async function waitForPiObject(timeoutMs = 2500): Promise<PiSDKWindow['Pi'] | null> {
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
 * Awaits Pi.init({ version: "2.0" }) fully before returning.
 */
export async function initPiSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (piInitialized) return true;
  if (!piInitPromise) {
    piInitPromise = (async () => {
      try {
        const pi = await waitForPiObject();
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

async function resumeIncompletePayment(payment: PiIncompletePayment): Promise<void> {
  const paymentId = payment?.identifier;
  if (!paymentId || !inMemorySessionToken) return;
  if (payment.status?.cancelled || payment.status?.user_cancelled || payment.status?.developer_completed) {
    return;
  }

  try {
    if (!payment.status?.developer_approved) {
      await fetch(getPiApiUrl('/api/pi/approve'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${inMemorySessionToken}`,
        },
        body: JSON.stringify({ paymentId }),
      });
    }

    const txid = payment.transaction?.txid;
    if (txid && !payment.status?.developer_completed) {
      const completeRes = await fetch(getPiApiUrl('/api/pi/complete'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${inMemorySessionToken}`,
        },
        body: JSON.stringify({ paymentId, txid }),
      });
      if (completeRes.ok) {
        const body = (await completeRes.json().catch(() => ({}))) as {
          granted?: boolean;
          entitlement?: AuthoritativePiOffer;
        };
        if (body.granted && body.entitlement && entitlementRecoveredHandler) {
          entitlementRecoveredHandler(body.entitlement);
        }
      }
    }
  } catch {
    // Best-effort cleanup of incomplete payments on next auth
  }
}

async function flushIncompletePayments(): Promise<void> {
  while (pendingIncompletePayments.length > 0 && inMemorySessionToken) {
    const next = pendingIncompletePayments.shift();
    if (next) {
      await resumeIncompletePayment(next);
    }
  }
}

function handleIncompletePaymentFound(incompletePayment: unknown): void {
  const payment = incompletePayment as PiIncompletePayment;
  if (!payment?.identifier) return;
  if (inMemorySessionToken) {
    void resumeIncompletePayment(payment);
  } else {
    pendingIncompletePayments.push(payment);
  }
}

/**
 * Popup 1: Authenticates the Pioneer with ['username', 'payments'] via Pi.authenticate,
 * exchanges ONLY accessToken with our backend (/api/pi/auth/login),
 * keeps sessionToken strictly in memory, and resumes any incomplete payments.
 */
export async function authenticateWithPi(): Promise<PiUser> {
  if (!navigator.onLine) {
    throw new Error('You are currently offline. Play in Offline Guest Mode or reconnect to sign in with Pi.');
  }
  const initialized = await initPiSdk();
  if (!initialized) {
    throw new Error('Pi Browser SDK is unavailable here. Open inside the Pi Browser (pinet.com) or play Offline.');
  }
  const win = window as PiSDKWindow;
  const authResult = await win.Pi!.authenticate(['username', 'payments'], handleIncompletePaymentFound);
  paymentsScopeGranted = true;

  const accessToken = authResult?.accessToken;
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    throw new Error('Pi authentication did not return a valid access token.');
  }

  const res = await fetch(getPiApiUrl('/api/pi/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: accessToken.trim() }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Pi auth backend (/api/pi/auth/login) returned HTTP ${res.status} (non-JSON).`);
  }

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    sessionToken?: string;
    user?: { uid?: string; username?: string };
  };

  if (!res.ok || !payload.sessionToken || !payload.user?.uid || !payload.user?.username) {
    throw new Error(payload.error || 'Server verification of Pi authentication failed.');
  }

  inMemorySessionToken = payload.sessionToken;
  inMemoryVerifiedUser = {
    uid: payload.user.uid,
    username: payload.user.username,
  };

  await flushIncompletePayments();

  return {
    uid: payload.user.uid,
    username: payload.user.username,
    mode: 'pi',
  };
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
 * Two-popup Pi Testnet payment flow (U2A):
 * 1) Popup 1: Pi.authenticate(['username', 'payments'], onIncompletePaymentFound)
 * 2) Backend prepare: POST /api/pi/payments/prepare -> authoritative amount, memo, metadata
 * 3) Popup 2: Pi.createPayment({ amount, memo, metadata }, { onReadyForServerApproval, onReadyForServerCompletion, onCancel, onError })
 */
export async function createPiTestnetPayment(params: {
  amount: number;
  memo: string;
  gameId: GameId;
  itemId: string;
}): Promise<{ paymentId: string; txid: string; entitlement?: AuthoritativePiOffer }> {
  if (!navigator.onLine) {
    throw new Error('Internet connection required for Pi Testnet payments.');
  }
  const initialized = await initPiSdk();
  if (!initialized) {
    throw new Error('Official Pi payments require Pi Browser. Earn local Training Coins offline anytime.');
  }

  // Popup 1: Always run Pi.authenticate(['username', 'payments']) first on every Challenge/Store purchase
  await authenticateWithPi();
  if (!inMemorySessionToken || !paymentsScopeGranted) {
    throw new Error('Pi authentication is required before making a Testnet payment.');
  }

  // Server prepare: authoritative amount, memo & Testnet metadata
  const prepRes = await fetch(getPiApiUrl('/api/pi/payments/prepare'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemorySessionToken}`,
    },
    body: JSON.stringify({
      gameId: params.gameId,
      itemId: params.itemId,
      network: 'Pi Testnet',
    }),
  });

  const prepContentType = prepRes.headers.get('content-type') || '';
  if (!prepContentType.includes('application/json')) {
    throw new Error(
      `Pi Testnet payment backend (/api/pi/payments/prepare) returned HTTP ${prepRes.status} (non-JSON).`,
    );
  }

  const prepPayload = (await prepRes.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    orderId?: string;
    paymentId?: string;
    network?: string;
    amount?: number;
    memo?: string;
    metadata?: Record<string, unknown>;
  };

  if (prepPayload.network && prepPayload.network !== 'Pi Testnet') {
    throw new Error('Pi Mainnet is disabled. Only Pi Testnet payments are permitted.');
  }

  if (
    !prepRes.ok ||
    prepPayload.success === false ||
    typeof prepPayload.amount !== 'number' ||
    !prepPayload.memo ||
    !prepPayload.metadata
  ) {
    throw new Error(
      prepPayload.error || `Unable to prepare Pi Testnet payment order (HTTP ${prepRes.status}).`,
    );
  }

  const win = window as PiSDKWindow;
  const preparedOrderId = prepPayload.orderId || prepPayload.paymentId;

  // Popup 2: Official Pi.createPayment()
  return new Promise((resolve, reject) => {
    let settled = false;
    win.Pi!.createPayment(
      {
        amount: prepPayload.amount!,
        memo: prepPayload.memo!,
        metadata: prepPayload.metadata!,
      },
      {
        onReadyForServerApproval: async (paymentId: string) => {
          try {
            const res = await fetch(getPiApiUrl('/api/pi/approve'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${inMemorySessionToken}`,
              },
              body: JSON.stringify({ paymentId }),
            });
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('application/json')) {
              throw new Error(`Approval backend returned HTTP ${res.status} (non-JSON).`);
            }
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            if (!res.ok) {
              throw new Error(body.error || 'Server payment approval failed');
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Payment approval failed'));
            }
          }
        },
        onReadyForServerCompletion: async (paymentId: string, txid: string) => {
          try {
            const res = await fetch(getPiApiUrl('/api/pi/complete'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${inMemorySessionToken}`,
              },
              body: JSON.stringify({ paymentId, txid }),
            });
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('application/json')) {
              throw new Error(`Completion backend returned HTTP ${res.status} (non-JSON).`);
            }
            const body = (await res.json().catch(() => ({}))) as {
              error?: string;
              entitlement?: AuthoritativePiOffer;
            };
            if (!res.ok) {
              throw new Error(body.error || 'Server payment completion failed');
            }
            if (!settled) {
              settled = true;
              resolve({ paymentId, txid, entitlement: body.entitlement });
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Payment completion failed'));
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
              body: JSON.stringify({ paymentId, orderId: preparedOrderId }),
              keepalive: true,
            }).catch(() => {});
          }
          if (!settled) {
            settled = true;
            reject(new Error('Payment cancelled'));
          }
        },
        onError: async (error: Error, payment?: unknown) => {
          const incomplete = payment as PiIncompletePayment | undefined;
          if (incomplete?.identifier && inMemorySessionToken) {
            await resumeIncompletePayment(incomplete);
            if (!settled) {
              settled = true;
              reject(new Error('Resolved an incomplete Pi Testnet payment. Please tap Pay again.'));
            }
            return;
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

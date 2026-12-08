import { createGameplayHash, createNonce } from './integrity';
import type { GameId, LeaderboardEntry, PiUser, RunRecord } from '../types/game';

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
}

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';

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
 * Sandbox mode is auto-detected by the Pi SDK and never passed explicitly.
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

async function handleIncompletePaymentFound(incompletePayment: unknown): Promise<void> {
  try {
    const payment = incompletePayment as { identifier?: string; transaction?: { txid?: string } };
    if (payment?.identifier && payment?.transaction?.txid) {
      await fetch('/api/pi/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {}),
        },
        body: JSON.stringify({ paymentId: payment.identifier, txid: payment.transaction.txid }),
      });
    }
  } catch {
    // Ignore incomplete payment cleanup failure
  }
}

/**
 * STEP 1 & STEP 2:
 * 1. Awaits Pi.init({ version: "2.0" })
 * 2. Calls Pi.authenticate(["username"], onIncompletePaymentFound)
 * 3. Extracts ONLY accessToken (ignoring browser uid/username) and exchanges it via POST /api/pi/auth/login
 *    (with a static-host fallback ONLY when /api/pi/auth/login is unavailable, guaranteeing 1 exchange per login)
 * 4. Keeps the sessionToken in JS memory and returns the verified user identity.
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
  const authResult = await win.Pi!.authenticate(['username'], handleIncompletePaymentFound);
  const accessToken = authResult?.accessToken;
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    throw new Error('Pi authentication did not return a valid access token.');
  }

  // Exchange accessToken server-side with App Studio (never send browser uid/username)
  let res = await fetch('/api/pi/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: accessToken.trim() }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
    // Deployed as static frontend without Express backend: exchange directly once from browser
    res = await fetch(APP_STUDIO_LOGIN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: accessToken.trim() }),
    });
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
    await fetch('/api/pi/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Ignore network logout errors
  }
}

/**
 * Strictly merchant-only Pi payment via official Pi.createPayment().
 * Peer-to-peer user transfers are never initiated to prevent 419/escrow fraud.
 */
export async function createPiTestnetPayment(params: {
  amount: number;
  memo: string;
  gameId: GameId;
  itemId: string;
}): Promise<{ paymentId: string; txid: string }> {
  if (!navigator.onLine) {
    throw new Error('Internet connection required for Pi Network payments.');
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0 || params.amount > 100) {
    throw new Error('Invalid Pi payment amount.');
  }
  const initialized = await initPiSdk();
  if (!initialized) {
    throw new Error('Official Pi payments require Pi Browser. Earn local Training Coins offline anytime.');
  }
  const win = window as PiSDKWindow;

  if (!paymentsScopeGranted) {
    await win.Pi!.authenticate(['username', 'payments'], handleIncompletePaymentFound);
    paymentsScopeGranted = true;
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    win.Pi!.createPayment(
      {
        amount: Number(params.amount.toFixed(4)),
        memo: params.memo.slice(0, 120),
        metadata: {
          gameId: params.gameId,
          itemId: params.itemId,
          merchantFlow: 'official_pi_arcade_global',
        },
      },
      {
        onReadyForServerApproval: async (paymentId: string) => {
          try {
            const res = await fetch('/api/pi/approve', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {}),
              },
              body: JSON.stringify({ paymentId }),
            });
            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              throw new Error(errBody.error || 'Server payment approval failed');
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
            const res = await fetch('/api/pi/complete', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {}),
              },
              body: JSON.stringify({ paymentId, txid }),
            });
            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              throw new Error(errBody.error || 'Server payment completion failed');
            }
            if (!settled) {
              settled = true;
              resolve({ paymentId, txid });
            }
          } catch (err) {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error('Payment completion failed'));
            }
          }
        },
        onCancel: () => {
          if (!settled) {
            settled = true;
            reject(new Error('Pi payment cancelled'));
          }
        },
        onError: (error: Error) => {
          if (!settled) {
            settled = true;
            reject(error || new Error('Pi payment error'));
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
      const res = await fetch('/api/leaderboard', {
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
        // 409 = already synced / duplicate nonce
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
  const res = await fetch(`/api/leaderboard${qs}`);
  if (!res.ok) {
    throw new Error('Failed to load Pi Pioneers leaderboard');
  }
  const data = (await res.json()) as { entries: LeaderboardEntry[] };
  return data.entries || [];
}

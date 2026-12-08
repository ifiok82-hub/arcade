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
    init: (config: { version: string; sandbox?: boolean }) => void;
    authenticate: (
      scopes: string[],
      onIncompletePaymentFound?: (payment: unknown) => void,
    ) => Promise<{ accessToken: string; user: { uid: string; username: string } }>;
    createPayment: (paymentData: PiSDKPaymentData, callbacks: PiSDKPaymentCallbacks) => void;
  };
}

let piInitialized = false;

export function isPiSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as PiSDKWindow).Pi);
}

export function initPiSdk(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as PiSDKWindow;
  if (!win.Pi) return false;
  if (!piInitialized) {
    try {
      const isSandboxHost =
        window.location.hostname === 'localhost' ||
        window.location.hostname.includes('ais-dev') ||
        window.location.hostname.includes('sandbox');
      win.Pi.init({ version: '2.0', sandbox: isSandboxHost });
      piInitialized = true;
    } catch {
      return false;
    }
  }
  return true;
}

export async function authenticateWithPi(): Promise<PiUser> {
  if (!navigator.onLine) {
    throw new Error('You are currently offline. Play in Offline Guest Mode or reconnect to sign in with Pi.');
  }
  if (!initPiSdk()) {
    throw new Error('Pi Browser SDK is unavailable here. Open inside the Pi Browser (pinet.com) or play Offline.');
  }
  const win = window as PiSDKWindow;
  const authResult = await win.Pi!.authenticate(['username', 'payments'], async (incompletePayment) => {
    try {
      const payment = incompletePayment as { identifier?: string; transaction?: { txid?: string } };
      if (payment?.identifier && payment?.transaction?.txid) {
        await fetch('/api/pi/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId: payment.identifier, txid: payment.transaction.txid }),
        });
      }
    } catch {
      // Ignore incomplete payment cleanup failure
    }
  });

  return {
    uid: authResult.user.uid,
    username: authResult.user.username,
    accessToken: authResult.accessToken,
    mode: 'pi',
  };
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
  if (!initPiSdk()) {
    throw new Error('Official Pi payments require Pi Browser. Earn local Training Coins offline anytime.');
  }
  const win = window as PiSDKWindow;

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
              headers: { 'Content-Type': 'application/json' },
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
              headers: { 'Content-Type': 'application/json' },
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
  user: PiUser | null,
): Promise<string[]> {
  if (!navigator.onLine || runs.length === 0) return [];
  const username = user?.username ? `@${user.username.replace(/^@/, '')}` : 'Guest Pioneer';
  const isPiVerified = user?.mode === 'pi';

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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: run.id,
          gameId: run.gameId,
          username,
          score: run.score,
          metricLabel: run.metricLabel,
          date: run.date,
          isPiVerified,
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

import type { GameId, PlayerSaveData, SecurityAuditEvent } from '../types/game';

const DEVICE_SALT_KEY = 'pi_arcade_device_salt_v1';

function getOrCreateDeviceSalt(): string {
  try {
    const existing = localStorage.getItem(DEVICE_SALT_KEY);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DEVICE_SALT_KEY, hex);
    return hex;
  } catch {
    return 'pi-arcade-offline-fallback-salt';
  }
}

/**
 * Deterministic 64-hex-char SHA-256 or synchronous FNV-HMAC digest.
 * Used synchronously for instant save verification and asynchronously via SubtleCrypto for HMAC-SHA256.
 */
export function computeSyncDigest(input: string): string {
  const salt = getOrCreateDeviceSalt();
  const payload = `${salt}|${input}|pi-arcade-2026`;
  const chunks: string[] = [];
  for (let round = 0; round < 8; round++) {
    let h = (0x811c9dc5 ^ (round * 0x9e3779b9)) >>> 0;
    for (let i = 0; i < payload.length; i++) {
      h ^= payload.charCodeAt(i) + ((round + 1) * 17);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    chunks.push(h.toString(16).padStart(8, '0'));
  }
  return chunks.join('');
}

export async function computeHmacSha256(message: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey(
        'raw',
        enc.encode(`${getOrCreateDeviceSalt()}:pi-arcade-hmac-v2`),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
      return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return computeSyncDigest(message);
    }
  }
  return computeSyncDigest(message);
}

export function createNonce(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createGameplayHash(params: {
  gameId: GameId;
  score: number;
  coins: number;
  durationMs: number;
  date: string;
  nonce: string;
}): string {
  const canonical = `${params.gameId}|${Math.floor(params.score)}|${Math.floor(params.coins)}|${Math.floor(params.durationMs)}|${params.date}|${params.nonce}`;
  return computeSyncDigest(canonical);
}

export interface SignedSaveEnvelope {
  version: 3;
  signedAt: string;
  payload: PlayerSaveData;
  signature: string;
  hmac?: string;
}

export function signSavePayloadSync(data: PlayerSaveData): SignedSaveEnvelope {
  const signedAt = new Date().toISOString();
  const canonical = JSON.stringify({
    highScores: data.highScores,
    totalCoins: data.totalCoins,
    totalRuns: data.totalRuns,
    enteredTournaments: data.enteredTournaments,
    unlockedSkins: data.unlockedSkins,
    unlockedHoverboards: data.unlockedHoverboards,
    signedAt,
  });
  return {
    version: 3,
    signedAt,
    payload: data,
    signature: computeSyncDigest(canonical),
  };
}

export function verifySignedSaveEnvelope(raw: unknown): {
  valid: boolean;
  payload: PlayerSaveData | null;
  tampered: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, payload: null, tampered: false };
  }
  const obj = raw as Partial<SignedSaveEnvelope>;
  if (obj.version === 3 && obj.payload && typeof obj.signature === 'string' && obj.signedAt) {
    const data = obj.payload;
    const canonical = JSON.stringify({
      highScores: data.highScores,
      totalCoins: data.totalCoins,
      totalRuns: data.totalRuns,
      enteredTournaments: data.enteredTournaments,
      unlockedSkins: data.unlockedSkins,
      unlockedHoverboards: data.unlockedHoverboards,
      signedAt: obj.signedAt,
    });
    const expected = computeSyncDigest(canonical);
    if (expected !== obj.signature) {
      return { valid: false, payload: null, tampered: true };
    }
    return { valid: true, payload: data, tampered: false };
  }
  // Legacy v2 plain save upgrade path
  if ('highScores' in (raw as Record<string, unknown>) && 'totalCoins' in (raw as Record<string, unknown>)) {
    return { valid: true, payload: raw as PlayerSaveData, tampered: false };
  }
  return { valid: false, payload: null, tampered: false };
}

export function appendSecurityAudit(
  logs: SecurityAuditEvent[],
  event: Omit<SecurityAuditEvent, 'id' | 'timestamp'>,
): SecurityAuditEvent[] {
  const entry: SecurityAuditEvent = {
    id: createNonce().slice(0, 12),
    timestamp: new Date().toISOString(),
    ...event,
  };
  return [entry, ...logs].slice(0, 25);
}

import {
  appendSecurityAudit,
  computeHmacSha256,
  createGameplayHash,
  createNonce,
  signSavePayloadSync,
  verifySignedSaveEnvelope,
  type SignedSaveEnvelope,
} from './integrity';
import type { GameId, PlayerSaveData, RunRecord } from '../types/game';

const STORAGE_KEY = 'pi_arcade_3d_save_v3';
const LEGACY_STORAGE_KEY = 'pi_arcade_3d_save_v2';
const IDB_NAME = 'pi_arcade_3d_db';
const IDB_STORE = 'player_state';

export const DEFAULT_SAVE_DATA: PlayerSaveData = {
  highScores: {
    metro_runner: 0,
    football_pro: 0,
    ring_boxing: 0,
    fury_fighters: 0,
    ball_shooter: 0,
  },
  totalCoins: 250,
  totalRuns: 0,
  consumables: {
    runnerRevives: 1,
    runnerScoreBoosters: 1,
    boxingStaminaBoosts: 1,
    shooterExtraTime: 1,
  },
  unlockedItems: {
    metro_runner: [],
    football_pro: ['stadium_cyber', 'jersey_violet', 'ball_classic'],
    ring_boxing: ['gloves_carbon', 'boxer_apex'],
    fury_fighters: ['fighter_kuro', 'weapon_none', 'aura_cyan'],
    ball_shooter: ['cannon_single', 'sight_standard'],
  },
  equippedItems: {
    metro_runner: {},
    football_pro: { stadium: 'stadium_cyber', jersey: 'jersey_violet', ball: 'ball_classic' },
    ring_boxing: { gloves: 'gloves_carbon', boxer: 'boxer_apex' },
    fury_fighters: { fighter: 'fighter_kuro', weapon: 'weapon_none', aura: 'aura_cyan' },
    ball_shooter: { cannon: 'cannon_single', sight: 'sight_standard' },
  },
  enteredTournaments: {},
  unlockedSkins: ['cyber_pioneer'],
  equippedSkin: 'cyber_pioneer',
  unlockedHoverboards: ['none'],
  equippedHoverboard: 'none',
  upgrades: {
    magnet: 1,
    shield: 1,
    multiplier: 1,
    jetpack: 1,
  },
  localRuns: [],
  pendingSyncRuns: [],
  securityLogs: [
    {
      id: 'init-01',
      timestamp: new Date().toISOString(),
      category: 'integrity',
      status: 'verified',
      message: 'Local HMAC-signed IndexedDB & anti-cheat vault initialized.',
    },
  ],
  piUser: null,
  muted: false,
  hapticsEnabled: true,
  hasSeenSwipeHint: false,
};

function mergeWithDefaults(parsed: Partial<PlayerSaveData>): PlayerSaveData {
  return {
    ...DEFAULT_SAVE_DATA,
    ...parsed,
    highScores: {
      ...DEFAULT_SAVE_DATA.highScores,
      ...(parsed.highScores || {}),
    },
    consumables: {
      ...DEFAULT_SAVE_DATA.consumables,
      ...(parsed.consumables || {}),
    },
    unlockedItems: {
      ...DEFAULT_SAVE_DATA.unlockedItems,
      ...(parsed.unlockedItems || {}),
    },
    equippedItems: {
      ...DEFAULT_SAVE_DATA.equippedItems,
      ...(parsed.equippedItems || {}),
    },
    enteredTournaments: parsed.enteredTournaments || {},
    upgrades: {
      ...DEFAULT_SAVE_DATA.upgrades,
      ...(parsed.upgrades || {}),
    },
    unlockedSkins: parsed.unlockedSkins?.length ? parsed.unlockedSkins : ['cyber_pioneer'],
    unlockedHoverboards: parsed.unlockedHoverboards?.length ? parsed.unlockedHoverboards : ['none'],
    localRuns: Array.isArray(parsed.localRuns) ? parsed.localRuns : [],
    pendingSyncRuns: Array.isArray(parsed.pendingSyncRuns) ? parsed.pendingSyncRuns : [],
    securityLogs:
      Array.isArray(parsed.securityLogs) && parsed.securityLogs.length > 0
        ? parsed.securityLogs
        : DEFAULT_SAVE_DATA.securityLogs,
    piUser: parsed.piUser
      ? {
          uid: parsed.piUser.uid,
          username: parsed.piUser.username,
          mode: parsed.piUser.mode,
        }
      : null,
  };
}

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeToIDB(envelope: SignedSaveEnvelope): Promise<void> {
  const hmac = await computeHmacSha256(envelope.signature);
  const signedWithHmac: SignedSaveEnvelope = { ...envelope, hmac };
  const db = await openIDB();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(signedWithHmac, STORAGE_KEY);
    tx.oncomplete = () => db.close();
  } catch {
    db.close();
  }
}

export async function readFromIDB(): Promise<PlayerSaveData | null> {
  const db = await openIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
      req.onsuccess = () => {
        db.close();
        if (!req.result) {
          resolve(null);
          return;
        }
        const check = verifySignedSaveEnvelope(req.result);
        if (check.valid && check.payload) {
          resolve(mergeWithDefaults(check.payload));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function loadSaveData(): PlayerSaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE_DATA);
    const parsedRaw = JSON.parse(raw) as unknown;
    const check = verifySignedSaveEnvelope(parsedRaw);
    if (check.tampered) {
      const reset = structuredClone(DEFAULT_SAVE_DATA);
      reset.securityLogs = appendSecurityAudit(reset.securityLogs, {
        category: 'integrity',
        status: 'blocked',
        message: 'Local save checksum mismatch detected — unverified edits blocked & vault reset.',
      });
      persistSaveData(reset);
      return reset;
    }
    if (!check.valid || !check.payload) {
      return structuredClone(DEFAULT_SAVE_DATA);
    }
    return mergeWithDefaults(check.payload);
  } catch {
    return structuredClone(DEFAULT_SAVE_DATA);
  }
}

export function persistSaveData(data: PlayerSaveData): void {
  const envelope = signSavePayloadSync(data);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota issues gracefully
  }
  void writeToIDB(envelope);
}

export function getTodayTournamentKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function hasActiveTournamentPass(save: PlayerSaveData, gameId: GameId): boolean {
  const today = getTodayTournamentKey();
  return save.enteredTournaments?.[gameId] === today;
}

export function recordGameResultInSave(
  current: PlayerSaveData,
  result: {
    gameId: GameId;
    score: number;
    coins: number;
    metricLabel: string;
    durationMs?: number;
  },
): { updated: PlayerSaveData; record: RunRecord; isNewBest: boolean } {
  const safeScore = Math.max(0, Math.min(250_000, Math.floor(result.score)));
  const safeCoins = Math.max(0, Math.min(5_000, Math.floor(result.coins)));
  const durationMs = Math.max(2000, Math.floor(result.durationMs ?? 12000));
  const date = new Date().toISOString();
  const nonce = createNonce();
  const gameplayHash = createGameplayHash({
    gameId: result.gameId,
    score: safeScore,
    coins: safeCoins,
    durationMs,
    date,
    nonce,
  });

  const record: RunRecord = {
    id: `${Date.now()}-${nonce.slice(0, 6)}`,
    gameId: result.gameId,
    score: safeScore,
    coins: safeCoins,
    metricLabel: result.metricLabel,
    date,
    synced: false,
    durationMs,
    nonce,
    gameplayHash,
    tournamentEntry: hasActiveTournamentPass(current, result.gameId),
  };

  const prevBest = current.highScores[result.gameId] || 0;
  const isNewBest = record.score > prevBest;
  const localRuns = [...current.localRuns, record]
    .sort((a, b) => b.score - a.score)
    .slice(0, 30);

  const pendingSyncRuns = [...current.pendingSyncRuns, record].slice(-30);
  const securityLogs = appendSecurityAudit(current.securityLogs, {
    category: 'integrity',
    status: 'verified',
    message: `Signed ${result.gameId.replace('_', ' ')} score (${safeScore}) · hash ${gameplayHash.slice(0, 8)}…`,
  });

  const updated: PlayerSaveData = {
    ...current,
    highScores: {
      ...current.highScores,
      [result.gameId]: Math.max(prevBest, record.score),
    },
    totalCoins: current.totalCoins + record.coins,
    totalRuns: current.totalRuns + 1,
    hasSeenSwipeHint: true,
    localRuns,
    pendingSyncRuns,
    securityLogs,
  };

  persistSaveData(updated);
  return { updated, record, isNewBest };
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

export type GameId =
  | 'metro_runner'
  | 'football_pro'
  | 'ring_boxing'
  | 'fury_fighters'
  | 'ball_shooter';

export interface AuthoritativePiOffer {
  gameId: GameId;
  itemId: string;
  amount: number;
  memo: string;
  entitlementType: 'skin' | 'hoverboard' | 'arcade_item' | 'revive' | 'tournament';
  consumableKey?: 'runnerRevives' | 'runnerScoreBoosters' | 'boxingStaminaBoosts' | 'shooterExtraTime';
  consumableAmount?: number;
  category?: string;
}

export const PI_ALLOWED_NETWORK = 'Pi Testnet';
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_API_BASE_URL = 'https://api.minepi.com';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'pi-arcade-data')
  : path.resolve(process.cwd(), '.data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.json');

const VALID_GAME_IDS = new Set<GameId>([
  'metro_runner',
  'football_pro',
  'ring_boxing',
  'fury_fighters',
  'ball_shooter',
]);

const GAME_TITLES: Record<GameId, string> = {
  metro_runner: 'Metro Runner 3D: Cyber City',
  football_pro: 'Pi Football Pro: Striker Arena',
  ring_boxing: 'Apex Boxing 3D: Ring Championship',
  fury_fighters: 'Shadow Arena 3D: Fighting Championship',
  ball_shooter: 'Ball Shooter 3D: Tactical Target Blaster',
};

const MAX_SCORE_PER_GAME: Record<string, number> = {
  metro_runner: 250_000,
  football_pro: 40_000,
  ring_boxing: 50_000,
  fury_fighters: 50_000,
  ball_shooter: 150_000,
};

const CATALOG_OFFERS: Record<string, AuthoritativePiOffer> = {
  'metro_runner:mid_run_revive': {
    gameId: 'metro_runner',
    itemId: 'mid_run_revive',
    amount: 0.1,
    memo: 'Metro Runner 3D: Instant Mid-Run Revive',
    entitlementType: 'revive',
    consumableKey: 'runnerRevives',
    consumableAmount: 1,
  },
  'metro_runner:temple_guardian': {
    gameId: 'metro_runner',
    itemId: 'temple_guardian',
    amount: 0.25,
    memo: 'Pi Arcade: Unlock Temple Guardian',
    entitlementType: 'skin',
  },
  'metro_runner:neon_striker': {
    gameId: 'metro_runner',
    itemId: 'neon_striker',
    amount: 0.5,
    memo: 'Pi Arcade: Unlock Neon Striker',
    entitlementType: 'skin',
  },
  'metro_runner:golden_sovereign': {
    gameId: 'metro_runner',
    itemId: 'golden_sovereign',
    amount: 1.0,
    memo: 'Pi Arcade: Unlock Golden Sovereign',
    entitlementType: 'skin',
  },
  'metro_runner:pi_vector': {
    gameId: 'metro_runner',
    itemId: 'pi_vector',
    amount: 0.3,
    memo: 'Pi Arcade: Unlock Pi Vector',
    entitlementType: 'hoverboard',
  },
  'metro_runner:solar_surf': {
    gameId: 'metro_runner',
    itemId: 'solar_surf',
    amount: 0.6,
    memo: 'Pi Arcade: Unlock Solar Surf',
    entitlementType: 'hoverboard',
  },
  'metro_runner:void_glider': {
    gameId: 'metro_runner',
    itemId: 'void_glider',
    amount: 1.0,
    memo: 'Pi Arcade: Unlock Void Glider',
    entitlementType: 'hoverboard',
  },
  'metro_runner:runner_revive_3pk': {
    gameId: 'metro_runner',
    itemId: 'runner_revive_3pk',
    amount: 0.2,
    memo: 'Pi Arcade: 3x Mid-Run Revives',
    entitlementType: 'arcade_item',
    consumableKey: 'runnerRevives',
    consumableAmount: 3,
    category: 'Consumable',
  },
  'metro_runner:runner_score_2x': {
    gameId: 'metro_runner',
    itemId: 'runner_score_2x',
    amount: 0.15,
    memo: 'Pi Arcade: 3x Score Boosters',
    entitlementType: 'arcade_item',
    consumableKey: 'runnerScoreBoosters',
    consumableAmount: 3,
    category: 'Booster',
  },
  'football_pro:stadium_floodlight': {
    gameId: 'football_pro',
    itemId: 'stadium_floodlight',
    amount: 0.35,
    memo: 'Pi Arcade: Champions Floodlight',
    entitlementType: 'arcade_item',
    category: 'stadium',
  },
  'football_pro:stadium_gold_dome': {
    gameId: 'football_pro',
    itemId: 'stadium_gold_dome',
    amount: 0.75,
    memo: 'Pi Arcade: Royal Gold Dome',
    entitlementType: 'arcade_item',
    category: 'stadium',
  },
  'football_pro:jersey_cyan': {
    gameId: 'football_pro',
    itemId: 'jersey_cyan',
    amount: 0.2,
    memo: 'Pi Arcade: Electric Cyan Kit',
    entitlementType: 'arcade_item',
    category: 'jersey',
  },
  'football_pro:jersey_gold': {
    gameId: 'football_pro',
    itemId: 'jersey_gold',
    amount: 0.45,
    memo: 'Pi Arcade: Imperial Gold Kit',
    entitlementType: 'arcade_item',
    category: 'jersey',
  },
  'football_pro:jersey_elite_striker': {
    gameId: 'football_pro',
    itemId: 'jersey_elite_striker',
    amount: 0.4,
    memo: 'Pi Arcade: Elite Striker Championship Kit',
    entitlementType: 'arcade_item',
    category: 'jersey',
  },
  'football_pro:ball_golden_curve': {
    gameId: 'football_pro',
    itemId: 'ball_golden_curve',
    amount: 0.5,
    memo: 'Pi Arcade: Golden Curve Ball',
    entitlementType: 'arcade_item',
    category: 'ball',
  },
  'ring_boxing:gloves_crimson': {
    gameId: 'ring_boxing',
    itemId: 'gloves_crimson',
    amount: 0.3,
    memo: 'Pi Arcade: Crimson Inferno Gloves',
    entitlementType: 'arcade_item',
    category: 'gloves',
  },
  'ring_boxing:gloves_gold_champ': {
    gameId: 'ring_boxing',
    itemId: 'gloves_gold_champ',
    amount: 0.65,
    memo: 'Pi Arcade: Championship Gold Gloves',
    entitlementType: 'arcade_item',
    category: 'gloves',
  },
  'ring_boxing:boxer_pro_titan': {
    gameId: 'ring_boxing',
    itemId: 'boxer_pro_titan',
    amount: 0.5,
    memo: 'Pi Arcade: Titan Pro Contender',
    entitlementType: 'arcade_item',
    category: 'boxer',
  },
  'ring_boxing:boxing_stamina_boost': {
    gameId: 'ring_boxing',
    itemId: 'boxing_stamina_boost',
    amount: 0.15,
    memo: 'Pi Arcade: 3x Stamina Boosts',
    entitlementType: 'arcade_item',
    consumableKey: 'boxingStaminaBoosts',
    consumableAmount: 3,
    category: 'Consumable',
  },
  'ring_boxing:apex_belt_challenge_pass': {
    gameId: 'ring_boxing',
    itemId: 'apex_belt_challenge_pass',
    amount: 0.25,
    memo: 'Pi Arcade: Apex Belt Challenge Pass',
    entitlementType: 'arcade_item',
    consumableKey: 'boxingStaminaBoosts',
    consumableAmount: 2,
    category: 'championship',
  },
  'fury_fighters:fighter_valkyrie': {
    gameId: 'fury_fighters',
    itemId: 'fighter_valkyrie',
    amount: 0.4,
    memo: 'Pi Arcade: Valkyrie Nova',
    entitlementType: 'arcade_item',
    category: 'fighter',
  },
  'fury_fighters:fighter_grandmaster': {
    gameId: 'fury_fighters',
    itemId: 'fighter_grandmaster',
    amount: 0.85,
    memo: 'Pi Arcade: Pi Grandmaster',
    entitlementType: 'arcade_item',
    category: 'fighter',
  },
  'fury_fighters:weapon_plasma_blades': {
    gameId: 'fury_fighters',
    itemId: 'weapon_plasma_blades',
    amount: 0.35,
    memo: 'Pi Arcade: Twin Plasma Gauntlets',
    entitlementType: 'arcade_item',
    category: 'weapon',
  },
  'fury_fighters:aura_solar_flare': {
    gameId: 'fury_fighters',
    itemId: 'aura_solar_flare',
    amount: 0.3,
    memo: 'Pi Arcade: Solar Fury Aura',
    entitlementType: 'arcade_item',
    category: 'aura',
  },
  'fury_fighters:aura_finishing_plasma': {
    gameId: 'fury_fighters',
    itemId: 'aura_finishing_plasma',
    amount: 0.5,
    memo: 'Pi Arcade: Finishing Plasma Aura',
    entitlementType: 'arcade_item',
    category: 'aura',
  },
  'ball_shooter:cannon_multi_ball': {
    gameId: 'ball_shooter',
    itemId: 'cannon_multi_ball',
    amount: 0.55,
    memo: 'Pi Arcade: Tri-Burst Multi-Cannon',
    entitlementType: 'arcade_item',
    category: 'cannon',
  },
  'ball_shooter:sight_laser_holo': {
    gameId: 'ball_shooter',
    itemId: 'sight_laser_holo',
    amount: 0.35,
    memo: 'Pi Arcade: Precision Laser Sight',
    entitlementType: 'arcade_item',
    category: 'sight',
  },
  'ball_shooter:shooter_extra_time': {
    gameId: 'ball_shooter',
    itemId: 'shooter_extra_time',
    amount: 0.15,
    memo: 'Pi Arcade: 3x Chrono Time Boosts',
    entitlementType: 'arcade_item',
    consumableKey: 'shooterExtraTime',
    consumableAmount: 3,
    category: 'Consumable',
  },
};

export function resolveOffer(gameId: string, itemId: string): AuthoritativePiOffer | null {
  if (!VALID_GAME_IDS.has(gameId as GameId) || typeof itemId !== 'string') {
    return null;
  }
  const typedGameId = gameId as GameId;
  if (/^tournament_\d{4}-\d{2}-\d{2}$/.test(itemId)) {
    return {
      gameId: typedGameId,
      itemId,
      amount: 0.1,
      memo: `Pi Arcade Challenge: ${GAME_TITLES[typedGameId]}`,
      entitlementType: 'tournament',
    };
  }
  return CATALOG_OFFERS[`${typedGameId}:${itemId}`] || null;
}

export function getPiNetworkApiKey(): string {
  return (
    process.env.PI_NETWORK_API_KEY ||
    process.env.PI_API_KEY ||
    process.env.PI_APP_SECRET ||
    ''
  ).trim();
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || process.env.PI_APP_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const apiKey = getPiNetworkApiKey();
  if (apiKey) {
    return crypto.createHmac('sha256', apiKey).update('pi-arcade-session-v1').digest('hex');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export interface VerifiedSessionPayload {
  uid: string;
  username: string;
  iat: number;
  exp: number;
  jti: string;
}

export interface PaymentOrderRecord {
  orderId: string;
  uid: string;
  gameId: string;
  itemId: string;
  amount: number;
  memo: string;
  direction: 'user_to_app';
  network: typeof PI_ALLOWED_NETWORK;
  paymentId?: string;
  txid?: string;
  status: 'prepared' | 'approving' | 'approved' | 'completing' | 'completed' | 'cancelled';
  granted: boolean;
  entitlement?: AuthoritativePiOffer;
  createdAt: string;
  completedAt?: string;
}

export interface PiPlatformPayment {
  identifier?: string;
  user_uid?: string;
  amount?: number;
  memo?: string;
  direction?: string;
  network?: string;
  metadata?: Record<string, unknown>;
  transaction?: { txid?: string; verified?: boolean } | null;
  status?: {
    developer_approved?: boolean;
    transaction_verified?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
}

export interface LeaderboardEntry {
  id: string;
  gameId: string;
  username: string;
  score: number;
  metricLabel: string;
  date: string;
  isPiVerified: boolean;
  tournamentEntry?: boolean;
  gameplayHash?: string;
  nonce?: string;
}

const revokedSessionJtis = new Set<string>();
const ipWindowMap = new Map<string, { count: number; resetAt: number }>();
const usedNonces = new Set<string>();
let inMemoryPaymentsCache: PaymentOrderRecord[] | null = null;

const ALLOWED_EXACT_ORIGINS = new Set([
  'https://arcade-rho-two.vercel.app',
  'https://apppiarcadegamin2281.pinet.com',
]);

export function applyCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const isAllowed =
    ALLOWED_EXACT_ORIGINS.has(origin) ||
    /^https:\/\/[a-z0-9-]+\.pinet\.com$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.minepi\.com$/i.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.piappengine\.com$/i.test(origin) ||
    /^http:\/\/localhost(:\d+)?$/i.test(origin);
  if (isAllowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', 'https://apppiarcadegamin2281.pinet.com');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

export function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export function handlePreflight(req: IncomingMessage, res: ServerResponse): boolean {
  applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object' && !Buffer.isBuffer(preParsed)) {
    return preParsed as Record<string, unknown>;
  }
  if (typeof preParsed === 'string') {
    try {
      const parsed = JSON.parse(preParsed);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (req.readableEnded) return {};
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.length;
      if (totalBytes <= 65_536) {
        chunks.push(buf);
      }
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const curr = ipWindowMap.get(key);
  if (!curr || now > curr.resetAt) {
    ipWindowMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (curr.count >= maxRequests) return false;
  curr.count += 1;
  return true;
}

export function createAppSessionToken(user: { uid: string; username: string }): string {
  const now = Date.now();
  const payload: VerifiedSessionPayload = {
    uid: user.uid,
    username: user.username,
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(16).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAppSessionToken(token: string): VerifiedSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as VerifiedSessionPayload;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.jti !== 'string'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp || revokedSessionJtis.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getAuthenticatedPiUser(req: IncomingMessage): VerifiedSessionPayload | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifyAppSessionToken(token);
}

export function revokeSessionJti(jti: string): void {
  revokedSessionJtis.add(jti);
}

export function signPreparedOrder(params: {
  orderId: string;
  uid: string;
  gameId: string;
  itemId: string;
  amount: number;
  network: string;
}): string {
  const canonical = `${params.orderId}|${params.uid}|${params.gameId}|${params.itemId}|${params.amount}|${params.network}`;
  return crypto.createHmac('sha256', getSessionSecret()).update(canonical).digest('base64url');
}

export function verifyPreparedOrderSignature(
  sig: string,
  params: {
    orderId: string;
    uid: string;
    gameId: string;
    itemId: string;
    amount: number;
    network: string;
  },
): boolean {
  const expected = signPreparedOrder(params);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export function readPayments(): PaymentOrderRecord[] {
  if (inMemoryPaymentsCache) return inMemoryPaymentsCache;
  try {
    if (!fs.existsSync(PAYMENTS_FILE)) {
      inMemoryPaymentsCache = [];
      return inMemoryPaymentsCache;
    }
    const raw = fs.readFileSync(PAYMENTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    inMemoryPaymentsCache = Array.isArray(parsed) ? (parsed as PaymentOrderRecord[]) : [];
    return inMemoryPaymentsCache;
  } catch {
    inMemoryPaymentsCache = [];
    return inMemoryPaymentsCache;
  }
}

export function writePayments(records: PaymentOrderRecord[]): void {
  const trimmed = records.slice(-500);
  inMemoryPaymentsCache = trimmed;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(trimmed, null, 2));
  } catch {
    // Fallback to in-memory store on read-only FS
  }
}

export async function extractPiErrorMessage(piRes: globalThis.Response, fallback: string): Promise<string> {
  const raw = await piRes.text().catch(() => '');
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as { error?: string; message?: string };
    return parsed.message || parsed.error || raw;
  } catch {
    return raw;
  }
}

export async function fetchPiPaymentById(paymentId: string, apiKey: string): Promise<PiPlatformPayment> {
  const piRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(paymentId)}`, {
    method: 'GET',
    headers: { Authorization: `Key ${apiKey}` },
  });
  if (!piRes.ok) {
    const errText = await extractPiErrorMessage(piRes, 'Not found');
    throw new Error(`Pi Platform payment lookup failed (${piRes.status}): ${errText}`);
  }
  return (await piRes.json()) as PiPlatformPayment;
}

export function validatePiPaymentAgainstCatalog(
  piPayment: PiPlatformPayment,
  verifiedUid: string,
  existingOrders: PaymentOrderRecord[],
):
  | { ok: true; offer: AuthoritativePiOffer; matchedOrder?: PaymentOrderRecord }
  | { ok: false; status: number; error: string } {
  if (piPayment.direction !== 'user_to_app') {
    return { ok: false, status: 400, error: 'Unsupported payment direction (expected user_to_app).' };
  }
  if (piPayment.network !== PI_ALLOWED_NETWORK) {
    return {
      ok: false,
      status: 400,
      error: piPayment.network
        ? `Pi Mainnet is disabled. Only ${PI_ALLOWED_NETWORK} payments are permitted (received ${piPayment.network}).`
        : `Missing Pi network identifier. Only ${PI_ALLOWED_NETWORK} payments are permitted.`,
    };
  }
  if (
    typeof piPayment.metadata?.network === 'string' &&
    piPayment.metadata.network !== PI_ALLOWED_NETWORK
  ) {
    return {
      ok: false,
      status: 400,
      error: `Pi Mainnet is disabled. Payment metadata network must be ${PI_ALLOWED_NETWORK}.`,
    };
  }
  if (!piPayment.user_uid || piPayment.user_uid !== verifiedUid) {
    return { ok: false, status: 403, error: 'Payment user_uid does not match authenticated Pioneer.' };
  }
  if (piPayment.status?.cancelled || piPayment.status?.user_cancelled) {
    return { ok: false, status: 409, error: 'Payment was cancelled.' };
  }

  const metaGameId = typeof piPayment.metadata?.gameId === 'string' ? piPayment.metadata.gameId : '';
  const metaItemId = typeof piPayment.metadata?.itemId === 'string' ? piPayment.metadata.itemId : '';
  const offer = resolveOffer(metaGameId, metaItemId);
  if (!offer) {
    return { ok: false, status: 400, error: 'Unknown or unpurchasable product metadata on payment.' };
  }

  if (typeof piPayment.amount !== 'number' || Math.abs(piPayment.amount - offer.amount) > 1e-6) {
    return { ok: false, status: 400, error: 'Payment amount does not match authoritative catalog price.' };
  }

  const orderId = typeof piPayment.metadata?.orderId === 'string' ? piPayment.metadata.orderId : '';
  const orderSig = typeof piPayment.metadata?.orderSig === 'string' ? piPayment.metadata.orderSig : '';
  if (orderId && orderSig) {
    const sigOk = verifyPreparedOrderSignature(orderSig, {
      orderId,
      uid: verifiedUid,
      gameId: offer.gameId,
      itemId: offer.itemId,
      amount: offer.amount,
      network: PI_ALLOWED_NETWORK,
    });
    if (!sigOk) {
      return { ok: false, status: 403, error: 'Prepared order signature verification failed.' };
    }
  }

  let matchedOrder: PaymentOrderRecord | undefined;
  if (orderId) {
    matchedOrder = existingOrders.find((o) => o.orderId === orderId);
    if (matchedOrder) {
      if (matchedOrder.uid !== verifiedUid) {
        return { ok: false, status: 403, error: 'Order ownership mismatch.' };
      }
      if (
        matchedOrder.gameId !== offer.gameId ||
        matchedOrder.itemId !== offer.itemId ||
        Math.abs(matchedOrder.amount - offer.amount) > 1e-6
      ) {
        return { ok: false, status: 400, error: 'Payment metadata mismatch against prepared order.' };
      }
    }
  }

  return { ok: true, offer, matchedOrder };
}

export const PI_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const HEX64_REGEX = /^[a-f0-9]{64}$/i;

// Route handlers (used by both individual /api/*.ts Vercel functions and local server.ts)

export async function handleHealth(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    sendJson(res, 200, {
      success: true,
      ok: true,
      network: PI_ALLOWED_NETWORK,
      mainnetDisabled: true,
      piConfigured: Boolean(getPiNetworkApiKey()),
      antiCheatActive: true,
    });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      ok: false,
      error: err instanceof Error ? err.message : 'Health check failed.',
    });
  }
}

export async function handleAuthLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`auth:${clientIp}`, 25, 60_000)) {
      sendJson(res, 429, { success: false, error: 'Too many authentication attempts. Please wait a moment.' });
      return;
    }

    const body = await readJsonBody(req);
    const accessToken = body.accessToken;
    if (typeof accessToken !== 'string' || accessToken.trim().length < 10 || accessToken.length > 4096) {
      sendJson(res, 400, { success: false, error: 'Valid Pi accessToken is required.' });
      return;
    }

    let verifiedUid = '';
    let verifiedUsername = '';

    const appStudioRes = await fetch(APP_STUDIO_LOGIN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: accessToken.trim() }),
    });

    if (appStudioRes.ok) {
      const appStudioData = (await appStudioRes.json().catch(() => ({}))) as {
        user?: { uid?: unknown; username?: unknown };
      };
      verifiedUid = typeof appStudioData?.user?.uid === 'string' ? appStudioData.user.uid.trim() : '';
      verifiedUsername =
        typeof appStudioData?.user?.username === 'string'
          ? appStudioData.user.username.trim().replace(/^@/, '').replace(/[<>]/g, '').slice(0, 48)
          : '';
    }

    if (!verifiedUid || !verifiedUsername) {
      const meRes = await fetch(`${PI_API_BASE_URL}/v2/me`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken.trim()}` },
      });
      if (!meRes.ok) {
        sendJson(res, 401, { success: false, error: 'Pi accessToken verification failed.' });
        return;
      }
      const meData = (await meRes.json().catch(() => ({}))) as { uid?: unknown; username?: unknown };
      verifiedUid = typeof meData?.uid === 'string' ? meData.uid.trim() : '';
      verifiedUsername =
        typeof meData?.username === 'string'
          ? meData.username.trim().replace(/^@/, '').replace(/[<>]/g, '').slice(0, 48)
          : '';
    }

    if (!verifiedUid || !verifiedUsername) {
      sendJson(res, 502, { success: false, error: 'Pi verification returned an incomplete user identity.' });
      return;
    }

    const sessionToken = createAppSessionToken({
      uid: verifiedUid,
      username: verifiedUsername,
    });

    sendJson(res, 200, {
      success: true,
      sessionToken,
      network: PI_ALLOWED_NETWORK,
      user: {
        uid: verifiedUid,
        username: verifiedUsername,
      },
    });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Unable to reach Pi authentication verification.',
    });
  }
}

export async function handleAuthMe(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    const verified = getAuthenticatedPiUser(req);
    if (!verified) {
      sendJson(res, 401, { success: false, error: 'Not authenticated' });
      return;
    }
    sendJson(res, 200, {
      success: true,
      authenticated: true,
      user: {
        uid: verified.uid,
        username: verified.username,
      },
    });
  } catch (err) {
    sendJson(res, 500, { success: false, error: err instanceof Error ? err.message : 'Auth check failed' });
  }
}

export async function handleAuthLogout(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    const verified = getAuthenticatedPiUser(req);
    if (verified) revokeSessionJti(verified.jti);
    sendJson(res, 200, { success: true, ok: true });
  } catch (err) {
    sendJson(res, 500, { success: false, error: err instanceof Error ? err.message : 'Logout failed' });
  }
}

export async function handlePreparePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { success: false, error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      sendJson(res, 401, {
        success: false,
        error: 'Pi authentication is required before initiating Testnet payments.',
      });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, {
        success: false,
        error: 'PI_API_KEY / PI_NETWORK_API_KEY is not configured on Vercel. Add your Pi Testnet API key in Vercel Environment Variables and redeploy.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const requestedNetwork =
      typeof body.network === 'string' ? body.network.trim() : PI_ALLOWED_NETWORK;
    if (requestedNetwork !== PI_ALLOWED_NETWORK) {
      sendJson(res, 400, {
        success: false,
        error: `Pi Mainnet is disabled. Only ${PI_ALLOWED_NETWORK} payments are allowed.`,
      });
      return;
    }

    const gameId = typeof body.gameId === 'string' ? body.gameId.trim() : '';
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    const offer = resolveOffer(gameId, itemId);
    if (!offer) {
      sendJson(res, 400, { success: false, error: 'Invalid or unavailable Pi Arcade item.' });
      return;
    }

    const orderId = `ord_${crypto.randomBytes(12).toString('hex')}`;
    const orderSig = signPreparedOrder({
      orderId,
      uid: verifiedUser.uid,
      gameId: offer.gameId,
      itemId: offer.itemId,
      amount: offer.amount,
      network: PI_ALLOWED_NETWORK,
    });

    const orders = readPayments();
    const record: PaymentOrderRecord = {
      orderId,
      uid: verifiedUser.uid,
      gameId: offer.gameId,
      itemId: offer.itemId,
      amount: offer.amount,
      memo: offer.memo,
      direction: 'user_to_app',
      network: PI_ALLOWED_NETWORK,
      status: 'prepared',
      granted: false,
      entitlement: offer,
      createdAt: new Date().toISOString(),
    };
    orders.push(record);
    writePayments(orders);

    sendJson(res, 200, {
      success: true,
      paymentId: orderId,
      orderId,
      network: PI_ALLOWED_NETWORK,
      amount: offer.amount,
      memo: offer.memo,
      metadata: {
        orderId,
        orderSig,
        gameId: offer.gameId,
        itemId: offer.itemId,
        game: GAME_TITLES[offer.gameId],
        type: offer.entitlementType,
        direction: 'user_to_app',
        network: PI_ALLOWED_NETWORK,
      },
    });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected server error preparing Pi Testnet order.',
    });
  }
}

export async function handleApprovePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { success: false, error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      sendJson(res, 401, { success: false, error: 'Pi authentication is required for payment approval.' });
      return;
    }

    const body = await readJsonBody(req);
    const paymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
    if (!PI_ID_REGEX.test(paymentId)) {
      sendJson(res, 400, { success: false, error: 'Invalid Pi paymentId format.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, {
        success: false,
        error: 'PI_API_KEY / PI_NETWORK_API_KEY is not configured on Vercel.',
      });
      return;
    }

    const orders = readPayments();
    const existingByPayment = orders.find((o) => o.paymentId === paymentId);
    if (existingByPayment) {
      if (existingByPayment.uid !== verifiedUser.uid) {
        sendJson(res, 403, { success: false, error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPayment.status === 'approved' || existingByPayment.status === 'completed') {
        sendJson(res, 200, {
          success: true,
          ok: true,
          alreadyApproved: true,
          paymentId,
          status: existingByPayment.status,
        });
        return;
      }
    }

    const piPayment = await fetchPiPaymentById(paymentId, apiKey);
    const validation = validatePiPaymentAgainstCatalog(piPayment, verifiedUser.uid, orders);
    if (validation.ok === false) {
      sendJson(res, validation.status, { success: false, error: validation.error });
      return;
    }

    let targetOrder = existingByPayment || validation.matchedOrder;
    if (!targetOrder) {
      targetOrder = {
        orderId: `ord_${crypto.randomBytes(12).toString('hex')}`,
        uid: verifiedUser.uid,
        gameId: validation.offer.gameId,
        itemId: validation.offer.itemId,
        amount: validation.offer.amount,
        memo: validation.offer.memo,
        direction: 'user_to_app',
        network: PI_ALLOWED_NETWORK,
        paymentId,
        status: 'approving',
        granted: false,
        entitlement: validation.offer,
        createdAt: new Date().toISOString(),
      };
      orders.push(targetOrder);
    } else {
      targetOrder.paymentId = paymentId;
      targetOrder.status = 'approving';
      targetOrder.entitlement = validation.offer;
    }
    writePayments(orders);

    let approvedData: PiPlatformPayment = piPayment;
    if (!piPayment.status?.developer_approved) {
      const piRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(paymentId)}/approve`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
      });
      if (!piRes.ok) {
        const errMessage = await extractPiErrorMessage(piRes, 'Pi Testnet approval failed');
        sendJson(res, piRes.status, { success: false, error: errMessage });
        return;
      }
      approvedData = (await piRes.json()) as PiPlatformPayment;
    }

    targetOrder.status = 'approved';
    writePayments(orders);
    sendJson(res, 200, { success: true, ok: true, payment: approvedData });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected server error approving Pi Testnet payment.',
    });
  }
}

export async function handleCompletePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { success: false, error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      sendJson(res, 401, { success: false, error: 'Pi authentication is required for payment completion.' });
      return;
    }

    const body = await readJsonBody(req);
    const paymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
    const txid = typeof body.txid === 'string' ? body.txid.trim() : '';
    if (!PI_ID_REGEX.test(paymentId) || !PI_ID_REGEX.test(txid)) {
      sendJson(res, 400, { success: false, error: 'Invalid paymentId or txid format.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, {
        success: false,
        error: 'PI_API_KEY / PI_NETWORK_API_KEY is not configured on Vercel.',
      });
      return;
    }

    const orders = readPayments();
    const existingByPayment = orders.find((o) => o.paymentId === paymentId);
    if (existingByPayment) {
      if (existingByPayment.uid !== verifiedUser.uid) {
        sendJson(res, 403, { success: false, error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPayment.status === 'completed' && existingByPayment.granted) {
        if (existingByPayment.txid === txid) {
          sendJson(res, 200, {
            success: true,
            ok: true,
            alreadyCompleted: true,
            granted: false,
            entitlement: existingByPayment.entitlement,
          });
          return;
        }
        sendJson(res, 409, { success: false, error: 'Payment already completed with a different txid.' });
        return;
      }
    }

    const txUsedElsewhere = orders.find((o) => o.txid === txid && o.paymentId !== paymentId);
    if (txUsedElsewhere) {
      sendJson(res, 409, { success: false, error: 'Transaction id has already been claimed by another payment.' });
      return;
    }

    const piPayment = await fetchPiPaymentById(paymentId, apiKey);
    const validation = validatePiPaymentAgainstCatalog(piPayment, verifiedUser.uid, orders);
    if (validation.ok === false) {
      sendJson(res, validation.status, { success: false, error: validation.error });
      return;
    }

    if (!piPayment.status?.developer_approved) {
      sendJson(res, 409, { success: false, error: 'Payment must be developer-approved before completion.' });
      return;
    }

    if (piPayment.transaction?.txid && piPayment.transaction.txid !== txid) {
      sendJson(res, 400, { success: false, error: 'Submitted txid does not match Pi Platform transaction.' });
      return;
    }

    let targetOrder = existingByPayment || validation.matchedOrder;
    if (!targetOrder) {
      targetOrder = {
        orderId: `ord_${crypto.randomBytes(12).toString('hex')}`,
        uid: verifiedUser.uid,
        gameId: validation.offer.gameId,
        itemId: validation.offer.itemId,
        amount: validation.offer.amount,
        memo: validation.offer.memo,
        direction: 'user_to_app',
        network: PI_ALLOWED_NETWORK,
        paymentId,
        txid,
        status: 'completing',
        granted: false,
        entitlement: validation.offer,
        createdAt: new Date().toISOString(),
      };
      orders.push(targetOrder);
    } else {
      targetOrder.paymentId = paymentId;
      targetOrder.txid = txid;
      targetOrder.status = 'completing';
      targetOrder.entitlement = validation.offer;
    }
    writePayments(orders);

    let completedData: PiPlatformPayment = piPayment;
    if (!piPayment.status?.developer_completed) {
      const piRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(paymentId)}/complete`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ txid }),
      });
      if (!piRes.ok) {
        const errMessage = await extractPiErrorMessage(piRes, 'Pi Testnet completion failed');
        sendJson(res, piRes.status, { success: false, error: errMessage });
        return;
      }
      completedData = (await piRes.json()) as PiPlatformPayment;
    }

    if (!completedData.status?.developer_completed || completedData.status?.transaction_verified === false) {
      sendJson(res, 409, { success: false, error: 'Pi Platform did not verify completed transaction.' });
      return;
    }

    const newlyGranted = !targetOrder.granted;
    targetOrder.status = 'completed';
    targetOrder.granted = true;
    targetOrder.completedAt = targetOrder.completedAt || new Date().toISOString();
    writePayments(orders);

    sendJson(res, 200, {
      success: true,
      ok: true,
      granted: newlyGranted,
      entitlement: targetOrder.entitlement,
      payment: completedData,
    });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected server error completing Pi Testnet payment.',
    });
  }
}

export async function handleCancelPayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  try {
    const verifiedUser = getAuthenticatedPiUser(req);
    const body = await readJsonBody(req);
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const paymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';

    const orders = readPayments();
    const target = orders.find(
      (o) =>
        ((orderId && o.orderId === orderId) || (paymentId && o.paymentId === paymentId)) &&
        (!verifiedUser || o.uid === verifiedUser.uid) &&
        o.status !== 'completed',
    );
    if (target) {
      target.status = 'cancelled';
      if (paymentId && !target.paymentId) target.paymentId = paymentId;
      writePayments(orders);
    }

    sendJson(res, 200, { success: true, ok: true, cancelled: true });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Error recording payment cancellation.',
    });
  }
}

export async function handleEntitlements(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      sendJson(res, 401, { success: false, error: 'Authentication required' });
      return;
    }
    const orders = readPayments();
    const completed = orders
      .filter((o) => o.uid === verifiedUser.uid && o.status === 'completed' && o.granted)
      .map((o) => ({
        orderId: o.orderId,
        paymentId: o.paymentId,
        txid: o.txid,
        gameId: o.gameId,
        itemId: o.itemId,
        amount: o.amount,
        entitlement: o.entitlement,
        completedAt: o.completedAt,
      }));
    sendJson(res, 200, { success: true, entitlements: completed });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to fetch entitlements.',
    });
  }
}

function readLeaderboard(): LeaderboardEntry[] {
  try {
    if (!fs.existsSync(LEADERBOARD_FILE)) return [];
    const raw = fs.readFileSync(LEADERBOARD_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    for (const item of parsed) {
      if (item && typeof item.nonce === 'string') usedNonces.add(item.nonce);
    }
    return parsed;
  } catch {
    return [];
  }
}

function writeLeaderboard(entries: LeaderboardEntry[]) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(entries.slice(0, 150), null, 2));
  } catch {
    // Ignore disk write failure on read-only FS
  }
}

export async function handleLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    if (req.method === 'GET') {
      const parsed = new URL(req.url || '/api/leaderboard', 'http://localhost');
      const qGame = parsed.searchParams.get('gameId');
      const gameId = qGame && VALID_GAME_IDS.has(qGame as GameId) ? (qGame as GameId) : null;
      const tournamentOnly = parsed.searchParams.get('tournamentOnly') === '1';
      const all = readLeaderboard();
      let filtered = gameId ? all.filter((e) => e.gameId === gameId) : all;
      if (tournamentOnly) filtered = filtered.filter((e) => e.tournamentEntry);
      const entries = filtered.sort((a, b) => b.score - a.score).slice(0, 25);
      sendJson(res, 200, { success: true, entries });
      return;
    }

    if (req.method === 'POST') {
      const clientIp = getClientIp(req);
      if (!checkRateLimit(`lb:${clientIp}`, 25, 60_000)) {
        sendJson(res, 429, { success: false, error: 'Rate limit exceeded. Slow down score submissions.' });
        return;
      }

      const body = await readJsonBody(req);
      const {
        id,
        gameId,
        score,
        metricLabel,
        date,
        durationMs,
        nonce,
        gameplayHash,
        tournamentEntry,
      } = body;

      if (typeof gameId !== 'string' || !VALID_GAME_IDS.has(gameId as GameId)) {
        sendJson(res, 400, { success: false, error: 'Invalid gameId' });
        return;
      }

      const maxAllowed = MAX_SCORE_PER_GAME[gameId] ?? 100_000;
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > maxAllowed) {
        sendJson(res, 400, { success: false, error: 'Score outside valid gameplay bounds' });
        return;
      }

      if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 1500) {
        sendJson(res, 400, { success: false, error: 'Session duration failed anti-bot check' });
        return;
      }

      if (typeof gameplayHash !== 'string' || !HEX64_REGEX.test(gameplayHash)) {
        sendJson(res, 400, { success: false, error: 'Missing or invalid cryptographic gameplayHash' });
        return;
      }

      if (typeof nonce !== 'string' || nonce.length < 12 || nonce.length > 64) {
        sendJson(res, 400, { success: false, error: 'Invalid submission nonce' });
        return;
      }

      if (usedNonces.has(nonce)) {
        sendJson(res, 409, { success: false, error: 'Duplicate score submission blocked' });
        return;
      }

      const parsedDate = typeof date === 'string' ? Date.parse(date) : NaN;
      const now = Date.now();
      if (
        !Number.isFinite(parsedDate) ||
        parsedDate > now + 120_000 ||
        now - parsedDate > 1000 * 60 * 60 * 24 * 14
      ) {
        sendJson(res, 400, { success: false, error: 'Score timestamp out of valid sync window' });
        return;
      }

      const verifiedSession = getAuthenticatedPiUser(req);
      const verifiedUsername = verifiedSession
        ? `@${verifiedSession.username.replace(/^@/, '')}`
        : 'Guest Pioneer';
      const isPiVerified = Boolean(verifiedSession);

      const entry: LeaderboardEntry = {
        id: typeof id === 'string' ? id.slice(0, 48) : `${Date.now()}`,
        gameId,
        username: verifiedUsername,
        score: Math.floor(score),
        metricLabel: typeof metricLabel === 'string' ? metricLabel.replace(/[<>]/g, '').slice(0, 48) : '',
        date: new Date(parsedDate).toISOString(),
        isPiVerified,
        tournamentEntry: Boolean(tournamentEntry) && isPiVerified,
        gameplayHash,
        nonce,
      };

      usedNonces.add(nonce);
      const current = readLeaderboard();
      current.push(entry);
      const sorted = current.sort((a, b) => b.score - a.score).slice(0, 150);
      writeLeaderboard(sorted);
      sendJson(res, 200, { success: true, ok: true, entry });
      return;
    }

    sendJson(res, 405, { success: false, error: 'Method not allowed' });
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Leaderboard error.',
    });
  }
}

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

export const PI_ALLOWED_NETWORK = 'Pi Testnet';
const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_API_BASE_URL = 'https://api.minepi.com';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

export const CHALLENGE_PRODUCT_ID = 'metro-runner-3d-challenge';
export const CHALLENGE_OFFER = {
  product: CHALLENGE_PRODUCT_ID,
  amount: 0.1,
  memo: 'Metro Runner 3D Challenge',
  metadata: {
    product: CHALLENGE_PRODUCT_ID,
    game: 'Metro Runner 3D',
    type: 'challenge',
  },
} as const;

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

const MAX_SCORE_PER_GAME: Record<string, number> = {
  metro_runner: 250_000,
  football_pro: 40_000,
  ring_boxing: 50_000,
  fury_fighters: 50_000,
  ball_shooter: 150_000,
};

export function getPiNetworkApiKey(): string {
  return (process.env.PI_NETWORK_API_KEY || process.env.PI_API_KEY || '').trim();
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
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
  paymentId: string;
  piPaymentId?: string;
  userUid: string;
  product: typeof CHALLENGE_PRODUCT_ID;
  amount: number;
  memo: string;
  metadata: {
    product: string;
    game: string;
    type: string;
  };
  txid?: string;
  status: 'created' | 'approving' | 'approved' | 'completing' | 'completed' | 'cancelled';
  granted: boolean;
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

export function validatePiChallengePayment(
  piPayment: PiPlatformPayment,
  verifiedUid?: string,
): { ok: true } | { ok: false; status: number; error: string } {
  if (piPayment.direction !== 'user_to_app') {
    return { ok: false, status: 400, error: 'validation failed: direction must be user_to_app.' };
  }
  if (piPayment.network === 'Pi Network') {
    return {
      ok: false,
      status: 400,
      error: `validation failed: Pi Mainnet is disabled (received ${piPayment.network}).`,
    };
  }
  if (!piPayment.user_uid) {
    return { ok: false, status: 400, error: 'validation failed: missing user_uid from Pi Platform.' };
  }
  if (verifiedUid && piPayment.user_uid !== verifiedUid) {
    return { ok: false, status: 403, error: 'validation failed: user_uid does not match authenticated Pioneer.' };
  }
  if (piPayment.status?.cancelled || piPayment.status?.user_cancelled) {
    return { ok: false, status: 409, error: 'validation failed: payment was cancelled.' };
  }
  if (typeof piPayment.amount !== 'number' || Math.abs(piPayment.amount - CHALLENGE_OFFER.amount) > 1e-6) {
    return { ok: false, status: 400, error: 'validation failed: amount must be 0.1 Testnet π.' };
  }
  if (piPayment.memo !== CHALLENGE_OFFER.memo) {
    return { ok: false, status: 400, error: 'validation failed: memo mismatch.' };
  }
  const metaProduct = piPayment.metadata?.product;
  const metaGame = piPayment.metadata?.game;
  const metaType = piPayment.metadata?.type;
  if (
    metaProduct !== CHALLENGE_OFFER.metadata.product ||
    metaGame !== CHALLENGE_OFFER.metadata.game ||
    metaType !== CHALLENGE_OFFER.metadata.type
  ) {
    return { ok: false, status: 400, error: 'validation failed: invalid challenge metadata.' };
  }
  return { ok: true };
}

export const PI_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const HEX64_REGEX = /^[a-f0-9]{64}$/i;

export async function handleHealth(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    sendJson(res, 200, {
      ok: true,
      network: PI_ALLOWED_NETWORK,
      mainnetDisabled: true,
      piConfigured: Boolean(getPiNetworkApiKey()),
      product: CHALLENGE_PRODUCT_ID,
    });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Health check failed.',
    });
  }
}

export async function handleAuthLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`auth:${clientIp}`, 25, 60_000)) {
      sendJson(res, 429, { error: 'Too many authentication attempts. Please wait a moment.' });
      return;
    }

    const body = await readJsonBody(req);
    const accessToken = body.accessToken;
    if (typeof accessToken !== 'string' || accessToken.trim().length < 10 || accessToken.length > 4096) {
      sendJson(res, 400, { error: 'Valid Pi accessToken is required.' });
      return;
    }

    // Exchange ONLY accessToken with App Studio backend — never trust browser uid/username
    const appStudioRes = await fetch(APP_STUDIO_LOGIN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: accessToken.trim() }),
    });

    if (!appStudioRes.ok) {
      const errMsg = await extractPiErrorMessage(appStudioRes, 'Pi accessToken verification failed.');
      sendJson(res, 401, { error: errMsg });
      return;
    }

    const appStudioData = (await appStudioRes.json().catch(() => ({}))) as {
      sessionToken?: string;
      user?: { uid?: unknown; username?: unknown };
    };

    const verifiedUid =
      typeof appStudioData?.user?.uid === 'string' ? appStudioData.user.uid.trim() : '';
    const verifiedUsername =
      typeof appStudioData?.user?.username === 'string'
        ? appStudioData.user.username.trim().replace(/^@/, '').replace(/[<>]/g, '').slice(0, 48)
        : '';

    if (!verifiedUid || !verifiedUsername) {
      sendJson(res, 502, { error: 'Pi App Studio returned an incomplete user identity.' });
      return;
    }

    const sessionToken = createAppSessionToken({
      uid: verifiedUid,
      username: verifiedUsername,
    });

    sendJson(res, 200, {
      sessionToken,
      network: PI_ALLOWED_NETWORK,
      user: {
        uid: verifiedUid,
        username: verifiedUsername,
      },
    });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unable to reach Pi App Studio verification.',
    });
  }
}

export async function handleAuthMe(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    const verified = getAuthenticatedPiUser(req);
    if (!verified) {
      sendJson(res, 401, { error: 'Not authenticated' });
      return;
    }
    sendJson(res, 200, {
      authenticated: true,
      user: {
        uid: verified.uid,
        username: verified.username,
      },
    });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Auth check failed' });
  }
}

export async function handleAuthLogout(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  try {
    const verified = getAuthenticatedPiUser(req);
    if (verified) revokeSessionJti(verified.jti);
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Logout failed' });
  }
}

export async function handleCreatePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      sendJson(res, 401, { error: 'Sign in with Pi first before starting a payment.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, {
        error: 'PI_NETWORK_API_KEY is not configured on the server. Add it in Vercel Environment Variables and redeploy.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const product = typeof body.product === 'string' ? body.product.trim() : '';
    if (product !== CHALLENGE_PRODUCT_ID) {
      sendJson(res, 400, {
        error: `Unknown product. Only ${CHALLENGE_PRODUCT_ID} (0.1 Testnet π) is supported.`,
      });
      return;
    }

    const orders = readPayments();
    const existingPending = orders.find(
      (o) =>
        o.userUid === verifiedUser.uid &&
        o.product === CHALLENGE_PRODUCT_ID &&
        o.status === 'created',
    );
    if (existingPending) {
      sendJson(res, 200, {
        paymentId: existingPending.paymentId,
        amount: existingPending.amount,
        memo: existingPending.memo,
        metadata: existingPending.metadata,
      });
      return;
    }

    const paymentId = crypto.randomUUID();
    const record: PaymentOrderRecord = {
      paymentId,
      userUid: verifiedUser.uid,
      product: CHALLENGE_PRODUCT_ID,
      amount: CHALLENGE_OFFER.amount,
      memo: CHALLENGE_OFFER.memo,
      metadata: {
        product: CHALLENGE_OFFER.metadata.product,
        game: CHALLENGE_OFFER.metadata.game,
        type: CHALLENGE_OFFER.metadata.type,
      },
      status: 'created',
      granted: false,
      createdAt: new Date().toISOString(),
    };
    orders.push(record);
    writePayments(orders);

    sendJson(res, 200, {
      paymentId: record.paymentId,
      amount: record.amount,
      memo: record.memo,
      metadata: record.metadata,
    });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unable to create Pi Testnet payment order.',
    });
  }
}

export async function handleApprovePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);

    const body = await readJsonBody(req);
    const piPaymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
    if (!PI_ID_REGEX.test(piPaymentId)) {
      sendJson(res, 400, { error: 'Invalid paymentId format.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, { error: 'PI_API_KEY is not configured on the server.' });
      return;
    }

    const orders = readPayments();
    const existingByPiId = orders.find((o) => o.piPaymentId === piPaymentId);
    if (existingByPiId) {
      if (verifiedUser && existingByPiId.userUid !== verifiedUser.uid) {
        sendJson(res, 403, { error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPiId.status === 'approved' || existingByPiId.status === 'completed') {
        sendJson(res, 200, { ok: true, approved: true, alreadyApproved: true, paymentId: piPaymentId });
        return;
      }
    }

    const piPayment = await fetchPiPaymentById(piPaymentId, apiKey);
    const validation = validatePiChallengePayment(piPayment, verifiedUser?.uid);
    if (validation.ok === false) {
      sendJson(res, validation.status, { error: validation.error });
      return;
    }

    const ownerUid = verifiedUser?.uid || piPayment.user_uid || 'pi-platform-user';
    let targetOrder =
      existingByPiId ||
      orders.find(
        (o) =>
          o.userUid === ownerUid &&
          o.product === CHALLENGE_PRODUCT_ID &&
          !o.piPaymentId &&
          o.status === 'created',
      );
    if (!targetOrder) {
      targetOrder = {
        paymentId: crypto.randomUUID(),
        piPaymentId,
        userUid: ownerUid,
        product: CHALLENGE_PRODUCT_ID,
        amount: CHALLENGE_OFFER.amount,
        memo: CHALLENGE_OFFER.memo,
        metadata: { ...CHALLENGE_OFFER.metadata },
        status: 'approving',
        granted: false,
        createdAt: new Date().toISOString(),
      };
      orders.push(targetOrder);
    } else {
      targetOrder.piPaymentId = piPaymentId;
      targetOrder.status = 'approving';
    }
    writePayments(orders);

    let approvedData: PiPlatformPayment = piPayment;
    if (!piPayment.status?.developer_approved) {
      const piRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(piPaymentId)}/approve`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      if (!piRes.ok) {
        const errMessage = await extractPiErrorMessage(piRes, 'Pi Testnet approval failed');
        console.error('[PiApprove] Pi Platform approve failed:', piPaymentId, piRes.status, errMessage);
        sendJson(res, 502, { error: `Pi approve failed (${piRes.status}): ${errMessage}` });
        return;
      }
      approvedData = (await piRes.json()) as PiPlatformPayment;
      console.log('[PiApprove] Approved payment:', piPaymentId, piRes.status);
    }

    targetOrder.status = 'approved';
    writePayments(orders);
    sendJson(res, 200, { ok: true, approved: true, payment: approvedData });
  } catch (err) {
    console.error('[PiApprove] Unexpected error:', err);
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unexpected error approving payment.',
    });
  }
}

export async function handleCompletePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`pi:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, { error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);

    const body = await readJsonBody(req);
    const piPaymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
    const txid = typeof body.txid === 'string' ? body.txid.trim() : '';
    if (!PI_ID_REGEX.test(piPaymentId) || !PI_ID_REGEX.test(txid)) {
      sendJson(res, 400, { error: 'Invalid paymentId or txid format.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, { error: 'PI_NETWORK_API_KEY is not configured on the server.' });
      return;
    }

    const orders = readPayments();
    const existingByPiId = orders.find((o) => o.piPaymentId === piPaymentId);
    if (existingByPiId) {
      if (verifiedUser && existingByPiId.userUid !== verifiedUser.uid) {
        sendJson(res, 403, { error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPiId.status === 'completed' && existingByPiId.granted) {
        if (existingByPiId.txid === txid) {
          sendJson(res, 200, { completed: true, granted: false, product: CHALLENGE_PRODUCT_ID });
          return;
        }
        sendJson(res, 409, { error: 'Payment already completed with a different txid.' });
        return;
      }
    }

    const txUsedElsewhere = orders.find((o) => o.txid === txid && o.piPaymentId !== piPaymentId);
    if (txUsedElsewhere) {
      sendJson(res, 409, { error: 'Transaction id has already been claimed by another payment.' });
      return;
    }

    const piPayment = await fetchPiPaymentById(piPaymentId, apiKey);
    const validation = validatePiChallengePayment(piPayment, verifiedUser?.uid);
    if (validation.ok === false) {
      sendJson(res, validation.status, { error: validation.error });
      return;
    }

    if (!piPayment.status?.developer_approved) {
      sendJson(res, 409, { error: 'Payment must be developer-approved before completion.' });
      return;
    }

    if (piPayment.transaction?.txid && piPayment.transaction.txid !== txid) {
      sendJson(res, 400, { error: 'Submitted txid does not match Pi Platform transaction.' });
      return;
    }

    // Persist paymentId + txid BEFORE granting
    const ownerUid = verifiedUser?.uid || piPayment.user_uid || 'pi-platform-user';
    let targetOrder =
      existingByPiId ||
      orders.find(
        (o) =>
          o.userUid === ownerUid &&
          o.product === CHALLENGE_PRODUCT_ID &&
          !o.piPaymentId &&
          o.status === 'created',
      );
    if (!targetOrder) {
      targetOrder = {
        paymentId: crypto.randomUUID(),
        piPaymentId,
        userUid: ownerUid,
        product: CHALLENGE_PRODUCT_ID,
        amount: CHALLENGE_OFFER.amount,
        memo: CHALLENGE_OFFER.memo,
        metadata: { ...CHALLENGE_OFFER.metadata },
        txid,
        status: 'completing',
        granted: false,
        createdAt: new Date().toISOString(),
      };
      orders.push(targetOrder);
    } else {
      targetOrder.piPaymentId = piPaymentId;
      targetOrder.txid = txid;
      targetOrder.status = 'completing';
    }
    writePayments(orders);

    let completedData: PiPlatformPayment = piPayment;
    if (!piPayment.status?.developer_completed) {
      const piRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(piPaymentId)}/complete`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ txid }),
      });
      if (!piRes.ok) {
        const errMessage = await extractPiErrorMessage(piRes, 'Pi Testnet completion failed');
        console.error('[PiComplete] Pi Platform complete failed:', piPaymentId, piRes.status, errMessage);
        sendJson(res, 502, { error: `Pi complete failed (${piRes.status}): ${errMessage}` });
        return;
      }
      completedData = (await piRes.json()) as PiPlatformPayment;
      console.log('[PiComplete] Completed payment:', piPaymentId, txid, piRes.status);
    }

    if (!completedData.status?.developer_completed || completedData.status?.transaction_verified === false) {
      sendJson(res, 409, { error: 'Pi Platform did not verify completed transaction.' });
      return;
    }

    const newlyGranted = !targetOrder.granted;
    targetOrder.status = 'completed';
    targetOrder.granted = true;
    targetOrder.completedAt = targetOrder.completedAt || new Date().toISOString();
    writePayments(orders);

    sendJson(res, 200, {
      completed: true,
      granted: newlyGranted,
      product: CHALLENGE_PRODUCT_ID,
      payment: completedData,
    });
  } catch (err) {
    console.error('[PiComplete] Unexpected error:', err);
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unexpected error completing payment.',
    });
  }
}

export async function handleResumePayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const verifiedUser = getAuthenticatedPiUser(req);

    const body = await readJsonBody(req);
    const piPaymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
    const submittedTxid = typeof body.txid === 'string' ? body.txid.trim() : '';
    if (!PI_ID_REGEX.test(piPaymentId)) {
      sendJson(res, 400, { error: 'Invalid paymentId format.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      sendJson(res, 503, { error: 'PI_NETWORK_API_KEY is not configured on the server.' });
      return;
    }

    const orders = readPayments();
    const existingByPiId = orders.find((o) => o.piPaymentId === piPaymentId);
    if (existingByPiId && verifiedUser && existingByPiId.userUid !== verifiedUser.uid) {
      sendJson(res, 403, { error: 'Payment belongs to another Pioneer.' });
      return;
    }

    const piPayment = await fetchPiPaymentById(piPaymentId, apiKey);
    const validation = validatePiChallengePayment(piPayment, verifiedUser?.uid);
    if (validation.ok === false) {
      sendJson(res, validation.status, { error: validation.error });
      return;
    }

    let approved = Boolean(piPayment.status?.developer_approved);
    if (!approved) {
      const approveRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(piPaymentId)}/approve`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      if (!approveRes.ok) {
        const errMsg = await extractPiErrorMessage(approveRes, 'Pi resume approve failed');
        sendJson(res, 502, { error: `Pi resume approve failed (${approveRes.status}): ${errMsg}` });
        return;
      }
      approved = true;
    }

    const ownerUid = verifiedUser?.uid || piPayment.user_uid || 'pi-platform-user';
    const effectiveTxid = submittedTxid || piPayment.transaction?.txid || '';
    let completed = Boolean(piPayment.status?.developer_completed);
    let granted = false;

    if (effectiveTxid && PI_ID_REGEX.test(effectiveTxid)) {
      if (piPayment.transaction?.txid && piPayment.transaction.txid !== effectiveTxid) {
        sendJson(res, 400, { error: 'Submitted txid does not match Pi Platform transaction.' });
        return;
      }

      let targetOrder = existingByPiId;
      if (!targetOrder) {
        targetOrder = {
          paymentId: crypto.randomUUID(),
          piPaymentId,
          userUid: ownerUid,
          product: CHALLENGE_PRODUCT_ID,
          amount: CHALLENGE_OFFER.amount,
          memo: CHALLENGE_OFFER.memo,
          metadata: { ...CHALLENGE_OFFER.metadata },
          txid: effectiveTxid,
          status: 'completing',
          granted: false,
          createdAt: new Date().toISOString(),
        };
        orders.push(targetOrder);
      } else {
        targetOrder.txid = effectiveTxid;
      }

      if (!completed) {
        const compRes = await fetch(`${PI_API_BASE_URL}/v2/payments/${encodeURIComponent(piPaymentId)}/complete`, {
          method: 'POST',
          headers: {
            Authorization: `Key ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ txid: effectiveTxid }),
        });
        if (!compRes.ok) {
          const errMsg = await extractPiErrorMessage(compRes, 'Pi resume complete failed');
          sendJson(res, 502, { error: `Pi resume complete failed (${compRes.status}): ${errMsg}` });
          return;
        }
        const compData = (await compRes.json()) as PiPlatformPayment;
        completed = Boolean(compData.status?.developer_completed);
      }

      if (completed && !targetOrder.granted) {
        targetOrder.status = 'completed';
        targetOrder.granted = true;
        targetOrder.completedAt = new Date().toISOString();
        granted = true;
      }
      writePayments(orders);
    }

    sendJson(res, 200, {
      resumed: true,
      approved,
      completed,
      granted,
      product: granted ? CHALLENGE_PRODUCT_ID : undefined,
    });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unexpected error resuming payment.',
    });
  }
}

export async function handleCancelPayment(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const verifiedUser = getAuthenticatedPiUser(req);
    const body = await readJsonBody(req);
    const paymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';

    const orders = readPayments();
    const target = orders.find(
      (o) =>
        paymentId &&
        (o.paymentId === paymentId || o.piPaymentId === paymentId) &&
        (!verifiedUser || o.userUid === verifiedUser.uid) &&
        o.status !== 'completed',
    );
    if (target) {
      target.status = 'cancelled';
      writePayments(orders);
    }

    sendJson(res, 200, { cancelled: true });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Error recording payment cancellation.',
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
      sendJson(res, 200, { entries });
      return;
    }

    if (req.method === 'POST') {
      const clientIp = getClientIp(req);
      if (!checkRateLimit(`lb:${clientIp}`, 25, 60_000)) {
        sendJson(res, 429, { error: 'Rate limit exceeded. Slow down score submissions.' });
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
        sendJson(res, 400, { error: 'Invalid gameId' });
        return;
      }

      const maxAllowed = MAX_SCORE_PER_GAME[gameId] ?? 100_000;
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > maxAllowed) {
        sendJson(res, 400, { error: 'Score outside valid gameplay bounds' });
        return;
      }

      if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 1500) {
        sendJson(res, 400, { error: 'Session duration failed anti-bot check' });
        return;
      }

      if (typeof gameplayHash !== 'string' || !HEX64_REGEX.test(gameplayHash)) {
        sendJson(res, 400, { error: 'Missing or invalid cryptographic gameplayHash' });
        return;
      }

      if (typeof nonce !== 'string' || nonce.length < 12 || nonce.length > 64) {
        sendJson(res, 400, { error: 'Invalid submission nonce' });
        return;
      }

      if (usedNonces.has(nonce)) {
        sendJson(res, 409, { error: 'Duplicate score submission blocked' });
        return;
      }

      const parsedDate = typeof date === 'string' ? Date.parse(date) : NaN;
      const now = Date.now();
      if (
        !Number.isFinite(parsedDate) ||
        parsedDate > now + 120_000 ||
        now - parsedDate > 1000 * 60 * 60 * 24 * 14
      ) {
        sendJson(res, 400, { error: 'Score timestamp out of valid sync window' });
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
      sendJson(res, 200, { ok: true, entry });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Leaderboard error.',
    });
  }
}

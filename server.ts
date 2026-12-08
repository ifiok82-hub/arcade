import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveAuthoritativePiOffer, type AuthoritativePiOffer } from './src/game/catalog';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'pi-arcade-data')
  : path.resolve(__dirname, '.data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.json');

const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';
const PI_API_BASE_URL = 'https://api.minepi.com';
export const PI_ALLOWED_NETWORK = 'Pi Testnet';

function getPiNetworkApiKey(): string {
  return (process.env.PI_NETWORK_API_KEY || process.env.PI_API_KEY || '').trim();
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const apiKey = getPiNetworkApiKey();
  if (apiKey) {
    return crypto.createHmac('sha256', apiKey).update('pi-arcade-session-v1').digest('hex');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const VALID_GAME_IDS = new Set([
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

interface LeaderboardEntry {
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

interface VerifiedSessionPayload {
  uid: string;
  username: string;
  iat: number;
  exp: number;
  jti: string;
}

interface PaymentOrderRecord {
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
  status: 'prepared' | 'approving' | 'approved' | 'completing' | 'completed';
  granted: boolean;
  entitlement?: AuthoritativePiOffer;
  createdAt: string;
  completedAt?: string;
}

interface PiPlatformPayment {
  identifier?: string;
  user_uid?: string;
  amount?: number;
  memo?: string;
  direction?: string;
  network?: string;
  metadata?: Record<string, unknown>;
  transaction?: {
    txid?: string;
    verified?: boolean;
  } | null;
  status?: {
    developer_approved?: boolean;
    transaction_verified?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
}

const revokedSessionJtis = new Set<string>();
const ipWindowMap = new Map<string, { count: number; resetAt: number }>();
const usedNonces = new Set<string>();
let inMemoryPaymentsCache: PaymentOrderRecord[] | null = null;

function readPayments(): PaymentOrderRecord[] {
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

function writePayments(records: PaymentOrderRecord[]): void {
  const trimmed = records.slice(-500);
  inMemoryPaymentsCache = trimmed;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(trimmed, null, 2));
  } catch {
    // Ignore disk write failure on read-only environments; inMemoryPaymentsCache preserves idempotency
  }
}

function signPreparedOrder(params: {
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

function verifyPreparedOrderSignature(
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

function createAppSessionToken(user: { uid: string; username: string }): string {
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

function verifyAppSessionToken(token: string): VerifiedSessionPayload | null {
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

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

function getAuthenticatedPiUser(req: Request): VerifiedSessionPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyAppSessionToken(token);
}

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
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
    // Ignore disk write failure on read-only environments
  }
}

const PI_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;
const HEX64_REGEX = /^[a-f0-9]{64}$/i;

export function createApiApp(options?: { includeStaticAndVite?: boolean }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Pi Browser / PiNet CSP & frame embedding headers
  app.use((_req, res, next) => {
    res.removeHeader('X-Frame-Options');
    const isProd = process.env.NODE_ENV === 'production';
    const scriptSrc = isProd
      ? "script-src 'self' https://sdk.minepi.com"
      : "script-src 'self' https://sdk.minepi.com 'unsafe-inline'";
    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "connect-src 'self' https://socialchain.app https://*.minepi.com https://fonts.googleapis.com https://fonts.gstatic.com",
      "frame-src 'self' https://*.minepi.com https://*.pinet.com",
      "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com https://*.piappengine.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      network: PI_ALLOWED_NETWORK,
      mainnetDisabled: true,
      piConfigured: Boolean(getPiNetworkApiKey()),
      antiCheatActive: true,
    });
  });

  /**
   * STEP 2 & 3: Exchange Pi SDK accessToken with Pi App Studio on the server.
   * Browser-supplied uid and username are completely ignored.
   */
  app.post('/api/pi/auth/login', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`auth:${clientIp}`, 20, 60_000)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a moment.' });
      return;
    }

    const accessToken = req.body?.accessToken;
    if (typeof accessToken !== 'string' || accessToken.trim().length < 10 || accessToken.length > 4096) {
      res.status(400).json({ error: 'Valid Pi accessToken is required.' });
      return;
    }

    try {
      let verifiedUid = '';
      let verifiedUsername = '';

      const appStudioRes = await fetch(APP_STUDIO_LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: accessToken.trim() }),
      });

      if (appStudioRes.ok) {
        const appStudioData = (await appStudioRes.json()) as {
          sessionToken?: string;
          user?: { uid?: unknown; username?: unknown };
        };
        verifiedUid =
          typeof appStudioData?.user?.uid === 'string' ? appStudioData.user.uid.trim() : '';
        verifiedUsername =
          typeof appStudioData?.user?.username === 'string'
            ? appStudioData.user.username.trim().replace(/^@/, '').replace(/[<>]/g, '').slice(0, 48)
            : '';
      } else {
        // Fallback to Pi Platform /v2/me verification if App Studio relay is unavailable
        const meRes = await fetch(`${PI_API_BASE_URL}/v2/me`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken.trim()}` },
        });
        if (!meRes.ok) {
          res.status(401).json({ error: 'Pi accessToken verification failed.' });
          return;
        }
        const meData = (await meRes.json()) as { uid?: unknown; username?: unknown };
        verifiedUid = typeof meData?.uid === 'string' ? meData.uid.trim() : '';
        verifiedUsername =
          typeof meData?.username === 'string'
            ? meData.username.trim().replace(/^@/, '').replace(/[<>]/g, '').slice(0, 48)
            : '';
      }

      if (!verifiedUid || !verifiedUsername) {
        res.status(502).json({ error: 'Pi verification returned an incomplete user identity.' });
        return;
      }

      const sessionToken = createAppSessionToken({
        uid: verifiedUid,
        username: verifiedUsername,
      });

      res.json({
        sessionToken,
        network: PI_ALLOWED_NETWORK,
        user: {
          uid: verifiedUid,
          username: verifiedUsername,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Pi verification service.',
      });
    }
  });

  app.get('/api/pi/auth/me', (req: Request, res: Response) => {
    const verified = getAuthenticatedPiUser(req);
    if (!verified) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({
      authenticated: true,
      user: {
        uid: verified.uid,
        username: verified.username,
      },
    });
  });

  app.post('/api/pi/auth/logout', (req: Request, res: Response) => {
    const verified = getAuthenticatedPiUser(req);
    if (verified) {
      revokedSessionJtis.add(verified.jti);
    }
    res.json({ ok: true });
  });

  app.get('/api/leaderboard', (req, res) => {
    const gameId =
      typeof req.query.gameId === 'string' && VALID_GAME_IDS.has(req.query.gameId)
        ? req.query.gameId
        : null;
    const tournamentOnly = req.query.tournamentOnly === '1';
    const all = readLeaderboard();
    let filtered = gameId ? all.filter((e) => e.gameId === gameId) : all;
    if (tournamentOnly) filtered = filtered.filter((e) => e.tournamentEntry);
    const entries = filtered.sort((a, b) => b.score - a.score).slice(0, 25);
    res.json({ entries });
  });

  app.post('/api/leaderboard', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`lb:${clientIp}`, 25, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded. Slow down score submissions.' });
      return;
    }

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
    } = req.body || {};

    if (typeof gameId !== 'string' || !VALID_GAME_IDS.has(gameId)) {
      res.status(400).json({ error: 'Invalid gameId' });
      return;
    }

    const maxAllowed = MAX_SCORE_PER_GAME[gameId] ?? 100_000;
    if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > maxAllowed) {
      res.status(400).json({ error: 'Score outside valid gameplay bounds' });
      return;
    }

    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 1500) {
      res.status(400).json({ error: 'Session duration failed anti-bot check' });
      return;
    }

    if (typeof gameplayHash !== 'string' || !HEX64_REGEX.test(gameplayHash)) {
      res.status(400).json({ error: 'Missing or invalid cryptographic gameplayHash' });
      return;
    }

    if (typeof nonce !== 'string' || nonce.length < 12 || nonce.length > 64) {
      res.status(400).json({ error: 'Invalid submission nonce' });
      return;
    }

    if (usedNonces.has(nonce)) {
      res.status(409).json({ error: 'Duplicate score submission blocked' });
      return;
    }

    const parsedDate = typeof date === 'string' ? Date.parse(date) : NaN;
    const now = Date.now();
    if (!Number.isFinite(parsedDate) || parsedDate > now + 120_000 || now - parsedDate > 1000 * 60 * 60 * 24 * 14) {
      res.status(400).json({ error: 'Score timestamp out of valid sync window' });
      return;
    }

    // Identity derives strictly from the server-verified session token; never trust req.body username/uid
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
    res.json({ ok: true, entry });
  });

  async function extractPiErrorMessage(piRes: globalThis.Response, fallback: string): Promise<string> {
    const raw = await piRes.text().catch(() => '');
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw) as { error?: string; message?: string };
      return parsed.message || parsed.error || raw;
    } catch {
      return raw;
    }
  }

  async function fetchPiPaymentById(paymentId: string, apiKey: string): Promise<PiPlatformPayment> {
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

  function validatePiPaymentAgainstCatalog(
    piPayment: PiPlatformPayment,
    verifiedUid: string,
    existingOrders: PaymentOrderRecord[],
  ): { ok: true; offer: AuthoritativePiOffer; matchedOrder?: PaymentOrderRecord } | { ok: false; status: number; error: string } {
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
    const offer = resolveAuthoritativePiOffer(metaGameId, metaItemId);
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

  /**
   * Prepare a server-authoritative U2A Pi Testnet payment order before calling Pi.createPayment()
   */
  app.post('/api/pi/payments/prepare', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pi:${clientIp}`, 25, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Pi authentication is required before initiating Testnet payments.' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'PI_NETWORK_API_KEY is not configured on the server. Add your Pi Testnet Server API Key in environment secrets.',
      });
      return;
    }

    const requestedNetwork = typeof req.body?.network === 'string' ? req.body.network.trim() : PI_ALLOWED_NETWORK;
    if (requestedNetwork !== PI_ALLOWED_NETWORK) {
      res.status(400).json({
        error: `Pi Mainnet is disabled. Only ${PI_ALLOWED_NETWORK} payments are allowed right now.`,
      });
      return;
    }

    const gameId = typeof req.body?.gameId === 'string' ? req.body.gameId.trim() : '';
    const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId.trim() : '';
    const offer = resolveAuthoritativePiOffer(gameId, itemId);
    if (!offer) {
      res.status(400).json({ error: 'Invalid or unavailable Pi Arcade item.' });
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

    res.json({
      orderId,
      network: PI_ALLOWED_NETWORK,
      amount: offer.amount,
      memo: offer.memo,
      metadata: {
        orderId,
        orderSig,
        gameId: offer.gameId,
        itemId: offer.itemId,
        direction: 'user_to_app',
        network: PI_ALLOWED_NETWORK,
      },
    });
  });

  app.get('/api/pi/payments/entitlements', (req: Request, res: Response) => {
    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required' });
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
    res.json({ entitlements: completed });
  });

  async function handleApprovePayment(req: Request, res: Response) {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pi:${clientIp}`, 20, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Pi authentication is required for payment approval.' });
      return;
    }

    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    if (!PI_ID_REGEX.test(paymentId)) {
      res.status(400).json({ error: 'Invalid Pi paymentId format' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'PI_NETWORK_API_KEY is not configured on the server. Set PI_NETWORK_API_KEY in environment secrets.',
      });
      return;
    }

    const orders = readPayments();
    const existingByPayment = orders.find((o) => o.paymentId === paymentId);
    if (existingByPayment) {
      if (existingByPayment.uid !== verifiedUser.uid) {
        res.status(403).json({ error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPayment.status === 'approved' || existingByPayment.status === 'completed') {
        res.json({ ok: true, alreadyApproved: true, paymentId, status: existingByPayment.status });
        return;
      }
    }

    try {
      const piPayment = await fetchPiPaymentById(paymentId, apiKey);
      const validation = validatePiPaymentAgainstCatalog(piPayment, verifiedUser.uid, orders);
      if (validation.ok === false) {
        res.status(validation.status).json({ error: validation.error });
        return;
      }

      // Persist paymentId before calling approve (idempotency anchor)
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
          headers: { Authorization: `Key ${apiKey}` },
        });
        if (!piRes.ok) {
          const errMessage = await extractPiErrorMessage(piRes, 'Pi Testnet approval failed');
          res.status(piRes.status).json({ error: errMessage });
          return;
        }
        approvedData = (await piRes.json()) as PiPlatformPayment;
      }

      targetOrder.status = 'approved';
      writePayments(orders);
      res.json({ ok: true, payment: approvedData });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Pi API unreachable' });
    }
  }

  async function handleCompletePayment(req: Request, res: Response) {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pi:${clientIp}`, 20, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const verifiedUser = getAuthenticatedPiUser(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Pi authentication is required for payment completion.' });
      return;
    }

    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const txid = typeof req.body?.txid === 'string' ? req.body.txid.trim() : '';
    if (!PI_ID_REGEX.test(paymentId) || !PI_ID_REGEX.test(txid)) {
      res.status(400).json({ error: 'Invalid paymentId or txid format' });
      return;
    }

    const apiKey = getPiNetworkApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'PI_NETWORK_API_KEY is not configured on the server.',
      });
      return;
    }

    const orders = readPayments();
    const existingByPayment = orders.find((o) => o.paymentId === paymentId);
    if (existingByPayment) {
      if (existingByPayment.uid !== verifiedUser.uid) {
        res.status(403).json({ error: 'Payment belongs to another Pioneer.' });
        return;
      }
      if (existingByPayment.status === 'completed' && existingByPayment.granted) {
        if (existingByPayment.txid === txid) {
          res.json({
            ok: true,
            alreadyCompleted: true,
            granted: false,
            entitlement: existingByPayment.entitlement,
          });
          return;
        }
        res.status(409).json({ error: 'Payment already completed with a different transaction id.' });
        return;
      }
    }

    const txUsedElsewhere = orders.find((o) => o.txid === txid && o.paymentId !== paymentId);
    if (txUsedElsewhere) {
      res.status(409).json({ error: 'Transaction id has already been claimed by another payment.' });
      return;
    }

    try {
      const piPayment = await fetchPiPaymentById(paymentId, apiKey);
      const validation = validatePiPaymentAgainstCatalog(piPayment, verifiedUser.uid, orders);
      if (validation.ok === false) {
        res.status(validation.status).json({ error: validation.error });
        return;
      }

      if (!piPayment.status?.developer_approved) {
        res.status(409).json({ error: 'Payment must be developer-approved before completion.' });
        return;
      }

      if (piPayment.transaction?.txid && piPayment.transaction.txid !== txid) {
        res.status(400).json({ error: 'Submitted txid does not match Pi Platform transaction.' });
        return;
      }

      // Persist paymentId and txid before calling /complete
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
          res.status(piRes.status).json({ error: errMessage });
          return;
        }
        completedData = (await piRes.json()) as PiPlatformPayment;
      }

      if (!completedData.status?.developer_completed || completedData.status?.transaction_verified === false) {
        res.status(409).json({ error: 'Pi Platform did not verify completed transaction.' });
        return;
      }

      const newlyGranted = !targetOrder.granted;
      targetOrder.status = 'completed';
      targetOrder.granted = true;
      targetOrder.completedAt = targetOrder.completedAt || new Date().toISOString();
      writePayments(orders);

      res.json({
        ok: true,
        granted: newlyGranted,
        entitlement: targetOrder.entitlement,
        payment: completedData,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Pi API unreachable' });
    }
  }

  app.post('/api/pi/approve', handleApprovePayment);
  app.post('/api/pi/payments/approve', handleApprovePayment);
  app.post('/api/pi/complete', handleCompletePayment);
  app.post('/api/pi/payments/complete', handleCompletePayment);

  if (options?.includeStaticAndVite === false) {
    return app;
  }

  return app;
}

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path === '/pi-app-validation.txt' || req.path === '/validation-key.txt') {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pi Arcade Global server listening on http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint = (() => {
  try {
    return (
      Boolean(process.argv[1]) &&
      fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  void startServer();
}

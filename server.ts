import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');

const APP_STUDIO_LOGIN_URL =
  'https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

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

const revokedSessionJtis = new Set<string>();
const ipWindowMap = new Map<string, { count: number; resetAt: number }>();
const usedNonces = new Set<string>();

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
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAppSessionToken(token: string): VerifiedSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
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
      piConfigured: Boolean(process.env.PI_API_KEY),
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
      const appStudioRes = await fetch(APP_STUDIO_LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: accessToken.trim() }),
      });

      if (!appStudioRes.ok) {
        res.status(401).json({ error: 'Pi accessToken verification failed.' });
        return;
      }

      const appStudioData = (await appStudioRes.json()) as {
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
        res.status(502).json({ error: 'Pi App Studio returned an incomplete user identity.' });
        return;
      }

      const sessionToken = createAppSessionToken({
        uid: verifiedUid,
        username: verifiedUsername,
      });

      res.json({
        sessionToken,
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

  app.post('/api/pi/approve', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pi:${clientIp}`, 15, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const { paymentId } = req.body || {};
    if (typeof paymentId !== 'string' || !PI_ID_REGEX.test(paymentId.trim())) {
      res.status(400).json({ error: 'Invalid Pi paymentId format' });
      return;
    }

    const apiKey = process.env.PI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'PI_API_KEY is not configured on the server. Set PI_API_KEY in environment secrets for live Pi payment approval.',
      });
      return;
    }

    try {
      const piRes = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId.trim())}/approve`, {
        method: 'POST',
        headers: { Authorization: `Key ${apiKey}` },
      });
      if (!piRes.ok) {
        const text = await piRes.text();
        res.status(piRes.status).json({ error: text || 'Pi approval failed' });
        return;
      }
      const data = await piRes.json();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Pi API unreachable' });
    }
  });

  app.post('/api/pi/complete', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`pi:${clientIp}`, 15, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
      return;
    }

    const { paymentId, txid } = req.body || {};
    if (
      typeof paymentId !== 'string' ||
      typeof txid !== 'string' ||
      !PI_ID_REGEX.test(paymentId.trim()) ||
      !PI_ID_REGEX.test(txid.trim())
    ) {
      res.status(400).json({ error: 'Invalid paymentId or txid format' });
      return;
    }

    const apiKey = process.env.PI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'PI_API_KEY is not configured on the server.',
      });
      return;
    }

    try {
      const piRes = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId.trim())}/complete`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ txid: txid.trim() }),
      });
      if (!piRes.ok) {
        const text = await piRes.text();
        res.status(piRes.status).json({ error: text || 'Pi completion failed' });
        return;
      }
      const data = await piRes.json();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Pi API unreachable' });
    }
  });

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

const isEntrypoint =
  Boolean(process.argv[1]) &&
  fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  void startServer();
}

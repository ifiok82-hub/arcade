import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');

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

// Simple in-memory rate limit & nonce replay protection
const ipWindowMap = new Map<string, { count: number; resetAt: number }>();
const usedNonces = new Set<string>();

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      piConfigured: Boolean(process.env.PI_API_KEY),
      antiCheatActive: true,
    });
  });

  app.get('/api/leaderboard', (req, res) => {
    const gameId = typeof req.query.gameId === 'string' && VALID_GAME_IDS.has(req.query.gameId)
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
      username,
      score,
      metricLabel,
      date,
      isPiVerified,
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

    const cleanUser =
      typeof username === 'string' && username.trim().length > 0
        ? username.trim().replace(/[<>]/g, '').slice(0, 32)
        : 'Guest Pioneer';

    const entry: LeaderboardEntry = {
      id: typeof id === 'string' ? id.slice(0, 48) : `${Date.now()}`,
      gameId,
      username: cleanUser,
      score: Math.floor(score),
      metricLabel: typeof metricLabel === 'string' ? metricLabel.replace(/[<>]/g, '').slice(0, 48) : '',
      date: new Date(parsedDate).toISOString(),
      isPiVerified: Boolean(isPiVerified),
      tournamentEntry: Boolean(tournamentEntry),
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
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pi Arcade Global server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

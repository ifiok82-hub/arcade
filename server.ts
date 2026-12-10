import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  PI_ALLOWED_NETWORK,
  handleApprovePayment,
  handleAuthLogin,
  handleAuthLogout,
  handleCancelPayment,
  handleCompletePayment,
  handleHealth,
  handleLeaderboard,
  handleResumePayment,
} from './api/_lib/piCore.js';

export { PI_ALLOWED_NETWORK };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

export function createApiApp(_options?: { includeStaticAndVite?: boolean }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use((req, res, next) => {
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
      "connect-src 'self' https://arcade-rho-two.vercel.app https://socialchain.app https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com https://*.minepi.com https://*.pinet.com https://*.piappengine.com https://fonts.googleapis.com https://fonts.gstatic.com",
      "frame-src 'self' https://*.minepi.com https://*.pinet.com https://develop.pi",
      "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com https://develop.pi",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    if (req.path === '/sw.js' || req.path === '/pi-app-validation.txt') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    next();
  });

  app.all('/api/health', (req, res) => void handleHealth(req, res));
  app.all('/api/leaderboard', (req, res) => void handleLeaderboard(req, res));
  app.all('/api/pi/auth/login', (req, res) => void handleAuthLogin(req, res));
  app.all('/api/pi/auth/logout', (req, res) => void handleAuthLogout(req, res));
  app.all('/api/pi/payments/approve', (req, res) => void handleApprovePayment(req, res));
  app.all('/api/pi/payments/complete', (req, res) => void handleCompletePayment(req, res));
  app.all('/api/pi/resume', (req, res) => void handleResumePayment(req, res));
  app.all('/api/pi/cancel', (req, res) => void handleCancelPayment(req, res));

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
      if (
        req.path.startsWith('/api/') ||
        req.path === '/pi-app-validation.txt' ||
        req.path === '/validation-key.txt' ||
        req.path === '/sw.js' ||
        req.path === '/manifest.webmanifest'
      ) {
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

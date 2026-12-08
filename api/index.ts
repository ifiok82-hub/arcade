import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from '../src/server/apiApp';

const app = createApiApp({ includeStaticAndVite: false });

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__path');

  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    const cleanPath = rewrittenPath.replace(/^\/+/, '');
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ''}`;
  } else if (!rawUrl.startsWith('/api')) {
    req.url = `/api${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`;
  }

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

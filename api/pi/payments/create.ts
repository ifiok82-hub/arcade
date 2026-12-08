import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleCreatePayment, sendJson } from '../../_lib/piCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await handleCreatePayment(req, res);
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Create payment handler failure',
    });
  }
}

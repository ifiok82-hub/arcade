import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleCompletePayment, sendJson } from '../_lib/piCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await handleCompletePayment(req, res);
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Complete payment handler failure',
    });
  }
}

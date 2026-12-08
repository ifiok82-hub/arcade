import type { IncomingMessage, ServerResponse } from 'node:http';
import { handlePreparePayment, sendJson } from '../../_lib/piCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await handlePreparePayment(req, res);
  } catch (err) {
    sendJson(res, 500, {
      success: false,
      error: err instanceof Error ? err.message : 'Prepare payment handler failure',
    });
  }
}

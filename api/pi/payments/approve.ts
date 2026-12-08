import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApprovePayment, sendJson } from '../../_lib/piCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await handleApprovePayment(req, res);
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Approve payment handler failure',
    });
  }
}

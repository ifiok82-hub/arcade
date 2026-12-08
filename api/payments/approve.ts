import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApprovePayment } from '../_lib/piCore.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleApprovePayment(req, res);
}

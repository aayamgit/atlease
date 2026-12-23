import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../../config/env';
import { receiptPdf } from './receipt-pdf';

/** /v1/public/receipts/:token, no login: the receipt PDF from the link in a payment message. */
export const publicReceiptsRouter = Router();

publicReceiptsRouter.get(
  '/:token',
  rateLimit({
    windowMs: 15 * 60_000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.clientIp ?? req.ip ?? 'unknown'),
    skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } },
  }),
  async (req, res) => {
    const { pdf, filename } = await receiptPdf(String(req.params.token));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  },
);

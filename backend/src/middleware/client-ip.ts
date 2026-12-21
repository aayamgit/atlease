import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { safeEqual } from '../lib/crypto';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The visitor's IP: forwarded by our own web servers, otherwise the connection IP. */
      clientIp?: string;
    }
  }
}

export const BFF_SECRET_HEADER = 'x-atlease-bff-secret';
export const CLIENT_IP_HEADER = 'x-atlease-client-ip';

/**
 * The web apps call the API from their servers, so without this every web visitor would share
 * the web server's IP for rate limiting. The forwarded IP is only believed when the shared secret
 * matches; anyone else's header is ignored.
 */
export const resolveClientIp: RequestHandler = (req, _res, next) => {
  const secret = req.get(BFF_SECRET_HEADER);
  const forwarded = req.get(CLIENT_IP_HEADER)?.trim();
  const trusted = Boolean(env.BFF_SHARED_SECRET && secret && safeEqual(secret, env.BFF_SHARED_SECRET));
  req.clientIp = trusted && forwarded ? forwarded.slice(0, 64) : req.ip;
  next();
};

import { errors, jwtVerify, SignJWT } from 'jose';
import { env } from '../config/env';
import { unauthorized } from './errors';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'atlease-api';
const AUDIENCE = 'atlease';

export interface AccessClaims {
  /** User id. */
  sub: string;
  /** Session id: lets one device be logged out without touching the others. */
  sid: string;
  /** Active membership id (organization + role), when one is selected. */
  mid?: string | undefined;
}

export function signAccessToken(claims: AccessClaims): Promise<string> {
  return new SignJWT({ sid: claims.sid, ...(claims.mid ? { mid: claims.mid } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      throw unauthorized('Invalid access token', 'TOKEN_INVALID');
    }
    return { sub: payload.sub, sid: payload.sid, mid: typeof payload.mid === 'string' ? payload.mid : undefined };
  } catch (err) {
    if (err instanceof errors.JWTExpired) throw unauthorized('Access token expired', 'TOKEN_EXPIRED');
    throw unauthorized('Invalid access token', 'TOKEN_INVALID');
  }
}

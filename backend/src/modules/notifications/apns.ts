/**
 * Push notifications to iPhones, straight to Apple (APNs) over HTTP/2 with the team's .p8 key.
 * The iPhone app registers Apple's own device token, which Firebase cannot send to. Android goes
 * through Firebase (push.service.ts).
 */
import { connect, type ClientHttp2Session } from 'node:http2';
import { importPKCS8, SignJWT } from 'jose';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';

export const apnsReady = () => Boolean(env.APNS_KEY_BASE64 && env.APNS_KEY_ID && env.APNS_TEAM_ID);

/** TestFlight and App Store builds use the first; builds put on a phone for development the second. */
const HOSTS = ['https://api.push.apple.com', 'https://api.sandbox.push.apple.com'];
const REQUEST_TIMEOUT_MS = 15_000;
const AT_ONCE = 50;

/** Apple wants one token used for 20 to 60 minutes, not a new one per message. */
let jwt: { value: string; key: string; until: number } | null = null;
async function providerToken(): Promise<string> {
  const id = `${env.APNS_KEY_ID}:${env.APNS_TEAM_ID}:${env.APNS_KEY_BASE64}`;
  if (jwt && jwt.key === id && jwt.until > Date.now()) return jwt.value;
  const key = await importPKCS8(Buffer.from(env.APNS_KEY_BASE64!, 'base64').toString('utf8').trim(), 'ES256');
  const value = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: env.APNS_KEY_ID! }).setIssuer(env.APNS_TEAM_ID!).setIssuedAt().sign(key);
  jwt = { value, key: id, until: Date.now() + 40 * 60_000 };
  return value;
}

export interface ApnsMessage {
  title: string;
  body: string;
  data?: Record<string, string> | undefined;
  /** Dropped if the phone cannot get it within this time. */
  ttlMs?: number | undefined;
}

type Outcome = { ok: boolean; status: number; reason: string };

function post(session: ClientHttp2Session, deviceToken: string, headers: Record<string, string>, payload: string): Promise<Outcome> {
  return new Promise((resolve) => {
    let status = 0;
    let text = '';
    const end = (o: Outcome) => resolve(o);
    try {
      const req = session.request({ ':method': 'POST', ':path': `/3/device/${deviceToken}`, ...headers });
      req.setEncoding('utf8');
      req.setTimeout(REQUEST_TIMEOUT_MS, () => {
        req.close();
        end({ ok: false, status: 0, reason: 'Timeout' });
      });
      req.on('response', (h) => (status = Number(h[':status'])));
      req.on('data', (chunk: string) => (text += chunk));
      req.on('error', (err) => end({ ok: false, status: 0, reason: err.message }));
      req.on('end', () => {
        let reason = '';
        try {
          reason = text ? String((JSON.parse(text) as { reason?: string }).reason ?? '') : '';
        } catch {
          reason = 'Unreadable answer';
        }
        end({ ok: status === 200, status, reason });
      });
      req.end(payload);
    } catch (err) {
      end({ ok: false, status: 0, reason: (err as Error).message });
    }
  });
}

async function sendTo(host: string, tokens: string[], message: ApnsMessage): Promise<Map<string, Outcome>> {
  const out = new Map<string, Outcome>();
  const headers = {
    authorization: `bearer ${await providerToken()}`,
    'apns-topic': env.APNS_TOPIC,
    'apns-push-type': 'alert',
    'apns-priority': '10',
    ...(message.ttlMs !== undefined && { 'apns-expiration': String(Math.floor((Date.now() + message.ttlMs) / 1000)) }),
  };
  const payload = JSON.stringify({
    aps: { alert: { title: message.title, body: message.body }, sound: 'atlease_alert.wav' },
    // expo-notifications hands the app what is under "body" as the notification's data.
    ...(message.data && { body: message.data }),
  });
  const session = connect(host);
  session.on('error', (err) => logger.warn({ err, host }, 'APNs connection failed'));
  try {
    for (let i = 0; i < tokens.length; i += AT_ONCE) {
      const batch = tokens.slice(i, i + AT_ONCE);
      const results = await Promise.all(batch.map((t) => post(session, t, headers, payload)));
      batch.forEach((t, j) => out.set(t, results[j]!));
    }
  } finally {
    session.close();
  }
  return out;
}

/** Sends to each iPhone. `stale` tokens will never work again. Never throws. */
export async function sendApns(tokens: string[], message: ApnsMessage, hosts: string[] = HOSTS): Promise<{ sent: string[]; stale: string[] }> {
  const sent: string[] = [];
  const stale: string[] = [];
  let left = tokens;
  try {
    for (const [i, host] of hosts.entries()) {
      if (left.length === 0) break;
      const wrongPlace: string[] = [];
      const failed: Record<string, number> = {};
      for (const [token, o] of await sendTo(host, left, message)) {
        if (o.ok) sent.push(token);
        else if (o.status === 410) stale.push(token);
        // A development build's token is unknown to the live server, and the other way round.
        else if (o.reason === 'BadDeviceToken') (i < hosts.length - 1 ? wrongPlace : stale).push(token);
        else failed[o.reason || String(o.status)] = (failed[o.reason || String(o.status)] ?? 0) + 1;
      }
      if (Object.keys(failed).length > 0) logger.warn({ host, failed }, 'Apple did not take some notifications');
      left = wrongPlace;
    }
  } catch (err) {
    logger.error({ err }, 'Sending to iPhones failed');
  }
  return { sent, stale };
}

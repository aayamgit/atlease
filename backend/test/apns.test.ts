import { generateKeyPairSync } from 'node:crypto';
import { createServer, type Http2Server } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { sendApns } from '../src/modules/notifications/apns';

type Seen = { token: string; headers: Record<string, unknown>; body: any };

/** Apple's side: answers by device token. */
async function fakeApple(answers: Record<string, [number, string?]>, seen: Seen[]): Promise<{ server: Http2Server; url: string }> {
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => {
      const token = req.url.replace('/3/device/', '');
      seen.push({ token, headers: req.headers, body: JSON.parse(text) });
      const [status, reason] = answers[token] ?? [400, 'BadDeviceToken'];
      res.writeHead(status);
      res.end(reason ? JSON.stringify({ reason }) : '');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe('iPhone notifications', () => {
  const live: Seen[] = [];
  const sandbox: Seen[] = [];
  let servers: { server: Http2Server; url: string }[] = [];
  const before = { APNS_KEY_BASE64: env.APNS_KEY_BASE64, APNS_KEY_ID: env.APNS_KEY_ID, APNS_TEAM_ID: env.APNS_TEAM_ID };

  beforeAll(async () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    Object.assign(env, { APNS_KEY_BASE64: Buffer.from(pem).toString('base64'), APNS_KEY_ID: 'KEY1234567', APNS_TEAM_ID: 'TEAM123456' });
    servers = [
      await fakeApple({ good: [200], gone: [410, 'Unregistered'], busy: [429, 'TooManyRequests'] }, live),
      await fakeApple({ dev: [200] }, sandbox),
    ];
  });
  afterAll(() => {
    Object.assign(env, before);
    servers.forEach((s) => s.server.close());
  });

  it('sends to Apple, tries development phones on the sandbox and reports dead tokens', async () => {
    const result = await sendApns(['good', 'gone', 'busy', 'dev', 'junk'], { title: 'Rent due', body: 'Pay now', data: { kind: 'rent_due' }, ttlMs: 60_000 }, servers.map((s) => s.url));
    expect(result.sent.sort()).toEqual(['dev', 'good']);
    // A busy server says nothing about the phone, so its token is kept.
    expect(result.stale.sort()).toEqual(['gone', 'junk']);
    expect(sandbox.map((s) => s.token).sort()).toEqual(['dev', 'junk']);

    const { headers, body } = live.find((s) => s.token === 'good')!;
    expect(headers).toMatchObject({ 'apns-topic': 'com.atlease.app', 'apns-push-type': 'alert' });
    expect(body).toEqual({ aps: { alert: { title: 'Rent due', body: 'Pay now' }, sound: 'atlease_alert.wav' }, body: { kind: 'rent_due' } });
    const token = String(headers.authorization).replace('bearer ', '');
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'ES256', kid: 'KEY1234567' });
    expect(decodeJwt(token).iss).toBe('TEAM123456');
  });

  it('does not throw when Apple cannot be reached', async () => {
    expect(await sendApns(['good'], { title: 'a', body: 'b' }, ['http://127.0.0.1:1'])).toEqual({ sent: [], stale: [] });
  });
});

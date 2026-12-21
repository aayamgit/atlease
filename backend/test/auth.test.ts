import { describe, expect, it } from 'vitest';
import { OtpChallenge } from '../src/models/identity';
import { api, bearer, login, nextPhone, TEST_OTP } from './helpers';

describe('OTP login', () => {
  it('creates a user on first login and returns a working session', async () => {
    const phone = nextPhone();
    const session = await login(phone);

    expect(session.isNewUser).toBe(true);
    expect(session.user.phone).toBe(phone);
    expect(session.memberships).toEqual([]);
    expect(session.activeMembershipId).toBeNull();
    expect(session.isSuperAdmin).toBe(false);

    const me = await api().get('/v1/auth/me').set(bearer(session.accessToken)).expect(200);
    expect(me.body.data.user.phone).toBe(phone);

    const again = await login(phone);
    expect(again.isNewUser).toBe(false);
  });

  it('accepts Indian numbers typed in everyday formats', async () => {
    const res = await api().post('/v1/auth/otp/request').send({ phone: '098765 43210' }).expect(200);
    expect(res.body.data).toMatchObject({ expiresIn: 300 });
    const verify = await api().post('/v1/auth/otp/verify').send({ phone: '+91 98765-43210', code: TEST_OTP }).expect(200);
    expect(verify.body.data.user.phone).toBe('+919876543210');
  });

  it('rejects invalid numbers and wrong codes', async () => {
    const bad = await api().post('/v1/auth/otp/request').send({ phone: '12345' }).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const phone = nextPhone();
    await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
    const wrong = await api().post('/v1/auth/otp/verify').send({ phone, code: '000000' }).expect(400);
    expect(wrong.body.error.code).toBe('OTP_INVALID');
    expect(wrong.body.error.details.attemptsLeft).toBe(4);

    // The right code still works after one mistake, but only once.
    await api().post('/v1/auth/otp/verify').send({ phone, code: TEST_OTP }).expect(200);
    const reused = await api().post('/v1/auth/otp/verify').send({ phone, code: TEST_OTP }).expect(400);
    expect(reused.body.error.code).toBe('OTP_EXPIRED');
  });

  it('locks an OTP after five wrong attempts', async () => {
    const phone = nextPhone();
    await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
    for (let i = 0; i < 5; i++) {
      await api().post('/v1/auth/otp/verify').send({ phone, code: '000000' }).expect(400);
    }
    const locked = await api().post('/v1/auth/otp/verify').send({ phone, code: TEST_OTP }).expect(400);
    expect(locked.body.error.code).toBe('OTP_EXPIRED');
  });

  it('requires a valid bearer token', async () => {
    const missing = await api().get('/v1/auth/me').expect(401);
    expect(missing.body.error.code).toBe('TOKEN_MISSING');
    const invalid = await api().get('/v1/auth/me').set(bearer('not-a-jwt')).expect(401);
    expect(invalid.body.error.code).toBe('TOKEN_INVALID');
  });
});

describe('refresh tokens', () => {
  it('rotates on use, tolerates a parallel refresh, and revokes the session on reuse', async () => {
    const session = await login(nextPhone());

    const first = await api().post('/v1/auth/refresh').send({ refreshToken: session.refreshToken }).expect(200);
    expect(first.body.data.accessToken).toBeTruthy();
    expect(first.body.data.refreshToken).toBeTruthy();
    expect(first.body.data.refreshToken).not.toBe(session.refreshToken);

    // A parallel request with the old token, inside the grace window, gets an access token only.
    const parallel = await api().post('/v1/auth/refresh').send({ refreshToken: session.refreshToken }).expect(200);
    expect(parallel.body.data.accessToken).toBeTruthy();
    expect(parallel.body.data.refreshToken).toBeUndefined();

    // Rotate again; the original token is now two generations old.
    const second = await api().post('/v1/auth/refresh').send({ refreshToken: first.body.data.refreshToken }).expect(200);
    const reuse = await api().post('/v1/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
    expect(reuse.body.error.code).toBe('SESSION_REVOKED');

    // Reuse means the token leaked, so the whole session ends, including the newest token.
    await api().post('/v1/auth/refresh').send({ refreshToken: second.body.data.refreshToken }).expect(401);
    await api().get('/v1/auth/me').set(bearer(second.body.data.accessToken)).expect(401);
  });

  it('logout ends the session at once', async () => {
    const session = await login(nextPhone());
    await api().post('/v1/auth/logout').send({ refreshToken: session.refreshToken }).expect(204);
    const after = await api().get('/v1/auth/me').set(bearer(session.accessToken)).expect(401);
    expect(after.body.error.code).toBe('SESSION_REVOKED');
    await api().post('/v1/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
  });
});

describe('visitor IP from the web servers', () => {
  it('believes the forwarded IP only when the shared secret matches', async () => {
    const trusted = nextPhone();
    await api()
      .post('/v1/auth/otp/request')
      .set('x-atlease-bff-secret', 'test-bff-secret-test-bff-secret-12345')
      .set('x-atlease-client-ip', '203.0.113.7')
      .send({ phone: trusted })
      .expect(200);

    const spoofed = nextPhone();
    await api()
      .post('/v1/auth/otp/request')
      .set('x-atlease-bff-secret', 'not-the-secret-not-the-secret-000000')
      .set('x-atlease-client-ip', '203.0.113.8')
      .send({ phone: spoofed })
      .expect(200);

    const [fromWeb, fromAttacker] = await Promise.all([
      OtpChallenge.findOne({ phone: trusted }).lean(),
      OtpChallenge.findOne({ phone: spoofed }).lean(),
    ]);
    expect(fromWeb?.ip).toBe('203.0.113.7');
    expect(fromAttacker?.ip).toBeTruthy();
    expect(fromAttacker?.ip).not.toBe('203.0.113.8');
  });
});

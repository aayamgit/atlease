import { describe, expect, it } from 'vitest';
import { api, bearer, login, nextPhone, TEST_OTP } from './helpers';

const device = { platform: 'android' };

async function setPassword(phone: string, password: string) {
  await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
  return api().post('/v1/auth/password/reset').send({ phone, code: TEST_OTP, password, device });
}

describe('mobile number + password login', () => {
  it('asks for an OTP when no password is set yet', async () => {
    const res = await api().post('/v1/auth/login').send({ phone: nextPhone(), password: 'whatever123', device }).expect(400);
    expect(res.body.error.code).toBe('PASSWORD_NOT_SET');
  });

  it('sets a password with an OTP, logs out other devices, then logs in with it', async () => {
    const phone = nextPhone();
    const earlier = await login(phone);

    const reset = await setPassword(phone, 'hostel@2026');
    expect(reset.status).toBe(200);
    expect(reset.body.data.accessToken).toBeTruthy();
    // The session that existed before the reset is gone.
    await api().get('/v1/auth/me').set(bearer(earlier.accessToken)).expect(401);

    const ok = await api().post('/v1/auth/login').send({ phone, password: 'hostel@2026', device }).expect(200);
    await api().get('/v1/auth/me').set(bearer(ok.body.data.accessToken)).expect(200);

    const tooShort = await setPassword(phone, 'short');
    expect(tooShort.status).toBe(400);
  });

  it('locks password login after five wrong passwords', async () => {
    const phone = nextPhone();
    expect((await setPassword(phone, 'correct-horse')).status).toBe(200);
    for (let i = 1; i <= 5; i++) {
      const wrong = await api().post('/v1/auth/login').send({ phone, password: `wrong-${i}`, device }).expect(400);
      expect(wrong.body.error).toMatchObject({ code: 'WRONG_PASSWORD', details: { attemptsLeft: 5 - i } });
    }
    const locked = await api().post('/v1/auth/login').send({ phone, password: 'correct-horse', device }).expect(429);
    expect(locked.body.error.message).toMatch(/Too many wrong passwords/);

    // Resetting with an OTP lifts the lock.
    expect((await setPassword(phone, 'new-password-1')).status).toBe(200);
    await api().post('/v1/auth/login').send({ phone, password: 'new-password-1', device }).expect(200);
  });
});

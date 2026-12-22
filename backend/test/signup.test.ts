import type { HostelDTO, LoginResponseDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { address, api, bearer, createOwner, createHostel, login, nextPhone, TEST_OTP } from './helpers';

const hostel = {
  name: 'Aayam Boys Hostel',
  unitType: 'hostel',
  category: 'boys',
  address,
  totalRooms: 20,
  totalBeds: 48,
};

async function register(body: Record<string, unknown>, status = 201) {
  const phone = (body.phone as string | undefined) ?? nextPhone();
  await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
  const res = await api()
    .post('/v1/auth/register')
    .send({ phone, code: TEST_OTP, password: 'secret-pass-1', device: { platform: 'android' }, ...body })
    .expect(status);
  return { phone, res };
}

describe('sign up', () => {
  it('gives a hostel owner a business on a 14-day trial with their first hostel', async () => {
    const { phone, res } = await register({ name: 'Mayank Patidar', accountType: 'owner', hostel });
    const session = res.body.data as LoginResponseDTO;

    expect(session.user).toMatchObject({ phone, name: 'Mayank Patidar', signupAs: 'owner' });
    expect(session.memberships).toHaveLength(1);
    expect(session.memberships[0]?.role).toBe('owner');
    expect(session.activeMembershipId).toBe(session.memberships[0]?.id);

    const org = await api().get('/v1/organization/current').set(bearer(session.accessToken)).expect(200);
    expect(org.body.data.status).toBe('trial');
    expect(org.body.data.name).toBe('Aayam Boys Hostel');
    const days = (new Date(org.body.data.trialEndsAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);

    const list = await api().get('/v1/hostels').set(bearer(session.accessToken)).expect(200);
    const [created] = list.body.data as HostelDTO[];
    expect(created).toMatchObject({
      name: 'Aayam Boys Hostel',
      code: 'AYMA',
      unitType: 'hostel',
      category: 'boys',
      totalRooms: 20,
      totalBeds: 48,
      contactPhone: phone,
      photos: [],
    });

    // The password chosen at sign up works for the next login.
    await api().post('/v1/auth/login').send({ phone, password: 'secret-pass-1' }).expect(200);
  });

  it('creates only an account for students, wardens and guardians', async () => {
    for (const accountType of ['student', 'staff', 'guardian']) {
      const { res } = await register({ name: 'Riya Sharma', accountType });
      const session = res.body.data as LoginResponseDTO;
      expect(session.user.signupAs).toBe(accountType);
      expect(session.memberships).toEqual([]);
      expect(session.activeMembershipId).toBeNull();
    }
  });

  it('needs the hostel details from an owner and checks them', async () => {
    const missing = await register({ name: 'Owner One', accountType: 'owner' }, 400);
    expect(missing.res.body.error.code).toBe('VALIDATION_ERROR');

    const badType = await register({ name: 'Owner Two', accountType: 'owner', hostel: { ...hostel, unitType: 'castle' } }, 400);
    expect(badType.res.body.error.details[0].path).toBe('hostel.unitType');

    const fewerBeds = await register(
      { name: 'Owner Three', accountType: 'owner', hostel: { ...hostel, totalRooms: 10, totalBeds: 4 } },
      400,
    );
    expect(fewerBeds.res.body.error.details[0].path).toBe('hostel.totalBeds');
  });

  it('refuses a wrong OTP and does not create anything', async () => {
    const phone = nextPhone();
    await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
    const res = await api()
      .post('/v1/auth/register')
      .send({ phone, code: '000000', password: 'secret-pass-1', name: 'Nobody', accountType: 'owner', hostel })
      .expect(400);
    expect(res.body.error.code).toBe('OTP_INVALID');
    await api().post('/v1/auth/login').send({ phone, password: 'secret-pass-1' }).expect(400);
  });

  it('sends people who already have a password to log in instead', async () => {
    const { phone } = await register({ name: 'First Time', accountType: 'student' });
    const again = await register({ phone, name: 'Second Time', accountType: 'owner', hostel }, 409);
    expect(again.res.body.error.code).toBe('ACCOUNT_EXISTS');
  });

  it('lets someone a hostel already added finish signing up', async () => {
    // Added by a hostel (OTP login only, no password yet), then signs up as a student.
    const phone = nextPhone();
    await login(phone);
    const { res } = await register({ phone, name: 'Aman Verma', accountType: 'student' });
    expect(res.body.data.isNewUser).toBe(false);
    expect(res.body.data.user.name).toBe('Aman Verma');
  });

  it('does not give a second business to someone who already owns one', async () => {
    const owner = await createOwner();
    const res = await register({ phone: owner.phone, name: 'Same Owner', accountType: 'owner', hostel }, 409);
    expect(res.res.body.error.code).toBe('ALREADY_OWNER');
  });
});

describe('hostel details', () => {
  it('stores unit type, rooms and beds on a new hostel and lets the owner change them', async () => {
    const owner = await createOwner();
    const created = await createHostel(owner.token);
    expect(created).toMatchObject({ unitType: 'hostel', totalRooms: null, totalBeds: null, photos: [] });

    const updated = await api()
      .patch(`/v1/hostels/${created.id}`)
      .set(bearer(owner.token))
      .send({ unitType: 'pg', totalRooms: 12, totalBeds: 30 })
      .expect(200);
    expect(updated.body.data).toMatchObject({ unitType: 'pg', totalRooms: 12, totalBeds: 30 });
  });

  it('makes a free short code from the name when none is given', async () => {
    const owner = await createOwner();
    const body = { name: 'Sunrise Girls Hostel', category: 'girls', address };
    const first = await api().post('/v1/hostels').set(bearer(owner.token)).send(body).expect(201);
    const second = await api().post('/v1/hostels').set(bearer(owner.token)).send(body).expect(201);
    expect(first.body.data.code).toBe('SNRS');
    expect(second.body.data.code).toBe('SNR2');
  });

  it('says photo upload is off when no storage is set up', async () => {
    const owner = await createOwner();
    const created = await createHostel(owner.token);
    const res = await api()
      .post(`/v1/hostels/${created.id}/photos`)
      .set(bearer(owner.token))
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))
      .expect(503);
    expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED');
  });
});

import { todayISO, type PhoneStatusDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, nextPhone, setupHostel, studentInput, TEST_OTP } from './helpers';

describe('new user: has a hostel added this number?', () => {
  it('says added only for tenants and staff a hostel added, and whether a password exists', async () => {
    const status = async (phone: string) => (await api().post('/v1/auth/phone-status').send({ phone }).expect(200)).body.data as PhoneStatusDTO;
    expect(await status(nextPhone())).toEqual({ added: false, hasPassword: false });

    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const input = studentInput();
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    expect(await status(input.phone as string)).toEqual({ added: true, hasPassword: false });

    const staffPhone = nextPhone();
    await api().post('/v1/staff').set(bearer(owner.token)).send({ name: 'Sita', phone: staffPhone, role: 'warden', hostelAccess: 'all' }).expect(201);
    expect((await status(staffPhone)).added).toBe(true);

    // After setting a password with the OTP it says so.
    await api().post('/v1/auth/otp/request').send({ phone: input.phone }).expect(200);
    await api()
      .post('/v1/auth/password/reset')
      .send({ phone: input.phone, code: TEST_OTP, password: 'secret-pass-1', device: { platform: 'android' } })
      .expect(200);
    expect(await status(input.phone as string)).toEqual({ added: true, hasPassword: true });
  });
});

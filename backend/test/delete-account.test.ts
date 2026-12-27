import { todayISO, type RoomDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { DeviceToken, Membership, Organization, User } from '../src/models/identity';
import { Student } from '../src/models/residents';
import { startOfMonth } from '../src/lib/dates';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput, SUPER_ADMIN_PHONE, TEST_OTP } from './helpers';

const remove = (token: string, confirm = 'delete') => api().post('/v1/me/delete-account').set(bearer(token)).send({ confirm });
/** Past the wait between two OTPs for one number. */
const forgetOtps = async (phone: string) => (await import('../src/models/identity')).OtpChallenge.deleteMany({ phone });

describe('deleting an account in the app', () => {
  it('removes a tenant login at once, keeps the hostel record, and lets them sign up again', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const phone = nextPhone();
    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ student: studentInput({ name: 'Gita Rani', phone }), bedId: (rooms as RoomDTO[])[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
        .expect(201)
    ).body.data;
    const tenant = await login(phone);
    expect(tenant.memberships).toHaveLength(1);
    await api().post('/v1/me/push-tokens').set(bearer(tenant.accessToken)).send({ token: `token-${phone}`, platform: 'ios' }).expect(204);

    await remove(tenant.accessToken, 'yes').expect(400);
    expect((await remove(tenant.accessToken).expect(200)).body.data).toEqual({ dataDeletedBy: null });

    await api().get('/v1/auth/me').set(bearer(tenant.accessToken)).expect(401);
    await api().post('/v1/auth/refresh').send({ refreshToken: tenant.refreshToken }).expect(401);
    expect(await User.exists({ phone })).toBeNull();
    expect(await DeviceToken.exists({ token: `token-${phone}` })).toBeNull();
    expect(await Membership.countDocuments({ userId: tenant.user.id, status: 'active' })).toBe(0);
    expect((await Student.findById(student.id).lean())?.name).toBe('Gita Rani');
    await api().get(`/v1/students/${student.id}`).set(bearer(owner.token)).expect(200);

    // Still living there: proving the number again gives the tenant pages back, on a new account.
    await forgetOtps(phone);
    const again = await login(phone);
    expect(again.user.id).not.toBe(tenant.user.id);
    expect(again.memberships.map((m) => [m.role, m.studentId])).toEqual([['student', student.id]]);
  });

  it('closes an owner’s business at once and lets the platform team bring it back', async () => {
    const owner = await createOwner();
    await setupHostel(owner.token);
    const org = (await Organization.findOne({ ownerUserId: (await User.findOne({ phone: owner.phone }))!._id }))!;

    const { dataDeletedBy } = (await remove(owner.token).expect(200)).body.data;
    expect(dataDeletedBy > todayISO()).toBe(true);
    await api().get('/v1/auth/me').set(bearer(owner.token)).expect(401);
    expect((await Organization.findById(org._id))!.status).toBe('cancelled');
    await forgetOtps(owner.phone);
    await api().post('/v1/auth/otp/request').send({ phone: owner.phone }).expect(200);
    const refused = await api().post('/v1/auth/otp/verify').send({ phone: owner.phone, code: TEST_OTP, device: { platform: 'ios' } }).expect(403);
    expect(refused.body.error.code).toBe('ACCOUNT_DELETED');

    const admin = await login(SUPER_ADMIN_PHONE);
    await remove(admin.accessToken).expect(403);
    const path = `/v1/platform/organizations/${org.id}`;
    expect((await api().get(path).set(bearer(admin.accessToken)).expect(200)).body.data.dataDeleteBy).toBe(dataDeletedBy);
    const back = (await api().patch(path).set(bearer(admin.accessToken)).send({ status: 'active' }).expect(200)).body.data;
    expect(back).toMatchObject({ status: 'active', dataDeleteBy: null });
    await forgetOtps(owner.phone);
    expect((await login(owner.phone)).memberships[0]?.role).toBe('owner');
  });
});

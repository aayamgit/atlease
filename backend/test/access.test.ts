import { todayISO, type HostelSummaryDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { address, api, bearer, createHostel, createOwner, login, nextPhone, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

describe('tenant isolation', () => {
  it('never shows one business data from another', async () => {
    const ownerA = await createOwner('Owner A');
    const ownerB = await createOwner('Owner B');
    const { hostel, rooms } = await setupHostel(ownerA.token);
    const student = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(ownerA.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO() })
      .expect(201);

    expect((await api().get('/v1/hostels').set(bearer(ownerB.token)).expect(200)).body.data).toEqual([]);
    await api().get(`/v1/hostels/${hostel.id}`).set(bearer(ownerB.token)).expect(404);
    await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(ownerB.token)).expect(404);
    await api().get(`/v1/students/${student.body.data.id}`).set(bearer(ownerB.token)).expect(404);
    expect((await api().get('/v1/students').set(bearer(ownerB.token)).expect(200)).body.meta.total).toBe(0);
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(ownerB.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: rooms[0]!.beds[1]!.id, admissionDate: todayISO() })
      .expect(404);

    // Both businesses may use the same hostel code.
    await createHostel(ownerB.token, { code: 'SUN' });
  });
});

describe('staff access', () => {
  it('limits staff to their role permissions and their hostels', async () => {
    const owner = await createOwner();
    const sun = await createHostel(owner.token, { code: 'SUN' });
    const moon = await createHostel(owner.token, { name: 'Moonlight Girls Hostel', code: 'MOON', category: 'girls' });

    const wardenPhone = nextPhone();
    const invite = await api()
      .post('/v1/staff')
      .set(bearer(owner.token))
      .send({ phone: wardenPhone, name: 'Mahesh Patel', role: 'warden', hostelAccess: 'selected', hostelIds: [sun.id] })
      .expect(201);
    expect(invite.body.data.permissions).toContain('call.send');
    expect(invite.body.data.permissions).not.toContain('room.manage');

    const warden = await login(wardenPhone);
    expect(warden.memberships).toEqual([expect.objectContaining({ role: 'warden', hostelIds: [sun.id] })]);
    const token = warden.accessToken;

    const visible = (await api().get('/v1/hostels').set(bearer(token)).expect(200)).body.data as HostelSummaryDTO[];
    expect(visible.map((h) => h.code)).toEqual(['SUN']);
    await api().get(`/v1/hostels/${moon.id}`).set(bearer(token)).expect(404);
    await api().post('/v1/hostels').set(bearer(token)).send({ name: 'X', code: 'XX', category: 'boys', address }).expect(403);
    await api().post(`/v1/hostels/${sun.id}/floors`).set(bearer(token)).send({ name: 'Ground', level: 0 }).expect(403);
    await api().get('/v1/students').set(bearer(token)).expect(200);
    await api().get('/v1/staff').set(bearer(token)).expect(403);

    // Owner grants an extra permission, then removes the warden; both take effect immediately.
    await api()
      .patch(`/v1/staff/${invite.body.data.id}`)
      .set(bearer(owner.token))
      .send({ extraPermissions: ['room.manage'] })
      .expect(200);
    await api().post(`/v1/hostels/${sun.id}/floors`).set(bearer(token)).send({ name: 'Ground', level: 0 }).expect(201);

    await api().delete(`/v1/staff/${invite.body.data.id}`).set(bearer(owner.token)).expect(204);
    const removed = await api().get('/v1/hostels').set(bearer(token)).expect(403);
    expect(removed.body.error.code).toBe('NO_MEMBERSHIP');
  });

  it('keeps owner-only permissions with the owner', async () => {
    const owner = await createOwner();
    await createHostel(owner.token);
    const res = await api()
      .post('/v1/staff')
      .set(bearer(owner.token))
      .send({ phone: nextPhone(), name: 'Kiran Rao', role: 'accountant', hostelAccess: 'all', extraPermissions: ['refund.approve'] })
      .expect(400);
    expect(res.body.error.code).toBe('PERMISSION_NOT_GRANTABLE');
  });
});

describe('super admin', () => {
  it('only super admins reach the platform routes, and suspension locks an account', async () => {
    const admin = await login(SUPER_ADMIN_PHONE);
    expect(admin.isSuperAdmin).toBe(true);
    // Stats cover the whole platform, including data from earlier tests in this file: compare deltas.
    const before = (await api().get('/v1/platform/stats').set(bearer(admin.accessToken)).expect(200)).body.data;

    const owner = await createOwner('Platform Check');
    await setupHostel(owner.token);
    await api().get('/v1/platform/stats').set(bearer(owner.token)).expect(403);

    const after = (await api().get('/v1/platform/stats').set(bearer(admin.accessToken)).expect(200)).body.data;
    expect(after.organizations.trial).toBe(before.organizations.trial + 1);
    expect(after.organizations.total).toBe(before.organizations.total + 1);
    expect(after.hostels).toBe(before.hostels + 1);
    expect(after.beds).toBe(before.beds + 6);

    // A second hostel: the list shows the first-added one first, and search finds hostels too.
    const second = await createHostel(owner.token, { name: 'Zephyr Residency', code: 'ZEPHYR' });
    const orgs = await api()
      .get('/v1/platform/organizations?q=Platform%20Check')
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(orgs.body.data).toEqual([
      expect.objectContaining({ id: owner.organizationId, hostelCount: 2, bedCount: 6, owner: expect.objectContaining({ phone: owner.phone }) }),
    ]);
    expect(orgs.body.data[0].hostelNames).toHaveLength(2);
    expect(orgs.body.data[0].hostelNames[1]).toBe(second.name);
    for (const q of ['zephyr res', 'ZEPHYR']) {
      const found = await api().get(`/v1/platform/organizations?q=${encodeURIComponent(q)}`).set(bearer(admin.accessToken)).expect(200);
      expect(found.body.data.map((o: { id: string }) => o.id)).toEqual([owner.organizationId]);
    }

    const detail = await api().get(`/v1/platform/organizations/${owner.organizationId}`).set(bearer(admin.accessToken)).expect(200);
    expect(detail.body.data.hostels[0]).toMatchObject({ code: 'SUN', beds: 6, occupied: 0 });

    await api()
      .patch(`/v1/platform/organizations/${owner.organizationId}`)
      .set(bearer(admin.accessToken))
      .send({ status: 'suspended', notes: 'Payment overdue' })
      .expect(200);
    const locked = await api().get('/v1/hostels').set(bearer(owner.token)).expect(403);
    expect(locked.body.error.code).toBe('ORG_SUSPENDED');

    await api()
      .patch(`/v1/platform/organizations/${owner.organizationId}`)
      .set(bearer(admin.accessToken))
      .send({ status: 'active' })
      .expect(200);
    await api().get('/v1/hostels').set(bearer(owner.token)).expect(200);
  });
});

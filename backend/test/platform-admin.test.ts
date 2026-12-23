import { todayISO, type HostelTransactionsDTO, type PlatformStaffDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

describe('super admin business pages', () => {
  it('lists staff per hostel and a hostel’s transactions by month', async () => {
    const owner = await createOwner();
    const sun = await setupHostel(owner.token);
    const lake = await setupHostel(owner.token, { name: 'Lake View PG', code: 'LAKEPG' });
    const addStaff = (body: Record<string, unknown>) =>
      api().post('/v1/staff').set(bearer(owner.token)).send({ phone: nextPhone(), ...body }).expect(201);
    await addStaff({
      name: 'Ramesh Kumar',
      role: 'mess_staff',
      hostelAccess: 'all',
      profile: { designation: 'Cook', gender: 'male', address: 'Rau, Indore', monthlySalary: 1_000_000, joiningDate: '2026-11-01' },
    });
    await addStaff({ name: 'Sita Devi', role: 'warden', hostelAccess: 'selected', hostelIds: [lake.hostel.id] });

    const admin = await login(SUPER_ADMIN_PHONE);
    const base = `/v1/platform/organizations/${owner.organizationId}`;
    await api().get(`${base}/staff`).set(bearer(owner.token)).expect(403);

    const all = (await api().get(`${base}/staff`).set(bearer(admin.accessToken)).expect(200)).body.data as PlatformStaffDTO[];
    expect(all.map((s) => s.name)).toEqual(['Ramesh Kumar', 'Sita Devi']);
    expect(all[0]).toMatchObject({ designation: 'Cook', hostelAccess: 'all', joiningDate: '2026-11-01' });
    // Salary is the owner's business, not the platform's.
    expect(JSON.stringify(all)).not.toContain('1000000');
    const atSun = (await api().get(`${base}/staff?hostelId=${sun.hostel.id}`).set(bearer(admin.accessToken)).expect(200)).body
      .data as PlatformStaffDTO[];
    expect(atSun.map((s) => s.name)).toEqual(['Ramesh Kumar']);

    // A payment this month shows in the month's list and the month total.
    const input = studentInput();
    const admitted = await api()
      .post(`/v1/hostels/${sun.hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: sun.rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()) })
      .expect(201);
    await api().post(`/v1/students/${admitted.body.data.id}/payments`).set(bearer(owner.token)).send({ amount: 300_000, mode: 'upi' }).expect(201);

    const tx = (await api().get(`${base}/hostels/${sun.hostel.id}/transactions`).set(bearer(admin.accessToken)).expect(200)).body
      .data as HostelTransactionsDTO;
    expect(tx.month).toBe(todayISO().slice(0, 7));
    expect(tx.months).toHaveLength(12);
    expect(tx.months[0]).toEqual({ month: tx.month, amount: 300_000, count: 1 });
    expect(tx.total).toBe(300_000);
    expect(tx.items).toEqual([expect.objectContaining({ tenantName: input.name, amount: 300_000, mode: 'upi', status: 'success' })]);

    const lakeTx = (await api().get(`${base}/hostels/${lake.hostel.id}/transactions`).set(bearer(admin.accessToken)).expect(200))
      .body.data as HostelTransactionsDTO;
    expect(lakeTx.items).toEqual([]);
    await api().get(`${base}/hostels/${sun.hostel.id}/transactions?month=2026-13`).set(bearer(admin.accessToken)).expect(400);
    const other = await createOwner();
    await api().get(`/v1/platform/organizations/${other.organizationId}/hostels/${sun.hostel.id}/transactions`).set(bearer(admin.accessToken)).expect(404);
  });
});

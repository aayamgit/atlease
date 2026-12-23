import { todayISO, type SessionInfoDTO, type StaffDTO, type StudentDetailDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, nextPhone, setupHostel, studentInput } from './helpers';

async function admit(token: string, hostelId: string, bedId: string) {
  const res = await api()
    .post(`/v1/hostels/${hostelId}/admissions`)
    .set(bearer(token))
    .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId, admissionDate: todayISO() })
    .expect(201);
  return res.body.data as { id: string };
}

const detail = async (token: string, id: string) =>
  (await api().get(`/v1/students/${id}`).set(bearer(token)).expect(200)).body.data as StudentDetailDTO;
const pay = (token: string, id: string, amount = 100_000) =>
  api().post(`/v1/students/${id}/payments`).set(bearer(token)).send({ amount, mode: 'upi' }).expect(201);

describe('member IDs', () => {
  it('go to the owner, then staff, then tenants at their first payment, in one series per hostel', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const c = hostel.code;

    // The owner is 00001 as soon as the hostel exists.
    const me = (await api().get('/v1/auth/me').set(bearer(owner.token)).expect(200)).body.data as SessionInfoDTO;
    expect(me.memberships[0]?.memberCodes).toEqual([{ hostelId: hostel.id, code: `${c}00001` }]);

    // Staff get the next number when they are added.
    const warden = (
      await api()
        .post('/v1/staff')
        .set(bearer(owner.token))
        .send({
          name: 'Sunita Verma',
          phone: nextPhone(),
          role: 'warden',
          hostelAccess: 'all',
          profile: { designation: 'Hostel warden', address: 'Ujjain', localAddress: 'Vijay Nagar, Indore' },
        })
        .expect(201)
    ).body.data as StaffDTO;
    expect(warden.memberCodes).toEqual([{ hostelId: hostel.id, code: `${c}00002` }]);
    expect(warden.profile).toMatchObject({ address: 'Ujjain', localAddress: 'Vijay Nagar, Indore' });

    const a = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id);
    const b = await admit(owner.token, hostel.id, rooms[0]!.beds[1]!.id);

    // Form filled but nothing paid yet: no ID.
    expect((await detail(owner.token, a.id)).memberCode).toBeNull();

    await pay(owner.token, b.id);
    await pay(owner.token, a.id);
    await pay(owner.token, a.id);

    expect((await detail(owner.token, b.id)).memberCode).toBe(`${c}00003`);
    expect((await detail(owner.token, a.id)).memberCode).toBe(`${c}00004`);

    // Searchable by the ID.
    const found = await api().get(`/v1/students?q=${c.toLowerCase()}00004`).set(bearer(owner.token)).expect(200);
    expect(found.body.data.map((s: { id: string }) => s.id)).toEqual([a.id]);
  });
});

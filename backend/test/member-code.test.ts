import { todayISO, type StudentDetailDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

async function admit(token: string, hostelId: string, bedId: string) {
  const res = await api()
    .post(`/v1/hostels/${hostelId}/admissions`)
    .set(bearer(token))
    .send({ student: studentInput(), bedId, admissionDate: todayISO() })
    .expect(201);
  return res.body.data as { id: string };
}

const detail = async (token: string, id: string) =>
  (await api().get(`/v1/students/${id}`).set(bearer(token)).expect(200)).body.data as StudentDetailDTO;
const pay = (token: string, id: string, amount = 100_000) =>
  api().post(`/v1/students/${id}/payments`).set(bearer(token)).send({ amount, mode: 'cash' }).expect(201);

describe('member IDs', () => {
  it('are given at the first payment, in order, from the hostel code', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const a = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id);
    const b = await admit(owner.token, hostel.id, rooms[0]!.beds[1]!.id);

    // Form filled but nothing paid yet: no ID.
    expect((await detail(owner.token, a.id)).memberCode).toBeNull();

    await pay(owner.token, b.id);
    await pay(owner.token, a.id);
    await pay(owner.token, a.id);

    expect((await detail(owner.token, b.id)).memberCode).toBe(`${hostel.code}00001`);
    expect((await detail(owner.token, a.id)).memberCode).toBe(`${hostel.code}00002`);

    // Searchable by the ID.
    const found = await api().get(`/v1/students?q=${hostel.code.toLowerCase()}00002`).set(bearer(owner.token)).expect(200);
    expect(found.body.data.map((s: { id: string }) => s.id)).toEqual([a.id]);
  });
});

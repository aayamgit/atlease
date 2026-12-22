import { todayISO, type ExpenseDTO, type ExpensesMonthDTO, type StaffDTO } from '@atlease/shared';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storage } from '../src/lib/storage';
import { api, bearer, createHostel, createOwner, nextPhone } from './helpers';

beforeAll(() => {
  const bucket = new Map<string, Buffer>();
  vi.spyOn(storage, 'isConfigured').mockReturnValue(true);
  vi.spyOn(storage, 'put').mockImplementation(async (key, body) => {
    bucket.set(key, body);
  });
  vi.spyOn(storage, 'get').mockImplementation(async (key) => ({ body: Readable.from(bucket.get(key) ?? Buffer.alloc(0)), contentType: undefined, size: undefined }));
  vi.spyOn(storage, 'delete').mockImplementation(async (key) => {
    bucket.delete(key);
  });
});
afterAll(() => vi.restoreAllMocks());

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50, 2)]);

async function addCook(token: string) {
  const res = await api()
    .post('/v1/staff')
    .set(bearer(token))
    .send({
      name: 'Ramesh Kumar',
      phone: nextPhone(),
      role: 'mess_staff',
      hostelAccess: 'all',
      profile: { designation: 'Cook', gender: 'male', address: 'Rau, Indore', monthlySalary: 1_000_000, joiningDate: '2026-11-01' },
    })
    .expect(201);
  return res.body.data as StaffDTO;
}

const pay = (token: string, body: Record<string, unknown>, status = 201) =>
  api().post('/v1/expenses').set(bearer(token)).send({ date: todayISO(), ...body }).expect(status);

describe('staff with pay', () => {
  it('keeps personal details and salary, and counts advances towards the month', async () => {
    const owner = await createOwner();
    const cook = await addCook(owner.token);
    expect(cook.profile).toMatchObject({ designation: 'Cook', monthlySalary: 1_000_000, joiningDate: '2026-11-01' });
    expect(cook.salary).toMatchObject({ salary: 1_000_000, advances: 0, paid: 0, due: 1_000_000 });

    // An advance mid-month: less is left to pay at the end.
    await pay(owner.token, { category: 'salary_advance', amount: 300_000, staffId: cook.id, note: 'Festival' });
    let one = (await api().get(`/v1/staff/${cook.id}`).set(bearer(owner.token)).expect(200)).body.data as StaffDTO;
    expect(one.salary).toMatchObject({ advances: 300_000, paid: 0, due: 700_000 });

    let month = (await api().get('/v1/expenses').set(bearer(owner.token)).expect(200)).body.data as ExpensesMonthDTO;
    expect(month).toMatchObject({ total: 300_000, salaryDue: 700_000, byCategory: { salary_advance: 300_000 } });
    expect(month.expenses[0]?.staff?.name).toBe('Ramesh Kumar');

    // Paying the rest settles the month; other expenses add to the total but not to salaries.
    await pay(owner.token, { category: 'salary', amount: 700_000, staffId: cook.id });
    const bill = (await pay(owner.token, { category: 'electricity', amount: 450_000 })).body.data as ExpenseDTO;
    one = (await api().get(`/v1/staff/${cook.id}`).set(bearer(owner.token)).expect(200)).body.data as StaffDTO;
    expect(one.salary).toMatchObject({ advances: 300_000, paid: 700_000, due: 0 });
    month = (await api().get('/v1/expenses').set(bearer(owner.token)).expect(200)).body.data as ExpensesMonthDTO;
    expect(month).toMatchObject({ total: 1_450_000, salaryDue: 0 });

    // Deleting an expense takes it back out.
    await api().delete(`/v1/expenses/${bill.id}`).set(bearer(owner.token)).expect(204);
    month = (await api().get('/v1/expenses').set(bearer(owner.token)).expect(200)).body.data as ExpensesMonthDTO;
    expect(month.total).toBe(1_000_000);

    // The list shows the same numbers.
    const list = (await api().get('/v1/staff').set(bearer(owner.token)).expect(200)).body.data as StaffDTO[];
    expect(list.find((s) => s.id === cook.id)?.salary.due).toBe(0);
  });

  it('needs a staff member for salary, and a real one', async () => {
    const owner = await createOwner();
    const res = await pay(owner.token, { category: 'salary', amount: 100_000 }, 400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const other = await createOwner('Other Owner');
    const theirs = await addCook(other.token);
    await pay(owner.token, { category: 'salary_advance', amount: 100_000, staffId: theirs.id }, 404);
  });

  it('adds support staff, updates the profile and keeps their papers', async () => {
    const owner = await createOwner();
    const hostel = await createHostel(owner.token);
    const added = await api()
      .post('/v1/staff')
      .set(bearer(owner.token))
      .send({ name: 'Sunita Bai', phone: nextPhone(), role: 'support', hostelIds: [hostel.id], profile: { designation: 'Sweeper', monthlySalary: 600_000 } })
      .expect(201);
    const sweeper = added.body.data as StaffDTO;
    expect(sweeper.permissions).toEqual(['hostel.read']);

    const updated = await api().patch(`/v1/staff/${sweeper.id}/profile`).set(bearer(owner.token)).send({ monthlySalary: 650_000 }).expect(200);
    expect((updated.body.data as StaffDTO).salary.due).toBe(650_000);

    const withPhoto = await api()
      .post(`/v1/staff/${sweeper.id}/documents?kind=staff_photo`)
      .set(bearer(owner.token))
      .set('Content-Type', 'image/jpeg')
      .send(jpeg)
      .expect(201);
    const doc = (withPhoto.body.data as StaffDTO).profile?.documents[0];
    expect(doc?.kind).toBe('staff_photo');
    await api().get(doc!.path).set(bearer(owner.token)).expect(200);
  });
});

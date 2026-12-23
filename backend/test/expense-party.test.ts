import { todayISO, type ExpenseDTO, type StaffDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, nextPhone } from './helpers';

describe('expense party and how it was paid', () => {
  it('keeps who was paid and the mode; salary goes to the staff member', async () => {
    const owner = await createOwner();
    const add = (body: Record<string, unknown>, status = 201) =>
      api().post('/v1/expenses').set(bearer(owner.token)).send({ date: todayISO(), ...body }).expect(status);

    const bill = (await add({ category: 'electricity', amount: 450_000, party: 'MPEB', payMode: 'upi' })).body.data as ExpenseDTO;
    expect(bill).toMatchObject({ party: 'MPEB', payMode: 'upi', staff: null });

    const cook = (
      await api().post('/v1/staff').set(bearer(owner.token)).send({ name: 'Ramesh', phone: nextPhone(), role: 'mess_staff', hostelAccess: 'all' }).expect(201)
    ).body.data as StaffDTO;
    const salary = (await add({ category: 'salary', amount: 900_000, staffId: cook.id, party: 'ignored', payMode: 'cash' })).body.data as ExpenseDTO;
    expect(salary).toMatchObject({ party: null, payMode: 'cash', staff: { id: cook.id, name: 'Ramesh' } });

    await add({ category: 'salary', amount: 900_000 }, 400);
    await add({ category: 'electricity', amount: 100, payMode: 'bitcoin' }, 400);
  });
});

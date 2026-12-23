import { todayISO, type DepositsDTO, type MonthlyCollectionDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { addMonths, startOfMonth } from '../src/lib/dates';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

const RENT = 650_000;
const CAUTION = 500_000;

describe('payments page: month by month, deposits apart', () => {
  it('carries old dues into this month and clears each month when paid', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const thisMonth = startOfMonth(todayISO());
    const october = addMonths(thisMonth, -2);
    const admit = async (name: string, bedId: string, admissionDate: string) =>
      (
        await api()
          .post(`/v1/hostels/${hostel.id}/admissions`)
          .set(bearer(owner.token))
          .send({ student: studentInput({ name }), bedId, admissionDate, expectedCheckoutDate: '2099-12-31' })
          .expect(201)
      ).body.data.id as string;
    const old = await admit('Old Arjun', rooms[0]!.beds[0]!.id, october);
    const fresh = await admit('New Bina', rooms[0]!.beds[1]!.id, thisMonth);
    // Bills the two months Arjun has been here without one.
    await api().post('/v1/billing/run').set(bearer(owner.token)).expect(200);

    const monthly = async (month: string) =>
      (await api().get(`/v1/collections/monthly?month=${month.slice(0, 7)}`).set(bearer(owner.token)).expect(200)).body
        .data as MonthlyCollectionDTO;
    const deposits = async () => (await api().get('/v1/collections/deposits').set(bearer(owner.token)).expect(200)).body.data as DepositsDTO;

    const before = await monthly(thisMonth);
    expect(before).toMatchObject({ billed: 2 * RENT, collected: 0, pending: 4 * RENT, pendingEarlier: 2 * RENT, paid: [] });
    expect(before.due.map((d) => [d.student.name, d.due, d.thisMonth, d.earlier, d.months.length])).toEqual([
      ['Old Arjun', 3 * RENT, RENT, 2 * RENT, 3],
      ['New Bina', RENT, RENT, 0, 1],
    ]);
    expect(await deposits()).toMatchObject({ held: 0, pending: 2 * CAUTION, toRefund: 0 });

    // Arjun pays everything in one go this month: October, November and December are all settled.
    const pay = (id: string, amount: number) =>
      api().post(`/v1/students/${id}/payments`).set(bearer(owner.token)).send({ amount, mode: 'upi' }).expect(201);
    await pay(old, 3 * RENT + CAUTION);
    // Bina pays only her deposit: rent still due.
    await pay(fresh, CAUTION);

    const after = await monthly(thisMonth);
    expect(after).toMatchObject({ collected: RENT, pending: RENT, pendingEarlier: 0 });
    expect(after.paid).toEqual([expect.objectContaining({ amount: RENT, advance: false, student: expect.objectContaining({ name: 'Old Arjun' }) })]);
    expect(after.due.map((d) => d.student.name)).toEqual(['New Bina']);
    // October shows Arjun as paid, though the money came in later.
    const oct = await monthly(october);
    expect(oct).toMatchObject({ billed: RENT, collected: RENT, pending: 0 });
    expect(oct.paid.map((p) => p.student.name)).toEqual(['Old Arjun']);

    expect(await deposits()).toMatchObject({ held: 2 * CAUTION, pending: 0, toRefund: 0 });
    await api().get('/v1/collections/monthly?month=2026-13').set(bearer(owner.token)).expect(400);
  });
});

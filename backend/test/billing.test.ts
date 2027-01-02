import { addDaysISO, todayISO, type InvoiceDTO, type ReceiptDTO, type StudentAccountDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { addMonths, daysInMonth, startOfMonth } from '../src/lib/dates';
import { activateDueReservations, applyLateFees, generateRentInvoices } from '../src/modules/billing/invoices';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput } from './helpers';

const today = todayISO();
const thisMonthStart = startOfMonth(today);
const nextMonthStart = addMonths(thisMonthStart, 1);

async function admit(token: string, hostelId: string, bedId: string, admissionDate: string, extra: Record<string, unknown> = {}) {
  const res = await api()
    .post(`/v1/hostels/${hostelId}/admissions`)
    .set(bearer(token))
    .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId, admissionDate, ...extra })
    .expect(201);
  return res.body.data as { id: string; phone: string };
}

async function account(token: string, studentId: string): Promise<StudentAccountDTO> {
  return (await api().get(`/v1/students/${studentId}/account`).set(bearer(token)).expect(200)).body.data;
}

describe('invoices at admission', () => {
  it('bills caution money separately and charges the joining month only from the joining date', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const joining = `${today.slice(0, 7)}-16`;
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, joining, { billing: { admissionFee: 100_000 } });

    const acc = await account(owner.token, student.id);
    const [y, m] = joining.split('-').map(Number);
    const dim = daysInMonth(y!, m!);
    const proratedRent = Math.round((650_000 * (dim - 15)) / dim / 100) * 100;

    const caution = acc.invoices.find((i) => i.kind === 'caution');
    const rent = acc.invoices.find((i) => i.kind === 'rent');
    expect(caution).toMatchObject({ total: 500_000, balance: 500_000, status: 'open' });
    expect(rent).toMatchObject({ periodFrom: joining, periodTo: `${today.slice(0, 7)}-${dim}`, total: proratedRent + 100_000 });
    expect(rent?.items.map((i) => i.category)).toEqual(['rent', 'admission']);
    expect(acc.outstanding).toBe(500_000 + proratedRent + 100_000);
    expect(rent?.number).toMatch(/^INV\/\d{4}-\d{2}\/\d{5}$/);
  });
});

describe('collecting payments', () => {
  it('pays the oldest dues first, keeps extra as advance and uses it on the next rent invoice', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);
    expect((await account(owner.token, student.id)).outstanding).toBe(1_150_000);

    const receipt = (
      await api()
        .post(`/v1/students/${student.id}/payments`)
        .set(bearer(owner.token))
        .send({ amount: 1_300_000, mode: 'upi', remarks: 'Paid at reception' })
        .expect(201)
    ).body.data as ReceiptDTO;
    expect(receipt.receiptNumber).toMatch(/^RCPT\/\d{4}-\d{2}\/00001$/);
    expect(receipt.allocations.map((a) => a.amount)).toEqual([500_000, 650_000]);
    expect(receipt.unallocated).toBe(150_000);

    let acc = await account(owner.token, student.id);
    expect(acc).toMatchObject({ outstanding: 0, credit: 150_000, cautionHeld: 500_000 });

    // Next month's rent is issued once, even if billing runs twice, and uses the advance.
    expect(await generateRentInvoices(nextMonthStart)).toBeGreaterThanOrEqual(1);
    await generateRentInvoices(nextMonthStart);
    acc = await account(owner.token, student.id);
    const nextRent = acc.invoices.filter((i) => i.kind === 'rent' && i.periodFrom === nextMonthStart);
    expect(nextRent).toHaveLength(1);
    expect(nextRent[0]).toMatchObject({ total: 650_000, paid: 150_000, balance: 500_000, dueDate: addDaysISO(nextMonthStart, 4) });
    expect(acc).toMatchObject({ outstanding: 500_000, credit: 0 });
  });

  it('records a payment made to another number or by cheque, with who got it and the day', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);
    const paidOn = addDaysISO(today, -1);
    const pay = async (body: object) =>
      (await api().post(`/v1/students/${student.id}/payments`).set(bearer(owner.token)).send(body).expect(201)).body.data as ReceiptDTO;

    const upi = await pay({ amount: 100_000, mode: 'upi', paidTo: 'Ramesh 9876543210', reference: 'UTR1', paidOn, remarks: 'Sent by her father' });
    expect(upi).toMatchObject({ mode: 'upi', paidTo: 'Ramesh 9876543210', reference: 'UTR1', remarks: 'Sent by her father' });
    expect(upi.paidAt.slice(0, 10)).toBe(paidOn);
    const cheque = await pay({ amount: 50_000, mode: 'cheque', paidTo: 'Hostel trust', reference: '004512' });
    expect(cheque).toMatchObject({ mode: 'cheque', paidTo: 'Hostel trust' });
    expect((await pay({ amount: 10_000, mode: 'upi' })).paidTo).toBeNull();
    expect((await account(owner.token, student.id)).outstanding).toBe(1_150_000 - 160_000);
  });

  it('refuses future payment dates and amounts of zero', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);
    await api().post(`/v1/students/${student.id}/payments`).set(bearer(owner.token)).send({ amount: 0, mode: 'upi' }).expect(400);
    const future = await api()
      .post(`/v1/students/${student.id}/payments`)
      .set(bearer(owner.token))
      .send({ amount: 10_000, mode: 'upi', paidOn: addDaysISO(today, 2) })
      .expect(400);
    expect(future.body.error.code).toBe('INVALID_DATE');
  });
});

describe('late fees', () => {
  it('adds a per-day late fee after the grace period, idempotently and never above the invoice', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    await api()
      .patch(`/v1/hostels/${hostel.id}`)
      .set(bearer(owner.token))
      .send({ rules: { gracePeriodDays: 5, lateFee: { mode: 'per_day', amount: 5_000 } } })
      .expect(200);
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);
    const rent = (await account(owner.token, student.id)).invoices.find((i) => i.kind === 'rent')!;

    const threeDaysLate = addDaysISO(rent.dueDate, 5 + 3);
    await applyLateFees(threeDaysLate);
    await applyLateFees(threeDaysLate);
    let after = (await account(owner.token, student.id)).invoices.find((i) => i.id === rent.id)!;
    expect(after.items.find((i) => i.category === 'late_fee')?.amount).toBe(15_000);
    expect(after.total).toBe(665_000);

    await applyLateFees(addDaysISO(rent.dueDate, 5 + 1_000));
    after = (await account(owner.token, student.id)).invoices.find((i) => i.id === rent.id)!;
    expect(after.items.find((i) => i.category === 'late_fee')?.amount).toBe(650_000);
    // Caution money is a deposit, not a fee: it never gets a late fee.
    const caution = (await account(owner.token, student.id)).invoices.find((i) => i.kind === 'caution')!;
    expect(caution.items).toHaveLength(1);
  });
});

describe('who may do what with money', () => {
  it('lets an accountant collect but only the owner discount, waive and cancel; wardens collect, mess staff see no fees', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const student = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);

    const staff = async (role: string) => {
      const phone = nextPhone();
      await api()
        .post('/v1/staff')
        .set(bearer(owner.token))
        .send({ phone, name: `Test ${role}`, role, hostelAccess: 'selected', hostelIds: [hostel.id] })
        .expect(201);
      return (await login(phone)).accessToken;
    };
    const accountant = await staff('accountant');
    const warden = await staff('warden');
    const cook = await staff('mess_staff');

    const receipt = (
      await api()
        .post(`/v1/students/${student.id}/payments`)
        .set(bearer(accountant))
        .send({ amount: 500_000, mode: 'upi', reference: 'UTR123456' })
        .expect(201)
    ).body.data as ReceiptDTO;
    expect(receipt.collectedBy?.name).toBe('Test accountant');

    await api().get(`/v1/students/${student.id}/account`).set(bearer(cook)).expect(403);
    await api().get(`/v1/students/${student.id}/account`).set(bearer(warden)).expect(200);
    const anyInvoice = (await account(owner.token, student.id)).invoices[0]!;
    await api().get(`/v1/invoices/${anyInvoice.id}`).set(bearer(cook)).expect(403);
    const fetched = await api().get(`/v1/invoices/${anyInvoice.id}`).set(bearer(accountant)).expect(200);
    expect(fetched.body.data).toMatchObject({ id: anyInvoice.id, number: anyInvoice.number });
    await api().post(`/v1/students/${student.id}/payments`).set(bearer(cook)).send({ amount: 100, mode: 'upi' }).expect(403);
    // Wardens may collect: a bad amount gets past the permission check and fails as invalid.
    await api().post(`/v1/students/${student.id}/payments`).set(bearer(warden)).send({ amount: 0, mode: 'upi' }).expect(400);

    const rent = (await account(owner.token, student.id)).invoices.find((i) => i.kind === 'rent')!;
    await api()
      .post(`/v1/invoices/${rent.id}/discount`)
      .set(bearer(accountant))
      .send({ amount: 50_000, reason: 'Sibling discount' })
      .expect(403);
    await api().post(`/v1/payments/${receipt.id}/void`).set(bearer(accountant)).send({ reason: 'Wrong student' }).expect(403);

    const discounted = (
      await api()
        .post(`/v1/invoices/${rent.id}/discount`)
        .set(bearer(owner.token))
        .send({ amount: 50_000, reason: 'Sibling discount' })
        .expect(200)
    ).body.data as InvoiceDTO;
    expect(discounted).toMatchObject({ total: 600_000, balance: 600_000, discount: 50_000 });
    const tooMuch = await api()
      .post(`/v1/invoices/${rent.id}/discount`)
      .set(bearer(owner.token))
      .send({ amount: 700_000, reason: 'Too much' })
      .expect(400);
    expect(tooMuch.body.error.code).toBe('DISCOUNT_TOO_LARGE');

    const waived = (
      await api().post(`/v1/invoices/${rent.id}/waive`).set(bearer(owner.token)).send({ reason: 'Hardship case' }).expect(200)
    ).body.data as InvoiceDTO;
    expect(waived).toMatchObject({ status: 'paid', balance: 0, waived: 600_000 });

    // Cancelling the receipt reopens the caution invoice it paid and reverses the caution money.
    expect((await account(owner.token, student.id)).cautionHeld).toBe(500_000);
    const voided = (
      await api().post(`/v1/payments/${receipt.id}/void`).set(bearer(owner.token)).send({ reason: 'Entered twice' }).expect(200)
    ).body.data as ReceiptDTO;
    expect(voided).toMatchObject({ status: 'void', voidReason: 'Entered twice' });
    const acc = await account(owner.token, student.id);
    expect(acc.cautionHeld).toBe(0);
    expect(acc.invoices.find((i) => i.kind === 'caution')).toMatchObject({ status: 'open', balance: 500_000 });

    // An invoice with money on it cannot be cancelled; a fresh one can.
    const charge = (
      await api()
        .post(`/v1/students/${student.id}/invoices`)
        .set(bearer(accountant))
        .send({ items: [{ category: 'electricity', description: 'November electricity', amount: 45_000 }], dueDate: today })
        .expect(201)
    ).body.data as InvoiceDTO;
    await api().post(`/v1/invoices/${charge.id}/void`).set(bearer(owner.token)).send({ reason: 'Billed by mistake' }).expect(200);
  });
});

describe('collections reports', () => {
  it('shows billed, collected, pending and overdue students', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const paying = await admit(owner.token, hostel.id, rooms[0]!.beds[0]!.id, thisMonthStart);
    const late = await admit(owner.token, hostel.id, rooms[1]!.beds[0]!.id, thisMonthStart);
    await api().post(`/v1/students/${paying.id}/payments`).set(bearer(owner.token)).send({ amount: 1_150_000, mode: 'upi' }).expect(201);
    await api()
      .post(`/v1/students/${late.id}/invoices`)
      .set(bearer(owner.token))
      .send({ items: [{ category: 'damage', description: 'Broken chair', amount: 80_000 }], dueDate: addDaysISO(today, -30) })
      .expect(201);

    const summary = (await api().get('/v1/collections/summary').set(bearer(owner.token)).expect(200)).body.data;
    expect(summary).toMatchObject({
      // Two rent invoices and the damage charge; caution money is a deposit, not billing.
      billed: 650_000 * 2 + 80_000,
      collected: 1_150_000,
      collectedByMode: { upi: 1_150_000 },
      pending: 1_150_000 + 80_000,
      overdueAmount: 80_000,
      overdueStudents: 1,
      cautionHeld: 500_000,
    });

    const dues = (await api().get('/v1/collections/dues').set(bearer(owner.token)).expect(200)).body;
    expect(dues.meta.total).toBe(1);
    expect(dues.data[0]).toMatchObject({ outstanding: 1_230_000, overdue: 80_000, openInvoices: 3 });
    expect(dues.data[0].daysOverdue).toBe(25);

    const cash = (await api().get(`/v1/collections/payments?from=${today}&to=${today}`).set(bearer(owner.token)).expect(200)).body;
    expect(cash.totals).toMatchObject({ count: 1, amount: 1_150_000, byMode: { upi: 1_150_000 } });

    const dashboard = (await api().get('/v1/dashboard/summary').set(bearer(owner.token)).expect(200)).body.data;
    expect(dashboard.finance).toMatchObject({ pending: 1_230_000 });
  });
});

describe('reservations', () => {
  it('turn into active stays on their date', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const joining = addDaysISO(today, 3);
    const student = await admit(owner.token, hostel.id, rooms[2]!.beds[0]!.id, joining);
    await activateDueReservations(addDaysISO(today, 2));
    let detail = (await api().get(`/v1/students/${student.id}`).set(bearer(owner.token)).expect(200)).body.data;
    expect(detail.status).toBe('reserved');

    await activateDueReservations(joining);
    detail = (await api().get(`/v1/students/${student.id}`).set(bearer(owner.token)).expect(200)).body.data;
    expect(detail).toMatchObject({ status: 'active', currentStay: { status: 'active' } });
    const roomList = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data;
    expect(roomList[2].beds[0].status).toBe('occupied');
  });
});

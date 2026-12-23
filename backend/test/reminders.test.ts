import { todayISO, type CashRequestDTO, type InvitePaymentDTO, type MonthlyCollectionDTO, type ReminderResultDTO } from '@atlease/shared';
import { describe, expect, it, vi } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { getSmsProvider, type ReminderSms } from '../src/modules/auth/sms';
import { monthsLabel, runAutoReminders } from '../src/modules/reminders/reminders.service';
import { api, bearer, createOwner, setupHostel, studentInput, TEST_OTP } from './helpers';

describe('rent reminders with a payment link', () => {
  it('reminds only tenants who owe, and the link takes cash with the collector’s OTP', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const admit = async (name: string, bedId: string) =>
      (
        await api()
          .post(`/v1/hostels/${hostel.id}/admissions`)
          .set(bearer(owner.token))
          .send({ student: studentInput({ name }), bedId, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
          .expect(201)
      ).body.data.id as string;
    await admit('Owing Om', rooms[0]!.beds[0]!.id);
    const payer = await admit('Paid Pooja', rooms[0]!.beds[1]!.id);
    await api().post(`/v1/students/${payer}/payments`).set(bearer(owner.token)).send({ amount: 1_150_000, mode: 'upi' }).expect(201);

    const sent: Array<{ phone: string; reminder: ReminderSms }> = [];
    const spy = vi.spyOn(getSmsProvider(), 'sendReminder').mockImplementation(async (phone, reminder) => {
      sent.push({ phone, reminder });
    });

    const result = (await api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: ['sms', 'push'] }).expect(200))
      .body.data as ReminderResultDTO;
    expect(result).toMatchObject({ tenants: 1, sms: { sent: 1, failed: 0, skipped: 0 }, smsReady: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.reminder).toMatchObject({ name: 'Owing', amount: '6,500' });
    expect(sent[0]!.reminder.month).toMatch(/^[A-Z][a-z]+ \d{4}$/);
    await api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: [] }).expect(400);
    // The due list says when each tenant was last reminded, and the card shows the latest.
    const reminded = (await api().get('/v1/collections/monthly').set(bearer(owner.token)).expect(200)).body.data as MonthlyCollectionDTO;
    expect(reminded.due[0]!.lastReminder).toMatchObject({ auto: false });
    expect(reminded.lastReminder).toEqual(reminded.due[0]!.lastReminder);
    // One tenant on their own.
    const one = (
      await api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: ['sms'], studentIds: [reminded.due[0]!.student.id] }).expect(200)
    ).body.data as ReminderResultDTO;
    expect(one.tenants).toBe(1);
    expect(sent).toHaveLength(2);

    // The link opens Om's payment page with everything he owes (deposit too): cash or online.
    const token = sent[1]!.reminder.link.split('/pay/')[1]!;
    const page = (await api().get(`/v1/public/pay/${token}`).expect(200)).body.data as InvitePaymentDTO;
    expect(page).toMatchObject({ studentName: 'Owing Om', outstanding: 1_150_000 });
    const ownerId = page.collectors[0]!.id;
    const req = (await api().post(`/v1/public/pay/${token}/cash-request`).send({ amount: page.outstanding, collectorId: ownerId }).expect(201)).body
      .data as CashRequestDTO;
    await api()
      .post(`/v1/public/pay/${token}/cash-confirm`)
      .send({ amount: page.outstanding, collectorId: ownerId, confirmationId: req.confirmationId, otp: TEST_OTP })
      .expect(201);
    const month = (await api().get('/v1/collections/monthly').set(bearer(owner.token)).expect(200)).body.data as MonthlyCollectionDTO;
    expect(month.due).toEqual([]);

    await api().get('/v1/public/pay/short').expect(404);
    await api().get(`/v1/public/pay/${'x'.repeat(43)}`).expect(410);
    spy.mockRestore();
  });

  it('runs on mornings of the 1st to the 8th, once a day per tenant', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: studentInput(), bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const spy = vi.spyOn(getSmsProvider(), 'sendReminder').mockResolvedValue();
    const third = `${todayISO().slice(0, 7)}-03`;

    expect(await runAutoReminders(`${todayISO().slice(0, 7)}-10`, 10)).toBe(0);
    expect(await runAutoReminders(third, 7)).toBe(0);
    const first = await runAutoReminders(third, 10);
    expect(first).toBeGreaterThanOrEqual(1);
    // The next hourly run that day sends nothing new.
    expect(await runAutoReminders(third, 11)).toBe(0);
    spy.mockRestore();
  });

  it('names the month or the range of months owed', () => {
    expect(monthsLabel(['2027-01'])).toBe('January 2027');
    expect(monthsLabel(['2027-01', '2026-11', '2026-12'])).toBe('Nov 2026 to Jan 2027');
    expect(monthsLabel(['2027-01', '2026-11']).length).toBeLessThanOrEqual(30);
  });
});

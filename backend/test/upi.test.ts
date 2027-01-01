import { todayISO, type InvitePaymentDTO, type UpiClaimDTO } from '@atlease/shared';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startOfMonth } from '../src/lib/dates';
import { storage } from '../src/lib/storage';
import { Payment } from '../src/models/finance';
import { Student } from '../src/models/residents';
import { Notification } from '../src/models/complaints';
import { getSmsProvider, type ReminderSms } from '../src/modules/auth/sms';
import { api, bearer, createOwner, login, setupHostel, studentInput, SUPER_ADMIN_PHONE } from './helpers';

afterEach(() => vi.restoreAllMocks());

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

/** A tenant who owes 11,500, and the token of their rent reminder link. */
async function owingTenant() {
  const owner = await createOwner();
  const { hostel, rooms } = await setupHostel(owner.token);
  const input = studentInput({ name: 'Juhi Singh' });
  const student = (
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: startOfMonth(todayISO()), expectedCheckoutDate: '2099-12-31' })
      .expect(201)
  ).body.data.id as string;
  const sent: ReminderSms[] = [];
  vi.spyOn(getSmsProvider(), 'sendReminder').mockImplementation(async (_phone, r) => void sent.push(r));
  await api().post('/v1/collections/reminders').set(bearer(owner.token)).send({ channels: ['sms'] }).expect(200);
  const pay = `/v1/public/pay/${sent[0]!.link.split('/pay/')[1]!}`;
  const admin = bearer((await login(SUPER_ADMIN_PHONE)).accessToken);
  const settings = `/v1/platform/organizations/${owner.organizationId}/hostels/${hostel.id}/upi`;
  return { owner, hostel, student, pay, admin, settings, phone: input.phone as string, room: rooms[0]! };
}
const pageOf = async (pay: string) => (await api().get(pay).expect(200)).body.data as InvitePaymentDTO;

describe('paying straight to the hostel’s UPI ID', () => {
  it('records nothing until the owner approves, and then exactly once', async () => {
    const t = await owingTenant();
    expect(await pageOf(t.pay)).toMatchObject({ upi: null, upiClaim: null });
    await api().post(`${t.pay}/upi`).expect(409);

    // Only the super admin sets where the money goes.
    const upi = { vpa: 'sun@okaxis', payeeName: 'Ravi Sharma', enabled: true };
    await api().put(t.settings).set(bearer(t.owner.token)).send(upi).expect(403);
    await api().put(t.settings).set(t.admin).send({ ...upi, vpa: 'not an id' }).expect(400);
    const qr = 'upi://pay?pa=sun@okaxis&pn=RAVI%20SHARMA&mc=7011';
    await api().put(t.settings).set(t.admin).send({ ...upi, qr: 'upi://pay?pa=someone@okaxis' }).expect(400);
    await api().put(t.settings).set(t.admin).send({ ...upi, qr: 'https://example.com' }).expect(400);
    await api().put(t.settings).set(t.admin).send({ ...upi, qr, phone: '12345' }).expect(400);
    await api().put(t.settings).set(t.admin).send({ ...upi, qr, phone: '9000000001' }).expect(200);
    const page = await pageOf(t.pay);
    expect(page.upi).toEqual({ vpa: 'sun@okaxis', payeeName: 'Ravi Sharma', note: `Juhi ${t.room.number}`, phone: '9000000001', payUrl: null, qr });
    // A link the owner made by hand in Cashfree shows as it is; only Cashfree's own address is kept.
    const payUrl = 'https://payments.cashfree.com/links?code=Abc123_x-Y';
    await Student.updateOne({ _id: t.student }, { $set: { payUrl } }, { runValidators: true });
    expect((await pageOf(t.pay)).upi?.payUrl).toBe(payUrl);
    await expect(Student.updateOne({ _id: t.student }, { $set: { payUrl: 'https://evil.example/links?code=x' } }, { runValidators: true })).rejects.toThrow();

    // "I have paid", twice: one claim, one message to the owner, still unpaid.
    await api().post(`${t.pay}/upi`).expect(201);
    await api().post(`${t.pay}/upi`).expect(201);
    expect(await pageOf(t.pay)).toMatchObject({ outstanding: 1_150_000, upiClaim: { status: 'pending', amount: 1_150_000, hasScreenshot: false } });
    expect(await Payment.countDocuments({ studentId: t.student })).toBe(0);
    expect(await Notification.countDocuments({ kind: 'upi_claim', organizationId: t.owner.organizationId })).toBe(1);

    // The screenshot reaches the owner only.
    vi.spyOn(storage, 'isConfigured').mockReturnValue(true);
    vi.spyOn(storage, 'put').mockResolvedValue(undefined);
    vi.spyOn(storage, 'get').mockImplementation(async () => ({ body: Readable.from(png), contentType: 'image/png', size: png.length }));
    await api().post(`${t.pay}/upi/screenshot`).set('Content-Type', 'image/png').send(Buffer.from('not a photo')).expect(400);
    await api().post(`${t.pay}/upi/screenshot`).set('Content-Type', 'image/png').send(png).expect(201);
    const list = (await api().get('/v1/upi-claims').set(bearer(t.owner.token)).expect(200)).body.data as UpiClaimDTO[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ studentName: 'Juhi Singh', amount: 1_150_000, outstanding: 1_150_000, hasScreenshot: true });
    const claim = `/v1/upi-claims/${list[0]!.id}`;
    await api().get(`${claim}/screenshot`).set(bearer(t.owner.token)).expect(200).expect('content-type', /png/);

    // Not the tenant, and not another owner.
    const tenant = (await login(t.phone)).accessToken;
    await api().post(`${claim}/approve`).set(bearer(tenant)).expect(403);
    const other = await createOwner();
    await api().post(`${claim}/approve`).set(bearer(other.token)).expect(404);
    await api().get(`${claim}/screenshot`).set(bearer(other.token)).expect(404);

    const results = await Promise.all([1, 2].map(() => api().post(`${claim}/approve`).set(bearer(t.owner.token))));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Payment.find({ studentId: t.student }).lean()).toMatchObject([{ amount: 1_150_000, mode: 'upi', status: 'success' }]);
    expect(await pageOf(t.pay)).toMatchObject({ outstanding: 0, upiClaim: null });
    await api().post(`${t.pay}/upi`).expect(400);
  });

  it('lets the owner say the money never came, and the tenant take a mistake back', async () => {
    const t = await owingTenant();
    await api().put(t.settings).set(t.admin).send({ vpa: 'sun@okaxis', payeeName: 'Ravi Sharma', enabled: true }).expect(200);
    const pending = async () => (await api().get('/v1/upi-claims').set(bearer(t.owner.token)).expect(200)).body.data as UpiClaimDTO[];

    await api().post(`${t.pay}/upi`).expect(201);
    await api().post(`${t.pay}/upi/cancel`).expect(204);
    expect(await pending()).toEqual([]);
    expect((await pageOf(t.pay)).upiClaim).toBeNull();

    await api().post(`${t.pay}/upi`).expect(201);
    await api().post(`/v1/upi-claims/${(await pending())[0]!.id}/reject`).set(bearer(t.owner.token)).expect(204);
    expect(await pageOf(t.pay)).toMatchObject({ outstanding: 1_150_000, upiClaim: { status: 'rejected' } });
    expect(await Payment.countDocuments({ studentId: t.student })).toBe(0);
    // They can pay again and say so.
    await api().post(`${t.pay}/upi`).expect(201);
    expect(await pending()).toHaveLength(1);

    await api().put(t.settings).set(t.admin).send({ vpa: 'sun@okaxis', payeeName: 'Ravi Sharma', enabled: false }).expect(200);
    expect((await pageOf(t.pay)).upi).toBeNull();
  });
});

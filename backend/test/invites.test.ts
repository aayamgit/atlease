import type { CashRequestDTO, CreatedInviteDTO, InvitePaymentDTO, PublicInviteDTO, RoomDTO, StudentDetailDTO } from '@atlease/shared';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storage } from '../src/lib/storage';
import { AdmissionInvite } from '../src/models/invites';
import { api, bearer, createOwner, login, nextPhone, setupHostel, TEST_OTP } from './helpers';

const bucket = new Map<string, Buffer>();
beforeAll(() => {
  vi.spyOn(storage, 'isConfigured').mockReturnValue(true);
  vi.spyOn(storage, 'put').mockImplementation(async (key, body) => {
    bucket.set(key, body);
  });
  vi.spyOn(storage, 'get').mockImplementation(async (key) => {
    const body = bucket.get(key);
    if (!body) throw new Error('missing');
    return { body: Readable.from(body), contentType: undefined, size: body.length };
  });
  vi.spyOn(storage, 'delete').mockImplementation(async (key) => {
    bucket.delete(key);
  });
});
afterAll(() => vi.restoreAllMocks());

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 3)]);
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(100, 1)]);
const tokenOf = (link: string) => link.split('/join/')[1]!;

async function setup() {
  const owner = await createOwner();
  const { hostel, rooms } = await setupHostel(owner.token);
  const bed = (rooms as RoomDTO[])[0]!.beds[0]!;
  const phone = nextPhone();
  const res = await api()
    .post(`/v1/hostels/${hostel.id}/invites`)
    .set(bearer(owner.token))
    .send({ expectedCheckoutDate: '2099-12-31', name: 'Riya Sharma', phone, bedId: bed.id, admissionDate: '2026-12-10', extraAmount: 100_000 })
    .expect(201);
  const invite = res.body.data as CreatedInviteDTO;
  return { owner, hostel, bed, phone, invite, token: tokenOf(invite.link) };
}

const studentForm = {
  name: 'Rohan Sharma',
  gender: 'male',
  institution: { name: 'DAVV Indore', address: 'Khandwa Road', contactPhone: '9876500000' },
  guardians: [
    { name: 'Suresh Sharma', relation: 'father', phone: '9876511111', altPhone: '9876522222' },
    { name: 'Anil Gupta', relation: 'local_guardian', phone: '9876533333', address: 'Vijay Nagar' },
  ],
};

describe('admission links', () => {
  it('keeps the bed, lets the tenant fill the form with papers, and admits them', async () => {
    const { owner, hostel, bed, phone, invite, token } = await setup();
    expect(invite.link).toMatch(/\/join\/[A-Za-z0-9_-]{20,}$/);
    expect(invite.message).toContain(invite.link);

    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    expect(rooms[0]!.beds[0]).toMatchObject({ status: 'reserved', note: 'Admission link sent to Riya Sharma' });

    const page = (await api().get(`/v1/public/invites/${token}`).expect(200)).body.data as PublicInviteDTO;
    expect(page).toMatchObject({ status: 'pending', name: 'Riya Sharma', bedLabel: bed.label, documents: [] });
    expect(page.phoneMasked).not.toContain(phone.slice(-7, -3));

    const docs = await api().post(`/v1/public/invites/${token}/documents?kind=student_photo`).set('Content-Type', 'image/jpeg').send(jpeg).expect(201);
    expect(docs.body.data.documents).toEqual(['student_photo']);
    await api().post(`/v1/public/invites/${token}/documents?kind=guardian_id_proof`).set('Content-Type', 'application/pdf').send(pdf).expect(201);
    await api().post(`/v1/public/invites/${token}/documents?kind=student_photo`).set('Content-Type', 'image/jpeg').send(jpeg).expect(201);
    expect(bucket.size).toBe(2); // the replaced photo was deleted

    await api().post(`/v1/public/invites/${token}/otp`).expect(200);
    await api().post(`/v1/public/invites/${token}/submit`).send({ code: TEST_OTP, student: studentForm }).expect(201);

    const list = (await api().get('/v1/students').set(bearer(owner.token)).expect(200)).body.data as Array<{ id: string; phone: string }>;
    const studentId = list.find((s) => s.phone === phone)!.id;
    const student = (await api().get(`/v1/students/${studentId}`).set(bearer(owner.token)).expect(200)).body.data as StudentDetailDTO;
    expect(student.bedLabel).toBe(bed.label);
    expect(student.institution).toMatchObject({ name: 'DAVV Indore', address: 'Khandwa Road', contactPhone: '+919876500000' });
    expect(student.guardians.map((g) => g.relation)).toEqual(['father', 'local_guardian']);
    expect(student.guardians[0]?.altPhone).toBe('+919876522222');
    expect(student.documents.map((d) => d.kind).sort()).toEqual(['guardian_id_proof', 'student_photo']);
    await api().get(student.documents[0]!.path).set(bearer(owner.token)).expect(200);

    // The extra amount is billed with the first invoice.
    const account = (await api().get(`/v1/students/${studentId}/account`).set(bearer(owner.token)).expect(200)).body.data;
    expect(JSON.stringify(account)).toContain('Admission fee');

    // The owner can add a paper later from the app.
    const added = await api()
      .post(`/v1/students/${studentId}/documents?kind=institution_id`)
      .set(bearer(owner.token))
      .set('Content-Type', 'image/jpeg')
      .send(jpeg)
      .expect(201);
    expect((added.body.data as StudentDetailDTO).documents.map((d) => d.kind).sort()).toEqual([
      'guardian_id_proof',
      'institution_id',
      'student_photo',
    ]);

    // The link works once.
    const again = await api().post(`/v1/public/invites/${token}/otp`).expect(409);
    expect(again.body.error.code).toBe('INVITE_USED');
  });

  it('lists someone with an open link as reserved until the form is in or the link is cancelled', async () => {
    const { owner, hostel, bed, phone, invite } = await setup();
    const list = async (qs: string) => (await api().get(`/v1/students?${qs}`).set(bearer(owner.token)).expect(200)).body;

    const reserved = await list('status=reserved');
    expect(reserved.meta.total).toBe(1);
    expect(reserved.data[0]).toMatchObject({
      name: 'Riya Sharma', phone, status: 'reserved', bedLabel: bed.label, pendingInviteId: invite.id, hostel: { id: hostel.id },
    });
    expect((await list('status=active')).data).toEqual([]);
    expect((await list('q=riya')).meta.total).toBe(1);
    expect((await list('q=nobody')).meta.total).toBe(0);

    // Mixed with tenants in A to Z order, over pages.
    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    const free = rooms.flatMap((r) => r.beds).filter((b) => b.status === 'available');
    for (const [n, name] of ['Zoya Khan', 'Aman Jain'].entries()) {
      await api()
        .post(`/v1/hostels/${hostel.id}/invites`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', name, phone: nextPhone(), bedId: free[n]!.id, admissionDate: '2026-12-10' })
        .expect(201);
    }
    const token = tokenOf(invite.link);
    await api().post(`/v1/public/invites/${token}/otp`).expect(200);
    await api().post(`/v1/public/invites/${token}/submit`).send({ code: TEST_OTP, student: { ...studentForm, name: 'Riya Sharma' } }).expect(201);
    const pages = await Promise.all([1, 2, 3, 4].map((page) => list(`limit=1&page=${page}`)));
    expect(pages.map((p) => p.data[0]?.name)).toEqual(['Aman Jain', 'Riya Sharma', 'Zoya Khan', undefined]);
    expect(pages.map((p) => p.data[0]?.pendingInviteId === null)).toEqual([false, true, false, false]);
    expect(pages[0].meta.total).toBe(3);

    const zoya = pages[2].data[0].pendingInviteId;
    await api().delete(`/v1/hostels/${hostel.id}/invites/${zoya}`).set(bearer(owner.token)).expect(204);
    expect((await list('status=reserved')).data.map((s: { name: string }) => s.name)).toEqual(['Aman Jain']);
  });

  it('lets a warden remove someone who never filled in the form, but not send links', async () => {
    const { owner, hostel, bed, invite, token } = await setup();
    const staff = async (role: string) => {
      const phone = nextPhone();
      await api().post('/v1/staff').set(bearer(owner.token)).send({ name: 'Staff One', phone, role, hostelAccess: 'all' }).expect(201);
      return (await login(phone)).accessToken;
    };
    const url = `/v1/hostels/${hostel.id}/invites`;
    await api().delete(`${url}/${invite.id}`).set(bearer(await staff('security'))).expect(403);
    const warden = await staff('warden');
    await api().post(url).set(bearer(warden)).send({}).expect(403);
    await api().delete(`${url}/${invite.id}`).set(bearer(warden)).expect(204);
    await api().post(`/v1/public/invites/${token}/otp`).expect(410);
    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(warden)).expect(200)).body.data as RoomDTO[];
    expect(rooms.flatMap((r) => r.beds).find((b) => b.id === bed.id)?.status).toBe('available');
  });

  it('refuses a wrong OTP without admitting anyone', async () => {
    const { owner, hostel, token } = await setup();
    await api().post(`/v1/public/invites/${token}/otp`).expect(200);
    const res = await api().post(`/v1/public/invites/${token}/submit`).send({ code: '0000', student: studentForm }).expect(400);
    expect(res.body.error.code).toBe('OTP_INVALID');
    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    expect(rooms[0]!.beds[0]!.status).toBe('reserved');
  });

  it('gives one bed to one link, and frees it when the link is cancelled or expires', async () => {
    const { owner, hostel, bed, invite, token } = await setup();
    const twice = await api()
      .post(`/v1/hostels/${hostel.id}/invites`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', name: 'Someone Else', phone: nextPhone(), bedId: bed.id, admissionDate: '2026-12-10' })
      .expect(409);
    expect(twice.body.error.code).toBe('BED_NOT_AVAILABLE');

    await api().delete(`/v1/hostels/${hostel.id}/invites/${invite.id}`).set(bearer(owner.token)).expect(204);
    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    expect(rooms[0]!.beds[0]!.status).toBe('available');
    const closed = await api().post(`/v1/public/invites/${token}/otp`).expect(410);
    expect(closed.body.error.code).toBe('INVITE_CLOSED');

    // A link past its date shows as expired and gives the bed back.
    const second = await api()
      .post(`/v1/hostels/${hostel.id}/invites`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', name: 'Late Comer', phone: nextPhone(), bedId: bed.id, admissionDate: '2026-12-10' })
      .expect(201);
    await AdmissionInvite.updateOne({ _id: second.body.data.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const page = await api().get(`/v1/public/invites/${tokenOf(second.body.data.link)}`).expect(200);
    expect(page.body.data.status).toBe('expired');
    const after = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    expect(after[0]!.beds[0]!.status).toBe('available');
  });

  it('does not open for a made-up link', async () => {
    await api().get('/v1/public/invites/not-a-real-token-000000000').expect(404);
  });

  it('after the form, lets the tenant pay in cash confirmed by the OTP of the person who takes it', async () => {
    const { token } = await setup();
    // No payment page before the form is in.
    await api().get(`/v1/public/invites/${token}/payment`).expect(409);
    await api().post(`/v1/public/invites/${token}/otp`).expect(200);
    await api().post(`/v1/public/invites/${token}/submit`).send({ code: TEST_OTP, student: studentForm }).expect(201);

    let page = (await api().get(`/v1/public/invites/${token}/payment`).expect(200)).body.data as InvitePaymentDTO;
    expect(page.outstanding).toBeGreaterThan(0);
    expect(page.lines.map((l) => l.label)).toContain('Caution money');
    expect(page.collectors).toEqual([expect.objectContaining({ role: 'owner', name: 'Ravi Sharma' })]);
    expect(page.onlinePayments).toBe(false);
    expect(page.memberCode).toBeNull();
    // Online needs Cashfree set up.
    await api().post(`/v1/public/invites/${token}/payment/orders`).expect(409);

    const ownerId = page.collectors[0]!.id;
    const req = (
      await api().post(`/v1/public/invites/${token}/payment/cash-request`).send({ amount: page.outstanding, collectorId: ownerId }).expect(201)
    ).body.data as CashRequestDTO;
    await api()
      .post(`/v1/public/invites/${token}/payment/cash-confirm`)
      .send({ amount: page.outstanding, collectorId: ownerId, confirmationId: req.confirmationId, otp: '0000' })
      .expect(400);
    await api()
      .post(`/v1/public/invites/${token}/payment/cash-confirm`)
      .send({ amount: page.outstanding, collectorId: ownerId, confirmationId: req.confirmationId, otp: TEST_OTP })
      .expect(201);

    page = (await api().get(`/v1/public/invites/${token}/payment`).expect(200)).body.data as InvitePaymentDTO;
    expect(page.outstanding).toBe(0);
    expect(page.receipts).toHaveLength(1);
    expect(page.memberCode).toMatch(/^[A-Z0-9]+\d{5}$/);
  });
});

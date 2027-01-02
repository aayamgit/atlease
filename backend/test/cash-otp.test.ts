import { todayISO, type CashCollectorDTO, type CashRequestDTO, type ReceiptDTO, type StudentAccountDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput } from './helpers';

const TEST_OTP = '1234';

describe('cash confirmed by OTP', () => {
  it('records cash only after the person who has it gives the OTP', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const wardenPhone = nextPhone();
    await api()
      .post('/v1/staff')
      .set(bearer(owner.token))
      .send({ phone: wardenPhone, name: 'Mahesh Patel', role: 'warden', hostelAccess: 'all' })
      .expect(201);
    const warden = (await login(wardenPhone)).accessToken;

    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO() })
        .expect(201)
    ).body.data as { id: string };

    // The warden sees the people who can take cash: themself first, then the owner.
    const collectors = (await api().get(`/v1/hostels/${hostel.id}/cash-collectors`).set(bearer(warden)).expect(200)).body
      .data as CashCollectorDTO[];
    expect(collectors.map((c) => [c.role, c.isYou])).toEqual([
      ['warden', true],
      ['owner', false],
    ]);
    const ownerId = collectors[1]!.id;

    // Cash given to the owner: an OTP goes to the owner.
    const req = (
      await api()
        .post(`/v1/students/${student.id}/payments/cash-request`)
        .set(bearer(warden))
        .send({ amount: 500_000, collectorId: ownerId })
        .expect(201)
    ).body.data as CashRequestDTO;
    expect(req).toMatchObject({ otpRequired: true, collectorName: 'Ravi Sharma' });

    const confirm = (body: Record<string, unknown>) =>
      api().post(`/v1/students/${student.id}/payments/cash-confirm`).set(bearer(warden)).send(body);

    // No OTP, a wrong OTP, or a changed amount: nothing is recorded.
    await confirm({ amount: 500_000, collectorId: ownerId }).expect(400);
    await confirm({ amount: 500_000, collectorId: ownerId, confirmationId: req.confirmationId, otp: '0000' }).expect(400);
    await confirm({ amount: 900_000, collectorId: ownerId, confirmationId: req.confirmationId, otp: TEST_OTP }).expect(400);
    let acc = (await api().get(`/v1/students/${student.id}/account`).set(bearer(owner.token)).expect(200)).body.data as StudentAccountDTO;
    expect(acc.payments).toHaveLength(0);

    const receipt = (await confirm({ amount: 500_000, collectorId: ownerId, confirmationId: req.confirmationId, otp: TEST_OTP }).expect(201))
      .body.data as ReceiptDTO;
    expect(receipt).toMatchObject({ amount: 500_000, mode: 'cash' });
    // The same OTP cannot record it twice.
    await confirm({ amount: 500_000, collectorId: ownerId, confirmationId: req.confirmationId, otp: TEST_OTP }).expect(400);

    // Cash kept by the warden needs the warden's own OTP too.
    const wardenId = collectors[0]!.id;
    const self = (
      await api()
        .post(`/v1/students/${student.id}/payments/cash-request`)
        .set(bearer(warden))
        .send({ amount: 100_000, collectorId: wardenId })
        .expect(201)
    ).body.data as CashRequestDTO;
    expect(self).toMatchObject({ otpRequired: true });
    await confirm({ amount: 100_000, collectorId: wardenId }).expect(400);
    await confirm({ amount: 100_000, collectorId: wardenId, confirmationId: self.confirmationId, otp: TEST_OTP }).expect(201);

    // Paid to another number: the OTP goes to the owner, and fixes the details.
    const url = `/v1/students/${student.id}/payments`;
    const details = { amount: 70_000, mode: 'upi', paidTo: 'Ramesh 9876543210' };
    await api().post(`${url}/other-request`).set(bearer(warden)).send({ ...details, mode: 'cash' }).expect(400);
    const other = (await api().post(`${url}/other-request`).set(bearer(warden)).send(details).expect(201)).body.data as CashRequestDTO;
    expect(other).toMatchObject({ otpRequired: true, collectorName: 'Ravi Sharma' });
    const confirmOther = (body: object) => api().post(`${url}/other-confirm`).set(bearer(warden)).send({ confirmationId: other.confirmationId, ...body });
    await confirmOther({}).expect(400);
    await confirmOther({ otp: '0000' }).expect(400);
    // It cannot be turned into a cash payment, or confirmed by someone who did not ask.
    await confirm({ amount: 70_000, collectorId: ownerId, confirmationId: other.confirmationId, otp: TEST_OTP }).expect(400);
    await api().post(`${url}/other-confirm`).set(bearer(owner.token)).send({ confirmationId: other.confirmationId, otp: TEST_OTP }).expect(400);
    const paid = (await confirmOther({ otp: TEST_OTP, amount: 900_000 }).expect(201)).body.data as ReceiptDTO;
    expect(paid).toMatchObject({ amount: 70_000, mode: 'upi', paidTo: 'Ramesh 9876543210', collectedBy: { name: 'Mahesh Patel' } });
    await confirmOther({ otp: TEST_OTP }).expect(400);

    // Nothing can be entered the old way, without an OTP.
    await api().post(url).set(bearer(owner.token)).send({ amount: 100_000, mode: 'upi' }).expect(400);
    await api()
      .post(`/v1/students/${student.id}/payments`)
      .set(bearer(owner.token))
      .send({ amount: 100_000, mode: 'cash' })
      .expect(400);

    acc = (await api().get(`/v1/students/${student.id}/account`).set(bearer(owner.token)).expect(200)).body.data as StudentAccountDTO;
    expect(acc.payments.map((p) => p.amount).sort()).toEqual([100_000, 500_000, 70_000]);
  });
});

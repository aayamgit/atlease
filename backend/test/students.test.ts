import { addDaysISO, todayISO, type RoomDTO, type StudentDetailDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { decryptField } from '../src/lib/crypto';
import { Student } from '../src/models/residents';
import { api, bearer, createOwner, login, setupHostel, studentInput } from './helpers';

async function rooms(token: string, hostelId: string): Promise<RoomDTO[]> {
  return (await api().get(`/v1/hostels/${hostelId}/rooms`).set(bearer(token)).expect(200)).body.data;
}

describe('student lifecycle', () => {
  it('admits, transfers and checks out a student, keeping the full history', async () => {
    const owner = await createOwner();
    const { hostel, rooms: initialRooms } = await setupHostel(owner.token);
    const firstBed = initialRooms[0]!.beds[0]!;
    const secondBed = initialRooms[1]!.beds[1]!;
    const today = todayISO();
    const input = studentInput();

    // Admission
    const admitted = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: firstBed.id, admissionDate: today })
        .expect(201)
    ).body.data as StudentDetailDTO;
    expect(admitted).toMatchObject({ status: 'active', bedLabel: 'SUN-201-A', hostel: { code: 'SUN' } });
    expect(admitted.currentStay).toMatchObject({ status: 'active', monthlyRent: 650_000, cautionMoney: 500_000 });
    expect((await rooms(owner.token, hostel.id))[0]!.beds[0]).toMatchObject({
      status: 'occupied',
      student: { id: admitted.id, name: 'Aman Verma' },
    });

    // The bed cannot be given twice, the student cannot hold two beds, and staff cannot block it.
    const taken = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: firstBed.id, admissionDate: today })
      .expect(409);
    expect(taken.body.error.code).toBe('BED_NOT_AVAILABLE');
    const twice = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: secondBed.id, admissionDate: today })
      .expect(409);
    expect(twice.body.error.code).toBe('STUDENT_ALREADY_ADMITTED');
    const block = await api()
      .patch(`/v1/hostels/${hostel.id}/beds/${firstBed.id}`)
      .set(bearer(owner.token))
      .send({ status: 'blocked' })
      .expect(409);
    expect(block.body.error.code).toBe('BED_ASSIGNED');

    // The student can log in with their own phone and sees their bed.
    const studentSession = await login(input.phone as string);
    expect(studentSession.memberships).toEqual([expect.objectContaining({ role: 'student', studentId: admitted.id })]);
    const home = await api().get('/v1/my/home').set(bearer(studentSession.accessToken)).expect(200);
    expect(home.body.data).toMatchObject({
      student: { name: 'Aman Verma', status: 'active' },
      bed: { label: 'SUN-201-A', roomNumber: '201', floorName: 'Floor 2', roomType: 'double' },
      hostel: { name: 'Sunrise Boys Hostel' },
    });
    // Students cannot use staff routes.
    await api().get('/v1/students').set(bearer(studentSession.accessToken)).expect(403);

    // Transfer
    const transferred = (
      await api()
        .post(`/v1/students/${admitted.id}/transfer`)
        .set(bearer(owner.token))
        .send({ toBedId: secondBed.id, monthlyRent: 700_000, reason: 'Wants a quieter room' })
        .expect(200)
    ).body.data as StudentDetailDTO;
    expect(transferred.bedLabel).toBe('SUN-202-B');
    expect(transferred.currentStay?.monthlyRent).toBe(700_000);
    expect(transferred.allocations.map((a) => [a.bedLabel, a.kind, a.to])).toEqual([
      ['SUN-202-B', 'transfer', null],
      ['SUN-201-A', 'admission', today],
    ]);
    const afterTransfer = await rooms(owner.token, hostel.id);
    expect(afterTransfer[0]!.beds[0]!.status).toBe('available');
    expect(afterTransfer[1]!.beds[1]!.status).toBe('occupied');

    // Checkout
    const checkedOut = (
      await api()
        .post(`/v1/students/${admitted.id}/checkout`)
        .set(bearer(owner.token))
        .send({ checkoutDate: today, reason: 'Course completed' })
        .expect(200)
    ).body.data as StudentDetailDTO;
    expect(checkedOut).toMatchObject({ status: 'checked_out', bedLabel: null, currentStay: null });
    expect(checkedOut.stays).toEqual([expect.objectContaining({ status: 'checked_out', actualCheckoutDate: today })]);
    expect((await rooms(owner.token, hostel.id))[1]!.beds[1]!.status).toBe('available');

    // The student's login is archived, the record is not.
    const gone = await api().get('/v1/my/home').set(bearer(studentSession.accessToken)).expect(403);
    expect(gone.body.error.code).toBe('NO_MEMBERSHIP');
    await api().get(`/v1/students/${admitted.id}`).set(bearer(owner.token)).expect(200);

    // Coming back later reuses the same record and keeps the old stay.
    const back = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: firstBed.id, admissionDate: today })
        .expect(201)
    ).body.data as StudentDetailDTO;
    expect(back.id).toBe(admitted.id);
    expect(back.stays).toHaveLength(2);
  });

  it('moves a tenant to another hostel of the same owner, and not to someone else’s', async () => {
    const owner = await createOwner();
    const { hostel, rooms: from } = await setupHostel(owner.token);
    const { hostel: second, rooms: to } = await setupHostel(owner.token, { name: 'Moonlight Boys Hostel', code: 'MOON' });
    const { hostel: girls, rooms: girlsRooms } = await setupHostel(owner.token, { name: 'Star Girls Hostel', code: 'STAR', category: 'girls' });
    const stranger = await createOwner();
    const { rooms: foreign } = await setupHostel(stranger.token);
    const input = studentInput();
    const student = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: input, bedId: from[0]!.beds[0]!.id, admissionDate: todayISO() })
        .expect(201)
    ).body.data as StudentDetailDTO;
    const move = (bedId: string) => api().post(`/v1/students/${student.id}/transfer`).set(bearer(owner.token)).send({ toBedId: bedId, monthlyRent: 800_000 });

    await move(foreign[0]!.beds[0]!.id).expect(404);
    expect((await move(girlsRooms[0]!.beds[0]!.id).expect(400)).body.error.code).toBe('GENDER_MISMATCH');
    expect((await rooms(owner.token, girls.id))[0]!.beds[0]!.status).toBe('available');

    const moved = (await move(to[0]!.beds[0]!.id).expect(200)).body.data as StudentDetailDTO;
    expect(moved.hostel).toMatchObject({ id: second.id, name: 'Moonlight Boys Hostel' });
    expect(moved.currentStay).toMatchObject({ hostelId: second.id, monthlyRent: 800_000 });
    expect((await rooms(owner.token, hostel.id))[0]!.beds[0]!.status).toBe('available');
    expect((await rooms(owner.token, second.id))[0]!.beds[0]).toMatchObject({ status: 'occupied', student: { id: student.id } });
    // Their login follows them to the new hostel.
    const session = await login(input.phone as string);
    expect((await api().get('/v1/my/home').set(bearer(session.accessToken)).expect(200)).body.data.hostel.id).toBe(second.id);
  });

  it('reserves the bed when the admission date is in the future', async () => {
    const owner = await createOwner();
    const { hostel, rooms: list } = await setupHostel(owner.token);
    const res = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: list[2]!.beds[0]!.id, admissionDate: addDaysISO(todayISO(), 10) })
      .expect(201);
    expect(res.body.data).toMatchObject({ status: 'reserved', currentStay: { status: 'reserved' } });

    const dash = await api().get('/v1/dashboard/summary').set(bearer(owner.token)).expect(200);
    expect(dash.body.data).toMatchObject({ beds: { reserved: 1, occupied: 0 }, students: { reserved: 1, active: 0 } });

    // Cancelling a reservation frees the bed and the student goes back to being a lead.
    const cancelled = await api()
      .post(`/v1/students/${res.body.data.id}/checkout`)
      .set(bearer(owner.token))
      .send({ checkoutDate: addDaysISO(todayISO(), 10) })
      .expect(200);
    expect(cancelled.body.data).toMatchObject({ status: 'lead', stays: [expect.objectContaining({ status: 'cancelled' })] });
  });

  it('matches the hostel category to the student', async () => {
    const owner = await createOwner();
    const { hostel, rooms: list } = await setupHostel(owner.token);
    const res = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput({ name: 'Priya Singh', gender: 'female' }), bedId: list[0]!.beds[0]!.id, admissionDate: todayISO() })
      .expect(400);
    expect(res.body.error.code).toBe('GENDER_MISMATCH');
  });

  it('encrypts ID numbers and only ever returns the last 4 digits', async () => {
    const owner = await createOwner();
    const { hostel, rooms: list } = await setupHostel(owner.token);
    const res = await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({
        student: studentInput({ idProof: { type: 'aadhaar', number: '1234 5678 9012' } }),
        bedId: list[0]!.beds[1]!.id,
        admissionDate: todayISO(),
        expectedCheckoutDate: '2099-12-31',
      })
      .expect(201);
    expect(res.body.data.idProof).toEqual({ type: 'aadhaar', last4: '9012' });
    expect(JSON.stringify(res.body)).not.toContain('123456789012');

    const stored = await Student.findById(res.body.data.id).select('+idProofNumberEnc').lean();
    expect(stored?.idProofNumberEnc).toBeTruthy();
    expect(stored?.idProofNumberEnc).not.toContain('123456789012');
    expect(decryptField(stored!.idProofNumberEnc!)).toBe('123456789012');
  });

  it('lists and searches students', async () => {
    const owner = await createOwner();
    const { hostel, rooms: list } = await setupHostel(owner.token);
    for (const [i, name] of ['Rohit Kumar', 'Ankit Yadav', 'Rohan Mehta'].entries()) {
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: studentInput({ name }), bedId: list[i]!.beds[0]!.id, admissionDate: todayISO() })
        .expect(201);
    }
    const all = await api().get('/v1/students?status=active').set(bearer(owner.token)).expect(200);
    expect(all.body.data.map((s: { name: string }) => s.name)).toEqual(['Ankit Yadav', 'Rohan Mehta', 'Rohit Kumar']);
    expect(all.body.meta).toEqual({ page: 1, limit: 20, total: 3 });

    const search = await api().get('/v1/students?q=roh').set(bearer(owner.token)).expect(200);
    expect(search.body.data.map((s: { name: string }) => s.name)).toEqual(['Rohan Mehta', 'Rohit Kumar']);
  });
});

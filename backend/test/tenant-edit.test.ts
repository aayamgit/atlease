import { todayISO, type StaffDTO, type StudentDetailDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, nextPhone, setupHostel, studentInput } from './helpers';

describe('editing a tenant', () => {
  it('changes details, the check-out date and the agreed rent', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const tenant = (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ student: studentInput({ name: 'Aman Verma' }), bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
        .expect(201)
    ).body.data as StudentDetailDTO;
    const patch = (body: Record<string, unknown>) => api().patch(`/v1/students/${tenant.id}`).set(bearer(owner.token)).send(body);

    const edited = (
      await patch({ name: 'Aman Kumar Verma', email: 'aman@example.com', expectedCheckoutDate: '2027-06-30', monthlyRent: 600_000 }).expect(200)
    ).body.data as StudentDetailDTO;
    expect(edited).toMatchObject({ name: 'Aman Kumar Verma', email: 'aman@example.com' });
    expect(edited.currentStay).toMatchObject({ expectedCheckoutDate: '2027-06-30', monthlyRent: 600_000 });

    expect((await patch({ expectedCheckoutDate: '2001-01-01' }).expect(400)).body.error.code).toBe('INVALID_DATE');
    // The phone number is the login and is not changed here.
    const again = (await patch({ phone: '+919999999999' }).expect(200)).body.data as StudentDetailDTO;
    expect(again.phone).toBe(tenant.phone);
  });

  it('edits a staff member: name, job, access and pay', async () => {
    const owner = await createOwner();
    const { hostel } = await setupHostel(owner.token);
    const staff = (
      await api()
        .post('/v1/staff')
        .set(bearer(owner.token))
        .send({ name: 'Ramesh Kumr', phone: nextPhone(), role: 'mess_staff', hostelAccess: 'all', profile: { designation: 'Cook', monthlySalary: 900_000 } })
        .expect(201)
    ).body.data as StaffDTO;
    await api().patch(`/v1/staff/${staff.id}`).set(bearer(owner.token)).send({ role: 'warden', hostelAccess: 'selected', hostelIds: [hostel.id], status: 'active' }).expect(200);
    const edited = (
      await api()
        .patch(`/v1/staff/${staff.id}/profile`)
        .set(bearer(owner.token))
        .send({ name: 'Ramesh Kumar', designation: 'Hostel warden', monthlySalary: 1_200_000, localAddress: 'Near the hostel' })
        .expect(200)
    ).body.data as StaffDTO;
    expect(edited).toMatchObject({ user: { name: 'Ramesh Kumar' }, role: 'warden', hostelAccess: 'selected', hostelIds: [hostel.id] });
    expect(edited.profile).toMatchObject({ designation: 'Hostel warden', monthlySalary: 1_200_000, localAddress: 'Near the hostel' });
  });
});

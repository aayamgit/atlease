import { todayISO, type BedDTO, type RoomDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, nextPhone, setupHostel, studentInput } from './helpers';

describe('editing rooms and keeping beds by hand', () => {
  it('reserves a bed without a form, keeps link beds safe, and admits into a kept bed', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const [first, second] = (rooms as RoomDTO[])[0]!.beds;
    const patchBed = (bedId: string, body: Record<string, unknown>) =>
      api().patch(`/v1/hostels/${hostel.id}/beds/${bedId}`).set(bearer(owner.token)).send(body);

    // Keep bed A for someone, no form.
    const held = (await patchBed(first!.id, { status: 'reserved', note: 'Reserved for Neha · 98260 00000' }).expect(200)).body.data as BedDTO;
    expect(held).toMatchObject({ status: 'reserved', note: 'Reserved for Neha · 98260 00000' });

    // A bed kept by a form link cannot be changed or deleted by hand.
    await api()
      .post(`/v1/hostels/${hostel.id}/invites`)
      .set(bearer(owner.token))
      .send({ name: 'Riya', phone: nextPhone(), bedId: second!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    expect((await patchBed(second!.id, { status: 'available' }).expect(409)).body.error.code).toBe('BED_ASSIGNED');
    await api().delete(`/v1/hostels/${hostel.id}/beds/${second!.id}`).set(bearer(owner.token)).expect(409);

    // The kept bed can be given to a tenant straight away.
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: studentInput({ name: 'Neha Jain' }), bedId: first!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const after = ((await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[])[0]!;
    expect(after.beds.find((b) => b.id === first!.id)).toMatchObject({ status: 'occupied', note: null, student: { name: 'Neha Jain' } });
    // And then it is the tenant's: no hand changes.
    await patchBed(first!.id, { status: 'available' }).expect(409);

    // Room edits: rent, facilities, maintenance.
    const room = (
      await api()
        .patch(`/v1/hostels/${hostel.id}/rooms/${after.id}`)
        .set(bearer(owner.token))
        .send({ monthlyRent: 700_000, facilities: ['Wi-Fi', 'Cupboard'], status: 'maintenance' })
        .expect(200)
    ).body.data as RoomDTO;
    expect(room).toMatchObject({ monthlyRent: 700_000, facilities: ['Wi-Fi', 'Cupboard'], status: 'maintenance' });
  });
});

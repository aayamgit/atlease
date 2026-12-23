import { todayISO, type RoomDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

describe('deleting rooms', () => {
  it('deletes an empty room with its beds', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const room = rooms.find((r) => r.number === '201')!;

    await api().delete(`/v1/hostels/${hostel.id}/rooms/${room.id}`).set(bearer(owner.token)).expect(204);

    const left = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body.data as RoomDTO[];
    expect(left.map((r) => r.number)).toEqual(['202', '203']);
    const summary = await api().get(`/v1/hostels/${hostel.id}`).set(bearer(owner.token)).expect(200);
    expect(summary.body.data.beds.total).toBe(4);

    // The number can be used again.
    await api()
      .post(`/v1/hostels/${hostel.id}/rooms/bulk`)
      .set(bearer(owner.token))
      .send({ floorId: room.floorId, numbers: ['201'], type: 'single', monthlyRent: 500_000 })
      .expect(201);
  });

  it('keeps rooms that have or had tenants', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const room = rooms.find((r) => r.number === '202')!;
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId: room.beds[0]!.id, admissionDate: todayISO() })
      .expect(201);

    const busy = await api().delete(`/v1/hostels/${hostel.id}/rooms/${room.id}`).set(bearer(owner.token)).expect(409);
    expect(busy.body.error.code).toBe('ROOM_IN_USE');
  });

  it('gives a re-added bed the letter of the removed one', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const room = rooms[0]!;
    const bedB = room.beds.find((b) => b.code === 'B')!;
    await api().delete(`/v1/hostels/${hostel.id}/beds/${bedB.id}`).set(bearer(owner.token)).expect(204);

    const again = await api().post(`/v1/hostels/${hostel.id}/rooms/${room.id}/beds`).set(bearer(owner.token)).expect(201);
    expect(again.body.data).toMatchObject({ id: bedB.id, code: 'B', status: 'available' });

    const next = await api().post(`/v1/hostels/${hostel.id}/rooms/${room.id}/beds`).set(bearer(owner.token)).expect(201);
    expect(next.body.data.code).toBe('C');
  });

  it('is limited to people who manage rooms, inside their business', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const stranger = await createOwner('Other Owner');
    await api().delete(`/v1/hostels/${hostel.id}/rooms/${rooms[0]!.id}`).set(bearer(stranger.token)).expect(404);
  });
});

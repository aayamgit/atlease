import { todayISO, type RoomDTO, type StudentListItemDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

describe('tenant list by floor', () => {
  it('keeps the tenants whose bed is on the chosen floor', async () => {
    const owner = await createOwner();
    const { hostel, floor, rooms } = await setupHostel(owner.token);
    // Room numbers do not decide the floor: "101" here is on the ground floor.
    const ground = (await api().post(`/v1/hostels/${hostel.id}/floors`).set(bearer(owner.token)).send({ name: 'Ground floor', level: 0 }).expect(201)).body.data;
    const [groundRoom] = (
      await api()
        .post(`/v1/hostels/${hostel.id}/rooms/bulk`)
        .set(bearer(owner.token))
        .send({ floorId: ground.id, numbers: ['101'], type: 'double', monthlyRent: 650_000, cautionMoney: 500_000 })
        .expect(201)
    ).body.data as RoomDTO[];
    const admit = async (name: string, bedId: string) =>
      api().post(`/v1/hostels/${hostel.id}/admissions`).set(bearer(owner.token)).send({ expectedCheckoutDate: '2099-12-31', student: studentInput({ name }), bedId, admissionDate: todayISO() }).expect(201);
    await admit('Upstairs Ankit', rooms[0]!.beds[0]!.id);
    await admit('Ground Gita', groundRoom!.beds[0]!.id);

    const names = async (floorId: string) =>
      ((await api().get(`/v1/students?floorId=${floorId}`).set(bearer(owner.token)).expect(200)).body.data as StudentListItemDTO[]).map((s) => s.name);
    expect(await names(ground.id)).toEqual(['Ground Gita']);
    expect(await names(floor.id)).toEqual(['Upstairs Ankit']);
    await api().get('/v1/students?floorId=nope').set(bearer(owner.token)).expect(400);
  });

  it('needs an estimated check-out date after the joining date', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const send = (extra: Record<string, unknown>) =>
      api().post(`/v1/hostels/${hostel.id}/admissions`).set(bearer(owner.token)).send({ student: studentInput(), bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO(), ...extra });
    const missing = await send({}).expect(400);
    expect(JSON.stringify(missing.body)).toContain('expectedCheckoutDate');
    await send({ expectedCheckoutDate: todayISO() }).expect(400);
    await send({ expectedCheckoutDate: '2099-12-31' }).expect(201);
  });
});

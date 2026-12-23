import { todayISO, type InOutDTO, type MealAttendanceDTO, type MessMenuDTO, type NightAttendanceDTO, type StudentDetailDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, setupHostel, studentInput } from './helpers';

async function hostelWithTwoTenants() {
  const owner = await createOwner();
  const { hostel, rooms } = await setupHostel(owner.token);
  const admit = async (bedId: string) =>
    (
      await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ expectedCheckoutDate: '2099-12-31', student: studentInput(), bedId, admissionDate: todayISO() })
        .expect(201)
    ).body.data as StudentDetailDTO;
  const a = await admit(rooms[0]!.beds[0]!.id);
  const b = await admit(rooms[0]!.beds[1]!.id);
  return { owner, hostel, a, b, base: `/v1/hostels/${hostel.id}` };
}

describe('mess', () => {
  it('keeps a weekly menu and who ate each meal', async () => {
    const { owner, base, a, b } = await hostelWithTwoTenants();
    const today = todayISO();
    const weekday = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${today}T00:00:00Z`).getUTCDay()]!;

    await api()
      .put(`${base}/mess/menu`)
      .set(bearer(owner.token))
      .send({ days: { [weekday]: { breakfast: 'Poha, tea', lunch: '' }, mon: { dinner: 'Dal, rice' } } })
      .expect(200);
    const menu = (await api().get(`${base}/mess/menu`).set(bearer(owner.token)).expect(200)).body.data as MessMenuDTO;
    expect(menu.days[weekday as 'mon']?.breakfast).toBe('Poha, tea');
    expect(menu.days[weekday as 'mon']?.lunch).toBeUndefined();

    await api().put(`${base}/mess/attendance`).set(bearer(owner.token)).send({ date: today, meal: 'breakfast', studentIds: [a.id] }).expect(200);
    const meal = (await api().get(`${base}/mess/attendance?date=${today}&meal=breakfast`).set(bearer(owner.token)).expect(200)).body.data as MealAttendanceDTO;
    expect(meal).toMatchObject({ count: 1, menu: 'Poha, tea' });
    expect(meal.tenants.find((t) => t.id === a.id)?.ate).toBe(true);
    expect(meal.tenants.find((t) => t.id === b.id)?.ate).toBe(false);
  });
});

describe('in and out', () => {
  it('tracks who is out, how often, and the night roll call', async () => {
    const { owner, base, a, b } = await hostelWithTwoTenants();

    await api().post(`${base}/in-out`).set(bearer(owner.token)).send({ studentId: a.id, type: 'out', note: 'Market' }).expect(201);
    await api().post(`${base}/in-out`).set(bearer(owner.token)).send({ studentId: a.id, type: 'in' }).expect(201);
    await api().post(`${base}/in-out`).set(bearer(owner.token)).send({ studentId: a.id, type: 'out' }).expect(201);
    let io = (await api().get(`${base}/in-out`).set(bearer(owner.token)).expect(200)).body.data as InOutDTO;
    expect(io.outNow).toBe(1);
    expect(io.tenants.find((t) => t.id === a.id)).toMatchObject({ out: true, outCountToday: 2 });
    expect(io.tenants.find((t) => t.id === b.id)).toMatchObject({ out: false, outCountToday: 0 });
    expect(io.movements).toHaveLength(3);
    expect(io.movements[2]?.note).toBe('Market');

    await api().post(`${base}/in-out`).set(bearer(owner.token)).send({ studentId: a.id, type: 'in' }).expect(201);
    io = (await api().get(`${base}/in-out`).set(bearer(owner.token)).expect(200)).body.data as InOutDTO;
    expect(io.outNow).toBe(0);

    const date = todayISO();
    await api()
      .put(`${base}/night-attendance`)
      .set(bearer(owner.token))
      .send({ date, records: [{ studentId: a.id, status: 'present' }, { studentId: b.id, status: 'leave' }] })
      .expect(200);
    const night = (await api().get(`${base}/night-attendance?date=${date}`).set(bearer(owner.token)).expect(200)).body.data as NightAttendanceDTO;
    expect(night).toMatchObject({ present: 1, leave: 1, absent: 0, unmarked: 0 });
  });

  it('refuses tenants of other hostels', async () => {
    const one = await hostelWithTwoTenants();
    const two = await hostelWithTwoTenants();
    await api().post(`${one.base}/in-out`).set(bearer(one.owner.token)).send({ studentId: two.a.id, type: 'out' }).expect(404);
  });
});

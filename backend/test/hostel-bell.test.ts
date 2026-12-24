import { todayISO, type BellCallDTO, type MyBellCallDTO, type NotificationsDTO, type RingResultDTO, type StaffDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput } from './helpers';

describe('Hostel Bell', () => {
  it('rings one tenant or all, and the answer goes back to whoever rang', async () => {
    const owner = await createOwner();
    const { hostel, floor, rooms } = await setupHostel(owner.token);
    const admit = async (name: string, bedId: string) => {
      const input = studentInput({ name });
      const res = await api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(bearer(owner.token))
        .send({ student: input, bedId, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
        .expect(201);
      return { id: res.body.data.id as string, phone: input.phone as string };
    };
    const neha = await admit('Neha Jain', rooms[0]!.beds[0]!.id);
    const riya = await admit('Riya Sharma', rooms[0]!.beds[1]!.id);
    const nehaToken = (await login(neha.phone)).accessToken;

    const wardenPhone = nextPhone();
    await api().post('/v1/staff').set(bearer(owner.token)).send({ name: 'Sita Warden', phone: wardenPhone, role: 'warden', hostelAccess: 'all' }).expect(201);
    const warden = (await login(wardenPhone)).accessToken;
    const guardPhone = nextPhone();
    (await api().post('/v1/staff').set(bearer(owner.token)).send({ name: 'Guard', phone: guardPhone, role: 'security', hostelAccess: 'all' }).expect(201)).body
      .data as StaffDTO;
    const guard = (await login(guardPhone)).accessToken;

    // The warden rings Neha: a visitor is waiting.
    const one = (
      await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'visitor', message: 'Your father', studentIds: [neha.id] }).expect(201)
    ).body.data as RingResultDTO;
    expect(one.call).toMatchObject({ title: 'Visitor waiting', message: 'Your father', fromName: 'Sita Warden', recipients: [{ name: 'Neha Jain', reply: null }] });
    expect(one.call.recipients[0]!.bedLabel).toBeTruthy();
    // No Firebase in tests: nobody's phone actually rang.
    expect(one.rang).toBe(0);

    // Ring everyone: both tenants. Neither phone is set up for notifications in tests.
    const all = (await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'meal' }).expect(201)).body.data as RingResultDTO;
    expect(all.call.recipients.map((r) => r.name).sort()).toEqual(['Neha Jain', 'Riya Sharma']);
    expect(all.noApp).toBe(2);
    expect(riya.id).toBeTruthy();

    // Everyone on a floor; an empty floor has nobody to ring.
    const onFloor = (await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'office', floorId: floor.id }).expect(201)).body
      .data as RingResultDTO;
    expect(onFloor.call.recipients).toHaveLength(2);
    const empty = (await api().post(`/v1/hostels/${hostel.id}/floors`).set(bearer(owner.token)).send({ name: 'Floor 4', level: 4 }).expect(201)).body.data;
    await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'office', floorId: empty.id }).expect(400);

    // A custom ring needs words.
    await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'custom' }).expect(400);
    // Security staff cannot ring.
    await api().post('/v1/bell').set(bearer(guard)).send({ hostelId: hostel.id, kind: 'meal' }).expect(403);

    // Neha sees both rings and answers the first.
    const mine = (await api().get('/v1/my/bell').set(bearer(nehaToken)).expect(200)).body.data as MyBellCallDTO[];
    expect(mine.map((c) => c.title)).toEqual(['Come to the office', 'Food is ready', 'Visitor waiting']);
    await api().post(`/v1/my/bell/${one.call.id}/reply`).set(bearer(nehaToken)).send({ reply: 'coming' }).expect(200);

    // The warden hears it and sees it on the ring.
    const notes = (await api().get('/v1/notifications').set(bearer(warden)).expect(200)).body.data as NotificationsDTO;
    expect(notes.items[0]).toMatchObject({ kind: 'hostel_bell_reply', title: 'Neha Jain: Coming' });
    const list = (await api().get(`/v1/bell?hostelId=${hostel.id}`).set(bearer(owner.token)).expect(200)).body.data as BellCallDTO[];
    expect(list.find((c) => c.id === one.call.id)!.recipients[0]).toMatchObject({ reply: 'coming' });
    expect(list[0]!.id).toBe(onFloor.call.id);

    // A ring she was not part of is not hers to answer.
    const other = (await api().post('/v1/bell').set(bearer(warden)).send({ hostelId: hostel.id, kind: 'parcel', studentIds: [riya.id] }).expect(201)).body
      .data as RingResultDTO;
    await api().post(`/v1/my/bell/${other.call.id}/reply`).set(bearer(nehaToken)).send({ reply: 'ok' }).expect(404);
  });
});

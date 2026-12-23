import { todayISO, type HostelDTO, type StudentMessMenuDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, login, setupHostel, studentInput } from './helpers';

describe('mess on or off per hostel, menu for tenants', () => {
  it('lets tenants see the menu, and refuses mess work when the hostel has no mess', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    expect(hostel.messEnabled).toBe(true);
    const input = studentInput();
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const tenant = (await login(input.phone as string)).accessToken;

    await api()
      .put(`/v1/hostels/${hostel.id}/mess/menu`)
      .set(bearer(owner.token))
      .send({ days: { mon: { breakfast: 'Poha, tea', lunch: 'Dal, rice', dinner: 'Roti, sabzi' } } })
      .expect(200);
    const seen = (await api().get('/v1/my/mess/menu').set(bearer(tenant)).expect(200)).body.data as StudentMessMenuDTO;
    expect(seen).toMatchObject({ messEnabled: true, hostelName: hostel.name, menu: { days: { mon: { breakfast: 'Poha, tea', dinner: 'Roti, sabzi' } } } });

    const off = (await api().patch(`/v1/hostels/${hostel.id}`).set(bearer(owner.token)).send({ messEnabled: false }).expect(200)).body.data as HostelDTO;
    expect(off.messEnabled).toBe(false);
    expect((await api().put(`/v1/hostels/${hostel.id}/mess/menu`).set(bearer(owner.token)).send({ days: {} }).expect(409)).body.error.code).toBe('MESS_OFF');
    expect((await api().get('/v1/my/mess/menu').set(bearer(tenant)).expect(200)).body.data).toMatchObject({ messEnabled: false, menu: null });
  });
});

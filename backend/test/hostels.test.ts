import type { DashboardSummaryDTO, FloorDTO, HostelSummaryDTO, RoomDTO } from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { address, api, bearer, createOwner, login, setupHostel } from './helpers';

describe('owner onboarding', () => {
  it('creates the business, makes the caller owner, and starts a trial', async () => {
    const owner = await createOwner('Neha Jain');
    const me = await api().get('/v1/auth/me').set(bearer(owner.token)).expect(200);
    const [membership] = me.body.data.memberships;
    expect(membership.role).toBe('owner');
    expect(membership.permissions).toContain('refund.approve');
    expect(me.body.data.user.name).toBe('Neha Jain');

    const org = await api().get('/v1/organization/current').set(bearer(owner.token)).expect(200);
    expect(org.body.data.status).toBe('trial');
    expect(new Date(org.body.data.trialEndsAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('allows only one owned business per person', async () => {
    const owner = await createOwner();
    const res = await api()
      .post('/v1/organization/onboarding')
      .set(bearer(owner.token))
      .send({ name: 'Second Business', ownerName: 'Same Person' })
      .expect(409);
    expect(res.body.error.code).toBe('ALREADY_OWNER');
  });

  it('requires a business before hostel routes work', async () => {
    const session = await login('+919812345678');
    const res = await api().get('/v1/hostels').set(bearer(session.accessToken)).expect(403);
    expect(res.body.error.code).toBe('NO_MEMBERSHIP');
  });
});

describe('hostel inventory', () => {
  it('builds hostel -> floor -> rooms -> beds with readable bed labels', async () => {
    const owner = await createOwner();
    const { hostel, floor, rooms } = await setupHostel(owner.token);

    expect(hostel.code).toBe('SUN');
    expect(hostel.rules).toMatchObject({ feeDueDay: 5, gracePeriodDays: 5, lateFee: { mode: 'none', amount: 0 } });
    expect(rooms.map((r) => r.number)).toEqual(['201', '202', '203']);
    expect(rooms[0]?.beds.map((b) => b.label)).toEqual(['SUN-201-A', 'SUN-201-B']);
    expect(rooms[0]?.beds.every((b) => b.status === 'available')).toBe(true);

    const floors = (await api().get(`/v1/hostels/${hostel.id}/floors`).set(bearer(owner.token)).expect(200)).body
      .data as FloorDTO[];
    expect(floors).toEqual([expect.objectContaining({ id: floor.id, roomCount: 3 })]);

    const list = (await api().get('/v1/hostels').set(bearer(owner.token)).expect(200)).body.data as HostelSummaryDTO[];
    expect(list[0]).toMatchObject({ roomCount: 3, beds: { total: 6, available: 6 }, occupancyPct: 0 });
  });

  it('sorts room numbers naturally and supports dormitories', async () => {
    const owner = await createOwner();
    const { hostel, floor } = await setupHostel(owner.token);
    await api()
      .post(`/v1/hostels/${hostel.id}/rooms`)
      .set(bearer(owner.token))
      .send({ floorId: floor.id, number: '1001', type: 'dormitory', bedCount: 6, monthlyRent: 400_000 })
      .expect(201);
    const missingBeds = await api()
      .post(`/v1/hostels/${hostel.id}/rooms`)
      .set(bearer(owner.token))
      .send({ floorId: floor.id, number: '1002', type: 'dormitory', monthlyRent: 400_000 })
      .expect(400);
    expect(missingBeds.body.error.details[0].path).toBe('bedCount');

    const rooms = (await api().get(`/v1/hostels/${hostel.id}/rooms`).set(bearer(owner.token)).expect(200)).body
      .data as RoomDTO[];
    expect(rooms.map((r) => r.number)).toEqual(['201', '202', '203', '1001']);
    expect(rooms[3]?.beds).toHaveLength(6);
  });

  it('refuses duplicate hostel codes and room numbers', async () => {
    const owner = await createOwner();
    const { hostel, floor } = await setupHostel(owner.token);
    const dupHostel = await api()
      .post('/v1/hostels')
      .set(bearer(owner.token))
      .send({ name: 'Another', code: 'sun', category: 'girls', address })
      .expect(409);
    expect(dupHostel.body.error.code).toBe('HOSTEL_CODE_TAKEN');

    const dupRooms = await api()
      .post(`/v1/hostels/${hostel.id}/rooms/bulk`)
      .set(bearer(owner.token))
      .send({ floorId: floor.id, numbers: ['203', '204'], type: 'single', monthlyRent: 800_000 })
      .expect(409);
    expect(dupRooms.body.error.details.numbers).toEqual(['203']);
  });

  it('updates hostel rules without resetting the ones left out', async () => {
    const owner = await createOwner();
    const { hostel } = await setupHostel(owner.token);
    await api()
      .patch(`/v1/hostels/${hostel.id}`)
      .set(bearer(owner.token))
      .send({ rules: { feeDueDay: 10, lateFee: { mode: 'per_day', amount: 5_000 } } })
      .expect(200);
    const res = await api()
      .patch(`/v1/hostels/${hostel.id}`)
      .set(bearer(owner.token))
      .send({ rules: { lateFee: { amount: 10_000 } } })
      .expect(200);
    expect(res.body.data.rules).toMatchObject({ feeDueDay: 10, gracePeriodDays: 5, lateFee: { mode: 'per_day', amount: 10_000 } });
  });

  it('renaming a room relabels its beds', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const res = await api()
      .patch(`/v1/hostels/${hostel.id}/rooms/${rooms[0]?.id}`)
      .set(bearer(owner.token))
      .send({ number: '201A' })
      .expect(200);
    expect(res.body.data.beds.map((b: { label: string }) => b.label)).toEqual(['SUN-201A-A', 'SUN-201A-B']);
  });

  it('blocks beds for maintenance and reflects it in the dashboard', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const bedId = rooms[0]?.beds[0]?.id;
    await api()
      .patch(`/v1/hostels/${hostel.id}/beds/${bedId}`)
      .set(bearer(owner.token))
      .send({ status: 'maintenance', note: 'Broken frame' })
      .expect(200);

    const dash = (await api().get('/v1/dashboard/summary').set(bearer(owner.token)).expect(200)).body
      .data as DashboardSummaryDTO;
    expect(dash).toMatchObject({ hostelCount: 1, roomCount: 3, beds: { total: 6, available: 5, maintenance: 1 } });
  });
});

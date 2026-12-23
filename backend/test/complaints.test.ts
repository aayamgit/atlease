import {
  todayISO,
  type ComplaintDetailDTO,
  type ComplaintDTO,
  type ComplaintPersonDTO,
  type NotificationsDTO,
  type StaffDTO,
} from '@atlease/shared';
import { describe, expect, it } from 'vitest';
import { api, bearer, createOwner, login, nextPhone, setupHostel, studentInput } from './helpers';

describe('complaints between a tenant and the owner or staff', () => {
  it('sends to the chosen person, notifies each side, and keeps the conversation', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    const addStaff = async (name: string, role: string) => {
      const phone = nextPhone();
      const staff = (await api().post('/v1/staff').set(bearer(owner.token)).send({ name, phone, role, hostelAccess: 'all' }).expect(201)).body.data as StaffDTO;
      return { staff, token: (await login(phone)).accessToken };
    };
    const warden = await addStaff('Sita Warden', 'warden');
    const cook = await addStaff('Ramu Cook', 'mess_staff');
    const input = studentInput({ name: 'Neha Jain' });
    await api()
      .post(`/v1/hostels/${hostel.id}/admissions`)
      .set(bearer(owner.token))
      .send({ student: input, bedId: rooms[0]!.beds[0]!.id, admissionDate: todayISO(), expectedCheckoutDate: '2099-12-31' })
      .expect(201);
    const tenant = (await login(input.phone as string)).accessToken;

    // The tenant can choose the owner or any staff member of the hostel, the owner first.
    const people = (await api().get('/v1/my/complaints/recipients').set(bearer(tenant)).expect(200)).body.data as ComplaintPersonDTO[];
    expect(people[0]!.title).toBe('Owner');
    expect(people.map((p) => p.name)).toEqual(expect.arrayContaining(['Sita Warden', 'Ramu Cook']));

    const created = (
      await api().post('/v1/my/complaints').set(bearer(tenant)).send({ assigneeId: warden.staff.id, category: 'water', text: 'No hot water in 201' }).expect(201)
    ).body.data as ComplaintDetailDTO;
    expect(created).toMatchObject({ status: 'open', category: 'water', assignee: { name: 'Sita Warden' }, messages: [{ from: 'tenant', mine: true }] });

    const notes = (token: string) => api().get('/v1/notifications').set(bearer(token)).expect(200).then((r) => r.body.data as NotificationsDTO);
    const wardenNotes = await notes(warden.token);
    expect(wardenNotes.unread).toBe(1);
    expect(wardenNotes.items[0]).toMatchObject({ kind: 'complaint', title: 'New complaint from Neha Jain', data: { complaintId: created.id } });

    // The cook was not chosen and does not manage complaints: sees nothing.
    expect((await api().get('/v1/complaints').set(bearer(cook.token)).expect(200)).body.data).toEqual([]);
    await api().get(`/v1/complaints/${created.id}`).set(bearer(cook.token)).expect(404);
    // The owner sees every complaint in their hostels.
    expect(((await api().get('/v1/complaints').set(bearer(owner.token)).expect(200)).body.data as ComplaintDTO[]).map((c) => c.id)).toEqual([created.id]);

    // The warden replies: the tenant is told.
    await api().post(`/v1/complaints/${created.id}/messages`).set(bearer(warden.token)).send({ text: 'Plumber is coming at 5 pm' }).expect(200);
    const tenantNotes = await notes(tenant);
    expect(tenantNotes.items[0]).toMatchObject({ title: 'Reply from Sita Warden', body: 'Plumber is coming at 5 pm' });
    const thread = (await api().get(`/v1/my/complaints/${created.id}`).set(bearer(tenant)).expect(200)).body.data as ComplaintDetailDTO;
    expect(thread.messages.map((m) => [m.from, m.mine])).toEqual([
      ['tenant', true],
      ['staff', false],
    ]);

    // Resolved, then the tenant writes again: it opens again.
    await api().post(`/v1/complaints/${created.id}/status`).set(bearer(warden.token)).send({ status: 'resolved' }).expect(200);
    expect((await notes(tenant)).items[0]!.title).toBe('Complaint resolved');
    const reopened = (await api().post(`/v1/my/complaints/${created.id}/messages`).set(bearer(tenant)).send({ text: 'Still cold' }).expect(200)).body
      .data as ComplaintDetailDTO;
    expect(reopened.status).toBe('open');

    // Reading clears the count.
    await api().post('/v1/notifications/read').set(bearer(warden.token)).send({}).expect(204);
    expect((await notes(warden.token)).unread).toBe(0);
    // Another tenant's complaint is not theirs to read.
    await api().post('/v1/my/complaints').set(bearer(tenant)).send({ assigneeId: '000000000000000000000000', category: 'room', text: 'Fan broken' }).expect(400);
  });
});

import type { HostelDTO, LoginResponseDTO, RoomDTO } from '@atlease/shared';
import request from 'supertest';
import { createApp } from '../src/app';

export const TEST_OTP = '1234';
export const SUPER_ADMIN_PHONE = '+919000000001';

const app = createApp();
export const api = () => request(app);
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let counter = Math.floor(Math.random() * 100_000);
/** A fresh valid Indian mobile number in E.164. */
export function nextPhone(): string {
  counter += 1;
  return `+9187${String(counter).padStart(8, '0')}`;
}

export async function login(phone: string): Promise<LoginResponseDTO> {
  await api().post('/v1/auth/otp/request').send({ phone }).expect(200);
  const res = await api()
    .post('/v1/auth/otp/verify')
    .send({ phone, code: TEST_OTP, device: { platform: 'android' } })
    .expect(200);
  return res.body.data as LoginResponseDTO;
}

export interface TestOwner {
  phone: string;
  token: string;
  refreshToken: string;
  organizationId: string;
}

export async function createOwner(name = 'Ravi Sharma'): Promise<TestOwner> {
  const phone = nextPhone();
  const session = await login(phone);
  const res = await api()
    .post('/v1/organization/onboarding')
    .set(bearer(session.accessToken))
    .send({ name: `${name} Hostels`, ownerName: name })
    .expect(201);
  const membership = res.body.data.memberships.find((m: { role: string }) => m.role === 'owner');
  return { phone, token: res.body.data.accessToken, refreshToken: session.refreshToken, organizationId: membership.organization.id };
}

export const address = { line1: '12 MG Road', city: 'Indore', state: 'Madhya Pradesh', pincode: '452001' };

export async function createHostel(
  token: string,
  overrides: Partial<{ name: string; code: string; category: string }> = {},
): Promise<HostelDTO> {
  const res = await api()
    .post('/v1/hostels')
    .set(bearer(token))
    .send({ name: 'Sunrise Boys Hostel', code: 'SUN', category: 'boys', address, ...overrides })
    .expect(201);
  return res.body.data as HostelDTO;
}

/** A hostel with one floor and rooms 201-203 (double, ₹6,500 rent, ₹5,000 caution). */
export async function setupHostel(token: string, overrides: Parameters<typeof createHostel>[1] = {}) {
  const hostel = await createHostel(token, overrides);
  const floor = (
    await api().post(`/v1/hostels/${hostel.id}/floors`).set(bearer(token)).send({ name: 'Floor 2', level: 2 }).expect(201)
  ).body.data;
  const rooms = (
    await api()
      .post(`/v1/hostels/${hostel.id}/rooms/bulk`)
      .set(bearer(token))
      .send({ floorId: floor.id, numbers: ['201', '202', '203'], type: 'double', monthlyRent: 650_000, cautionMoney: 500_000 })
      .expect(201)
  ).body.data as RoomDTO[];
  return { hostel, floor, rooms };
}

export function studentInput(overrides: Record<string, unknown> = {}) {
  return {
    phone: nextPhone(),
    name: 'Aman Verma',
    gender: 'male',
    institution: { name: 'DAVV Indore', course: 'B.Tech', year: '2nd' },
    guardians: [{ name: 'Suresh Verma', relation: 'father', phone: nextPhone() }],
    ...overrides,
  };
}

/** Records a payment made by UPI, cheque... the way the app does: details, then the owner's OTP. */
export async function payOther(token: string, studentId: string, body: Record<string, unknown>) {
  const url = `/v1/students/${studentId}/payments`;
  const asked = await api().post(`${url}/other-request`).set(bearer(token)).send(body).expect(201);
  return api().post(`${url}/other-confirm`).set(bearer(token)).send({ confirmationId: asked.body.data.confirmationId, otp: TEST_OTP }).expect(201);
}

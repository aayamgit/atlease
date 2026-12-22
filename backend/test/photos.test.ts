import { MAX_PHOTOS_BY_CATEGORY, type HostelDTO } from '@atlease/shared';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storage } from '../src/lib/storage';
import { api, bearer, createHostel, createOwner } from './helpers';

/** An in-memory bucket in place of S3 / Spaces. */
const bucket = new Map<string, { body: Buffer; contentType: string }>();

beforeAll(() => {
  vi.spyOn(storage, 'isConfigured').mockReturnValue(true);
  vi.spyOn(storage, 'put').mockImplementation(async (key, body, contentType) => {
    bucket.set(key, { body, contentType });
  });
  vi.spyOn(storage, 'get').mockImplementation(async (key) => {
    const file = bucket.get(key);
    if (!file) throw new Error('missing');
    return { body: Readable.from(file.body), contentType: file.contentType, size: file.body.length };
  });
  vi.spyOn(storage, 'delete').mockImplementation(async (key) => {
    bucket.delete(key);
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

const upload = (token: string, hostelId: string, body: Buffer, type = 'image/jpeg', category = 'exterior') =>
  api().post(`/v1/hostels/${hostelId}/photos?category=${category}`).set(bearer(token)).set('Content-Type', type).send(body);

describe('hostel photos', () => {
  beforeEach(() => bucket.clear());

  it('uploads, lists, streams and deletes a photo', async () => {
    const owner = await createOwner();
    const hostel = await createHostel(owner.token);

    const res = await upload(owner.token, hostel.id, jpeg).expect(201);
    const updated = res.body.data as HostelDTO;
    expect(updated.photos).toHaveLength(1);
    const [photo] = updated.photos;
    expect(photo?.path).toBe(`/v1/hostels/${hostel.id}/photos/${photo?.id}`);
    expect(photo?.category).toBe('exterior');
    expect([...bucket.keys()][0]).toMatch(new RegExp(`^atlease/hostels/${hostel.id}/exterior-${photo?.id}\\.jpg$`));

    const file = await api().get(photo!.path).set(bearer(owner.token)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(file.body as Buffer, jpeg)).toBe(0);

    const listed = await api().get(`/v1/hostels/${hostel.id}`).set(bearer(owner.token)).expect(200);
    expect(listed.body.data.photos).toHaveLength(1);

    const removed = await api().delete(photo!.path).set(bearer(owner.token)).expect(200);
    expect(removed.body.data.photos).toEqual([]);
    expect(bucket.size).toBe(0);
  });

  it('checks the file really is an image', async () => {
    const owner = await createOwner();
    const hostel = await createHostel(owner.token);
    const res = await upload(owner.token, hostel.id, Buffer.from('not an image at all'), 'image/png').expect(400);
    expect(res.body.error.code).toBe('INVALID_PHOTO');
    // A PNG sent as JPEG is stored with its real type.
    const ok = await upload(owner.token, hostel.id, png, 'image/jpeg').expect(201);
    expect([...bucket.values()][0]?.contentType).toBe('image/png');
    expect(ok.body.data.photos).toHaveLength(1);
  });

  it(`keeps photos by category, each up to its own limit`, async () => {
    const owner = await createOwner();
    const hostel = await createHostel(owner.token);
    for (let i = 0; i < MAX_PHOTOS_BY_CATEGORY.office; i += 1) await upload(owner.token, hostel.id, jpeg, 'image/jpeg', 'office').expect(201);
    const res = await upload(owner.token, hostel.id, jpeg, 'image/jpeg', 'office').expect(409);
    expect(res.body.error.code).toBe('TOO_MANY_PHOTOS');

    // Other categories still have room.
    const mess = await upload(owner.token, hostel.id, jpeg, 'image/jpeg', 'mess').expect(201);
    const counts: Record<string, number> = {};
    for (const p of (mess.body.data as HostelDTO).photos) counts[p.category] = (counts[p.category] ?? 0) + 1;
    expect(counts).toEqual({ office: MAX_PHOTOS_BY_CATEGORY.office, mess: 1 });

    // The category is required and must be a known one.
    await upload(owner.token, hostel.id, jpeg, 'image/jpeg', 'garden').expect(400);
    await api().post(`/v1/hostels/${hostel.id}/photos`).set(bearer(owner.token)).set('Content-Type', 'image/jpeg').send(jpeg).expect(400);
  });

  it('keeps photos inside the business', async () => {
    const owner = await createOwner();
    const hostel = await createHostel(owner.token);
    const res = await upload(owner.token, hostel.id, jpeg).expect(201);
    const path = (res.body.data as HostelDTO).photos[0]!.path;

    const stranger = await createOwner('Other Owner');
    await api().get(path).set(bearer(stranger.token)).expect(404);
    await upload(stranger.token, hostel.id, jpeg).expect(404);
  });
});

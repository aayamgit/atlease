import type { InvitePaymentDTO, OrgSiteDTO, PublicSiteDTO } from '@atlease/shared';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { storage } from '../src/lib/storage';
import { Organization } from '../src/models/identity';
import { Hostel, Room } from '../src/models/property';
import { backfillSiteSlugs, ensureSiteSlug, paySiteUrl, slugBase } from '../src/modules/sites/sites.service';
import { api, bearer, createOwner, login, setupHostel, SUPER_ADMIN_PHONE } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('business websites', () => {
  it('makes short addresses from names', () => {
    expect(slugBase('Aashiyana girls hostel')).toBe('aashiyana');
    expect(slugBase("Mahi's Café P.G")).toBe('mahis-cafe-p-g');
    // Only common words, a name in another script, or one of our own addresses.
    expect(slugBase('Girls Hostel')).toBe('girls-hostel');
    expect(slugBase('आशियाना')).toBe('hostel');
    expect(slugBase('Admin Hostel')).toBe('admin-hostel');
    expect(slugBase('x'.repeat(80)).length).toBeLessThanOrEqual(40);
  });

  it('gives every new business its own address, never the same twice', async () => {
    const a = await createOwner();
    const b = await createOwner();
    const slugs = (await Organization.find({ _id: { $in: [a.organizationId, b.organizationId] } }).lean()).map((o) => o.siteSlug);
    expect(slugs.every(Boolean)).toBe(true);
    expect(new Set(slugs).size).toBe(2);

    // Businesses from before this feature get one at start-up; it then stays the same.
    await Organization.updateOne({ _id: a.organizationId }, { $unset: { siteSlug: 1 } });
    await backfillSiteSlugs();
    const again = await ensureSiteSlug(a.organizationId);
    expect(await ensureSiteSlug(a.organizationId)).toBe(again);
  });

  it('shows rooms, prices and photos, and nothing once the business is suspended', async () => {
    const owner = await createOwner();
    const { hostel, rooms } = await setupHostel(owner.token);
    await Room.updateOne({ _id: rooms[0]!.id }, { $set: { monthlyRent: 1_000 } }); // a ₹10 test room
    const photoId = '64b000000000000000000001';
    await Hostel.updateOne({ _id: hostel.id }, { $push: { photos: { _id: photoId, key: 'k', category: 'exterior', contentType: 'image/jpeg', size: 3 } } });
    vi.spyOn(storage, 'get').mockImplementation(async () => ({ body: Readable.from(Buffer.from('abc')), contentType: 'image/jpeg', size: 3 }));

    const slug = await ensureSiteSlug(owner.organizationId);
    const site = (await api().get(`/v1/public/sites/${slug}`).expect(200)).body.data as PublicSiteDTO;
    expect(site.hostels[0]).toMatchObject({ name: hostel.name, photos: [{ id: photoId, category: 'exterior' }] });
    expect(site.hostels[0]!.rooms.every((r) => r.fromRent >= 50_000)).toBe(true);
    const beds = rooms.slice(1).map((r) => r.beds.length);
    expect(site.hostels[0]!.rooms.length).toBeGreaterThan(0);
    expect(site.hostels[0]!.rooms.every((r) => beds.includes(r.seats))).toBe(true);
    expect(JSON.stringify(site)).not.toContain(owner.organizationId);
    await api().get(`/v1/public/sites/${slug}/photos/${photoId}`).expect(200).expect('content-type', /image\/jpeg/);

    // Another business's website does not serve it.
    const other = await ensureSiteSlug((await createOwner()).organizationId);
    await api().get(`/v1/public/sites/${other}/photos/${photoId}`).expect(404);

    await Organization.updateOne({ _id: owner.organizationId }, { $set: { status: 'suspended' } });
    await api().get(`/v1/public/sites/${slug}`).expect(404);
    await api().get(`/v1/public/sites/${slug}/photos/${photoId}`).expect(404);
  });

  it('moves payments to the website only when it opens, and back when the address changes', async () => {
    const owner = await createOwner();
    const taken = await ensureSiteSlug((await createOwner()).organizationId);
    const admin = bearer((await login(SUPER_ADMIN_PHONE)).accessToken);
    const path = `/v1/platform/organizations/${owner.organizationId}/site`;
    await api().get(path).set(bearer(owner.token)).expect(403);
    await api().put(path).set(admin).send({ slug: 'admin' }).expect(400);
    expect((await api().put(path).set(admin).send({ slug: taken }).expect(409)).body.error.code).toBe('SITE_SLUG_TAKEN');
    const renamed = (await api().put(path).set(admin).send({ slug: 'my-place' }).expect(200)).body.data as OrgSiteDTO;
    expect(renamed).toMatchObject({ slug: 'my-place', payOnSite: false });
    expect(new URL(renamed.url).hostname.startsWith('my-place.')).toBe(true);

    vi.stubGlobal('fetch', async () => Promise.reject(new Error('no such host')));
    expect((await api().put(path).set(admin).send({ payOnSite: true }).expect(409)).body.error.code).toBe('SITE_NOT_LIVE');
    expect(await paySiteUrl(owner.organizationId)).toBeNull();

    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { slug: 'my-place' } })));
    await api().put(path).set(admin).send({ payOnSite: true }).expect(200);
    expect(await paySiteUrl(owner.organizationId)).toBe(renamed.url satisfies InvitePaymentDTO['siteUrl']);

    const moved = (await api().put(path).set(admin).send({ slug: 'my-new-place' }).expect(200)).body.data as OrgSiteDTO;
    expect(moved.payOnSite).toBe(false);
    expect(await paySiteUrl(owner.organizationId)).toBeNull();
  });
});

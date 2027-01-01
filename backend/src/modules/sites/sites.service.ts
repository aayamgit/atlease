import {
  siteSlugSchema,
  type OrgSiteDTO,
  type PublicSiteDTO,
  type UpdateOrgSiteInput,
} from '@atlease/shared';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { conflict, notFound } from '../../lib/errors';
import { idOf, isDuplicateKeyError } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Organization } from '../../models/identity';
import { Bed, Hostel, Room } from '../../models/property';

/** Rooms cheaper than this (₹500) are for testing payments and stay off the website. */
const MIN_SHOWN_RENT = 50_000;
const OPEN_STATUSES = ['trial', 'active'] as const;

/** https://www.atlease.co.in -> https://<slug>.atlease.co.in */
export function siteUrl(slug: string): string {
  const url = new URL(env.PUBLIC_WEB_URL);
  return `${url.protocol}//${slug}.${url.host.replace(/^www\./, '')}`;
}

/** "Aashiyana girls hostel" -> "aashiyana": the words every hostel has are left out when a name remains. */
export function slugBase(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const own = words.filter((w) => !/^(the|girls?|boys?|ladies|gents|hostels?|pgs?|paying|guest|house)$/.test(w));
  const pick = (list: string[]) => list.join('-').slice(0, 34).replace(/-+$/, '');
  for (const slug of [pick(own), pick(words), `${pick(words)}-hostel`]) {
    if (siteSlugSchema.safeParse(slug).success) return slug;
  }
  return 'hostel';
}

/** Gives the business a website address if it has none: the name, then name-2, name-3... */
export async function ensureSiteSlug(organizationId: Types.ObjectId | string): Promise<string> {
  const org = await Organization.findById(organizationId).select('name siteSlug').lean();
  if (!org) throw notFound('Organization');
  if (org.siteSlug) return org.siteSlug;
  const base = slugBase(org.name);
  for (let n = 1; n <= 200; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    try {
      const saved = await Organization.findOneAndUpdate(
        { _id: org._id, siteSlug: { $exists: false } },
        { $set: { siteSlug: slug } },
        { returnDocument: 'after' },
      )
        .select('siteSlug')
        .lean();
      if (saved?.siteSlug) return saved.siteSlug;
      // Another request gave it one at the same time.
      const now = await Organization.findById(org._id).select('siteSlug').lean();
      if (now?.siteSlug) return now.siteSlug;
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
    }
  }
  throw new Error(`No free website address for ${idOf(org._id)}`);
}

/** At start-up: websites for businesses made before this feature. */
export async function backfillSiteSlugs(): Promise<void> {
  try {
    // The unique index has to be there first: it is what keeps two businesses off one address.
    await Organization.init();
    for (const org of await Organization.find({ siteSlug: { $exists: false } }).select('_id').lean()) await ensureSiteSlug(org._id);
  } catch (err) {
    logger.error({ err }, 'Could not give website addresses');
  }
}

export async function getOrgSite(organizationId: string): Promise<OrgSiteDTO> {
  const slug = await ensureSiteSlug(organizationId);
  const org = await Organization.findById(organizationId).select('payOnSite').lean();
  return { slug, url: siteUrl(slug), payOnSite: Boolean(org?.payOnSite) };
}

/** The website's own copy of its data, through its own address: proves DNS, certificate and site all work. */
async function siteOpens(slug: string): Promise<boolean> {
  try {
    const res = await fetch(`${siteUrl(slug)}/api/v1/public/sites/${slug}`, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
    const json = (await res.json()) as { data?: { slug?: unknown } };
    return res.ok && json.data?.slug === slug;
  } catch {
    return false;
  }
}

export async function updateOrgSite(organizationId: string, input: UpdateOrgSiteInput): Promise<OrgSiteDTO> {
  const current = await getOrgSite(organizationId);
  const slug = input.slug ?? current.slug;
  // Cashfree approved the old address, not the new one.
  const payOnSite = input.payOnSite ?? (slug === current.slug && current.payOnSite);
  try {
    await Organization.updateOne({ _id: organizationId }, { $set: { siteSlug: slug, ...(slug !== current.slug ? { payOnSite: false } : {}) } });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw conflict('Another business uses this address. Choose another.', 'SITE_SLUG_TAKEN');
    throw err;
  }
  // Payment links move here, so never turn it on for a website that does not open.
  if (payOnSite && !current.payOnSite && !(await siteOpens(slug))) {
    throw conflict(`${siteUrl(slug)} does not open yet, so payments stay on the main website.`, 'SITE_NOT_LIVE');
  }
  await Organization.updateOne({ _id: organizationId }, { $set: { payOnSite } });
  return getOrgSite(organizationId);
}

/** Where a business's tenants pay: its own website once approved, else null (the main website). */
export async function paySiteUrl(organizationId: string): Promise<string | null> {
  const org = await Organization.findById(organizationId).select('siteSlug payOnSite').lean();
  return org?.payOnSite && org.siteSlug ? siteUrl(org.siteSlug) : null;
}

const openOrg = (slug: string) => Organization.findOne({ siteSlug: slug.toLowerCase(), status: { $in: [...OPEN_STATUSES] } });

export async function getPublicSite(slug: string): Promise<PublicSiteDTO> {
  const org = await openOrg(slug).select('name email siteSlug').lean();
  if (!org?.siteSlug) throw notFound('Website');
  const hostels = await Hostel.find({ organizationId: org._id, status: 'active' }).sort({ createdAt: 1 }).lean();
  const rooms = await Room.find({
    organizationId: org._id,
    hostelId: { $in: hostels.map((h) => h._id) },
    status: 'active',
    monthlyRent: { $gte: MIN_SHOWN_RENT },
  })
    .select('hostelId type ac monthlyRent cautionMoney')
    .sort({ monthlyRent: 1 })
    .lean();

  const beds = await Bed.find({ roomId: { $in: rooms.map((r) => r._id) }, deletedAt: null }).select('roomId').lean();
  const seats = new Map<string, number>();
  for (const b of beds) seats.set(idOf(b.roomId), (seats.get(idOf(b.roomId)) ?? 0) + 1);

  return {
    slug: org.siteSlug,
    name: org.name,
    email: org.email ?? hostels.find((h) => h.email)?.email ?? null,
    hostels: hostels.map((h) => {
      const kinds = new Map<string, PublicSiteDTO['hostels'][number]['rooms'][number]>();
      for (const r of rooms.filter((x) => idOf(x.hostelId) === idOf(h._id))) {
        const count = seats.get(idOf(r._id)) ?? 0;
        if (count === 0) continue;
        // By beds, not the room's type: a "double" can have had a third bed added.
        const key = `${count}:${r.ac}`;
        const kind = kinds.get(key);
        // Cheapest first, so the first room of a kind has its lowest rent.
        if (!kind) kinds.set(key, { type: r.type, seats: count, ac: r.ac, fromRent: r.monthlyRent, fromCaution: r.cautionMoney });
        else kind.fromCaution = Math.min(kind.fromCaution, r.cautionMoney);
      }
      return {
        id: idOf(h._id),
        name: h.name,
        unitType: h.unitType,
        category: h.category,
        address: [h.address?.line1, h.address?.line2, h.address?.city, h.address?.state, h.address?.pincode].filter(Boolean).join(', '),
        city: h.address?.city ?? null,
        phones: h.contactPhones?.length ? h.contactPhones : h.contactPhone ? [h.contactPhone] : [],
        messEnabled: h.messEnabled !== false,
        photos: h.photos.map((p) => ({ id: idOf(p._id), category: p.category })),
        rooms: [...kinds.values()].sort((a, b) => a.seats - b.seats),
      };
    }),
  };
}

/** A hostel photo, only while its business's website is open. */
export async function getSitePhoto(slug: string, photoId: string): Promise<{ key: string; contentType: string }> {
  const org = await openOrg(slug).select('_id').lean();
  const hostel = org
    ? await Hostel.findOne({ organizationId: org._id, status: 'active', 'photos._id': photoId }).select('photos').lean()
    : null;
  const photo = hostel?.photos.find((p) => idOf(p._id) === photoId);
  if (!photo) throw notFound('Photo');
  return { key: photo.key, contentType: photo.contentType };
}

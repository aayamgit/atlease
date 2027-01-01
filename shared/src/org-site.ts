import { z } from 'zod';
import type { HostelCategory, HostelPhotoCategory, RoomType, UnitType } from './constants';

/*
 * Every business gets its own public website, e.g. https://aashiyana.atlease.co.in. Its owner puts
 * that address in their own Cashfree account for approval, and tenants pay on it.
 */

/** Addresses that are ours, or that a business could use to look like us. */
export const RESERVED_SITE_SLUGS: ReadonlySet<string> = new Set([
  'www', 'api', 'app', 'admin', 'atlease', 'qwerty', 'mail', 'email', 'smtp', 'ftp', 'cdn', 'static', 'assets', 'status', 'help',
  'support', 'billing', 'pay', 'payment', 'payments', 'login', 'account', 'accounts', 'secure', 'dashboard', 'blog', 'docs', 'dev',
  'test', 'staging', 'sandbox', 'demo', 'site', 'sites', 'ns1', 'ns2',
]);

export const siteSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, 'Use 3 to 40 small letters, numbers or hyphens')
  .refine((s) => !RESERVED_SITE_SLUGS.has(s), 'This address is kept for atLease. Choose another.');

export const updateOrgSiteSchema = z
  .object({
    slug: siteSlugSchema.optional(),
    /** Open payment links on this website. Turned on once Cashfree has approved it. */
    payOnSite: z.boolean().optional(),
  })
  .refine((v) => v.slug !== undefined || v.payOnSite !== undefined, { message: 'Nothing to update' });
export type UpdateOrgSiteInput = z.infer<typeof updateOrgSiteSchema>;

/** A business's website as the admin panel shows it. */
export interface OrgSiteDTO {
  slug: string;
  url: string;
  payOnSite: boolean;
}

/** What anyone can see on a business's website. The phones are the hostel's contact numbers. Nothing about tenants or staff. */
export interface PublicSiteDTO {
  slug: string;
  name: string;
  email: string | null;
  hostels: Array<{
    id: string;
    name: string;
    unitType: UnitType;
    category: HostelCategory;
    address: string;
    city: string | null;
    phones: string[];
    messEnabled: boolean;
    photos: Array<{ id: string; category: HostelPhotoCategory }>;
    /** Kinds of room by how many beds they really have, with the lowest monthly rent and caution money per bed, in paise. */
    rooms: Array<{ type: RoomType; seats: number; ac: boolean; fromRent: number; fromCaution: number }>;
  }>;
}

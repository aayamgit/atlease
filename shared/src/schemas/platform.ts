import { z } from 'zod';
import { ORG_STATUSES } from '../constants';
import { isoDateSchema, paginationSchema } from './common';

export const platformOrgQuerySchema = paginationSchema.extend({
  status: z.enum(ORG_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
});

export const platformUpdateOrgSchema = z
  .object({
    status: z.enum(ORG_STATUSES).optional(),
    trialEndsAt: isoDateSchema.optional(),
    plan: z.string().trim().min(1).max(40).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type PlatformUpdateOrgInput = z.infer<typeof platformUpdateOrgSchema>;

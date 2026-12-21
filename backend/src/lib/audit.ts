import type { Request } from 'express';
import type { Types } from 'mongoose';
import { AuditLog } from '../models/identity';
import { getAuth } from './auth-context';
import { logger } from './logger';

interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: Types.ObjectId | string | undefined;
  meta?: Record<string, unknown> | undefined;
  /** Defaults to the caller's organization. */
  organizationId?: Types.ObjectId | string | undefined;
}

/** Records who did what. A failed write is logged but never fails the request. */
export async function audit(req: Request, entry: AuditEntry): Promise<void> {
  const auth = getAuth(req);
  try {
    await AuditLog.create({
      organizationId: entry.organizationId ?? auth.membership?.organizationId,
      actorUserId: auth.userId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      meta: entry.meta,
      ip: req.clientIp ?? req.ip,
    });
  } catch (err) {
    logger.error({ err, action: entry.action }, 'Failed to write audit log');
  }
}

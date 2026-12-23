/**
 * Tells people that something happened: saves a notification each can see in the app, and pushes
 * it to their phones when push is set up. Never throws; a failure is logged.
 */
import type { NotificationDTO, NotificationsDTO } from '@atlease/shared';
import { Types } from 'mongoose';
import { idOf } from '../../lib/ids';
import { logger } from '../../lib/logger';
import { Notification } from '../../models/complaints';
import { sendPushToUsers } from './push.service';

export interface NotifyInput {
  title: string;
  body: string;
  kind: string;
  data?: Record<string, string>;
  organizationId?: string | Types.ObjectId | null;
}

/** Saves and pushes; says how many phones got the push and whether push is set up at all. */
export async function notify(userIds: Array<string | Types.ObjectId>, input: NotifyInput): Promise<{ sent: number; enabled: boolean }> {
  const users = [...new Set(userIds.map((id) => String(id)))].filter((id) => Types.ObjectId.isValid(id));
  if (users.length === 0) return { sent: 0, enabled: true };
  try {
    await Notification.insertMany(
      users.map((userId) => ({
        userId,
        organizationId: input.organizationId ?? undefined,
        title: input.title,
        body: input.body.slice(0, 500),
        kind: input.kind,
        data: input.data ?? {},
      })),
    );
    const push = await sendPushToUsers(users, { title: input.title, body: input.body.slice(0, 200), data: { kind: input.kind, ...(input.data ?? {}) } });
    return { sent: push.sent, enabled: push.enabled };
  } catch (err) {
    logger.error({ err, kind: input.kind }, 'Notification failed');
    return { sent: 0, enabled: false };
  }
}

/** The latest notifications of a user, with how many are unread. */
export async function listNotifications(userId: string): Promise<NotificationsDTO> {
  const [items, unread] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).limit(60).lean(),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return {
    unread,
    items: items.map(
      (n): NotificationDTO => ({
        id: idOf(n._id),
        title: n.title,
        body: n.body,
        kind: n.kind,
        data: Object.fromEntries(n.data instanceof Map ? n.data : Object.entries(n.data ?? {})),
        read: n.readAt !== null,
        createdAt: n.createdAt.toISOString(),
      }),
    ),
  };
}

export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  await Notification.updateMany(
    { userId, readAt: null, ...(ids?.length ? { _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } } : {}) },
    { $set: { readAt: new Date() } },
  );
}

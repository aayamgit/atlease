import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { DeviceToken } from '../../models/identity';

/** FCM error codes meaning the token will never work again. */
const STALE_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);
const FCM_BATCH_SIZE = 500;

let messaging: Messaging | null | undefined;

function getMessagingClient(): Messaging | null {
  if (messaging !== undefined) return messaging;
  if (!env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    logger.warn('Push notifications are off: FIREBASE_SERVICE_ACCOUNT_BASE64 is not set');
    messaging = null;
    return messaging;
  }
  const serviceAccount = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8'));
  const app = getApps()[0] ?? initializeApp({ credential: cert(serviceAccount) });
  messaging = getMessaging(app);
  return messaging;
}

export interface PushMessage {
  title: string;
  body: string;
  /** FCM data values must be strings. */
  data?: Record<string, string>;
}

export interface PushResult {
  enabled: boolean;
  sent: number;
  failed: number;
}

/** Sends a notification to every registered device of the given users and prunes dead tokens. */
export async function sendPushToUsers(userIds: string[], message: PushMessage): Promise<PushResult> {
  const client = getMessagingClient();
  if (!client) return { enabled: false, sent: 0, failed: 0 };

  const tokens = (await DeviceToken.find({ userId: { $in: userIds } }).select('token').lean()).map((t) => t.token);
  let sent = 0;
  let failed = 0;
  const stale: string[] = [];

  for (let i = 0; i < tokens.length; i += FCM_BATCH_SIZE) {
    const batch = tokens.slice(i, i + FCM_BATCH_SIZE);
    const response = await client.sendEachForMulticast({
      tokens: batch,
      notification: { title: message.title, body: message.body },
      ...(message.data ? { data: message.data } : {}),
      android: { priority: 'high' },
      apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
    });
    sent += response.successCount;
    failed += response.failureCount;
    response.responses.forEach((r, index) => {
      const token = batch[index];
      if (!r.success && token && STALE_TOKEN_CODES.has(r.error?.code ?? '')) stale.push(token);
    });
  }

  if (stale.length > 0) await DeviceToken.deleteMany({ token: { $in: stale } });
  return { enabled: true, sent, failed };
}

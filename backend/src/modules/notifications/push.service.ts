import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import { DeviceToken } from '../../models/identity';
import { apnsReady, sendApns } from './apns';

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
  /**
   * A Hostel Bell ring. On Android it goes as a data-only message so the app's own code
   * (mobile/modules/hostel-bell) always receives it, turns the volume up and rings; it is dropped
   * if the phone cannot get it within a few minutes.
   */
  ring?: boolean;
}

/** The app's loud channel (mobile/src/lib/push.ts). App versions without it show the message the old way. */
const ALERT_CHANNEL = 'atlease_alerts';
const BELL_TTL_MS = 5 * 60_000;

export interface PushResult {
  enabled: boolean;
  sent: number;
  failed: number;
  /** Users with at least one device that took the message. */
  reachedUserIds: string[];
}

/** Sends a notification to every registered device of the given users and prunes dead tokens. */
export async function sendPushToUsers(userIds: string[], message: PushMessage): Promise<PushResult> {
  const client = getMessagingClient();
  if (!client && !apnsReady()) return { enabled: false, sent: 0, failed: 0, reachedUserIds: [] };

  const devices = await DeviceToken.find({ userId: { $in: userIds } }).select('token userId platform').lean();
  const tokens = client ? devices.filter((d) => d.platform !== 'ios').map((t) => t.token) : [];
  const iphones = apnsReady() ? devices.filter((d) => d.platform === 'ios').map((d) => d.token) : [];
  const userOf = new Map(devices.map((t) => [t.token, String(t.userId)]));
  const reached = new Set<string>();
  let sent = 0;
  let failed = 0;
  const stale: string[] = [];

  if (iphones.length > 0) {
    const apple = await sendApns(iphones, { title: message.title, body: message.body, data: message.data, ttlMs: message.ring ? BELL_TTL_MS : undefined });
    sent += apple.sent.length;
    failed += iphones.length - apple.sent.length;
    apple.sent.forEach((t) => reached.add(userOf.get(t) ?? ''));
    stale.push(...apple.stale);
  }

  for (let i = 0; client && i < tokens.length; i += FCM_BATCH_SIZE) {
    const batch = tokens.slice(i, i + FCM_BATCH_SIZE);
    const response = await client.sendEachForMulticast(
      message.ring
        ? {
            tokens: batch,
            // No "notification" part: Android would show it by itself and skip the app's bell code.
            data: { ...message.data, title: message.title, body: message.body },
            android: { priority: 'high', ttl: BELL_TTL_MS },
          }
        : {
            tokens: batch,
            notification: { title: message.title, body: message.body },
            ...(message.data ? { data: message.data } : {}),
            android: { priority: 'high', notification: { channelId: ALERT_CHANNEL, sound: 'atlease_alert' } },
          },
    );
    sent += response.successCount;
    failed += response.failureCount;
    response.responses.forEach((r, index) => {
      const token = batch[index];
      if (r.success && token) reached.add(userOf.get(token) ?? '');
      if (!r.success && token && STALE_TOKEN_CODES.has(r.error?.code ?? '')) stale.push(token);
    });
  }

  if (stale.length > 0) await DeviceToken.deleteMany({ token: { $in: stale } });
  return { enabled: true, sent, failed, reachedUserIds: [...reached].filter(Boolean) };
}

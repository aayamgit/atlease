/**
 * Push notifications: after login the phone asks for permission and sends its token (Firebase's
 * on Android, Apple's on iPhone) to the server, which then pushes payments, complaints and reminders to it. Tapping a notification
 * opens what it is about. App builds without the native module (older dev builds) skip all this.
 */
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { ensureBellChannel } from '../../modules/hostel-bell';
import { api } from './api';

let Notifications: typeof NotificationsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Notifications = require('expo-notifications') as typeof NotificationsModule;
  // Show notifications while the app is open too.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
} catch {
  Notifications = null;
}

/** Also used by the server (push.service.ts). Android keeps a channel's sound for good: a new sound needs a new id. */
const ALERT_CHANNEL = 'atlease_alerts';

let currentToken: string | null = null;


/** Asks for permission once and registers this phone with the server. Never throws. */
export async function registerForPush(): Promise<void> {
  if (!Notifications || Platform.OS === 'web') return;
  try {
    if (Platform.OS === 'android') {
      // Pops up on the screen with our own loud tone; it still follows the phone's volume and silent mode.
      await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
        name: 'Payments and alerts',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'atlease_alert.wav',
        enableVibrate: true,
        vibrationPattern: [0, 400, 200, 400, 200, 400],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        lightColor: '#FCD34D',
      });
      // The quiet channel of older versions.
      await Notifications.deleteNotificationChannelAsync('default').catch(() => undefined);
      // Hostel Bell rings through the app's own native code (modules/hostel-bell).
      ensureBellChannel();
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const token = String((await Notifications.getDevicePushTokenAsync()).data);
    if (!token || token === currentToken) return;
    await api.post('/v1/me/push-tokens', { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
    currentToken = token;
  } catch {
    // No Google Play services, no network, or the user said no: the in-app list still works.
  }
}

/** Stops pushes to this phone (on log out). Never throws. */
export async function unregisterPush(): Promise<void> {
  const token = currentToken;
  currentToken = null;
  if (token) await api.delete(`/v1/me/push-tokens/${encodeURIComponent(token)}`).catch(() => undefined);
}

/** Calls `onOpen` with a notification's data when the user taps it. Returns a function that stops listening. */
export function onNotificationTap(onOpen: (data: Record<string, string>) => void): () => void {
  if (!Notifications) return () => undefined;
  const toData = (raw: unknown) =>
    Object.fromEntries(Object.entries((raw ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
  // The tap that opened the app from closed.
  void Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response) onOpen(toData(response.notification.request.content.data));
    })
    .catch(() => undefined);
  try {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => onOpen(toData(response.notification.request.content.data)));
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

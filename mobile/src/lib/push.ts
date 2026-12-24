/**
 * Push notifications: after login the phone asks for permission and sends its Firebase token to
 * the server, which then pushes payments, complaints and reminders to it. Tapping a notification
 * opens what it is about. App builds without the native module (older dev builds) skip all this.
 */
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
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

let currentToken: string | null = null;

/** Must match the server (backend/src/modules/notifications/push.service.ts). */
const BELL_CHANNEL = 'hostel_bell';

/** Asks for permission once and registers this phone with the server. Never throws. */
export async function registerForPush(): Promise<void> {
  if (!Notifications || Platform.OS === 'web') return;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'atLease',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#FCD34D',
      });
      // Hostel Bell: alarm sound, so it rings even when the phone is on silent or vibrate.
      await Notifications.setNotificationChannelAsync(BELL_CHANNEL, {
        name: 'Hostel Bell',
        description: 'When the warden or owner calls you from the office',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'hostel_bell.wav',
        audioAttributes: {
          usage: Notifications.AndroidAudioUsage.ALARM,
          contentType: Notifications.AndroidAudioContentType.SONIFICATION,
          flags: { enforceAudibility: true, requestHardwareAudioVideoSynchronization: false },
        },
        vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800],
        enableVibrate: true,
        bypassDnd: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        lightColor: '#FCD34D',
      });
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

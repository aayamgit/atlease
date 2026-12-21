import Constants from 'expo-constants';
import { Platform } from 'react-native';

const DEV_API_PORT = 4000;

/**
 * Where the backend lives. Set EXPO_PUBLIC_API_URL in mobile/.env for real builds.
 * In development the app talks to the backend on the computer running `expo start`,
 * which works for emulators and for phones on the same Wi-Fi.
 */
function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, '');
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  if (__DEV__ && devHost) return `http://${devHost}:${DEV_API_PORT}`;
  return Platform.OS === 'android' ? `http://10.0.2.2:${DEV_API_PORT}` : `http://localhost:${DEV_API_PORT}`;
}

export const API_URL = resolveApiUrl();
export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';

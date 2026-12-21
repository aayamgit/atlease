import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const REFRESH_TOKEN_KEY = 'atlease.refreshToken';

// The refresh token lives in the Keychain (iOS) / Keystore (Android).
// The browser preview has no secure store, so it falls back to localStorage there.
const webStorage = () => (Platform.OS === 'web' ? globalThis.localStorage : undefined);

export async function getRefreshToken(): Promise<string | null> {
  const web = webStorage();
  if (web) return web.getItem(REFRESH_TOKEN_KEY);
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function setRefreshToken(token: string): Promise<void> {
  const web = webStorage();
  if (web) {
    web.setItem(REFRESH_TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearRefreshToken(): Promise<void> {
  const web = webStorage();
  if (web) {
    web.removeItem(REFRESH_TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}

/**
 * Native helpers built into the Android app (modules/hostel-bell): the loud Hostel Bell and
 * Google Play in-app updates. Older builds and other platforms lack them, so every call is optional.
 */
import { requireOptionalNativeModule } from 'expo';

interface HostelBellNative {
  ensureChannel(): void;
  stop(): void;
  checkForUpdate(): Promise<{ available: boolean; versionCode: number | null }>;
  startUpdate(): Promise<boolean>;
}

const native = requireOptionalNativeModule<HostelBellNative>('HostelBell');

/** Makes the loud bell channel (so it shows in the phone's settings). */
export function ensureBellChannel(): void {
  try {
    native?.ensureChannel();
  } catch {
    // Older build: nothing to set up.
  }
}

/** Silences a ringing bell and puts the phone's volume back. */
export function stopBell(): void {
  try {
    native?.stop();
  } catch {
    // Nothing ringing.
  }
}

/** True when Google Play has a newer version of the app. Never throws. */
export async function updateAvailable(): Promise<boolean> {
  if (!native) return false;
  try {
    return (await native.checkForUpdate()).available;
  } catch {
    return false;
  }
}

/** Opens Google Play's update screen. Never throws. */
export async function startUpdate(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.startUpdate();
  } catch {
    return false;
  }
}

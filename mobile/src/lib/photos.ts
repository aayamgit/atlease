import type { HostelDTO, HostelPhotoCategory, StaffDocumentKind, StudentDocumentKind } from '@atlease/shared';
import { Alert, Linking } from 'react-native';
import { api, getAccessToken } from './api';
import { API_URL } from './config';

/**
 * Photo picking, shrinking and uploading. The picker and the resizer are native modules that are
 * only in app builds made after they were added, so they are loaded on first use: an older build
 * gets a clear message instead of a crash.
 */
export class PhotosUnavailableError extends Error {
  constructor() {
    super('Adding photos needs the latest version of the app. Please update the app and try again.');
    this.name = 'PhotosUnavailableError';
  }
}

/**
 * Photos are compressed on the phone before upload: longest side at most MAX_SIDE pixels, JPEG at
 * JPEG_QUALITY. A 12 MP camera photo (3-6 MB) becomes roughly 150-300 KB.
 */
const MAX_SIDE = 1280;
const JPEG_QUALITY = 0.7;

/** Asks where the photo comes from. Resolves null if the user backs out. */
function askSource(): Promise<'camera' | 'gallery' | null> {
  return new Promise((resolve) => {
    Alert.alert(
      'Add photo',
      'Take a new photo or choose one from the gallery.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: 'Gallery', onPress: () => resolve('gallery') },
        { text: 'Camera', onPress: () => resolve('camera') },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/**
 * Lets the user take a photo with the camera or choose up to `limit` from the gallery.
 * Returns local file uris (empty if they backed out).
 */
export async function pickPhotos(limit: number): Promise<string[]> {
  let ImagePicker: typeof import('expo-image-picker');
  try {
    ImagePicker = await import('expo-image-picker');
  } catch {
    throw new PhotosUnavailableError();
  }
  const source = await askSource();
  if (!source) return [];

  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Camera not allowed',
        'Allow the camera for atLease in your phone settings to take photos.',
        permission.canAskAgain
          ? [{ text: 'OK' }]
          : [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open settings', onPress: () => void Linking.openSettings() },
            ],
      );
      return [];
    }
    const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    if (shot.canceled) return [];
    return shot.assets.slice(0, 1).map((a) => a.uri);
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: Math.max(1, limit),
    orderedSelection: true,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.slice(0, limit).map((a) => a.uri);
}

/** Compresses a photo: at most MAX_SIDE pixels on its longest side, saved as JPEG. */
async function shrink(uri: string): Promise<string> {
  let manipulator: typeof import('expo-image-manipulator');
  try {
    manipulator = await import('expo-image-manipulator');
  } catch {
    throw new PhotosUnavailableError();
  }
  const context = manipulator.ImageManipulator.manipulate(uri);
  const original = await context.renderAsync();
  const scale = Math.min(1, MAX_SIDE / Math.max(original.width, original.height));
  if (scale < 1) context.resize({ width: Math.round(original.width * scale) });
  const image = scale < 1 ? await context.renderAsync() : original;
  const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: manipulator.SaveFormat.JPEG });
  return saved.uri;
}

export async function uploadHostelPhoto(hostelId: string, uri: string, category: HostelPhotoCategory): Promise<HostelDTO> {
  const small = await shrink(uri);
  return api.upload<HostelDTO>(`/v1/hostels/${hostelId}/photos?category=${category}`, small, 'image/jpeg');
}

/**
 * Uploads photos one by one. Returns how many failed, so the caller can tell the user;
 * the hostel itself is already saved.
 */
export async function uploadHostelPhotos(
  hostelId: string,
  photos: ReadonlyArray<{ uri: string; category: HostelPhotoCategory }>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ failed: number; error: unknown }> {
  let failed = 0;
  let error: unknown = null;
  for (const [i, photo] of photos.entries()) {
    onProgress?.(i, photos.length);
    try {
      await uploadHostelPhoto(hostelId, photo.uri, photo.category);
    } catch (err) {
      failed += 1;
      error ??= err;
    }
  }
  onProgress?.(photos.length, photos.length);
  return { failed, error };
}

/** Uploads a tenant's photo or ID paper (compressed like hostel photos). */
export async function uploadStudentDocument(studentId: string, kind: StudentDocumentKind, uri: string) {
  const small = await shrink(uri);
  return api.upload(`/v1/students/${studentId}/documents?kind=${kind}`, small, 'image/jpeg');
}

/** Uploads a staff member's photo or Aadhaar (compressed). */
export async function uploadStaffDocument(staffId: string, kind: StaffDocumentKind, uri: string) {
  const small = await shrink(uri);
  return api.upload(`/v1/staff/${staffId}/documents?kind=${kind}`, small, 'image/jpeg');
}

/** Image source for a stored hostel photo (the API streams it to signed-in users). */
export function hostelPhotoSource(path: string) {
  const token = getAccessToken();
  return { uri: `${API_URL}${path}`, headers: token ? { Authorization: `Bearer ${token}` } : undefined, cacheKey: path };
}

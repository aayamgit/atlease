import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type PhotoSource = 'camera' | 'gallery';

/*
 * "Camera or gallery?" as a sheet from the bottom, in the app's look. `askPhotoSource()` can be
 * called from anywhere (e.g. lib/photos); the one <PhotoSourceSheet /> in the root layout shows it.
 */
let open: ((resolve: (s: PhotoSource | null) => void) => void) | null = null;

export function askPhotoSource(): Promise<PhotoSource | null> {
  return new Promise((resolve) => {
    if (!open) resolve('gallery');
    else open(resolve);
  });
}

const icon = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

const OPTIONS: ReadonlyArray<{ source: PhotoSource; title: string; hint: string; icon: SymbolViewProps['name'] }> = [
  { source: 'camera', title: 'Camera', hint: 'Take a new photo', icon: icon('camera.fill', 'photo_camera') },
  { source: 'gallery', title: 'Gallery', hint: 'Choose from phone', icon: icon('photo.on.rectangle', 'photo_library') },
];

export function PhotoSourceSheet() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [pending, setPending] = useState<((s: PhotoSource | null) => void) | null>(null);

  useEffect(() => {
    open = (resolve) => setPending(() => resolve);
    return () => {
      open = null;
    };
  }, []);

  const finish = (s: PhotoSource | null) => {
    pending?.(s);
    setPending(null);
  };

  return (
    <Modal visible={pending !== null} transparent animationType="slide" onRequestClose={() => finish(null)} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={() => finish(null)} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + Spacing.lg }]}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <AppText variant="heading">Add photo</AppText>
        <View style={styles.row}>
          {OPTIONS.map((o) => (
            <Pressable
              key={o.source}
              accessibilityRole="button"
              accessibilityLabel={o.title}
              onPress={() => finish(o.source)}
              style={({ pressed }) => [styles.tile, { backgroundColor: theme.background, borderColor: theme.border }, pressed && styles.pressed]}>
              <View style={[styles.iconCircle, { backgroundColor: theme.primary }]}>
                <SymbolView name={o.icon} size={30} tintColor={theme.onPrimary} />
              </View>
              <AppText variant="subheading">{o.title}</AppText>
              <AppText variant="caption" color="textSecondary">
                {o.hint}
              </AppText>
            </Pressable>
          ))}
        </View>
        <Pressable accessibilityRole="button" onPress={() => finish(null)} style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
          <AppText variant="subheading" color="textSecondary">
            Cancel
          </AppText>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.lg,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  row: { flexDirection: 'row', gap: Spacing.md },
  tile: { flex: 1, alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: Radius.lg, paddingVertical: Spacing.lg },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  cancel: { alignItems: 'center', paddingVertical: Spacing.sm },
  pressed: { opacity: 0.7 },
});

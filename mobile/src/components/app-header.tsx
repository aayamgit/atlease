import { Image } from 'expo-image';
import { router, useCanGoBack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/providers/auth-provider';

export const HEADER_NAVY = '#1F2266';

/**
 * The navy bar at the top of every inner screen, on one line:
 *   ← [logo] Page title               [right]
 * with an optional subtitle under it.
 */
export function AppHeader({
  title,
  subtitle,
  back,
  right,
  brandRight,
  subtitleIcon = true,
  overlap = false,
}: {
  title?: string | undefined;
  subtitle?: string | null | undefined;
  /** Back arrow: shown by default; false hides it. */
  back?: boolean | undefined;
  /** Next to the title, e.g. a settings button. */
  right?: ReactNode;
  /** Next to the brand line, e.g. "Edit". */
  brandRight?: ReactNode;
  /** Show a location pin before the subtitle. */
  subtitleIcon?: boolean;
  /** Leave room at the bottom for a card that overlaps the bar. */
  overlap?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { membership } = useAuth();
  const canGoBack = useCanGoBack();
  // Every inner screen has a back arrow (to the previous screen, or home). Only the student app's
  // tabs and screens with nothing behind them leave it out, by passing back={false}.
  const showBack = back ?? (membership?.role !== 'student' || canGoBack);
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 12, paddingBottom: overlap ? 64 : 20 }]}>
      <StatusBar style="light" />
      <View pointerEvents="none" style={styles.ring} />
      <View style={styles.inner}>
        <View style={styles.titleRow}>
          {showBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
              <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }} size={24} tintColor="#FFFFFF" />
            </Pressable>
          ) : null}
          <Image source={require('@/assets/images/splash-icon.png')} style={styles.logo} contentFit="contain" accessibilityLabel="atLease" />
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title ?? 'atLease'}
          </Text>
          {right}
          {brandRight}
        </View>

        {subtitle ? (
          <View style={styles.subtitleRow}>
            {subtitleIcon ? (
              <SymbolView name={{ ios: 'mappin.circle.fill', android: 'location_on', web: 'location_on' }} size={20} tintColor="#FFFFFF" />
            ) : null}
            <Text style={styles.subtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** White icon + label link for the navbar, e.g. "✎ Edit". */
export function HeaderLink({ label, icon, onPress }: { label: string; icon: { ios: string; android: string }; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={onPress} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <SymbolView name={{ ios: icon.ios, android: icon.android, web: icon.android } as never} size={20} tintColor="#FFFFFF" />
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: HEADER_NAVY,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
  },
  ring: {
    position: 'absolute',
    right: -90,
    top: -60,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 34 },
  title: { flex: 1, color: '#FFFFFF', fontSize: 21, fontWeight: '700', letterSpacing: -0.2 },
  logo: { width: 22, height: 25 },
  subtitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 },
  subtitle: { flex: 1, color: 'rgba(255,255,255,0.92)', fontSize: 15, lineHeight: 21 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  linkText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});

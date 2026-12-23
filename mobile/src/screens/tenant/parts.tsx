import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Shared pieces of the tenant details screen. */

export const NAVY = '#1F2266';

export const sym = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

export const call = (phone: string) => void Linking.openURL(`tel:${phone}`);

/** "ASYN-101-A" -> { room: "101", bed: "A" }. */
export function roomAndBed(label: string | null): { room: string; bed: string } | null {
  if (!label) return null;
  const parts = label.split('-');
  if (parts.length < 3) return null;
  const bed = parts.pop() ?? '';
  return { room: parts.slice(1).join('-'), bed };
}

/** "ASYN-101-A" → "101-A": the room and bed without the hostel code, for lists and cards. */
export function bedShort(label: string | null | undefined): string | null {
  if (!label) return null;
  const parts = label.split('-');
  return parts.length >= 3 ? parts.slice(1).join('-') : label;
}

/** A white rounded card with an optional navy heading and something on its right. */
export function Panel({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: theme.surface }]}>
      {title || right ? (
        <View style={styles.panelHead}>
          {title ? (
            <AppText variant="heading" style={[styles.panelTitle, { color: NAVY }]}>
              {title}
            </AppText>
          ) : null}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** A row inside a panel: icon, text, and something on the right; a line between rows. */
export function IconRow({
  icon,
  children,
  right,
  first,
  onPress,
}: {
  icon: SymbolViewProps['name'];
  children: ReactNode;
  right?: ReactNode;
  first?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const body = (
    <>
      <SymbolView name={icon} size={26} tintColor={NAVY} />
      <View style={styles.rowText}>{children}</View>
      {right}
    </>
  );
  const style = [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }];
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [...style, pressed && styles.pressed]}>
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}

/** Round light-blue phone button. */
export function CallButton({ phone, label }: { phone: string; label: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Call ${label}`}
      hitSlop={6}
      onPress={() => call(phone)}
      style={({ pressed }) => [styles.callBtn, { backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
      <SymbolView name={sym('phone.fill', 'call')} size={20} tintColor={NAVY} />
    </Pressable>
  );
}

/** Small coloured pill, e.g. an amount or a count. */
export function Pill({ label, fg, bg }: { label: string; fg: string; bg: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <AppText variant="label" style={{ color: fg }}>
        {label}
      </AppText>
    </View>
  );
}

/** Label over a value, for side-by-side figures. */
export function Figure({ label, value, divider }: { label: string; value: string; divider?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.figure, divider && { borderLeftWidth: 1, borderLeftColor: theme.border, paddingLeft: Spacing.md }]}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <AppText variant="subheading" style={styles.figureValue}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 18, padding: Spacing.lg, gap: Spacing.sm },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  panelTitle: { fontSize: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  rowText: { flex: 1, gap: 2 },
  callBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pill: { borderRadius: Radius.pill, paddingHorizontal: Spacing.md, paddingVertical: 4 },
  figure: { flex: 1, gap: 4 },
  figureValue: { fontSize: 17, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});

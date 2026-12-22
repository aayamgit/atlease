import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useHostels } from '@/lib/queries';

/** Two or more tabs inside a screen, e.g. "Menu | Today's meals". */
export function Segments<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.segments, { backgroundColor: theme.surfaceMuted }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, active && { backgroundColor: theme.primary }]}>
            <AppText variant="label" style={{ color: active ? theme.onPrimary : theme.textSecondary }}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The hostel a daily screen works on: the first one by default, chips to switch when there are several. */
export function useHostelChoice() {
  const hostels = useHostels();
  const [chosen, setChosen] = useState<string | null>(null);
  const list = hostels.data ?? [];
  const hostelId = chosen ?? list[0]?.id ?? null;
  return { hostels: list, hostelId, setHostelId: setChosen, loading: hostels.isLoading };
}

export function HostelChips({
  hostels,
  value,
  onChange,
}: {
  hostels: readonly { id: string; name: string }[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const theme = useTheme();
  if (hostels.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {hostels.map((h) => {
        const active = h.id === value;
        return (
          <Pressable
            key={h.id}
            onPress={() => onChange(h.id)}
            style={[styles.chip, { borderColor: active ? theme.primary : theme.border, backgroundColor: active ? theme.primarySoft : theme.surface }]}>
            <AppText variant="label" color={active ? 'primary' : 'text'}>
              {h.name}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  segments: { flexDirection: 'row', borderRadius: Radius.md, padding: 4, gap: 4 },
  segment: { flex: 1, alignItems: 'center', paddingVertical: Spacing.sm + 2, borderRadius: Radius.sm },
  chips: { gap: Spacing.sm },
  chip: { borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
});

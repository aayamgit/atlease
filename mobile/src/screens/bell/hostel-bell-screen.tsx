import { BELL_REPLY_LABELS, type BellCallDTO, type BellReply } from '@atlease/shared';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { HEADER_NAVY } from '@/components/app-header';
import { RingSheet, type RingTarget } from '@/components/ring-sheet';
import { AppText, EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useBellCalls } from '@/lib/bell';
import { timeAgo } from '@/lib/complaints';
import { useFloors, useHostels } from '@/lib/queries';
import { bedShort, sym } from '../tenant/parts';

const REPLY_TONE: Record<BellReply | 'none', { bg: string; fg: string; label: string }> = {
  coming: { bg: '#DCFCE7', fg: '#15803D', label: BELL_REPLY_LABELS.coming },
  ok: { bg: '#DFE6FC', fg: '#1F2266', label: BELL_REPLY_LABELS.ok },
  busy: { bg: '#FDE4E4', fg: '#B91C1C', label: BELL_REPLY_LABELS.busy },
  none: { bg: '#F2F4F9', fg: '#6A6E8A', label: 'No answer yet' },
};

function Pill({ tone }: { tone: keyof typeof REPLY_TONE }) {
  const t = REPLY_TONE[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <Text style={[styles.pillText, { color: t.fg }]}>{t.label}</Text>
    </View>
  );
}

/** One ring: why, when, by whom, and each tenant's answer (open to see names). */
function CallRow({ c }: { c: BellCallDTO }) {
  const theme = useTheme();
  const [open, setOpen] = useState(c.recipients.length === 1);
  const count = (r: BellReply) => c.recipients.filter((x) => x.reply === r).length;
  const waiting = c.recipients.filter((x) => !x.reply).length;
  const one = c.recipients.length === 1 ? c.recipients[0] : null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => setOpen((v) => !v)}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.surface }, pressed && styles.pressed]}>
      <View style={styles.rowTop}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          🔔 {c.title}
        </Text>
        <Text style={[styles.time, { color: theme.textSecondary }]}>{timeAgo(c.createdAt)}</Text>
      </View>
      {c.message && c.kind !== 'custom' ? <Text style={[styles.note, { color: theme.textSecondary }]}>{c.message}</Text> : null}
      <Text style={[styles.meta, { color: theme.primary }]} numberOfLines={1}>
        {one ? `${one.name}${one.bedLabel ? ` · ${bedShort(one.bedLabel)}` : ''}` : `${c.recipients.length} tenants`} · by {c.fromName}
      </Text>
      {one ? (
        <View style={styles.pills}>
          <Pill tone={one.reply ?? 'none'} />
          {!one.rang ? <Text style={[styles.noApp, { color: theme.warning }]}>Phone did not ring (no app)</Text> : null}
        </View>
      ) : (
        <View style={styles.pills}>
          {count('coming') ? <Text style={[styles.tally, { color: '#15803D' }]}>Coming {count('coming')}</Text> : null}
          {count('ok') ? <Text style={[styles.tally, { color: HEADER_NAVY }]}>OK {count('ok')}</Text> : null}
          {count('busy') ? <Text style={[styles.tally, { color: '#B91C1C' }]}>Not available {count('busy')}</Text> : null}
          {waiting ? <Text style={[styles.tally, { color: theme.textSecondary }]}>No answer {waiting}</Text> : null}
        </View>
      )}
      {open && !one ? (
        <View style={[styles.people, { borderTopColor: theme.border }]}>
          {c.recipients.map((r) => (
            <View key={r.studentId} style={styles.person}>
              <Text style={styles.personName} numberOfLines={1}>
                {r.name}
                {r.bedLabel ? <Text style={{ color: theme.textSecondary }}> · {bedShort(r.bedLabel)}</Text> : null}
              </Text>
              {!r.rang && !r.reply ? <Text style={[styles.noApp, { color: theme.warning }]}>no app</Text> : null}
              <Pill tone={r.reply ?? 'none'} />
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, { borderColor: active ? HEADER_NAVY : theme.border, backgroundColor: active ? HEADER_NAVY : theme.surface }]}>
      <Text style={[styles.chipText, { color: active ? '#FFFFFF' : HEADER_NAVY }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Hostel Bell for the owner and staff: ring the whole hostel or one floor from the office, and see
 * who is coming. One tenant is rung from their profile or the Tenants list.
 */
export default function HostelBellScreen() {
  const theme = useTheme();
  const hostels = useHostels().data ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const hostelId = picked ?? hostels[0]?.id ?? null;
  const hostel = hostels.find((h) => h.id === hostelId);
  const floors = [...(useFloors(hostelId ?? '').data ?? [])].sort((a, b) => a.level - b.level);
  const calls = useBellCalls(hostelId);
  const [target, setTarget] = useState<RingTarget | null>(null);
  const list = calls.data ?? [];

  return (
    <Screen title="Hostel Bell" refreshing={calls.isRefetching} onRefresh={() => void calls.refetch()}>
      {hostels.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {hostels.map((h) => (
            <Chip key={h.id} label={h.name} active={h.id === hostelId} onPress={() => setPicked(h.id)} />
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <SymbolView name={sym('bell.and.waves.left.and.right.fill', 'notifications_active')} size={30} tintColor="#FCD34D" />
          <View style={styles.flex}>
            <Text style={styles.heroTitle}>Call tenants from the office</Text>
            <Text style={styles.heroText}>Their phone rings loudly, even on silent. They answer Coming, OK or Not available.</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!hostelId}
          onPress={() => hostelId && setTarget({ hostelId, who: `all tenants${hostels.length > 1 && hostel ? ` of ${hostel.name}` : ''}` })}
          style={({ pressed }) => [styles.ringAll, pressed && styles.pressed]}>
          <Text style={styles.ringAllText}>🔔  Ring all tenants</Text>
        </Pressable>
        {floors.length > 1 ? (
          <View style={styles.floorBlock}>
            <Text style={styles.floorLabel}>Or ring one floor</Text>
            <View style={styles.floorRow}>
              {floors.map((f) => {
                const name = f.block ? `${f.block} · ${f.name}` : f.name;
                return (
                  <Pressable
                    key={f.id}
                    accessibilityRole="button"
                    onPress={() => hostelId && setTarget({ hostelId, who: `everyone on ${name}`, floorId: f.id })}
                    style={({ pressed }) => [styles.floorBtn, pressed && styles.pressed]}>
                    <Text style={styles.floorText}>{name}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        <Text style={styles.heroHint}>To ring one tenant, open them in Tenants and tap the bell.</Text>
      </View>

      <AppText variant="subheading">Recent rings</AppText>
      {calls.isLoading ? (
        <LoadingState />
      ) : calls.error ? (
        <ErrorState error={calls.error} onRetry={() => void calls.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title="No rings yet" message="When you ring tenants, their answers show here." />
      ) : (
        <View style={[styles.list, { backgroundColor: theme.background }]}>
          {list.map((c) => (
            <CallRow key={c.id} c={c} />
          ))}
        </View>
      )}
      <RingSheet target={target} onClose={() => setTarget(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  chipRow: { gap: Spacing.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: '700' },
  hero: { backgroundColor: HEADER_NAVY, borderRadius: 18, padding: Spacing.lg, gap: Spacing.md },
  heroTop: { flexDirection: 'row', gap: Spacing.md, alignItems: 'center' },
  heroTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  heroText: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  ringAll: { backgroundColor: '#FCD34D', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  ringAllText: { color: HEADER_NAVY, fontSize: 17, fontWeight: '800' },
  floorBlock: { gap: Spacing.sm },
  floorLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '700' },
  floorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  floorBtn: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  floorText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  heroHint: { color: 'rgba(255,255,255,0.65)', fontSize: 12 },
  list: { gap: Spacing.sm },
  row: {
    borderRadius: 14,
    padding: Spacing.md,
    gap: 4,
    shadowColor: HEADER_NAVY,
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
  time: { fontSize: 11 },
  note: { fontSize: 13 },
  meta: { fontSize: 12, fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm, marginTop: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '800' },
  tally: { fontSize: 12, fontWeight: '800' },
  noApp: { fontSize: 11, fontWeight: '700' },
  people: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: Spacing.sm, paddingTop: Spacing.sm, gap: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  personName: { flex: 1, fontSize: 14, fontWeight: '700', color: HEADER_NAVY },
});

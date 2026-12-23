import { COMPLAINT_CATEGORY_LABELS, type ComplaintDTO, type ComplaintStatus } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HEADER_NAVY } from '@/components/app-header';
import { Segments } from '@/components/segments';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { timeAgo, useComplaints } from '@/lib/complaints';
import { bedShort } from '../tenant/parts';

/** One complaint in a list: who, what about, the last message and when. */
export function ComplaintRow({ c, href, showTenant }: { c: ComplaintDTO; href: string; showTenant: boolean }) {
  const theme = useTheme();
  const resolved = c.status === 'resolved';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(href as never)}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.surface }, pressed && styles.pressed]}>
      <View style={styles.top}>
        <Text style={styles.title} numberOfLines={1}>
          {showTenant ? `${c.tenant.name}${c.tenant.bedLabel ? ` · ${bedShort(c.tenant.bedLabel)}` : ''}` : `To ${c.assignee.name}`}
        </Text>
        <View style={[styles.pill, { backgroundColor: resolved ? '#DCFCE7' : '#FEF3C7' }]}>
          <Text style={[styles.pillText, { color: resolved ? '#15803D' : '#92400E' }]}>{resolved ? 'Resolved' : 'Open'}</Text>
        </View>
      </View>
      <Text style={[styles.meta, { color: theme.primary }]} numberOfLines={1}>
        {COMPLAINT_CATEGORY_LABELS[c.category]}
        {showTenant ? ` · to ${c.assignee.name}` : ` · ${c.assignee.title}`}
      </Text>
      <Text style={[styles.last, { color: theme.textSecondary }]} numberOfLines={2}>
        {c.lastMessage.from === 'staff' ? 'Hostel: ' : ''}
        {c.lastMessage.text}
      </Text>
      <Text style={[styles.time, { color: theme.textSecondary }]}>{timeAgo(c.lastMessage.at)}</Text>
    </Pressable>
  );
}

/** Owner and staff: complaints sent to them (or all in their hostels), open first. */
export default function ComplaintsListScreen({ base }: { base: '/owner' | '/staff' }) {
  const [status, setStatus] = useState<ComplaintStatus>('open');
  const query = useComplaints(false, status);
  const list = query.data ?? [];

  return (
    <Screen title="Complaints" refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <Segments
        options={[
          { value: 'open', label: 'Open' },
          { value: 'resolved', label: 'Resolved' },
        ]}
        value={status}
        onChange={setStatus}
      />
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title={status === 'open' ? 'No open complaints' : 'Nothing resolved yet'}
          message="Tenants raise complaints from their app. You get a notification for each one."
        />
      ) : (
        <View style={styles.list}>
          {list.map((c) => (
            <ComplaintRow key={c.id} c={c} href={`${base}/complaint/${c.id}`} showTenant />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  list: { gap: Spacing.sm },
  row: {
    borderRadius: 14,
    padding: Spacing.md,
    gap: 3,
    shadowColor: HEADER_NAVY,
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { flex: 1, fontSize: 15, fontWeight: '800', color: HEADER_NAVY },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 11, fontWeight: '800' },
  meta: { fontSize: 12, fontWeight: '700' },
  last: { fontSize: 13 },
  time: { fontSize: 11, alignSelf: 'flex-end' },
});

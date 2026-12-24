import type { NotificationDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { HEADER_NAVY } from '@/components/app-header';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { timeAgo, useNotifications } from '@/lib/complaints';
import { sym } from './tenant/parts';

const ICONS: Record<string, ReturnType<typeof sym>> = {
  complaint: sym('exclamationmark.bubble.fill', 'feedback'),
  payment_received: sym('indianrupeesign.circle.fill', 'payments'),
  rent_due: sym('bell.badge.fill', 'notifications_active'),
  admission: sym('person.crop.circle.badge.plus', 'person_add'),
  hostel_bell_reply: sym('bell.and.waves.left.and.right.fill', 'notifications_active'),
};

/** Where a notification leads, for this kind of user. */
function open(n: NotificationDTO, base: '/owner' | '/staff' | '/student') {
  if (n.kind === 'hostel_bell_reply') return router.push((base === '/owner' ? '/owner/bell' : '/staff/calls') as never);
  if (n.data.complaintId) return router.push(`${base}/complaint/${n.data.complaintId}` as never);
  if (base === '/student') {
    if (n.kind === 'rent_due' && n.data.url) return void Linking.openURL(n.data.url);
    if (n.kind === 'payment_received') return router.push('/student/payments' as never);
    return undefined;
  }
  if (n.data.paymentId) return router.push(`${base}/receipt/${n.data.paymentId}` as never);
  if (n.data.studentId) return router.push(`${base}/student/${n.data.studentId}` as never);
  return undefined;
}

/** Everything that happened for this person, newest first. Opening the list marks it read. */
export default function NotificationsScreen({ base }: { base: '/owner' | '/staff' | '/student' }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const query = useNotifications();
  const unread = query.data?.unread ?? 0;

  useEffect(() => {
    if (unread === 0) return;
    // Seen now: clear the count shortly after the list shows.
    const t = setTimeout(() => {
      void api.post('/v1/notifications/read', {}).then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }));
    }, 1500);
    return () => clearTimeout(t);
  }, [unread, queryClient]);

  return (
    <Screen edges={['left', 'right']} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState title="No notifications yet" message="Payments, complaints and admissions show up here." />
      ) : (
        <View style={styles.list}>
          {query.data.items.map((n) => (
            <Pressable
              key={n.id}
              accessibilityRole="button"
              onPress={() => open(n, base)}
              style={({ pressed }) => [styles.row, { backgroundColor: n.read ? theme.surface : '#EEF2FB' }, pressed && styles.pressed]}>
              <View style={styles.icon}>
                <SymbolView name={ICONS[n.kind] ?? sym('bell.fill', 'notifications')} size={20} tintColor={HEADER_NAVY} />
              </View>
              <View style={styles.body}>
                <Text style={styles.title} numberOfLines={2}>
                  {n.title}
                </Text>
                <Text style={[styles.text, { color: theme.textSecondary }]} numberOfLines={3}>
                  {n.body}
                </Text>
                <Text style={[styles.time, { color: theme.textSecondary }]}>{timeAgo(n.createdAt)}</Text>
              </View>
              {!n.read ? <View style={styles.dot} /> : null}
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  list: { gap: Spacing.sm },
  row: { flexDirection: 'row', gap: Spacing.md, borderRadius: 14, padding: Spacing.md, alignItems: 'flex-start' },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FCD34D', alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '800', color: HEADER_NAVY },
  text: { fontSize: 13 },
  time: { fontSize: 11 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#DC2626', marginTop: 4 },
});

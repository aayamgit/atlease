import { BELL_REPLIES, BELL_REPLY_LABELS, type BellReply, type MyBellCallDTO } from '@atlease/shared';
import { useEffect } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { HEADER_NAVY } from '@/components/app-header';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { useBellReply, useMyBell } from '@/lib/bell';
import { timeAgo } from '@/lib/complaints';
import { stopBell } from '../../../modules/hostel-bell';

const REPLY_COLORS: Record<BellReply, string> = { coming: '#15803D', ok: HEADER_NAVY, busy: '#B91C1C' };

/** One ring from the office, with the three answers. */
function Ring({ c, latest }: { c: MyBellCallDTO; latest: boolean }) {
  const theme = useTheme();
  const reply = useBellReply();
  const answer = (r: BellReply) => {
    stopBell();
    reply.mutate(
      { callId: c.id, reply: r },
      { onError: (err) => Alert.alert('Could not send', err instanceof ApiError ? err.message : 'Please try again.') },
    );
  };
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }, latest && !c.reply && styles.cardNew]}>
      <View style={styles.top}>
        <Text style={styles.title}>🔔 {c.title}</Text>
        <Text style={[styles.time, { color: theme.textSecondary }]}>{timeAgo(c.createdAt)}</Text>
      </View>
      {c.message && c.kind !== 'custom' ? <Text style={styles.note}>{c.message}</Text> : null}
      <Text style={[styles.from, { color: theme.textSecondary }]}>
        From {c.fromName} · {c.hostelName}
      </Text>
      <View style={styles.answers}>
        {BELL_REPLIES.map((r) => {
          const on = c.reply === r;
          const color = REPLY_COLORS[r];
          return (
            <Pressable
              key={r}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              disabled={reply.isPending}
              onPress={() => answer(r)}
              style={({ pressed }) => [styles.answer, { borderColor: color, backgroundColor: on ? color : 'transparent' }, pressed && styles.pressed]}>
              <Text style={[styles.answerText, { color: on ? '#FFFFFF' : color }]}>
                {on ? '✓ ' : ''}
                {BELL_REPLY_LABELS[r]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The tenant's Hostel Bell: calls from the warden or owner, newest first, each with an answer. */
export default function MyBellScreen() {
  const query = useMyBell();
  // Opening the list silences a bell that is still ringing.
  useEffect(() => stopBell(), []);
  const list = query.data ?? [];
  return (
    <Screen title="Hostel Bell" back={false} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title="No calls yet"
          message="When the warden or owner calls you (a visitor, a parcel, food ready), your phone rings and the call shows here. Tap Coming, OK or Not available to answer."
        />
      ) : (
        <View style={styles.list}>
          {list.map((c, i) => (
            <Ring key={c.id} c={c} latest={i === 0} />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  list: { gap: Spacing.sm },
  card: {
    borderRadius: 16,
    padding: Spacing.md,
    gap: 6,
    shadowColor: HEADER_NAVY,
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardNew: { borderWidth: 2, borderColor: '#FCD34D' },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { flex: 1, fontSize: 17, fontWeight: '800', color: HEADER_NAVY },
  time: { fontSize: 12 },
  note: { fontSize: 15, color: HEADER_NAVY },
  from: { fontSize: 12 },
  answers: { flexDirection: 'row', gap: Spacing.sm, marginTop: 4 },
  answer: { flex: 1, borderWidth: 1.5, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  answerText: { fontSize: 14, fontWeight: '800' },
});

import { formatINR, ROLE_LABELS, type StaffDTO } from '@atlease/shared';
import { router, Stack } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useStaffList } from '@/lib/queries';
import { useCan } from '@/lib/roles';

function initials(name: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'S';
}

function StaffCard({ staff }: { staff: StaffDTO }) {
  const theme = useTheme();
  const title = staff.profile?.designation ?? ROLE_LABELS[staff.role];
  const s = staff.salary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/owner/staff/${staff.id}`)}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: theme.primarySoft }]}>
          <AppText variant="subheading" color="primary">
            {initials(staff.user.name)}
          </AppText>
        </View>
        <View style={styles.flex}>
          <AppText variant="subheading">{staff.user.name ?? staff.user.phone}</AppText>
          <AppText variant="caption" color="textSecondary">
            {[staff.memberCodes[0]?.code, title, staff.user.phone].filter(Boolean).join(' · ')}
          </AppText>
        </View>
        {staff.status !== 'active' ? (
          <AppText variant="caption" color="danger">
            {staff.status}
          </AppText>
        ) : null}
      </View>
      {s.salary > 0 ? (
        <View style={[styles.pay, { backgroundColor: theme.surfaceMuted }]}>
          <View style={styles.payItem}>
            <AppText variant="caption" color="textSecondary">
              Salary
            </AppText>
            <AppText variant="label">{formatINR(s.salary)}</AppText>
          </View>
          <View style={styles.payItem}>
            <AppText variant="caption" color="textSecondary">
              Advance
            </AppText>
            <AppText variant="label">{formatINR(s.advances)}</AppText>
          </View>
          <View style={styles.payItem}>
            <AppText variant="caption" color="textSecondary">
              Left to pay
            </AppText>
            <AppText variant="label" color={s.due > 0 ? 'warning' : 'success'}>
              {s.due > 0 ? formatINR(s.due) : 'Paid'}
            </AppText>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

/** All staff with this month's pay; "+ Add staff" at the bottom. */
export default function StaffListScreen() {
  const canManage = useCan('staff.manage');
  const { data, isLoading, error, refetch, isRefetching } = useStaffList();
  return (
    <Screen
      edges={['left', 'right']}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      addButtons={canManage ? [{ label: 'staff', onPress: () => router.push('/owner/staff/new') }] : undefined}>
      <Stack.Screen options={{ title: 'Staff' }} />
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.length ? (
        <EmptyState title="No staff yet" message="Add your wardens, cooks, cleaners and guards with their pay." />
      ) : (
        data.map((s) => <StaffCard key={s.id} staff={s} />)
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pay: { flexDirection: 'row', borderRadius: Radius.md, padding: Spacing.md },
  payItem: { flex: 1, gap: 2 },
});

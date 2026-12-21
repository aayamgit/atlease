import { formatINR } from '@atlease/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import {
  AppText,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  ProgressBar,
  Row,
  Screen,
  SectionHeader,
  StatTile,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useDashboard } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardScreen() {
  const { session, membership } = useAuth();
  const base = useRoleBase();
  const canCreateHostel = useCan('hostel.create');
  const { data, isLoading, error, refetch, isRefetching } = useDashboard();
  const firstName = session?.user.name?.split(' ')[0];

  return (
    <Screen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <View style={styles.header}>
        <AppText variant="caption" color="textSecondary">
          {membership?.organization.name}
        </AppText>
        <AppText variant="title">{firstName ? `${greeting()}, ${firstName}` : greeting()}</AppText>
      </View>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data ? null : data.hostelCount === 0 ? (
        <EmptyState
          title={canCreateHostel ? 'Add your first hostel' : 'No hostels assigned yet'}
          message={
            canCreateHostel
              ? 'Add a hostel, then its floors, rooms and beds. Admissions start from there.'
              : 'Ask the owner to give you access to a hostel.'
          }
          action={canCreateHostel ? <Button title="Add hostel" onPress={() => router.push('/owner/hostel/new')} /> : undefined}
        />
      ) : (
        <>
          <Row style={styles.wrap} gap={Spacing.md}>
            <StatTile
              label="Occupancy"
              value={`${data.occupancyPct}%`}
              tone="primary"
              hint={`${data.beds.occupied + data.beds.notice} of ${data.beds.total - data.beds.maintenance - data.beds.blocked} usable beds`}
            />
            <StatTile label="Vacant beds" value={String(data.beds.available)} tone="success" />
            <StatTile label="Active students" value={String(data.students.active)} />
            <StatTile label="Reserved beds" value={String(data.beds.reserved)} tone="warning" />
            <StatTile label="Admissions this month" value={String(data.admissionsThisMonth)} />
            <StatTile label="Checkouts in 30 days" value={String(data.checkoutsNext30Days)} />
          </Row>

          {data.finance ? (
            <Row style={styles.wrap} gap={Spacing.md}>
              <StatTile label="Collected this month" value={formatINR(data.finance.collected)} tone="success" />
              <StatTile label="Pending fees" value={formatINR(data.finance.pending)} tone="warning" />
              <StatTile
                label="Overdue"
                value={formatINR(data.finance.overdueAmount)}
                hint={`${data.finance.overdueStudents} students`}
                tone="danger"
              />
            </Row>
          ) : null}

          <SectionHeader title="Hostels" />
          {data.hostels.map((h) => (
            <Card key={h.id} onPress={() => router.push(`${base}/hostel/${h.id}`)}>
              <Row>
                <AppText variant="subheading" style={styles.flex}>
                  {h.name}
                </AppText>
                <Badge label={h.code} />
              </Row>
              <ProgressBar value={h.occupancyPct} />
              <AppText variant="caption" color="textSecondary">
                {h.occupancyPct}% occupied · {h.beds.available} vacant · {h.beds.total} beds
              </AppText>
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { flexWrap: 'wrap' },
  header: { gap: Spacing.xs },
});

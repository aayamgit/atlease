import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { AppText, Badge, Button, Card, EmptyState, ErrorState, LoadingState, ProgressBar, Row, Screen } from '@/components/ui';
import { useHostels } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';

const CATEGORY_LABEL = { boys: 'Boys', girls: 'Girls', coliving: 'Co-living' } as const;

export default function PropertiesScreen() {
  const base = useRoleBase();
  const canCreate = useCan('hostel.create');
  const { data, isLoading, error, refetch, isRefetching } = useHostels();

  return (
    <Screen refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Row>
        <AppText variant="title" style={styles.flex}>
          Hostels
        </AppText>
        {canCreate ? <Button title="Add" variant="secondary" onPress={() => router.push('/owner/hostel/new')} /> : null}
      </Row>
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.length ? (
        <EmptyState title="No hostels yet" message="Add your first hostel to start." />
      ) : (
        data.map((h) => (
          <Card key={h.id} onPress={() => router.push(`${base}/hostel/${h.id}`)}>
            <Row>
              <AppText variant="subheading" style={styles.flex}>
                {h.name}
              </AppText>
              <Badge label={CATEGORY_LABEL[h.category]} tone="info" />
            </Row>
            <AppText variant="caption" color="textSecondary">
              {h.code} · {h.address.city} · {h.roomCount} rooms · {h.beds.total} beds
            </AppText>
            <ProgressBar value={h.occupancyPct} />
            <AppText variant="caption" color="textSecondary">
              {h.occupancyPct}% occupied · {h.beds.available} vacant · {h.beds.reserved} reserved
            </AppText>
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

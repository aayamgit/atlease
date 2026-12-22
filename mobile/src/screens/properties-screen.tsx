import { HOSTEL_CATEGORY_LABELS, UNIT_TYPE_LABELS } from '@atlease/shared';
import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { AppText, Badge, Card, EmptyState, ErrorState, LoadingState, ProgressBar, Row, Screen } from '@/components/ui';
import { useHostels } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';

export default function PropertiesScreen() {
  const base = useRoleBase();
  const canCreate = useCan('hostel.create');
  const canEdit = useCan('hostel.manage') && base === '/owner';
  const { data, isLoading, error, refetch, isRefetching } = useHostels();

  return (
    <Screen
      title="Hostels"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      addButtons={canCreate ? [{ label: 'hostel / PG', onPress: () => router.push('/owner/hostel/new') }] : undefined}>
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
              <Badge label={`${UNIT_TYPE_LABELS[h.unitType]} · ${HOSTEL_CATEGORY_LABELS[h.category]}`} tone="info" />
            </Row>
            <AppText variant="caption" color="textSecondary">
              {h.code}
              {h.address ? ` · ${h.address.city}` : ''} · {h.roomCount} rooms · {h.beds.total} beds
            </AppText>
            <ProgressBar value={h.occupancyPct} />
            <AppText variant="caption" color="textSecondary">
              {h.occupancyPct}% occupied · {h.beds.available} vacant · {h.beds.reserved} reserved
            </AppText>
            {canEdit ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => router.push(`/owner/hostel/${h.id}/edit`)}
                style={({ pressed }) => [styles.edit, pressed && styles.pressed]}>
                <AppText variant="label" color="primary">
                  {h.address ? 'Edit details & photos' : 'Add address & photos'}
                </AppText>
              </Pressable>
            ) : null}
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  edit: { alignSelf: 'flex-start', paddingVertical: 4 },
  pressed: { opacity: 0.6 },
});

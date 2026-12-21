import { formatINR, type BedDTO, type BedStatus, type RoomDTO } from '@atlease/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppText, Badge, Button, Card, EmptyState, ErrorState, LoadingState, Row, Screen, SectionHeader } from '@/components/ui';
import { BED_STATUS_TONE, Radius, Spacing } from '@/constants/theme';
import { toneColors, useTheme } from '@/hooks/use-theme';
import { useFloors, useHostel, useRooms } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';

export const BED_STATUS_LABEL: Record<BedStatus, string> = {
  available: 'Vacant',
  occupied: 'Occupied',
  reserved: 'Reserved',
  notice: 'Notice',
  maintenance: 'Maintenance',
  blocked: 'Blocked',
};

const ROOM_TYPE_LABEL = { single: 'Single', double: 'Double', triple: 'Triple', dormitory: 'Dormitory' } as const;

function BedChip({ bed, onPress }: { bed: BedDTO; onPress?: () => void }) {
  const { fg, bg } = toneColors(useTheme(), BED_STATUS_TONE[bed.status]);
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityLabel={`Bed ${bed.label}, ${BED_STATUS_LABEL[bed.status]}${bed.student ? `, ${bed.student.name}` : ''}`}
      style={({ pressed }) => [styles.bed, { backgroundColor: bg, borderColor: fg }, pressed && styles.pressed]}>
      <Text style={[styles.bedCode, { color: fg }]}>{bed.code}</Text>
      <Text numberOfLines={1} style={[styles.bedName, { color: fg }]}>
        {bed.student ? bed.student.name.split(' ')[0] : BED_STATUS_LABEL[bed.status]}
      </Text>
    </Pressable>
  );
}

export default function HostelDetailScreen() {
  const { hostelId = '' } = useLocalSearchParams<{ hostelId: string }>();
  const base = useRoleBase();
  const canManageRooms = useCan('room.manage');
  const canAdmit = useCan('student.manage');
  const hostel = useHostel(hostelId);
  const floors = useFloors(hostelId);
  const rooms = useRooms(hostelId);

  const refetchAll = () => {
    void hostel.refetch();
    void floors.refetch();
    void rooms.refetch();
  };

  const onBedPress = (room: RoomDTO, bed: BedDTO) => {
    if (bed.student) return () => router.push(`${base}/student/${bed.student?.id}`);
    if (bed.status === 'available' && canAdmit) {
      return () =>
        router.push({
          pathname: `${base}/hostel/[hostelId]/admit`,
          params: {
            hostelId,
            bedId: bed.id,
            bedLabel: bed.label,
            rent: String(bed.rentOverride ?? room.monthlyRent),
            caution: String(room.cautionMoney),
          },
        });
    }
    return undefined;
  };

  const loading = hostel.isLoading || floors.isLoading || rooms.isLoading;
  const error = hostel.error ?? floors.error ?? rooms.error;

  return (
    <Screen
      edges={['left', 'right']}
      refreshing={hostel.isRefetching || rooms.isRefetching}
      onRefresh={refetchAll}
      footer={
        canManageRooms ? (
          <Button title="Add floor / rooms" onPress={() => router.push(`${base}/hostel/${hostelId}/add-rooms`)} />
        ) : undefined
      }>
      <Stack.Screen options={{ title: hostel.data?.name ?? 'Hostel' }} />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={refetchAll} />
      ) : (
        <>
          {hostel.data ? (
            <Card>
              <AppText variant="subheading">
                {hostel.data.beds.available} vacant of {hostel.data.beds.total} beds
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {hostel.data.address.line1}, {hostel.data.address.city} · {hostel.data.occupancyPct}% occupied
              </AppText>
              <Row style={styles.wrap}>
                {(['available', 'occupied', 'reserved', 'maintenance'] as const).map((s) => (
                  <Badge key={s} label={BED_STATUS_LABEL[s]} tone={BED_STATUS_TONE[s]} />
                ))}
              </Row>
              {canAdmit ? (
                <AppText variant="caption" color="textSecondary">
                  Tap a vacant bed to admit a student.
                </AppText>
              ) : null}
            </Card>
          ) : null}

          {!floors.data?.length ? (
            <EmptyState
              title="No floors yet"
              message={canManageRooms ? 'Add a floor with its rooms. Beds are created for you.' : 'Rooms have not been set up yet.'}
            />
          ) : (
            floors.data.map((floor) => {
              const floorRooms = rooms.data?.filter((r) => r.floorId === floor.id) ?? [];
              return (
                <View key={floor.id} style={styles.floor}>
                  <SectionHeader title={floor.block ? `${floor.block} · ${floor.name}` : floor.name} />
                  {floorRooms.length === 0 ? (
                    <AppText color="textSecondary">No rooms on this floor yet.</AppText>
                  ) : (
                    floorRooms.map((room) => (
                      <Card key={room.id}>
                        <Row>
                          <AppText variant="subheading" style={styles.flex}>
                            Room {room.number}
                          </AppText>
                          {room.status !== 'active' ? <Badge label={room.status} tone="danger" /> : null}
                        </Row>
                        <AppText variant="caption" color="textSecondary">
                          {ROOM_TYPE_LABEL[room.type]} · {room.ac ? 'AC' : 'Non-AC'} · {room.washroom === 'attached' ? 'Attached' : 'Common'} washroom ·{' '}
                          {formatINR(room.monthlyRent)}/bed
                        </AppText>
                        <View style={styles.beds}>
                          {room.beds.map((bed) => (
                            <BedChip key={bed.id} bed={bed} onPress={onBedPress(room, bed)} />
                          ))}
                        </View>
                      </Card>
                    ))
                  )}
                </View>
              );
            })
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { flexWrap: 'wrap' },
  pressed: { opacity: 0.7 },
  floor: { gap: Spacing.md },
  beds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  bed: {
    width: 84,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    alignItems: 'center',
    gap: 2,
  },
  bedCode: { fontSize: 16, fontWeight: '700' },
  bedName: { fontSize: 11, fontWeight: '600' },
});

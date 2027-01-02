import { formatINR, type BedDTO, type BedStatus, type InviteDTO, type RoomDTO } from '@atlease/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppHeader } from '@/components/app-header';
import { ErrorState, LoadingState } from '@/components/ui';
import { MaxContentWidth } from '@/constants/theme';
import { api, ApiError } from '@/lib/api';
import { useFloors, useHostel, useRooms } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';
import { BedActionsSheet, isHandReserved } from '@/components/bed-actions-sheet';

export const BED_STATUS_LABEL: Record<BedStatus, string> = {
  available: 'Vacant',
  occupied: 'Occupied',
  reserved: 'Reserved',
  notice: 'Notice',
  maintenance: 'Maintenance',
  blocked: 'Blocked',
};

const C = {
  navy: '#1F2266',
  ink: '#16194A',
  muted: '#6A6E8A',
  line: '#E3E6F0',
  page: '#EEF1F9',
  white: '#FFFFFF',
  danger: '#D93636',
};

/** Chip and legend colours per bed status. */
export const BED_COLORS: Record<BedStatus, { fg: string; bg: string; dot: string }> = {
  available: { fg: '#1E7B3A', bg: '#E6F6EC', dot: '#3DBB6A' },
  occupied: { fg: '#2F55D4', bg: '#E5ECFD', dot: '#4F7BF0' },
  reserved: { fg: '#A86A12', bg: '#FDF1DC', dot: '#EDA93A' },
  notice: { fg: '#A86A12', bg: '#FDF1DC', dot: '#EDA93A' },
  maintenance: { fg: '#5D6178', bg: '#EEF0F4', dot: '#A9ADBF' },
  blocked: { fg: '#B23A3A', bg: '#FBE7E7', dot: '#E07070' },
};

const LEGEND: ReadonlyArray<{ status: BedStatus; label: string }> = [
  { status: 'available', label: 'Vacant' },
  { status: 'occupied', label: 'Occupied' },
  { status: 'reserved', label: 'Reserved' },
  { status: 'maintenance', label: 'Maintenance' },
];

const ROOM_TYPE_LABEL = { single: 'Single', double: 'Double', triple: 'Triple', dormitory: 'Dormitory' } as const;

const icon = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

function BedChip({
  bed,
  onPress,
  onLongPress,
}: {
  bed: BedDTO;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const colors = BED_COLORS[bed.status];
  const who = bed.student ? ` · ${bed.student.name.split(' ')[0]}` : '';
  return (
    <Pressable
      disabled={!onPress && !onLongPress}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`Bed ${bed.code}, ${BED_STATUS_LABEL[bed.status]}${bed.student ? `, ${bed.student.name}` : ''}`}
      style={({ pressed }) => [styles.bed, { backgroundColor: colors.bg }, pressed && styles.pressed]}>
      <SymbolView name={icon('bed.double', 'bed')} size={22} tintColor={colors.fg} />
      <Text numberOfLines={1} style={[styles.bedText, { color: colors.fg }]}>
        Bed {bed.code}
        {who}
      </Text>
    </Pressable>
  );
}

/** Rooms and beds of one hostel: tap a vacant bed to admit, add rooms and beds, delete empty rooms. */
export default function HostelDetailScreen() {
  const { hostelId = '' } = useLocalSearchParams<{ hostelId: string }>();
  const insets = useSafeAreaInsets();
  const base = useRoleBase();
  const canManageRooms = useCan('room.manage');
  const canAdmit = useCan('student.manage');
  const canCancelLink = useCan('invite.manage');
  const queryClient = useQueryClient();
  const hostel = useHostel(hostelId);
  const floors = useFloors(hostelId);
  const rooms = useRooms(hostelId);
  // Beds kept for an admission link, so tapping one can cancel the link.
  const invites = useQuery({
    queryKey: ['invites', hostelId],
    queryFn: () => api.get<InviteDTO[]>(`/v1/hostels/${hostelId}/invites`),
    enabled: canAdmit || canCancelLink,
  });
  const [pickRoom, setPickRoom] = useState(false);
  /** The bed whose options sheet is open. */
  const [actionBed, setActionBed] = useState<{ room: RoomDTO; bed: BedDTO } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([hostel.refetch(), floors.refetch(), rooms.refetch()]);
    setRefreshing(false);
  };

  const confirmDeleteRoom = (room: RoomDTO) => {
    Alert.alert(`Delete room ${room.number}?`, `Its ${room.beds.length} ${room.beds.length === 1 ? 'bed is' : 'beds are'} deleted too.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void api
            .delete(`/v1/hostels/${hostelId}/rooms/${room.id}`)
            .then(() => queryClient.invalidateQueries())
            .catch((err: unknown) => Alert.alert('Could not delete the room', err instanceof ApiError ? err.message : 'Please try again.'));
        },
      },
    ]);
  };

  const confirmDeleteBed = (room: RoomDTO, bed: BedDTO) => {
    if (bed.student || !['available', 'maintenance', 'blocked'].includes(bed.status)) {
      Alert.alert(`Bed ${bed.code} is in use`, 'Move or check out its tenant before deleting the bed.');
      return;
    }
    Alert.alert(`Delete bed ${bed.code}?`, `It is removed from room ${room.number}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void api
            .delete(`/v1/hostels/${hostelId}/beds/${bed.id}`)
            .then(() => queryClient.invalidateQueries())
            .catch((err: unknown) => Alert.alert('Could not delete the bed', err instanceof ApiError ? err.message : 'Please try again.'));
        },
      },
    ]);
  };

  const addBedTo = async (room: RoomDTO) => {
    setPickRoom(false);
    try {
      const bed = await api.post<BedDTO>(`/v1/hostels/${hostelId}/rooms/${room.id}/beds`);
      await queryClient.invalidateQueries();
      Alert.alert('Bed added', `Bed ${bed.code} was added to room ${room.number}.`);
    } catch (err) {
      Alert.alert('Could not add the bed', err instanceof ApiError ? err.message : 'Please try again.');
    }
  };

  const cancelLink = (inviteId: string) =>
    api
      .delete(`/v1/hostels/${hostelId}/invites/${inviteId}`)
      .then(() => queryClient.invalidateQueries())
      .catch((err: unknown) => Alert.alert('Could not cancel', err instanceof ApiError ? err.message : 'Please try again.'));

  const onBedPress = (room: RoomDTO, bed: BedDTO) => {
    if (bed.student) return () => router.push(`${base}/student/${bed.student?.id}`);
    const invite = invites.data?.find((i) => i.bed.id === bed.id);
    if (invite && (canAdmit || canCancelLink)) {
      return () =>
        Alert.alert(
          `Bed ${bed.code} is kept for ${invite.name}`,
          `The admission form link was sent to ${invite.phone}. The bed is admitted as soon as they fill it in.`,
          [
            { text: 'Close', style: 'cancel' },
            ...(canCancelLink ? [{ text: 'Remove', style: 'destructive' as const, onPress: () => void cancelLink(invite.id) }] : []),
          ],
        );
    }
    // Managers get the options sheet: reserve, rent, maintenance, block, delete, add tenant.
    if (canManageRooms) return () => setActionBed({ room, bed });
    if ((bed.status === 'available' || isHandReserved(bed)) && room.status === 'active' && canAdmit) return () => admit(room, bed);
    return undefined;
  };

  const admit = (room: RoomDTO, bed: BedDTO) =>
    router.push({
      pathname: `${base}/hostel/[hostelId]/admit`,
      params: {
        hostelId,
        bedId: bed.id,
        bedLabel: bed.label,
        roomNumber: room.number,
        bedCode: bed.code,
        rent: String(bed.rentOverride ?? room.monthlyRent),
        caution: String(room.cautionMoney),
      },
    });

  const h = hostel.data;
  const loading = hostel.isLoading || floors.isLoading || rooms.isLoading;
  const error = hostel.error ?? floors.error ?? rooms.error;
  const roomList = rooms.data ?? [];

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: (canManageRooms ? 110 : 24) + insets.bottom }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        <AppHeader title="Rooms & Beds" back />

        <View style={styles.body}>
          <View style={styles.inner}>
            {loading ? (
              <LoadingState />
            ) : error ? (
              <ErrorState error={error} onRetry={() => void refresh()} />
            ) : (
              <>
                {h ? (
                  <View style={[styles.summary, styles.shadow]}>
                    <View style={styles.summaryTop}>
                      <Text style={styles.summaryMain}>
                        {h.beds.available} of {h.beds.total} beds vacant
                      </Text>
                      <View style={styles.occPill}>
                        <Text style={styles.occPillText}>{h.occupancyPct}% occupied</Text>
                      </View>
                    </View>
                    <View style={styles.legend}>
                      {LEGEND.map((l) => (
                        <View key={l.status} style={styles.legendItem}>
                          <View style={[styles.dot, { backgroundColor: BED_COLORS[l.status].dot }]} />
                          <Text style={styles.legendText}>{l.label}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {canAdmit && roomList.length > 0 ? (
                  <View style={styles.hint}>
                    <SymbolView name={icon('info.circle', 'info')} size={22} tintColor={C.muted} />
                    <Text style={[styles.hintText, styles.hintWrap]}>
                      {canManageRooms
                        ? 'Tap a bed to add a tenant, reserve it, change its rent or status. Tap ✎ to edit a room.'
                        : 'Tap a vacant bed to admit a tenant.'}
                    </Text>
                  </View>
                ) : null}

                {roomList.length === 0 ? (
                  <View style={[styles.empty, styles.shadow]}>
                    <Text style={styles.emptyTitle}>No rooms yet</Text>
                    <Text style={styles.hintText}>
                      {canManageRooms ? 'Tap “+ Add room” below. Beds are made for you by room type.' : 'Rooms have not been set up yet.'}
                    </Text>
                  </View>
                ) : (
                  roomList.map((room) => (
                    <Pressable
                      key={room.id}
                      onLongPress={canManageRooms ? () => confirmDeleteRoom(room) : undefined}
                      delayLongPress={400}
                      style={[styles.room, styles.shadow]}>
                      <View style={styles.roomTop}>
                        <Text style={styles.roomNumber}>Room {room.number}</Text>
                        <Text style={styles.rent}>{formatINR(room.monthlyRent)}/bed</Text>
                        {canManageRooms ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Edit room ${room.number}`}
                            hitSlop={10}
                            onPress={() => router.push(`${base}/hostel/${hostelId}/room/${room.id}`)}
                            style={({ pressed }) => [styles.trash, pressed && styles.pressed]}>
                            <SymbolView name={icon('pencil', 'edit')} size={20} tintColor={C.navy} />
                          </Pressable>
                        ) : null}
                        {canManageRooms ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete room ${room.number}`}
                            hitSlop={10}
                            onPress={() => confirmDeleteRoom(room)}
                            style={({ pressed }) => [styles.trash, pressed && styles.pressed]}>
                            <SymbolView name={icon('trash', 'delete_outline')} size={20} tintColor={C.muted} />
                          </Pressable>
                        ) : null}
                      </View>
                      <Text style={styles.roomMeta}>
                        {ROOM_TYPE_LABEL[room.type]} · {room.ac ? 'AC' : 'Non-AC'} · {room.washroom === 'attached' ? 'Attached' : 'Common'} washroom
                        {room.status !== 'active' ? ` · ${room.status}` : ''}
                      </Text>
                      <View style={styles.beds}>
                        {room.beds.map((bed) => (
                          <BedChip
                            key={bed.id}
                            bed={bed}
                            onPress={onBedPress(room, bed)}
                            onLongPress={canManageRooms ? () => confirmDeleteBed(room, bed) : undefined}
                          />
                        ))}
                      </View>
                    </Pressable>
                  ))
                )}
              </>
            )}
          </View>
        </View>
      </ScrollView>

      {canManageRooms ? (
        <View style={[styles.bottomBar, { paddingBottom: 12 + insets.bottom }]}>
          <View style={[styles.inner, styles.bottomRow]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`${base}/hostel/${hostelId}/add-rooms`)}
              style={({ pressed }) => [styles.btn, styles.btnOutline, pressed && styles.pressed]}>
              <Text style={[styles.btnText, { color: C.navy }]}>+ Add room</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={roomList.length === 0}
              onPress={() => setPickRoom(true)}
              style={({ pressed }) => [styles.btn, styles.btnFilled, roomList.length === 0 && styles.disabled, pressed && styles.pressed]}>
              <Text style={[styles.btnText, { color: C.white }]}>+ Add bed</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <BedActionsSheet
        hostelId={hostelId}
        room={actionBed?.room ?? null}
        bed={actionBed?.bed ?? null}
        canManage={canManageRooms}
        canAdmit={canAdmit}
        onClose={() => setActionBed(null)}
        onAdmit={admit}
        onDelete={confirmDeleteBed}
      />

      <Modal visible={pickRoom} transparent animationType="fade" onRequestClose={() => setPickRoom(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPickRoom(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>Add a bed to which room?</Text>
            <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListInner}>
              {roomList.map((room) => (
                <Pressable
                  key={room.id}
                  accessibilityRole="button"
                  onPress={() => void addBedTo(room)}
                  style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}>
                  <Text style={styles.pickRoom}>Room {room.number}</Text>
                  <Text style={styles.hintText}>
                    {room.beds.length} {room.beds.length === 1 ? 'bed' : 'beds'}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => setPickRoom(false)} style={styles.cancel}>
              <Text style={[styles.btnText, { color: C.navy }]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.page },
  scroll: { flexGrow: 1 },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  shadow: {
    shadowColor: '#1F2266',
    shadowOpacity: 0.07,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },

  body: { marginTop: 16, paddingHorizontal: 16, gap: 14 },
  /** Blue box with white text, set apart from the navbar. */
  summary: { backgroundColor: '#2F49B8', borderRadius: 20, paddingHorizontal: 18, paddingVertical: 18, gap: 16 },
  summaryTop: { flexDirection: 'row', alignItems: 'center' },
  summaryMain: { flex: 1, color: C.white, fontSize: 22, fontWeight: '800' },
  /** Yellow pill like the home screen's + Add button. */
  occPill: { backgroundColor: '#FCD34D', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, marginLeft: 12 },
  occPillText: { color: '#1F2266', fontSize: 15, fontWeight: '800' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  legendText: { color: 'rgba(255,255,255,0.92)', fontSize: 14 },

  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 14, marginBottom: 12, paddingHorizontal: 6 },
  hintText: { color: C.muted, fontSize: 15 },
  /** Takes the rest of the row and wraps, so a long hint never runs off screen. */
  hintWrap: { flex: 1, flexShrink: 1, lineHeight: 21 },

  empty: { backgroundColor: C.white, borderRadius: 20, padding: 22, gap: 6, marginTop: 14 },
  emptyTitle: { color: C.ink, fontSize: 18, fontWeight: '700' },

  room: { backgroundColor: C.white, borderRadius: 20, padding: 18, gap: 6, marginBottom: 14 },
  roomTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roomNumber: { flex: 1, color: C.ink, fontSize: 22, fontWeight: '800' },
  rent: { color: C.ink, fontSize: 16, fontWeight: '500' },
  trash: { padding: 2 },
  roomMeta: { color: C.muted, fontSize: 15 },
  beds: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  bed: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, maxWidth: '100%' },
  bedText: { fontSize: 15, fontWeight: '700', flexShrink: 1 },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.line,
  },
  bottomRow: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnOutline: { borderWidth: 1.5, borderColor: C.navy, backgroundColor: C.white },
  btnFilled: { backgroundColor: C.navy },
  btnText: { fontSize: 18, fontWeight: '700' },

  backdrop: { flex: 1, backgroundColor: 'rgba(10,12,40,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12, maxHeight: '75%' },
  sheetTitle: { color: C.ink, fontSize: 20, fontWeight: '700' },
  sheetList: { flexGrow: 0 },
  sheetListInner: { gap: 8 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: C.page,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  pickRoom: { color: C.ink, fontSize: 16, fontWeight: '700' },
  cancel: { alignItems: 'center', paddingVertical: 12 },
});

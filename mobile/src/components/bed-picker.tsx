import type { BedDTO, BedStatus, RoomDTO } from '@atlease/shared';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HostelChips } from '@/components/segments';
import { AppText, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useHostels, useRooms } from '@/lib/queries';
import { useRoleBase } from '@/lib/roles';
import { BED_COLORS, BED_STATUS_LABEL } from '@/screens/hostel-detail-screen';
import { isHandReserved } from './bed-actions-sheet';

const LEGEND: readonly BedStatus[] = ['available', 'occupied', 'reserved', 'maintenance'];

/**
 * "Add tenant": a pop-up to choose the room and bed. Only vacant beds can be picked; the others
 * show in their colour, faded, so the owner sees the whole hostel at a glance.
 */
export function BedPicker({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const base = useRoleBase();
  const hostels = useHostels(visible);
  const [chosen, setChosen] = useState<string | null>(null);
  const list = hostels.data ?? [];
  const hostelId = chosen ?? list[0]?.id ?? '';
  const rooms = useRooms(hostelId);

  const pick = (room: RoomDTO, bed: BedDTO) => {
    onClose();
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
  };

  const all = rooms.data ?? [];
  const vacant = all.reduce((n, r) => n + r.beds.filter((b) => b.status === 'available').length, 0);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.background, paddingBottom: insets.bottom + Spacing.md }]}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <AppText variant="heading">Choose a bed</AppText>
            <AppText variant="caption" color="textSecondary">
              {rooms.data ? `${vacant} vacant ${vacant === 1 ? 'bed' : 'beds'} · tap one to add the tenant` : 'Tap a vacant bed to add the tenant'}
            </AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose}>
            <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={24} tintColor={theme.textSecondary} />
          </Pressable>
        </View>

        <HostelChips hostels={list} value={hostelId} onChange={setChosen} />

        <View style={styles.legend}>
          {LEGEND.map((s) => (
            <View key={s} style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: BED_COLORS[s].dot }]} />
              <AppText variant="caption" color="textSecondary">
                {BED_STATUS_LABEL[s]}
              </AppText>
            </View>
          ))}
        </View>

        <ScrollView contentContainerStyle={styles.list}>
          {hostels.isLoading || (hostelId && rooms.isLoading) ? (
            <LoadingState />
          ) : hostels.error || rooms.error ? (
            <ErrorState error={hostels.error ?? rooms.error} onRetry={() => void (hostels.error ? hostels.refetch() : rooms.refetch())} />
          ) : !hostelId ? (
            <EmptyState title="No hostel yet" message="Add a hostel first." />
          ) : all.length === 0 ? (
            <EmptyState title="No rooms yet" message="Add rooms and beds in Rooms & Beds first." />
          ) : (
            all.map((room) => {
              const free = room.beds.filter((b) => b.status === 'available').length;
              return (
                <View
                  key={room.id}
                  style={[styles.room, { backgroundColor: theme.surface, borderColor: theme.border }, !free && styles.full]}>
                  <View style={styles.roomHead}>
                    <AppText variant="subheading">Room {room.number}</AppText>
                    <AppText variant="caption" style={{ color: free ? BED_COLORS.available.fg : theme.textSecondary }}>
                      {free ? `${free} vacant` : 'Full'}
                    </AppText>
                  </View>
                  <View style={styles.beds}>
                    {room.beds.map((bed) => {
                      const c = BED_COLORS[bed.status];
                      // Vacant, or kept by hand for someone (the tenant being added may be that person).
                      const ok = room.status === 'active' && (bed.status === 'available' || isHandReserved(bed));
                      return (
                        <Pressable
                          key={bed.id}
                          disabled={!ok}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: !ok }}
                          accessibilityLabel={`Bed ${bed.code}, ${BED_STATUS_LABEL[bed.status]}`}
                          onPress={() => pick(room, bed)}
                          style={({ pressed }) => [
                            styles.bed,
                            { backgroundColor: c.bg, borderColor: ok ? c.dot : 'transparent' },
                            !ok && styles.disabled,
                            pressed && styles.pressed,
                          ]}>
                          <AppText variant="subheading" style={{ color: c.fg }}>
                            {bed.code}
                          </AppText>
                          <AppText variant="caption" style={{ color: c.fg }} numberOfLines={1}>
                            {ok ? 'Vacant' : (bed.student?.name ?? BED_STATUS_LABEL[bed.status])}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  list: { gap: Spacing.md, paddingBottom: Spacing.md },
  room: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.sm },
  full: { opacity: 0.75 },
  roomHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  beds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  bed: { width: 92, borderWidth: 1.5, borderRadius: Radius.sm, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.sm, alignItems: 'center' },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.7 },
});

import { paiseToRupees, rupeesToPaise, updateRoomSchema, type RoomDTO, type RoomStatus, type WashroomType } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppText, Button, EmptyState, ErrorState, InlineError, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useRooms } from '@/lib/queries';

const STATUSES: ReadonlyArray<{ value: RoomStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Under maintenance' },
  { value: 'blocked', label: 'Blocked' },
];
const WASHROOMS: ReadonlyArray<{ value: WashroomType; label: string }> = [
  { value: 'common', label: 'Common washroom' },
  { value: 'attached', label: 'Attached washroom' },
];
const AC_OPTIONS = [
  { value: 'non_ac', label: 'Non-AC' },
  { value: 'ac', label: 'AC' },
] as const;
/** Common facilities, one tap to add. Anything else can be typed. */
const SUGGESTED = ['Wi-Fi', 'Cupboard', 'Study table', 'Fan', 'Cooler', 'Geyser', 'Balcony', 'TV', 'Fridge', 'Laundry'];

/** The edit form, filled from the room once it has loaded. */
function EditRoomForm({ hostelId, room }: { hostelId: string; room: RoomDTO }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [number, setNumber] = useState(room.number);
  const [rent, setRent] = useState(String(paiseToRupees(room.monthlyRent)));
  const [caution, setCaution] = useState(String(paiseToRupees(room.cautionMoney)));
  const [ac, setAc] = useState<'ac' | 'non_ac'>(room.ac ? 'ac' : 'non_ac');
  const [washroom, setWashroom] = useState<WashroomType>(room.washroom);
  const [status, setStatus] = useState<RoomStatus>(room.status);
  const [facilities, setFacilities] = useState<string[]>(room.facilities);
  const [custom, setCustom] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (f: string) => setFacilities((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]));
  const addCustom = () => {
    const f = custom.trim();
    if (f && !facilities.includes(f)) setFacilities([...facilities, f]);
    setCustom('');
  };
  const choices = [...SUGGESTED, ...facilities.filter((f) => !SUGGESTED.includes(f))];

  const save = async () => {
    const payload = {
      number: number.trim(),
      monthlyRent: rent ? rupeesToPaise(Number(rent)) : Number.NaN,
      cautionMoney: caution ? rupeesToPaise(Number(caution)) : 0,
      ac: ac === 'ac',
      washroom,
      status,
      facilities,
    };
    const parsed = updateRoomSchema.safeParse(payload);
    if (!parsed.success || Number.isNaN(payload.monthlyRent)) {
      const found = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
      if (Number.isNaN(payload.monthlyRent)) found.monthlyRent = 'Enter the rent per bed';
      setErrors(found);
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await api.patch(`/v1/hostels/${hostelId}/rooms/${room.id}`, parsed.data);
      await queryClient.invalidateQueries();
      router.back();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save the room. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Screen title={`Edit room ${room.number}`}>
      <TextField label="Room number" value={number} onChangeText={setNumber} error={errors.number} />
      <TextField
        label="Rent per bed per month"
        prefix="₹"
        value={rent}
        onChangeText={setRent}
        keyboardType="decimal-pad"
        hint="New rent applies to new bills. Tenants already living here keep the rent they joined at."
        error={errors.monthlyRent}
      />
      <TextField label="Caution money per bed" prefix="₹" value={caution} onChangeText={setCaution} keyboardType="decimal-pad" error={errors.cautionMoney} />
      <OptionGroup label="Room status" options={STATUSES} value={status} onChange={setStatus} />
      {status !== 'active' ? (
        <AppText variant="caption" color="warning">
          No new tenant can be given a bed in this room until it is Active again. Tenants already here stay.
        </AppText>
      ) : null}
      <OptionGroup label="Cooling" options={AC_OPTIONS} value={ac} onChange={setAc} />
      <OptionGroup label="Washroom" options={WASHROOMS} value={washroom} onChange={setWashroom} />

      <View style={styles.block}>
        <AppText variant="label">Facilities</AppText>
        <View style={styles.chips}>
          {choices.map((f) => {
            const on = facilities.includes(f);
            return (
              <Pressable
                key={f}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => toggle(f)}
                style={[styles.chip, { borderColor: on ? theme.primary : theme.border, backgroundColor: on ? theme.primarySoft : theme.surface }]}>
                <Text style={[styles.chipText, { color: on ? theme.primary : theme.text }]}>
                  {on ? '✓ ' : ''}
                  {f}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.addRow}>
          <TextField label="Other facility" value={custom} onChangeText={setCustom} placeholder="e.g. Purifier" containerStyle={styles.flex} />
          <Button title="Add" variant="secondary" onPress={addCustom} disabled={!custom.trim()} style={styles.addBtn} />
        </View>
      </View>

      <InlineError message={error} />
      <Button title="Save changes" onPress={() => void save()} loading={saving} />
    </Screen>
  );
}

/** Edit a room: number, rent, caution, AC, washroom, facilities and status (e.g. under maintenance). */
export default function EditRoomScreen() {
  const { hostelId = '', roomId = '' } = useLocalSearchParams<{ hostelId: string; roomId: string }>();
  const rooms = useRooms(hostelId);
  if (rooms.isLoading) return <LoadingState />;
  if (rooms.error) return <ErrorState error={rooms.error} onRetry={() => void rooms.refetch()} />;
  const room = rooms.data?.find((r) => r.id === roomId);
  if (!room) return <EmptyState title="Room not found" message="It may have been deleted." />;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <EditRoomForm key={room.id} hostelId={hostelId} room={room} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 13, fontWeight: '600' },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm },
  addBtn: { marginBottom: 2 },
});

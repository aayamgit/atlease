import {
  bulkCreateRoomsSchema,
  roomNumberRange,
  rupeesToPaise,
  type FloorDTO,
  type RoomType,
  type WashroomType,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, ErrorState, InlineError, LoadingState, OptionGroup, Row, Screen, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useFloors } from '@/lib/queries';

const ROOM_TYPES: ReadonlyArray<{ value: RoomType; label: string }> = [
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
  { value: 'dormitory', label: 'Dormitory' },
];
const WASHROOMS: ReadonlyArray<{ value: WashroomType; label: string }> = [
  { value: 'common', label: 'Common washroom' },
  { value: 'attached', label: 'Attached washroom' },
];
const AC_OPTIONS = [
  { value: 'non_ac', label: 'Non-AC' },
  { value: 'ac', label: 'AC' },
] as const;

const NEW_FLOOR = 'new';
const PLACEHOLDER_ID = '000000000000000000000000';
const floorNameFor = (level: number) => (level === 0 ? 'Ground Floor' : `Floor ${level}`);

/** Adds a range of rooms (e.g. 201-210) to an existing or new floor. Beds are created per room type. */
export default function AddRoomsScreen() {
  const { hostelId = '' } = useLocalSearchParams<{ hostelId: string }>();
  const queryClient = useQueryClient();
  const floors = useFloors(hostelId);

  const [floorChoice, setFloorChoice] = useState<string | null>(null);
  const [floorLevel, setFloorLevel] = useState('');
  const [floorName, setFloorName] = useState('');
  const [fromNumber, setFromNumber] = useState('');
  const [toNumber, setToNumber] = useState('');
  const [type, setType] = useState<RoomType>('double');
  const [bedCount, setBedCount] = useState('');
  const [ac, setAc] = useState<'ac' | 'non_ac'>('non_ac');
  const [washroom, setWashroom] = useState<WashroomType>('common');
  const [rent, setRent] = useState('');
  const [caution, setCaution] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (floors.isLoading) return <LoadingState />;
  if (floors.error) return <ErrorState error={floors.error} onRetry={() => void floors.refetch()} />;

  const existing = floors.data ?? [];
  const selectedFloor = floorChoice ?? existing.at(-1)?.id ?? NEW_FLOOR;
  const nextLevel = existing.length ? Math.max(...existing.map((f) => f.level)) + 1 : 0;
  const level = floorLevel === '' ? nextLevel : Number(floorLevel);
  const newFloorName = floorName.trim() || floorNameFor(level);

  const roomNumbers = (): string[] => {
    const from = fromNumber.trim();
    const to = toNumber.trim();
    if (from && to && /^\d+$/.test(from) && /^\d+$/.test(to)) return roomNumberRange(Number(from), Number(to));
    return from ? [from] : [];
  };

  const submit = async () => {
    const numbers = roomNumbers();
    const payload = {
      floorId: PLACEHOLDER_ID,
      numbers,
      type,
      bedCount: type === 'dormitory' && bedCount ? Number(bedCount) : undefined,
      ac: ac === 'ac',
      washroom,
      monthlyRent: rent ? rupeesToPaise(Number(rent)) : Number.NaN,
      cautionMoney: caution ? rupeesToPaise(Number(caution)) : 0,
    };
    // Validate everything before creating a floor, so a typo does not leave an empty floor behind.
    const parsed = bulkCreateRoomsSchema.safeParse(payload);
    const nextErrors: Record<string, string> = parsed.success
      ? {}
      : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
    if (numbers.length === 0) nextErrors.numbers = 'Enter a room number or a range';
    if (numbers.length > 200) nextErrors.numbers = 'Add at most 200 rooms at a time';
    if (Number.isNaN(payload.monthlyRent)) nextErrors.monthlyRent = 'Enter the rent per bed';
    if (selectedFloor === NEW_FLOOR && !Number.isInteger(level)) nextErrors.level = 'Floor number must be a whole number';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const floorId =
        selectedFloor === NEW_FLOOR
          ? (await api.post<FloorDTO>(`/v1/hostels/${hostelId}/floors`, { name: newFloorName, level })).id
          : selectedFloor;
      await api.post(`/v1/hostels/${hostelId}/rooms/bulk`, { ...payload, floorId });
      await queryClient.invalidateQueries();
      router.back();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  const count = roomNumbers().length;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={<Button title={count > 1 ? `Add ${count} rooms` : 'Add room'} onPress={submit} loading={saving} />}>
        <OptionGroup
          label="Floor"
          options={[...existing.map((f) => ({ value: f.id, label: f.block ? `${f.block} · ${f.name}` : f.name })), { value: NEW_FLOOR, label: '+ New floor' }]}
          value={selectedFloor}
          onChange={setFloorChoice}
        />
        {selectedFloor === NEW_FLOOR ? (
          <Row gap={Spacing.md}>
            <TextField
              label="Floor number"
              value={floorLevel}
              onChangeText={setFloorLevel}
              placeholder={String(nextLevel)}
              keyboardType="number-pad"
              error={errors.level}
              containerStyle={styles.flex}
            />
            <TextField
              label="Floor name"
              value={floorName}
              onChangeText={setFloorName}
              placeholder={floorNameFor(Number.isInteger(level) ? level : nextLevel)}
              containerStyle={styles.flex}
            />
          </Row>
        ) : null}

        <AppText variant="subheading">Rooms</AppText>
        <Row gap={Spacing.md}>
          <TextField label="From room no." value={fromNumber} onChangeText={setFromNumber} placeholder="201" error={errors.numbers} containerStyle={styles.flex} />
          <TextField label="To room no. (optional)" value={toNumber} onChangeText={setToNumber} placeholder="210" keyboardType="number-pad" containerStyle={styles.flex} />
        </Row>
        <OptionGroup label="Room type" options={ROOM_TYPES} value={type} onChange={setType} error={errors.type} />
        {type === 'dormitory' ? (
          <TextField label="Beds per room" value={bedCount} onChangeText={setBedCount} keyboardType="number-pad" error={errors.bedCount} />
        ) : null}
        <OptionGroup label="Cooling" options={AC_OPTIONS} value={ac} onChange={setAc} />
        <OptionGroup label="Washroom" options={WASHROOMS} value={washroom} onChange={setWashroom} />
        <TextField label="Rent per bed per month" prefix="₹" value={rent} onChangeText={setRent} keyboardType="decimal-pad" error={errors.monthlyRent} />
        <TextField label="Caution money per bed" prefix="₹" value={caution} onChangeText={setCaution} keyboardType="decimal-pad" placeholder="0" error={errors.cautionMoney} />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

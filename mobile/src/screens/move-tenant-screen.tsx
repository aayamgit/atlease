import { formatINR, paiseToRupees, rupeesToPaise, type BedDTO, type Gender, type HostelCategory, type RoomDTO, type StudentDetailDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { FormSection } from '@/components/form';
import { AppText, Button, EmptyState, ErrorState, InlineError, LoadingState, Row, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useHostels, useRooms, useStudent } from '@/lib/queries';
import { bedShort } from './tenant/parts';

/** A girls hostel takes only girls and a boys hostel only boys (the server checks this too). */
const takes = (category: HostelCategory, gender: Gender) =>
  category === 'girls' ? gender === 'female' : category === 'boys' ? gender === 'male' : true;

const bedRent = (room: RoomDTO, bed: BedDTO) => bed.rentOverride ?? room.monthlyRent;

/**
 * Moves a tenant to another vacant bed: in the same hostel (`to=room`), or in another hostel of the
 * same business (`to=hostel`). Their bills, payments and history stay with them.
 */
export default function MoveTenantScreen() {
  const { studentId = '', to } = useLocalSearchParams<{ studentId: string; to?: 'room' | 'hostel' }>();
  const student = useStudent(studentId);

  if (student.isLoading) return <LoadingState />;
  if (student.error || !student.data) return <ErrorState error={student.error} onRetry={() => void student.refetch()} />;
  return <MoveForm student={student.data} toHostel={to === 'hostel'} />;
}

function MoveForm({ student, toHostel }: { student: StudentDetailDTO; toHostel: boolean }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const currentRent = student.currentStay?.monthlyRent ?? 0;
  const hostels = useHostels(toHostel);
  const others = (hostels.data ?? []).filter((h) => h.id !== student.hostel?.id && h.status === 'active' && takes(h.category, student.gender));
  const [pickedHostel, setPickedHostel] = useState<string | null>(null);
  // With a single other hostel there is nothing to choose.
  const hostelId = toHostel ? (pickedHostel ?? (others.length === 1 ? (others[0]?.id ?? '') : '')) : (student.hostel?.id ?? '');
  const rooms = useRooms(hostelId);
  const [bedId, setBedId] = useState<string | null>(null);
  const [rent, setRent] = useState(String(paiseToRupees(currentRent)));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const vacant = (rooms.data ?? [])
    .filter((r) => r.status === 'active')
    .map((room) => ({ room, beds: room.beds.filter((b) => b.status === 'available') }))
    .filter((r) => r.beds.length > 0);
  const picked = vacant.flatMap(({ room, beds }) => beds.map((bed) => ({ room, bed }))).find((x) => x.bed.id === bedId) ?? null;
  const pickedRent = picked ? bedRent(picked.room, picked.bed) : null;
  const rentPaise = rent.trim() ? rupeesToPaise(Number(rent)) : 0;
  const hostelName = toHostel ? (others.find((h) => h.id === hostelId)?.name ?? '') : (student.hostel?.name ?? '');

  const move = async () => {
    if (!picked) {
      setError('Choose a vacant bed first.');
      return;
    }
    if (!Number.isFinite(rentPaise) || rentPaise <= 0) {
      setError('Enter the monthly rent.');
      return;
    }
    setError(null);
    const place = `${bedShort(picked.bed.label) ?? picked.bed.label}${toHostel ? ` at ${hostelName}` : ''}`;
    const ok = await confirmAction(
      'Move tenant?',
      `${student.name} moves from ${bedShort(student.bedLabel) ?? 'the current bed'} to ${place} today, at ${formatINR(rentPaise)} a month. The old bed becomes vacant.`,
      'Move',
      false,
    );
    if (!ok) return;
    setSaving(true);
    try {
      await api.post(`/v1/students/${student.id}/transfer`, {
        toBedId: picked.bed.id,
        monthlyRent: rentPaise,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      await queryClient.invalidateQueries();
      router.back();
      Alert.alert('Tenant moved', `${student.name} is now in ${place}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not move the tenant. Please try again.');
      setSaving(false);
      // The bed may have just been taken: show what is vacant now.
      void rooms.refetch();
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={
          <Button
            title={picked ? `Move to ${bedShort(picked.bed.label) ?? picked.bed.label}` : 'Choose a bed'}
            onPress={() => void move()}
            disabled={!picked}
            loading={saving}
          />
        }>
        <Stack.Screen options={{ title: toHostel ? 'Move to another hostel' : 'Change room' }} />
        <View style={[styles.now, { backgroundColor: theme.primary }]}>
          <AppText variant="heading" style={styles.nowText}>
            {student.name}
          </AppText>
          <AppText style={styles.nowText}>
            Now in {bedShort(student.bedLabel) ?? 'no bed'} · {student.hostel?.name ?? ''} · {formatINR(currentRent)} a month
          </AppText>
        </View>

        {toHostel ? (
          <FormSection title="New hostel">
            {hostels.isLoading ? <LoadingState /> : null}
            {hostels.error ? <ErrorState error={hostels.error} onRetry={() => void hostels.refetch()} /> : null}
            {hostels.data && others.length === 0 ? (
              <EmptyState title="No other hostel" message="There is no other hostel in your business that can take this tenant." />
            ) : null}
            {others.map((h) => {
              const active = h.id === hostelId;
              return (
                <Pressable
                  key={h.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setPickedHostel(h.id);
                    setBedId(null);
                  }}
                  style={({ pressed }) => [
                    styles.hostel,
                    { borderColor: active ? theme.primary : theme.border, backgroundColor: active ? theme.primarySoft : theme.surface },
                    pressed && styles.pressed,
                  ]}>
                  <AppText variant="subheading" style={styles.flex}>
                    {h.name}
                  </AppText>
                  <AppText color="textSecondary">{h.beds.available} vacant</AppText>
                </Pressable>
              );
            })}
          </FormSection>
        ) : null}

        {hostelId ? (
          <FormSection title="Vacant beds">
            {rooms.isLoading ? <LoadingState /> : null}
            {rooms.error ? <ErrorState error={rooms.error} onRetry={() => void rooms.refetch()} /> : null}
            {rooms.data && vacant.length === 0 ? <EmptyState title="No vacant bed" message={`Every bed at ${hostelName} is taken or reserved.`} /> : null}
            {vacant.map(({ room, beds }) => (
              <View key={room.id} style={styles.room}>
                <Row>
                  <AppText variant="subheading" style={styles.flex}>
                    Room {room.number}
                  </AppText>
                  <AppText color="textSecondary">{formatINR(room.monthlyRent)} a month</AppText>
                </Row>
                <View style={styles.beds}>
                  {beds.map((bed) => {
                    const active = bed.id === bedId;
                    return (
                      <Pressable
                        key={bed.id}
                        accessibilityRole="radio"
                        accessibilityLabel={`Room ${room.number} bed ${bed.code}`}
                        accessibilityState={{ checked: active }}
                        onPress={() => setBedId(bed.id)}
                        style={({ pressed }) => [
                          styles.bed,
                          { borderColor: active ? theme.primary : theme.border, backgroundColor: active ? theme.primary : theme.surface },
                          pressed && styles.pressed,
                        ]}>
                        <AppText variant="subheading" style={active ? styles.nowText : undefined}>
                          Bed {bed.code}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </FormSection>
        ) : null}

        {picked ? (
          <FormSection title="Rent">
            <TextField
              label="Rent / month"
              prefix="₹"
              value={rent}
              onChangeText={setRent}
              keyboardType="decimal-pad"
              hint="Used from the next monthly bill. Bills already made do not change."
            />
            {pickedRent !== null && pickedRent !== rentPaise ? (
              <Button title={`Use this bed's rent: ${formatINR(pickedRent)}`} variant="secondary" onPress={() => setRent(String(paiseToRupees(pickedRent)))} />
            ) : null}
            <TextField label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={300} placeholder="e.g. asked for a 2-bed room" />
          </FormSection>
        ) : null}
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  now: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.xs },
  nowText: { color: '#FFFFFF' },
  hostel: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, borderWidth: 1.5, borderRadius: Radius.md, padding: Spacing.md },
  room: { gap: Spacing.sm },
  beds: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  bed: { borderWidth: 1.5, borderRadius: Radius.md, minHeight: 48, justifyContent: 'center', paddingHorizontal: Spacing.lg },
});

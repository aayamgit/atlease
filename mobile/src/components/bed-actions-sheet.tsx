import { formatINR, paiseToRupees, rupeesToPaise, type BedDTO, type RoomDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, InlineError, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';

type Mode = 'menu' | 'reserve' | 'rent';

type ActionProps = { label: string; hint?: string; danger?: boolean; disabled: boolean; onPress: () => void };

/** One tappable option in the sheet. */
function SheetAction({ label, hint, danger, disabled, onPress }: ActionProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.action, { borderColor: theme.border }, pressed && styles.pressed]}>
      <Text style={[styles.actionText, { color: danger ? theme.danger : theme.text }]}>{label}</Text>
      {hint ? <Text style={[styles.actionHint, { color: theme.textSecondary }]}>{hint}</Text> : null}
    </Pressable>
  );
}

/** A bed kept by hand, without a form or admission behind it. */
export const isHandReserved = (bed: BedDTO) => bed.status === 'reserved' && !bed.student && !bed.heldForLink;

const STATUS_TEXT: Record<string, string> = {
  available: 'Vacant',
  reserved: 'Reserved',
  maintenance: 'Under maintenance',
  blocked: 'Blocked',
};

/**
 * What can be done with a bed nobody lives in: add a tenant, keep it for someone without a form,
 * set its own rent, put it under maintenance or block it, or delete it.
 */
export function BedActionsSheet({
  hostelId,
  room,
  bed,
  canManage,
  canAdmit,
  onClose,
  onAdmit,
  onDelete,
}: {
  hostelId: string;
  room: RoomDTO | null;
  bed: BedDTO | null;
  canManage: boolean;
  canAdmit: boolean;
  onClose: () => void;
  onAdmit: (room: RoomDTO, bed: BedDTO) => void;
  onDelete: (room: RoomDTO, bed: BedDTO) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>('menu');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [rent, setRent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setMode('menu');
    setName('');
    setPhone('');
    setNote('');
    setRent('');
    setError(null);
    onClose();
  };

  if (!room || !bed) return null;
  const roomActive = room.status === 'active';
  const kept = isHandReserved(bed);

  const patch = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/v1/hostels/${hostelId}/beds/${bed.id}`, body);
      await queryClient.invalidateQueries();
      close();
      Alert.alert(done);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const reserve = () => {
    if (name.trim().length < 2) {
      setError('Write who the bed is kept for');
      return;
    }
    const text = ['Reserved for ' + name.trim(), phone.trim(), note.trim()].filter(Boolean).join(' · ').slice(0, 200);
    void patch({ status: 'reserved', note: text }, `Bed ${bed.code} is kept for ${name.trim()}.`);
  };

  const saveRent = (clear: boolean) => {
    if (clear) {
      void patch({ rentOverride: null }, `Bed ${bed.code} now uses the room rent.`);
      return;
    }
    const amount = Number(rent);
    if (!rent || Number.isNaN(amount) || amount <= 0) {
      setError('Enter the rent for this bed');
      return;
    }
    void patch({ rentOverride: rupeesToPaise(amount) }, `Bed ${bed.code} rent is now ${formatINR(rupeesToPaise(amount))}.`);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Spacing.lg + insets.bottom }]}>
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <View>
          <AppText variant="heading">
            Room {room.number} · Bed {bed.code}
          </AppText>
          <AppText color="textSecondary">
            {STATUS_TEXT[bed.status] ?? bed.status} · Rent {formatINR(bed.rentOverride ?? room.monthlyRent)}
            {bed.rentOverride !== null ? ' (own rent)' : ''}
          </AppText>
          {bed.note ? (
            <AppText variant="caption" color="warning">
              {bed.note}
            </AppText>
          ) : null}
        </View>

        <ScrollView style={styles.list} contentContainerStyle={styles.listInner} keyboardShouldPersistTaps="handled">
          {mode === 'menu' ? (
            <>
              {canAdmit && (bed.status === 'available' || kept) && roomActive ? (
                <SheetAction disabled={busy} label="Add tenant" hint="Admit someone to this bed" onPress={() => { close(); onAdmit(room, bed); }} />
              ) : null}
              {canManage && bed.status === 'available' ? (
                <SheetAction disabled={busy} label="Reserve for someone" hint="Keep the bed without filling a form" onPress={() => setMode('reserve')} />
              ) : null}
              {canManage && kept ? (
                <SheetAction disabled={busy} label="Remove reservation" hint="Make the bed vacant again" onPress={() => void patch({ status: 'available', note: '' }, `Bed ${bed.code} is vacant again.`)} />
              ) : null}
              {canManage ? (
                <SheetAction
                  disabled={busy}
                  label="Set rent for this bed"
                  hint={`Room rent is ${formatINR(room.monthlyRent)}`}
                  onPress={() => {
                    setRent(bed.rentOverride !== null ? String(paiseToRupees(bed.rentOverride)) : '');
                    setMode('rent');
                  }}
                />
              ) : null}
              {canManage && bed.status === 'available' ? (
                <>
                  <SheetAction disabled={busy} label="Mark under maintenance" onPress={() => void patch({ status: 'maintenance' }, `Bed ${bed.code} is under maintenance.`)} />
                  <SheetAction disabled={busy} label="Block bed" hint="Not given to anyone" onPress={() => void patch({ status: 'blocked' }, `Bed ${bed.code} is blocked.`)} />
                </>
              ) : null}
              {canManage && (bed.status === 'maintenance' || bed.status === 'blocked') ? (
                <SheetAction disabled={busy} label="Make available" hint="Ready for a tenant" onPress={() => void patch({ status: 'available', note: '' }, `Bed ${bed.code} is vacant again.`)} />
              ) : null}
              {canManage ? <SheetAction disabled={busy} label="Delete bed" danger onPress={() => { close(); onDelete(room, bed); }} /> : null}
            </>
          ) : mode === 'reserve' ? (
            <>
              <TextField label="Kept for (name)" value={name} onChangeText={setName} placeholder="e.g. Neha Jain" autoFocus />
              <TextField label="Mobile (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} />
              <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. joining on 5 Jan, paid token ₹1,000" />
              <AppText variant="caption" color="textSecondary">
                The bed stays reserved until you add the tenant or remove the reservation.
              </AppText>
              <Button title="Reserve bed" onPress={reserve} loading={busy} />
              <Button title="Back" variant="ghost" onPress={() => setMode('menu')} />
            </>
          ) : (
            <>
              <TextField label="Rent for this bed per month" prefix="₹" value={rent} onChangeText={setRent} keyboardType="decimal-pad" autoFocus />
              <AppText variant="caption" color="textSecondary">
                New tenants on this bed get this rent. A tenant already living here keeps their rent.
              </AppText>
              <Button title="Save rent" onPress={() => saveRent(false)} loading={busy} />
              {bed.rentOverride !== null ? <Button title="Use the room rent" variant="secondary" onPress={() => saveRent(true)} /> : null}
              <Button title="Back" variant="ghost" onPress={() => setMode('menu')} />
            </>
          )}
        </ScrollView>
        <InlineError message={error} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: Spacing.sm, paddingHorizontal: Spacing.lg, gap: Spacing.md, maxHeight: '85%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  list: { flexGrow: 0 },
  listInner: { gap: Spacing.sm },
  action: { borderWidth: 1, borderRadius: Radius.lg, paddingVertical: 12, paddingHorizontal: Spacing.md, gap: 2 },
  actionText: { fontSize: 15, fontWeight: '700' },
  actionHint: { fontSize: 12 },
  pressed: { opacity: 0.7 },
});

import {
  EXPENSE_CATEGORY_LABELS,
  formatINR,
  formatPhone,
  ROLE_LABELS,
  rupeesToPaise,
  STAFF_DOCUMENT_LABELS,
  todayISO,
  type ExpensesMonthDTO,
} from '@atlease/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, Card, ErrorState, LoadingState, Row, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { hostelPhotoSource } from '@/lib/photos';
import { useStaffMember } from '@/lib/queries';
import { useCan } from '@/lib/roles';
import { isoToDmy } from '@/screens/tenant-form';

type PayKind = 'salary_advance' | 'salary';

/** One staff member: this month's salary, advances and payments, and their details. */
export default function StaffDetailScreen() {
  const { staffId = '' } = useLocalSearchParams<{ staffId: string }>();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const canManage = useCan('staff.manage');
  const canPay = useCan('expense.manage');
  const staff = useStaffMember(staffId);
  const month = todayISO().slice(0, 7);
  const payments = useQuery({
    queryKey: ['expenses', month, 'staff', staffId],
    queryFn: () => api.get<ExpensesMonthDTO>(`/v1/expenses?month=${month}&staffId=${staffId}`),
    enabled: canPay,
  });

  const [paying, setPaying] = useState<PayKind | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (staff.isLoading) {
    return (
      <Screen edges={['left', 'right']}>
        <LoadingState />
      </Screen>
    );
  }
  if (staff.error || !staff.data) {
    return (
      <Screen edges={['left', 'right']}>
        <ErrorState error={staff.error} onRetry={() => void staff.refetch()} />
      </Screen>
    );
  }
  const s = staff.data;
  const p = s.profile;
  const sal = s.salary;

  const open = (kind: PayKind) => {
    setPaying(kind);
    setAmount(kind === 'salary' && sal.due > 0 ? String(sal.due / 100) : '');
    setNote('');
  };

  const pay = async () => {
    if (!paying || !Number(amount)) return;
    setBusy(true);
    try {
      await api.post('/v1/expenses', {
        category: paying,
        amount: rupeesToPaise(Number(amount)),
        date: todayISO(),
        staffId,
        ...(note.trim() ? { note } : {}),
      });
      await queryClient.invalidateQueries();
      setPaying(null);
    } catch (err) {
      Alert.alert('Could not save', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert(`Remove ${s.user.name ?? 'this staff member'}?`, 'They lose access to the app at once. Their past payments stay in the records.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void api
            .delete(`/v1/staff/${staffId}`)
            .then(async () => {
              await queryClient.invalidateQueries();
              router.back();
            })
            .catch((err: unknown) => Alert.alert('Could not remove', err instanceof ApiError ? err.message : 'Please try again.')),
      },
    ]);

  return (
    <Screen edges={['left', 'right']} refreshing={staff.isRefetching} onRefresh={() => void staff.refetch()}>
      <Stack.Screen options={{ title: 'Staff' }} />

      <Card>
        <Row gap={Spacing.md}>
          <View style={styles.flex}>
            <AppText variant="heading">{s.user.name ?? 'Staff member'}</AppText>
            <AppText color="textSecondary">
              {p?.designation ?? ROLE_LABELS[s.role]} · {formatPhone(s.user.phone)}
            </AppText>
            {s.memberCodes.length > 0 ? (
              <AppText variant="label" color="primary">
                Member ID: {s.memberCodes.map((c) => c.code).join(', ')}
              </AppText>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Call"
            onPress={() => void Linking.openURL(`tel:${s.user.phone}`)}
            style={({ pressed }) => [styles.call, { backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
            <AppText variant="label" color="primary">
              Call
            </AppText>
          </Pressable>
        </Row>
      </Card>

      <View style={[styles.salary, { backgroundColor: theme.primary }]}>
        <AppText variant="caption" style={styles.salaryLabel}>
          Salary this month
        </AppText>
        <View style={styles.salaryRow}>
          <View style={styles.flex}>
            <AppText variant="caption" style={styles.salaryLabel}>
              Salary
            </AppText>
            <AppText variant="subheading" style={styles.white}>
              {formatINR(sal.salary)}
            </AppText>
          </View>
          <View style={styles.flex}>
            <AppText variant="caption" style={styles.salaryLabel}>
              Advance given
            </AppText>
            <AppText variant="subheading" style={styles.white}>
              {formatINR(sal.advances)}
            </AppText>
          </View>
          <View style={styles.flex}>
            <AppText variant="caption" style={styles.salaryLabel}>
              Left to pay
            </AppText>
            <AppText variant="subheading" style={styles.yellow}>
              {sal.due > 0 ? formatINR(sal.due) : 'Paid'}
            </AppText>
          </View>
        </View>
        {sal.paid > 0 ? (
          <AppText variant="caption" style={styles.salaryLabel}>
            Salary paid: {formatINR(sal.paid)}
          </AppText>
        ) : null}
      </View>

      {canPay ? (
        <Row gap={Spacing.md}>
          <Button title="Give advance" variant="secondary" onPress={() => open('salary_advance')} style={styles.flex} />
          <Button title="Pay salary" onPress={() => open('salary')} style={styles.flex} disabled={sal.salary === 0} />
        </Row>
      ) : null}

      {payments.data && payments.data.expenses.length > 0 ? (
        <Card>
          <AppText variant="subheading">Paid this month</AppText>
          {payments.data.expenses.map((e) => (
            <Row key={e.id}>
              <View style={styles.flex}>
                <AppText>{EXPENSE_CATEGORY_LABELS[e.category]}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {isoToDmy(e.date)}
                  {e.note ? ` · ${e.note}` : ''}
                </AppText>
              </View>
              <AppText variant="label">{formatINR(e.amount)}</AppText>
            </Row>
          ))}
        </Card>
      ) : null}

      {p ? (
        <Card>
          <AppText variant="subheading">Details</AppText>
          {p.joiningDate ? <AppText color="textSecondary">Joined {isoToDmy(p.joiningDate)}</AppText> : null}
          {p.gender ? <AppText color="textSecondary">Gender: {p.gender}</AppText> : null}
          {p.dob ? <AppText color="textSecondary">Born {isoToDmy(p.dob)}</AppText> : null}
          {p.address ? <AppText color="textSecondary">Permanent address: {p.address}</AppText> : null}
          {p.localAddress ? <AppText color="textSecondary">Local address: {p.localAddress}</AppText> : null}
          {p.emergencyPhone ? <AppText color="textSecondary">Emergency: {formatPhone(p.emergencyPhone)}</AppText> : null}
          {p.documents.length > 0 ? (
            <View style={styles.docs}>
              {p.documents.map((d) => (
                <View key={d.id} style={styles.docItem}>
                  {d.contentType.startsWith('image/') ? (
                    <Image source={hostelPhotoSource(d.path)} style={styles.docImage} contentFit="cover" />
                  ) : (
                    <View style={[styles.docImage, { backgroundColor: theme.surfaceMuted }]} />
                  )}
                  <AppText variant="caption" color="textSecondary">
                    {STAFF_DOCUMENT_LABELS[d.kind]}
                  </AppText>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      {canManage ? <Button title="Edit details" variant="secondary" onPress={() => router.push(`/owner/staff/edit/${staffId}`)} /> : null}
      {canManage ? <Button title="Remove staff member" variant="danger" onPress={remove} /> : null}

      <Modal visible={paying !== null} transparent animationType="fade" onRequestClose={() => setPaying(null)}>
        <Pressable style={styles.backdrop} onPress={() => setPaying(null)}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.background }]} onPress={() => undefined}>
            <AppText variant="heading">{paying === 'salary_advance' ? 'Give advance' : 'Pay salary'}</AppText>
            <AppText color="textSecondary">
              {paying === 'salary_advance'
                ? 'An advance is taken off this month’s salary.'
                : `Left to pay this month: ${formatINR(sal.due)}`}
            </AppText>
            <TextField label="Amount" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus />
            <TextField label="Note (optional)" value={note} onChangeText={setNote} />
            <Row gap={Spacing.md}>
              <Button title="Cancel" variant="secondary" onPress={() => setPaying(null)} style={styles.flex} />
              <Button title="Save" onPress={() => void pay()} loading={busy} disabled={!Number(amount)} style={styles.flex} />
            </Row>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  call: { borderRadius: Radius.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  salary: { borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.sm },
  salaryRow: { flexDirection: 'row', gap: Spacing.md },
  salaryLabel: { color: 'rgba(255,255,255,0.8)' },
  white: { color: '#FFFFFF' },
  yellow: { color: '#FCD34D' },
  docs: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md, marginTop: Spacing.sm },
  docItem: { gap: 4, alignItems: 'center' },
  docImage: { width: 96, height: 96, borderRadius: Radius.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,12,40,0.45)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: Radius.lg, borderTopRightRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
});

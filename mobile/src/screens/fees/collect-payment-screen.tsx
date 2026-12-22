import {
  collectPaymentSchema,
  formatINR,
  OFFLINE_PAYMENT_MODES,
  PAYMENT_MODE_LABELS,
  paiseToRupees,
  rupeesToPaise,
  todayISO,
  type OfflinePaymentMode,
  type ReceiptDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, Card, InlineError, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useStudentAccount } from '@/lib/finance';
import { useRoleBase } from '@/lib/roles';

// Cash is taken on the Payment screen, where the person who has it confirms with an OTP.
const MODES = OFFLINE_PAYMENT_MODES.filter((m) => m !== 'cash').map((value) => ({ value, label: PAYMENT_MODE_LABELS[value] }));

/** Staff record money paid to the hostel by UPI, bank or cheque; the receipt opens afterwards. */
export default function CollectPaymentScreen() {
  const { studentId = '' } = useLocalSearchParams<{ studentId: string }>();
  const base = useRoleBase();
  const queryClient = useQueryClient();
  const account = useStudentAccount(studentId);
  const [amount, setAmount] = useState<string | null>(null);
  const [mode, setMode] = useState<OfflinePaymentMode>('upi');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayISO());
  const [remarks, setRemarks] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (account.isLoading) return <LoadingState />;
  const outstanding = account.data?.outstanding ?? 0;
  // Until the user types, suggest the full amount due.
  const amountText = amount ?? (outstanding > 0 ? String(paiseToRupees(outstanding)) : '');

  const submit = async () => {
    const payload = {
      amount: amountText ? rupeesToPaise(Number(amountText)) : 0,
      mode,
      reference: reference.trim() || undefined,
      paidOn,
      remarks: remarks.trim() || undefined,
    };
    const parsed = collectPaymentSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const receipt = await api.post<ReceiptDTO>(`/v1/students/${studentId}/payments`, parsed.data);
      await queryClient.invalidateQueries();
      router.replace(`${base}/receipt/${receipt.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save the payment. Please try again.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Save and make receipt" onPress={submit} loading={saving} />}>
        <Stack.Screen options={{ title: 'Collect payment' }} />
        <Card>
          <AppText variant="caption" color="textSecondary">
            Due now
          </AppText>
          <AppText variant="heading">{formatINR(outstanding)}</AppText>
          {account.data && account.data.credit > 0 ? (
            <AppText variant="caption" color="textSecondary">
              Advance already paid: {formatINR(account.data.credit)}
            </AppText>
          ) : null}
        </Card>
        <TextField
          label="Amount received"
          prefix="₹"
          value={amountText}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          hint="More than the due amount is kept as advance for the next bills."
          error={errors.amount}
        />
        <OptionGroup label="Paid by" options={MODES} value={mode} onChange={setMode} error={errors.mode} />
        {mode !== 'cash' ? (
          <TextField
            label={mode === 'cheque' ? 'Cheque number' : 'Reference / UTR (optional)'}
            value={reference}
            onChangeText={setReference}
            autoCapitalize="characters"
            error={errors.reference}
          />
        ) : null}
        <TextField label="Date received" value={paidOn} onChangeText={setPaidOn} placeholder="YYYY-MM-DD" error={errors.paidOn} />
        <TextField label="Remarks (optional)" value={remarks} onChangeText={setRemarks} error={errors.remarks} />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

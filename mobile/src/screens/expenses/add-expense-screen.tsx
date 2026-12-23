import {
  createExpenseSchema,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAY_MODE_LABELS,
  EXPENSE_PAY_MODES,
  rupeesToPaise,
  SALARY_EXPENSE_CATEGORIES,
  todayISO,
  type ExpenseCategory,
  type ExpensePayMode,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { FormSection } from '@/components/form';
import { AppText, Button, InlineError, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useHostels, useStaffList } from '@/lib/queries';
import { useCan } from '@/lib/roles';
import { dmyToIso, formatDmyInput, isoToDmy } from '@/screens/tenant-form';

const CATEGORIES = EXPENSE_CATEGORIES.map((value) => ({ value, label: EXPENSE_CATEGORY_LABELS[value] }));
const PAY_MODES = EXPENSE_PAY_MODES.map((value) => ({ value, label: EXPENSE_PAY_MODE_LABELS[value] }));

/** Records money spent. Salary and advances are paid to a staff member. */
export default function AddExpenseScreen() {
  const queryClient = useQueryClient();
  const hostels = useHostels();
  const staff = useStaffList();
  const canAddStaff = useCan('staff.manage');
  const [category, setCategory] = useState<ExpenseCategory | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [party, setParty] = useState('');
  const [payMode, setPayMode] = useState<ExpensePayMode>('cash');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(isoToDmy(todayISO()));
  const [hostelId, setHostelId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const forStaff = category !== null && (SALARY_EXPENSE_CATEGORIES as readonly string[]).includes(category);

  const save = async () => {
    const iso = dmyToIso(date);
    const parsed = createExpenseSchema.safeParse({
      category: category ?? undefined,
      amount: amount.trim() ? rupeesToPaise(Number(amount)) : 0,
      date: iso ?? '',
      ...(hostelId ? { hostelId } : {}),
      ...(forStaff && staffId ? { staffId } : {}),
      ...(!forStaff && party.trim() ? { party: party.trim() } : {}),
      payMode,
      ...(note.trim() ? { note } : {}),
    });
    if (!parsed.success || !iso) {
      const found: Record<string, string> = {};
      if (!parsed.success) for (const i of parsed.error.issues) found[i.path.map(String).join('.')] ??= i.message;
      if (!iso) found.date = 'Enter the date as DD/MM/YYYY';
      setErrors(found);
      setError('Please fill in the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await api.post('/v1/expenses', parsed.data);
      await queryClient.invalidateQueries();
      router.back();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Save expense" onPress={() => void save()} loading={saving} />}>
        <Stack.Screen options={{ title: 'Add expense' }} />
        <FormSection title="What was it for?">
          <OptionGroup label="Category" options={CATEGORIES} value={category} onChange={setCategory} error={errors.category} />
          {forStaff ? (
            staff.data && staff.data.length === 0 ? (
              <View style={styles.noStaff}>
                <AppText color="warning">No staff added yet. Add the staff member first, then pay their salary here.</AppText>
                {canAddStaff ? <Button title="+ Add staff" variant="secondary" onPress={() => router.push('/owner/staff/new')} /> : null}
              </View>
            ) : (
              <OptionGroup
                label="Paid to (staff)"
                options={(staff.data ?? []).map((s) => ({
                  value: s.id,
                  label: `${s.user.name ?? s.user.phone}${s.profile?.designation ? ` · ${s.profile.designation}` : ''}`,
                }))}
                value={staffId}
                onChange={setStaffId}
                error={errors.staffId}
              />
            )
          ) : category ? (
            <TextField
              label="Paid to (party name)"
              value={party}
              onChangeText={setParty}
              placeholder="e.g. MPEB, Sharma Kirana, Ramesh plumber"
              error={errors.party}
            />
          ) : null}
        </FormSection>
        <FormSection title="Amount">
          <TextField label="Amount" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} />
          <OptionGroup label="Paid by" options={PAY_MODES} value={payMode} onChange={setPayMode} error={errors.payMode} />
          <TextField
            label="Date"
            value={date}
            onChangeText={(v) => setDate(formatDmyInput(v))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            maxLength={10}
            error={errors.date}
          />
          {(hostels.data?.length ?? 0) > 1 ? (
            <OptionGroup
              label="Hostel (optional)"
              options={(hostels.data ?? []).map((h) => ({ value: h.id, label: h.name }))}
              value={hostelId}
              onChange={(v) => setHostelId((cur) => (cur === v ? null : v))}
            />
          ) : null}
          <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Plumber for room 102" error={errors.note} />
        </FormSection>
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, noStaff: { gap: 8 } });

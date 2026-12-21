import {
  CHARGE_CATEGORY_LABELS,
  createChargeSchema,
  MANUAL_CHARGE_CATEGORIES,
  rupeesToPaise,
  todayISO,
  type ManualChargeCategory,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { Button, InlineError, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';

const CATEGORIES = MANUAL_CHARGE_CATEGORIES.map((value) => ({ value, label: CHARGE_CATEGORY_LABELS[value] }));

/** One-off bill for a student: electricity, laundry, damages... */
export default function AddChargeScreen() {
  const { studentId = '' } = useLocalSearchParams<{ studentId: string }>();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<ManualChargeCategory>('electricity');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(todayISO());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const payload = {
      items: [
        {
          category,
          description: description.trim() || CHARGE_CATEGORY_LABELS[category],
          amount: amount ? rupeesToPaise(Number(amount)) : 0,
        },
      ],
      dueDate,
    };
    const parsed = createChargeSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path.at(-1)), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await api.post(`/v1/students/${studentId}/invoices`, parsed.data);
      await queryClient.invalidateQueries();
      router.back();
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not add the charge.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Add charge" onPress={submit} loading={saving} />}>
        <Stack.Screen options={{ title: 'Add charge' }} />
        <OptionGroup label="What for" options={CATEGORIES} value={category} onChange={setCategory} />
        <TextField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder={CHARGE_CATEGORY_LABELS[category]}
          error={errors.description}
        />
        <TextField label="Amount" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={errors.amount} />
        <TextField label="Due date" value={dueDate} onChangeText={setDueDate} placeholder="YYYY-MM-DD" error={errors.dueDate} />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_CATEGORY_LABELS,
  createComplaintSchema,
  type ComplaintCategory,
  type ComplaintDetailDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { FormSection } from '@/components/form';
import { Button, EmptyState, ErrorState, InlineError, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useComplaintRecipients } from '@/lib/complaints';

const CATEGORIES = COMPLAINT_CATEGORIES.map((value) => ({ value, label: COMPLAINT_CATEGORY_LABELS[value] }));

/** A tenant writes a complaint to the owner or a staff member they choose. */
export default function NewComplaintScreen() {
  const queryClient = useQueryClient();
  const people = useComplaintRecipients();
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [category, setCategory] = useState<ComplaintCategory | null>(null);
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const send = async () => {
    const parsed = createComplaintSchema.safeParse({ assigneeId: assigneeId ?? undefined, category: category ?? undefined, text });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.path[0] === 'assigneeId' ? 'Choose who to send it to' : i.message;
      setErrors(found);
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const complaint = await api.post<ComplaintDetailDTO>('/v1/my/complaints', parsed.data);
      await queryClient.invalidateQueries({ queryKey: ['complaints'] });
      router.replace(`/student/complaint/${complaint.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send. Please try again.');
      setSaving(false);
    }
  };

  if (people.isLoading) return <LoadingState />;
  if (people.error) return <ErrorState error={people.error} onRetry={() => void people.refetch()} />;
  if (!people.data?.length) return <EmptyState title="No one to send to" message="Your hostel has not set up its staff yet." />;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Send complaint" onPress={() => void send()} loading={saving} />}>
        <FormSection title="Send to">
          <OptionGroup
            label="Who should handle it?"
            options={people.data.map((p) => ({ value: p.id, label: `${p.name} · ${p.title}` }))}
            value={assigneeId}
            onChange={setAssigneeId}
            error={errors.assigneeId}
          />
        </FormSection>
        <FormSection title="Complaint">
          <OptionGroup label="About" options={CATEGORIES} value={category} onChange={setCategory} error={errors.category} />
          <TextField
            label="What is the problem?"
            value={text}
            onChangeText={setText}
            placeholder="e.g. No hot water in room 201 since morning"
            multiline
            error={errors.text}
          />
        </FormSection>
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

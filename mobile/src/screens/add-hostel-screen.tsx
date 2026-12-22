import type { HostelDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { Button, InlineError, Screen } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { uploadHostelPhotos } from '@/lib/photos';
import { emptyHostelForm, HostelFormFields, photoList, validateHostelForm, type HostelFormState } from '@/screens/hostel-form';

export default function AddHostelScreen() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<HostelFormState>(() => emptyHostelForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const submit = async () => {
    const checked = validateHostelForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      setError('Please fill in the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setSaving('Saving hostel…');
    let hostel: HostelDTO;
    try {
      // The short code is made from the name by the server.
      hostel = await api.post<HostelDTO>('/v1/hostels', checked.hostel);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(null);
      return;
    }

    const photos = photoList(form.photos);
    if (photos.length > 0) {
      const { failed, error: uploadError } = await uploadHostelPhotos(hostel.id, photos, (done, total) =>
        setSaving(done < total ? `Uploading photo ${done + 1} of ${total}…` : 'Finishing…'),
      );
      if (failed > 0) {
        Alert.alert(
          'Hostel saved',
          `${failed} of ${photos.length} photos could not be uploaded. ${uploadError instanceof Error ? uploadError.message : ''}`.trim(),
        );
      }
    }
    await queryClient.invalidateQueries();
    router.replace(`/owner/hostel/${hostel.id}`);
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={<Button title={saving ?? 'Save hostel'} onPress={() => void submit()} loading={saving !== null && saving === 'Saving hostel…'} disabled={saving !== null} />}>
        <HostelFormFields value={form} onChange={setForm} errors={errors} />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

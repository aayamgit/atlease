import type { HostelDTO, HostelSummaryDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { Button, ErrorState, InlineError, LoadingState, Screen } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { uploadHostelPhotos } from '@/lib/photos';
import { useHostel } from '@/lib/queries';
import { formFromHostel, HostelFormFields, photoList, validateHostelForm, type HostelFormState } from '@/screens/hostel-form';

/** Change a hostel's details and add or remove photos (also how an address is added later). */
export default function EditHostelScreen() {
  const { hostelId = '' } = useLocalSearchParams<{ hostelId: string }>();
  const hostel = useHostel(hostelId);

  if (hostel.isLoading) {
    return (
      <Screen edges={['left', 'right']}>
        <LoadingState />
      </Screen>
    );
  }
  if (hostel.error || !hostel.data) {
    return (
      <Screen edges={['left', 'right']}>
        <ErrorState error={hostel.error} onRetry={() => void hostel.refetch()} />
      </Screen>
    );
  }
  return <EditForm hostel={hostel.data} />;
}

function EditForm({ hostel }: { hostel: HostelSummaryDTO }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<HostelFormState>(() => formFromHostel(hostel));
  const [saved, setSaved] = useState(hostel.photos);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const deleteSaved = (photoId: string) => {
    Alert.alert('Delete this photo?', 'It is removed from the hostel for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void api
            .delete(`/v1/hostels/${hostel.id}/photos/${photoId}`)
            .then(() => {
              setSaved((list) => list.filter((p) => p.id !== photoId));
              void queryClient.invalidateQueries();
            })
            .catch((err: unknown) => Alert.alert('Could not delete', err instanceof ApiError ? err.message : 'Please try again.'));
        },
      },
    ]);
  };

  const submit = async () => {
    const checked = validateHostelForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      setError('Please fix the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setSaving('Saving…');
    try {
      await api.patch<HostelDTO>(`/v1/hostels/${hostel.id}`, checked.hostel);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(null);
      return;
    }
    const photos = photoList(form.photos);
    if (photos.length > 0) {
      const { failed } = await uploadHostelPhotos(hostel.id, photos, (done, total) =>
        setSaving(done < total ? `Uploading photo ${done + 1} of ${total}…` : 'Finishing…'),
      );
      if (failed > 0) Alert.alert('Details saved', `${failed} of ${photos.length} photos could not be uploaded. Please try them again.`);
    }
    await queryClient.invalidateQueries();
    router.back();
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={<Button title={saving ?? 'Save changes'} onPress={() => void submit()} loading={saving === 'Saving…'} disabled={saving !== null} />}>
        <HostelFormFields value={form} onChange={setForm} errors={errors} savedPhotos={saved} onDeleteSaved={deleteSaved} />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

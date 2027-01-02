import { updateInviteSchema, type InviteLinkDTO, type StudentListItemDTO } from '@atlease/shared';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, InlineError, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, fieldErrors } from '@/lib/api';

/**
 * Corrects someone who has an admission link and has not filled in the form. A new number gets a
 * new link, and the old link stops working. Mount it with a `key` per person, so it starts fresh.
 */
export function EditReservedSheet({ person, onClose, onSaved }: { person: StudentListItemDTO; onClose: () => void; onSaved: (result: InviteLinkDTO) => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const [name, setName] = useState(person.name);
  const [phone, setPhone] = useState(person.phone.replace(/^\+91/, ''));
  const [joining, setJoining] = useState(person.admissionDate ?? '');
  const [leaving, setLeaving] = useState(person.expectedCheckoutDate ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const parsed = updateInviteSchema.safeParse({ name, phone, admissionDate: joining.trim(), expectedCheckoutDate: leaving.trim() });
    setError(null);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      onSaved(await api.patch<InviteLinkDTO>(`/v1/hostels/${person.hostel?.id}/invites/${person.pendingInviteId}`, parsed.data));
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Spacing.lg + (keyboard || insets.bottom) }]}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <AppText variant="heading">Edit {person.name}</AppText>
          <TextField label="Name" value={name} onChangeText={setName} error={errors.name} />
          <TextField
            label="Mobile number"
            prefix="+91"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            hint="If you change it, a new form link goes to the new number and the old link stops working."
            error={errors.phone}
          />
          <TextField label="Joining date" value={joining} onChangeText={setJoining} placeholder="YYYY-MM-DD" maxLength={10} error={errors.admissionDate} />
          <TextField label="Leaving date" value={leaving} onChangeText={setLeaving} placeholder="YYYY-MM-DD" maxLength={10} error={errors.expectedCheckoutDate} />
          <InlineError message={error} />
          <Button title="Save" onPress={() => void save()} loading={saving} />
          <Button title="Close" variant="ghost" onPress={onClose} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15, 18, 50, 0.45)' },
  sheet: { marginTop: 'auto', maxHeight: '92%', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: Spacing.lg, paddingHorizontal: Spacing.lg },
  content: { gap: Spacing.md },
});

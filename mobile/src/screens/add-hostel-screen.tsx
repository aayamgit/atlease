import { createHostelSchema, type HostelCategory, type HostelDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, InlineError, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';

const CATEGORIES: ReadonlyArray<{ value: HostelCategory; label: string }> = [
  { value: 'boys', label: 'Boys' },
  { value: 'girls', label: 'Girls' },
  { value: 'coliving', label: 'Co-living' },
];

/** "Sunrise Boys Hostel" -> "SUN" */
const suggestCode = (name: string) => name.replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase();

export default function AddHostelScreen() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const [category, setCategory] = useState<HostelCategory | null>(null);
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const parsed = createHostelSchema.safeParse({
      name,
      code,
      category: category ?? undefined,
      address: { line1, city, state, pincode },
      contactPhone: contactPhone.trim() || undefined,
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.map(String).join('.'), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const hostel = await api.post<HostelDTO>('/v1/hostels', parsed.data);
      await queryClient.invalidateQueries();
      router.replace(`/owner/hostel/${hostel.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Save hostel" onPress={submit} loading={saving} />}>
        <TextField
          label="Hostel name"
          value={name}
          onChangeText={(v) => {
            setName(v);
            if (!codeEdited) setCode(suggestCode(v));
          }}
          placeholder="e.g. Sunrise Boys Hostel"
          error={errors.name}
        />
        <TextField
          label="Short code"
          value={code}
          onChangeText={(v) => {
            setCodeEdited(true);
            setCode(v.toUpperCase());
          }}
          autoCapitalize="characters"
          maxLength={10}
          hint="Used in bed labels, e.g. SUN-205-B"
          error={errors.code}
        />
        <OptionGroup label="Who stays here" options={CATEGORIES} value={category} onChange={setCategory} error={errors.category} />

        <AppText variant="subheading">Address</AppText>
        <TextField label="Street / area" value={line1} onChangeText={setLine1} error={errors['address.line1']} />
        <TextField label="City" value={city} onChangeText={setCity} error={errors['address.city']} />
        <TextField label="State" value={state} onChangeText={setState} error={errors['address.state']} />
        <TextField
          label="Pincode"
          value={pincode}
          onChangeText={setPincode}
          keyboardType="number-pad"
          maxLength={6}
          error={errors['address.pincode']}
        />
        <TextField
          label="Hostel contact number (optional)"
          value={contactPhone}
          onChangeText={setContactPhone}
          keyboardType="phone-pad"
          prefix="+91"
          error={errors.contactPhone}
        />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

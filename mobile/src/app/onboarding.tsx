import { createOrganizationSchema, formatPhone } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, Card, InlineError, Screen, TextField } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

/** First run for a new hostel owner: create the business. */
export default function OnboardingScreen() {
  const { session, createOrganization, logout } = useAuth();
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState(session?.user.name ?? '');
  const [city, setCity] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const parsed = createOrganizationSchema.safeParse({ name, ownerName, city: city || undefined });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setLoading(true);
    try {
      await createOrganization(parsed.data);
      // This screen stays allowed for signed-in users, so move on explicitly.
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title="Set up your property" back={false}>
        <AppText variant="title" style={styles.title}>
          Set up your hostel, PG or apartment
        </AppText>
        <AppText color="textSecondary">You can add rooms, staff and more properties after this.</AppText>

        <TextField label="Hostel / PG / apartment name" value={name} onChangeText={setName} placeholder="e.g. Aashiyana Girls Hostel, Sai PG" error={errors.name} />
        <TextField label="Your name" value={ownerName} onChangeText={setOwnerName} placeholder="Full name" error={errors.ownerName} />
        <TextField label="City (optional)" value={city} onChangeText={setCity} placeholder="e.g. Indore" error={errors.city} />
        <InlineError message={error} />
        <Button title="Continue" onPress={submit} loading={loading} />

        <Card>
          <AppText variant="subheading">Staff or student?</AppText>
          <AppText color="textSecondary">
            Ask your hostel to add {session ? formatPhone(session.user.phone) : 'your number'} in Atlease, then log in again.
          </AppText>
          <Button title="Log out" variant="secondary" onPress={logout} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { marginTop: 32 },
});

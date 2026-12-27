import type { DeleteAccountDTO } from '@atlease/shared';
import { useState } from 'react';
import { Alert } from 'react-native';
import { AppText, Button, Card, InlineError, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { isoToDmy } from '@/screens/tenant-form';
import { useAuth } from '@/providers/auth-provider';

/** Deletes the account from inside the app, as the App Store and Play Store require. */
export function DeleteAccount() {
  const { session, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOwner = session?.memberships.some((m) => m.role === 'owner') ?? false;

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const { dataDeletedBy } = await api.post<DeleteAccountDTO>('/v1/me/delete-account', { confirm: typed });
      await logout();
      Alert.alert(
        'Account deleted',
        dataDeletedBy
          ? `Your business is closed. All its data will be deleted by ${isoToDmy(dataDeletedBy)}. Changed your mind? Contact atLease support before that day.`
          : 'Your login and personal details are removed from atLease.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the account. Please try again.');
      setBusy(false);
    }
  };

  if (!open) return <Button title="Delete account" variant="ghost" onPress={() => setOpen(true)} />;

  return (
    <Card>
      <AppText variant="subheading">Delete your account?</AppText>
      {isOwner ? (
        <AppText color="textSecondary">
          Your business closes now: you, your staff and your tenants can no longer use atLease for it. All hostels, tenants, payments and photos are
          deleted within 30 days. Until then atLease support can bring it back.
        </AppText>
      ) : (
        <AppText color="textSecondary">
          Your login, mobile number, email and password are removed now. This cannot be undone. Your hostel keeps its own records of your stay or work
          and of payments.
        </AppText>
      )}
      <TextField
        label="Type DELETE to confirm"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!busy}
      />
      <InlineError message={error} />
      <Button title="Delete my account" variant="danger" loading={busy} disabled={typed.trim().toUpperCase() !== 'DELETE'} onPress={() => void remove()} />
      <Button
        title="Keep my account"
        variant="secondary"
        disabled={busy}
        onPress={() => {
          setOpen(false);
          setTyped('');
          setError(null);
        }}
      />
    </Card>
  );
}

import { ROLE_LABELS } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { AppText, Badge, Button, Card, InlineError, Screen } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

/** For people with more than one role, e.g. a warden in two businesses. */
export default function ChooseRoleScreen() {
  const { session, membership, switchMembership, logout } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ownsBusiness = session?.memberships.some((m) => m.role === 'owner') ?? false;

  const choose = async (membershipId: string) => {
    setBusyId(membershipId);
    setError(null);
    try {
      if (membershipId !== membership?.id) await switchMembership(membershipId);
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not switch. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Screen title="Continue as" back={false}>
      <AppText variant="title" style={{ marginTop: 32 }}>
        Continue as
      </AppText>
      {session?.memberships.map((m) => (
        <Card key={m.id} onPress={() => void choose(m.id)}>
          <AppText variant="subheading">{m.organization.name}</AppText>
          <Badge label={ROLE_LABELS[m.role]} tone={m.id === membership?.id ? 'primary' : 'neutral'} />
          {m.organization.status === 'suspended' ? <AppText color="danger">This account is suspended.</AppText> : null}
          {busyId === m.id ? <AppText color="textSecondary">Switching…</AppText> : null}
        </Card>
      ))}
      <InlineError message={error} />
      {!ownsBusiness ? (
        <Button title="Start my own hostel business" variant="secondary" onPress={() => router.push('/onboarding')} />
      ) : null}
      <Button title="Log out" variant="ghost" onPress={logout} />
    </Screen>
  );
}

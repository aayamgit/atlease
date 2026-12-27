import { formatPhone, ROLE_LABELS } from '@atlease/shared';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { DeleteAccount } from '@/components/delete-account';
import { AppText, Badge, Button, Card, Screen } from '@/components/ui';
import { API_URL, APP_VERSION } from '@/lib/config';
import { confirmAction } from '@/lib/confirm';
import { useAuth } from '@/providers/auth-provider';

/** "More" / "Profile" tab: who is logged in, switching role, logout. */
export default function AccountScreen({ children }: { children?: ReactNode }) {
  const { session, membership, logout } = useAuth();
  if (!session) return null;

  const onLogout = async () => {
    if (await confirmAction('Log out?', 'You will need an OTP to log in again.', 'Log out')) await logout();
  };

  return (
    <Screen title="Account">
      <Card>
        <AppText variant="subheading">{session.user.name ?? 'Your account'}</AppText>
        <AppText color="textSecondary">{formatPhone(session.user.phone)}</AppText>
      </Card>
      {membership ? (
        <Card>
          <AppText variant="caption" color="textSecondary">
            Using Atlease as
          </AppText>
          <AppText variant="subheading">{membership.organization.name}</AppText>
          <Badge label={ROLE_LABELS[membership.role]} tone="primary" />
          {membership.organization.status === 'trial' ? (
            <AppText variant="caption" color="textSecondary">
              Free trial
            </AppText>
          ) : null}
        </Card>
      ) : null}
      {session.memberships.length > 1 ? (
        <Button title="Switch business / role" variant="secondary" onPress={() => router.push('/choose-role')} />
      ) : null}
      {children}
      <Button title="Log out" variant="danger" onPress={onLogout} />
      <DeleteAccount />
      <AppText variant="caption" color="textSecondary">
        Atlease v{APP_VERSION}
        {__DEV__ ? ` · API ${API_URL}` : ''}
      </AppText>
    </Screen>
  );
}

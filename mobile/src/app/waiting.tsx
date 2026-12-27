import { formatPhone, SIGNUP_ACCOUNT_TYPE_LABELS } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { DeleteAccount } from '@/components/delete-account';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { useAuth } from '@/providers/auth-provider';

/**
 * Wardens, students and guardians who signed up themselves: they see this until a hostel adds
 * their number. Pull down or tap "Check again" once the hostel says it is done.
 */
export default function WaitingScreen() {
  const { session, reload, logout } = useAuth();
  const [checking, setChecking] = useState(false);
  const phone = session ? formatPhone(session.user.phone) : 'your number';
  const as = session?.user.signupAs ? SIGNUP_ACCOUNT_TYPE_LABELS[session.user.signupAs] : null;

  const check = async () => {
    setChecking(true);
    await reload();
    setChecking(false);
    router.replace('/');
  };

  return (
    <Screen title="Welcome" back={false} refreshing={checking} onRefresh={() => void check()}>
      <AppText variant="title">Hi {session?.user.name?.split(' ')[0] ?? 'there'}, your account is ready</AppText>
      <Card>
        {as ? (
          <AppText variant="caption" color="textSecondary">
            Signed up as {as}
          </AppText>
        ) : null}
        <AppText variant="subheading">Ask your hostel to add you</AppText>
        <AppText color="textSecondary">
          Your hostel adds {phone} in atLease. As soon as they do, your room, fees and notices show up here.
        </AppText>
        <Button title="Check again" onPress={() => void check()} loading={checking} />
      </Card>
      <Card>
        <AppText variant="subheading">Own a hostel or PG?</AppText>
        <AppText color="textSecondary">Set up your business and start a 14-day free trial.</AppText>
        <Button title="Set up my hostel" variant="secondary" onPress={() => router.push('/onboarding')} />
      </Card>
      <Button title="Log out" variant="ghost" onPress={() => void logout()} />
      <DeleteAccount />
    </Screen>
  );
}

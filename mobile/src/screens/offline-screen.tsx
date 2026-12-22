import { useState } from 'react';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { useAuth } from '@/providers/auth-provider';

/** Shown at start-up when a session exists but the server cannot be reached. */
export default function OfflineScreen() {
  const { reload, logout } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    await reload();
    setRetrying(false);
  };

  return (
    <Screen back={false}>
      <Card style={{ marginTop: 64 }}>
        <AppText variant="heading">Cannot reach Atlease</AppText>
        <AppText color="textSecondary">Check your internet connection and try again.</AppText>
        <Button title="Try again" onPress={retry} loading={retrying} />
        <Button title="Log out" variant="ghost" onPress={logout} />
      </Card>
    </Screen>
  );
}

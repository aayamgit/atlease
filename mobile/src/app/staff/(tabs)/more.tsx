import { router } from 'expo-router';
import { Button } from '@/components/ui';
import { useCan } from '@/lib/roles';
import AccountScreen from '@/screens/account-screen';

export default function StaffMoreScreen() {
  const canSeeFees = useCan('fee.read');
  return (
    <AccountScreen>
      {canSeeFees ? <Button title="Collections" variant="secondary" onPress={() => router.push('/staff/collections')} /> : null}
    </AccountScreen>
  );
}

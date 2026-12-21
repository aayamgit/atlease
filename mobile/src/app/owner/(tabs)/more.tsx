import { router } from 'expo-router';
import { AppText, Button, Card } from '@/components/ui';
import AccountScreen from '@/screens/account-screen';

export default function OwnerMoreScreen() {
  return (
    <AccountScreen>
      <Button title="Online payments (Cashfree)" variant="secondary" onPress={() => router.push('/owner/settings/payments')} />
      <Card>
        <AppText variant="subheading">Coming next</AppText>
        <AppText color="textSecondary">Reports, staff management on mobile, hostel calls and hostel settings.</AppText>
      </Card>
    </AccountScreen>
  );
}

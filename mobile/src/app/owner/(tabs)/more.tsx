import { AppText, Card } from '@/components/ui';
import AccountScreen from '@/screens/account-screen';

export default function OwnerMoreScreen() {
  return (
    <AccountScreen>
      <Card>
        <AppText variant="subheading">Coming next</AppText>
        <AppText color="textSecondary">Reports, staff management on mobile, hostel calls and hostel settings.</AppText>
      </Card>
    </AccountScreen>
  );
}

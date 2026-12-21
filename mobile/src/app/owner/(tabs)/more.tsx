import { AppText, Card } from '@/components/ui';
import AccountScreen from '@/screens/account-screen';

export default function OwnerMoreScreen() {
  return (
    <AccountScreen>
      <Card>
        <AppText variant="subheading">Coming next</AppText>
        <AppText color="textSecondary">Reports (occupancy, collections, dues), staff management on mobile and hostel settings.</AppText>
      </Card>
    </AccountScreen>
  );
}

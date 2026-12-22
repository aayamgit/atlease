import { Stack } from 'expo-router';

/**
 * Warden / manager area without a bottom tab bar: home is the hub, and Tenants, Hostel Call,
 * Complaints and the account open from its quick actions and menu, each with a back button.
 */
export default function StaffHome() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

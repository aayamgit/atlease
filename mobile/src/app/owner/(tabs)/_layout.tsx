import { Stack } from 'expo-router';

/**
 * Owner area without a bottom tab bar: home is the hub, and Hostels, Tenants, Payments and the
 * account open from its quick actions and menu, each with a back button.
 */
export default function OwnerHome() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

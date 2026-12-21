import { Stack } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import type { ReactNode } from 'react';
import { useTheme } from '@/hooks/use-theme';

/** Native tab bar in Atlease colors. Pass `NativeTabs.Trigger` elements as children. */
export function RoleTabs({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <NativeTabs
      tintColor={theme.primary}
      backgroundColor={theme.surface}
      indicatorColor={theme.primarySoft}
      labelStyle={{ selected: { color: theme.primary } }}>
      {children}
    </NativeTabs>
  );
}

/** Stack for the owner and staff areas: the tabs, with detail screens pushed on top. */
export function RoleStack({ area }: { area: 'owner' | 'staff' }) {
  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {area === 'owner' ? <Stack.Screen name="hostel/new" options={{ title: 'Add hostel' }} /> : null}
      {area === 'owner' ? <Stack.Screen name="settings/payments" options={{ title: 'Online payments' }} /> : null}
      {area === 'staff' ? <Stack.Screen name="collections" options={{ title: 'Collections' }} /> : null}
      <Stack.Screen name="hostel/[hostelId]/index" options={{ title: 'Hostel' }} />
      <Stack.Screen name="hostel/[hostelId]/add-rooms" options={{ title: 'Add floor / rooms' }} />
      <Stack.Screen name="hostel/[hostelId]/admit" options={{ title: 'New admission' }} />
      <Stack.Screen name="student/[studentId]" options={{ title: 'Student' }} />
      <Stack.Screen name="collect/[studentId]" options={{ title: 'Collect payment' }} />
      <Stack.Screen name="charge/[studentId]" options={{ title: 'Add charge' }} />
      <Stack.Screen name="invoice/[invoiceId]" options={{ title: 'Invoice' }} />
      <Stack.Screen name="receipt/[paymentId]" options={{ title: 'Receipt' }} />
    </Stack>
  );
}

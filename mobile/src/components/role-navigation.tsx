import { Stack } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import type { ReactNode } from 'react';
import { AppHeader } from '@/components/app-header';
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
    <Stack
      screenOptions={{
        // Every pushed screen gets the atLease navbar with its title under the brand / hostel name.
        header: ({ options, back }) => (
          <AppHeader
            title={typeof options.title === 'string' ? options.title : undefined}
            back={Boolean(back)}
            right={options.headerRight?.({ tintColor: '#FFFFFF', canGoBack: Boolean(back) })}
          />
        ),
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {area === 'owner' ? <Stack.Screen name="hostel/new" options={{ title: 'Add hostel' }} /> : null}
      {area === 'owner' ? <Stack.Screen name="hostel/[hostelId]/edit" options={{ title: 'Edit hostel' }} /> : null}
      {/* The screen draws its own navbar (it is also the owner's Payments tab). */}
      {area === 'staff' ? <Stack.Screen name="collections" options={{ title: 'Payments', headerShown: false }} /> : null}
      <Stack.Screen name="hostel/[hostelId]/index" options={{ title: 'Hostel' }} />
      <Stack.Screen name="hostel/[hostelId]/add-rooms" options={{ title: 'Add rooms' }} />
      <Stack.Screen name="hostel/[hostelId]/room/[roomId]" options={{ title: 'Edit room' }} />
      <Stack.Screen name="hostel/[hostelId]/admit" options={{ title: 'New admission' }} />
      <Stack.Screen name="student/[studentId]" options={{ title: 'Student' }} />
      <Stack.Screen name="edit-tenant/[studentId]" options={{ title: 'Edit tenant' }} />
      <Stack.Screen name="move-tenant/[studentId]" options={{ title: 'Change room' }} />
      <Stack.Screen name="collect/[studentId]" options={{ title: 'Collect payment' }} />
      <Stack.Screen name="pay/[studentId]" options={{ title: 'Payment' }} />
      <Stack.Screen name="charge/[studentId]" options={{ title: 'Add charge' }} />
      <Stack.Screen name="invoice/[invoiceId]" options={{ title: 'Invoice' }} />
      <Stack.Screen name="receipt/[paymentId]" options={{ title: 'Receipt' }} />
      {area === 'owner' ? <Stack.Screen name="complaints" options={{ headerShown: false }} /> : null}
      {area === 'owner' ? <Stack.Screen name="bell" options={{ headerShown: false }} /> : null}
      <Stack.Screen name="complaint/[complaintId]" options={{ title: 'Complaint' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
    </Stack>
  );
}

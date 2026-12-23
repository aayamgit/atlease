import { Stack } from 'expo-router';
import { AppHeader } from '@/components/app-header';

/** Student area: the tabs, with detail screens (complaints, notifications) pushed on top. */
export default function StudentLayout() {
  return (
    <Stack
      screenOptions={{
        header: ({ options, back }) => (
          <AppHeader title={typeof options.title === 'string' ? options.title : undefined} back={Boolean(back)} />
        ),
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="new-complaint" options={{ title: 'Raise a complaint' }} />
      <Stack.Screen name="complaint/[complaintId]" options={{ title: 'Complaint' }} />
    </Stack>
  );
}

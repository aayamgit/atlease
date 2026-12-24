import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { PhotoSourceSheet } from '@/components/photo-source-sheet';
import { Colors } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { homeForRole } from '@/lib/roles';
import { AuthProvider, useAuth } from '@/providers/auth-provider';
import OfflineScreen from '@/screens/offline-screen';
import { onNotificationTap, registerForPush } from '@/lib/push';

void SplashScreen.preventAutoHideAsync();

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Client errors (403, 404, validation) will not fix themselves on retry.
        retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      },
    },
  });
}

/** Navigation colours in the atLease brand; the app looks the same in light and dark phone themes. */
const navigationTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: Colors.light.primary, background: Colors.light.background, card: Colors.light.surface, text: Colors.light.text, border: Colors.light.border },
};

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={navigationTheme}>
        <AuthProvider>
          <RootNavigator />
          <PushBridge />
          <PhotoSourceSheet />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/** Registers this phone for push after login, and opens what a tapped notification is about. */
function PushBridge() {
  const { state, membership } = useAuth();
  const signedIn = state.status === 'signedIn';
  const role = membership?.role ?? null;

  useEffect(() => {
    if (signedIn) void registerForPush();
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn || !role) return;
    const base = role === 'owner' ? '/owner' : role === 'student' || role === 'guardian' ? '/student' : '/staff';
    return onNotificationTap((data) => {
      if (data.kind === 'hostel_bell') router.push('/student/calls' as never);
      else if (data.kind === 'hostel_bell_reply') router.push((base === '/owner' ? '/owner/bell' : '/staff/calls') as never);
      else if (data.complaintId) router.push(`${base}/complaint/${data.complaintId}` as never);
      else if (base === '/student') router.push('/student/payments' as never);
      else if (data.paymentId) router.push(`${base}/receipt/${data.paymentId}` as never);
      else if (data.studentId) router.push(`${base}/student/${data.studentId}` as never);
      else router.push(`${base}/notifications` as never);
    });
  }, [signedIn, role]);

  return null;
}

/** Each area of the app is only reachable by the role it belongs to. */
function RootNavigator() {
  const { state, membership } = useAuth();

  useEffect(() => {
    if (state.status !== 'loading') void SplashScreen.hideAsync();
  }, [state.status]);

  if (state.status === 'loading') return null;
  if (state.status === 'offline') return <OfflineScreen />;

  const signedIn = state.status === 'signedIn';
  const home = membership ? homeForRole(membership.role) : null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
        <Stack.Screen name="signup" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="waiting" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="choose-role" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && home === '/owner'}>
        <Stack.Screen name="owner" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && home === '/staff'}>
        <Stack.Screen name="staff" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && home === '/student'}>
        <Stack.Screen name="student" />
      </Stack.Protected>
    </Stack>
  );
}

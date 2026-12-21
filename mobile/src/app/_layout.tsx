import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { ApiError } from '@/lib/api';
import { homeForRole } from '@/lib/roles';
import { AuthProvider, useAuth } from '@/providers/auth-provider';
import OfflineScreen from '@/screens/offline-screen';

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

export default function RootLayout() {
  const scheme = useColorScheme();
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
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
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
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

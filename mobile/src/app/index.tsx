import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Colors } from '@/constants/theme';
import { startRoute } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';

/**
 * Sends everyone to the right place: login, business setup, role picker or their home.
 * Not <Redirect>: its move can get lost when signing in or out changes the allowed screens,
 * which left people on an empty white screen.
 */
export default function Index() {
  const { session, membership } = useAuth();
  const start = startRoute(session, membership);

  useEffect(() => {
    router.replace(`/${start}`);
  }, [start]);

  return (
    <View style={styles.wrap}>
      <ActivityIndicator size="large" color={Colors.light.primary} accessibilityLabel="Loading" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.light.background },
});

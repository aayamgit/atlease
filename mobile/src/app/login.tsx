import { normalizePhone } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

export default function LoginScreen() {
  const { requestOtp } = useAuth();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError('Enter a valid 10-digit mobile number');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await requestOtp(normalized);
      router.push({ pathname: '/verify', params: { phone: normalized, resendIn: String(result.resendIn) } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={styles.hero}>
          <AppText variant="title" color="primary">
            Atlease
          </AppText>
          <AppText color="textSecondary">Rooms, students and fees for all your hostels, in one place.</AppText>
        </View>

        <AppText variant="heading">Log in with your mobile number</AppText>
        <TextField
          label="Mobile number"
          prefix="+91"
          value={phone}
          onChangeText={(text) => {
            setPhone(text);
            setError(null);
          }}
          placeholder="98765 43210"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={14}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <InlineError message={error} />
        <Button title="Send OTP" onPress={submit} loading={loading} />
        <AppText variant="caption" color="textSecondary">
          Owners, staff and students all log in here. You will see the screens for your role.
        </AppText>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { gap: Spacing.sm, marginTop: Spacing.xxl, marginBottom: Spacing.xl },
});

import { normalizePhone } from '@atlease/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

type OtpMode = 'create' | 'forgot';

export default function LoginScreen() {
  const { loginWithPassword, requestOtp } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [busy, setBusy] = useState<'login' | OtpMode | null>(null);

  const validPhone = () => {
    const normalized = normalizePhone(phone);
    if (!normalized) setError('Enter a valid 10-digit mobile number');
    return normalized;
  };

  const login = async () => {
    const normalized = validPhone();
    if (!normalized) return;
    if (!password) {
      setError('Enter your password');
      return;
    }
    setBusy('login');
    setError(null);
    setNeedsPassword(false);
    try {
      // On success the router guards move to the signed-in screens by themselves.
      await loginWithPassword(normalized, password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PASSWORD_NOT_SET') setNeedsPassword(true);
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(null);
    }
  };

  /** First password or forgotten password: verify the number with an OTP first. */
  const startOtp = async (mode: OtpMode) => {
    const normalized = validPhone();
    if (!normalized) return;
    setBusy(mode);
    setError(null);
    try {
      const result = await requestOtp(normalized);
      router.push({ pathname: '/verify', params: { phone: normalized, resendIn: String(result.resendIn), mode } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the OTP. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={styles.hero}>
          <Image source={require('@/assets/images/icon.png')} style={styles.logo} contentFit="cover" accessibilityLabel="Atlease logo" />
          <AppText variant="title">Atlease</AppText>
          <AppText color="textSecondary" style={styles.center}>
            Hostels, rooms, students and fees in one place
          </AppText>
        </View>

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
          textContentType="username"
          maxLength={14}
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setError(null);
          }}
          placeholder="Your password"
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={login}
        />
        <View style={styles.row}>
          <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8}>
            <AppText variant="label" color="primary">
              {showPassword ? 'Hide password' : 'Show password'}
            </AppText>
          </Pressable>
          <Pressable onPress={() => void startOtp('forgot')} hitSlop={8} disabled={busy !== null}>
            <AppText variant="label" color="primary">
              {busy === 'forgot' ? 'Sending OTP…' : 'Forgot password?'}
            </AppText>
          </Pressable>
        </View>

        <InlineError message={error} />
        {needsPassword ? (
          <Button title="Create password with OTP" variant="secondary" onPress={() => void startOtp('create')} loading={busy === 'create'} />
        ) : null}
        <Button title="Log in" onPress={login} loading={busy === 'login'} />

        <View style={styles.newUser}>
          <AppText color="textSecondary">First time here?</AppText>
          <Button title="Create your password" variant="ghost" onPress={() => void startOtp('create')} loading={busy === 'create' && !needsPassword} />
          <AppText variant="caption" color="textSecondary" style={styles.center}>
            Owners, staff and students all log in here with their mobile number.
          </AppText>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  hero: { alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xxl, marginBottom: Spacing.lg },
  logo: { width: 96, height: 96, borderRadius: Radius.lg + 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  newUser: { alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.lg },
});

import { normalizePhone } from '@atlease/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Brand, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

type OtpMode = 'create' | 'forgot';

/**
 * The login screen keeps the brand's light look in dark mode too, so its colours come
 * from `Brand` rather than the theme.
 */
export default function LoginScreen() {
  const keyboard = useKeyboardHeight();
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
    // Dev builds: "Log in" with both fields empty uses the demo owner from mobile/.env.
    const devPhone = process.env.EXPO_PUBLIC_DEV_LOGIN_PHONE;
    const devPassword = process.env.EXPO_PUBLIC_DEV_LOGIN_PASSWORD;
    if (__DEV__ && !phone && !password && devPhone && devPassword) {
      setBusy('login');
      setError(null);
      try {
        await loginWithPassword(normalizePhone(devPhone) ?? devPhone, devPassword);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Demo login failed. Is the backend running?');
        setBusy(null);
      }
      return;
    }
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
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={[styles.flex, { paddingBottom: keyboard }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>
            <View style={styles.brandRow}>
              <Image
                source={require('@/assets/images/logo-mark.png')}
                style={styles.logo}
                contentFit="contain"
                accessibilityLabel="atLease logo"
              />
              <Text style={styles.wordmark}>atLease</Text>
            </View>

            <View style={styles.heading}>
              <Text style={styles.title} accessibilityRole="header">
                Welcome back
              </Text>
              <View style={styles.underline} />
              <Text style={styles.subtitle}>Log in to manage your hostel.</Text>
            </View>

            <View style={styles.form}>
              <Field
                label="Mobile number"
                icon={{ ios: 'phone', android: 'call', web: 'call' }}
                value={phone}
                onChangeText={(text) => {
                  setPhone(text);
                  setError(null);
                }}
                placeholder="Enter your mobile number"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="username"
                maxLength={14}
              />

              <Field
                label="Password"
                icon={{ ios: 'lock', android: 'lock', web: 'lock' }}
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  setError(null);
                }}
                placeholder="Enter your password"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={login}
                trailing={
                  <Pressable
                    onPress={() => setShowPassword((v) => !v)}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                    <Icon
                      name={
                        showPassword
                          ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' }
                          : { ios: 'eye', android: 'visibility', web: 'visibility' }
                      }
                      size={24}
                    />
                  </Pressable>
                }
              />

              <Pressable
                onPress={() => void startOtp('forgot')}
                hitSlop={8}
                disabled={busy !== null}
                style={styles.forgot}
                accessibilityRole="button">
                <Text style={styles.link}>{busy === 'forgot' ? 'Sending OTP…' : 'Forgot password?'}</Text>
              </Pressable>
            </View>

            {error ? (
              <View style={styles.error}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {needsPassword ? (
              <Pressable
                onPress={() => void startOtp('create')}
                disabled={busy !== null}
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
                {busy === 'create' ? (
                  <ActivityIndicator color={Brand.navy} />
                ) : (
                  <Text style={styles.secondaryButtonText}>Create password with OTP</Text>
                )}
              </Pressable>
            ) : null}

            <Pressable
              onPress={login}
              disabled={busy !== null}
              accessibilityRole="button"
              accessibilityState={{ busy: busy === 'login' }}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, busy !== null && busy !== 'login' && styles.dimmed]}>
              {busy === 'login' ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Log in</Text>}
            </Pressable>

            <View style={styles.firstTime}>
              <Text style={styles.muted}>First time here? </Text>
              <Pressable onPress={() => router.push('/signup')} hitSlop={8} disabled={busy !== null} accessibilityRole="button">
                <Text style={styles.firstTimeLink}>Sign up</Text>
              </Pressable>
            </View>

            <View style={styles.spacer} />

            <Image
              source={require('@/assets/images/login-buildings.png')}
              style={styles.illustration}
              contentFit="contain"
              accessible={false}
            />
            <Text style={styles.footer}>For owners, staff and students</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Icon({ name, size = 22 }: { name: SymbolViewProps['name']; size?: number }) {
  return <SymbolView name={name} size={size} tintColor={Brand.icon} />;
}

function Field({
  label,
  icon,
  prefix,
  trailing,
  ...inputProps
}: TextInputProps & {
  label: string;
  icon: SymbolViewProps['name'];
  prefix?: string;
  trailing?: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputBox, focused && styles.inputBoxFocused]}>
        <Icon name={icon} />
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <View style={styles.divider} />
        <TextInput
          placeholderTextColor={Brand.placeholder}
          style={styles.input}
          {...inputProps}
          onFocus={(e) => {
            setFocused(true);
            inputProps.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            inputProps.onBlur?.(e);
          }}
        />
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.background },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, alignItems: 'center' },
  inner: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  logo: { width: 48, height: 55 },
  wordmark: { fontSize: 34, fontWeight: '800', color: Brand.navy, letterSpacing: -0.5 },

  heading: { marginTop: 44, gap: Spacing.md },
  title: { fontSize: 38, lineHeight: 44, fontWeight: '800', color: Brand.navy, letterSpacing: -0.8 },
  underline: { width: 56, height: 4, borderRadius: 2, backgroundColor: Brand.gold },
  subtitle: { fontSize: 17, lineHeight: 24, color: Brand.textSecondary },

  form: { marginTop: 36, gap: Spacing.xl },
  field: { gap: Spacing.sm + 2 },
  label: { fontSize: 15, fontWeight: '700', color: Brand.text },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderWidth: 1,
    borderColor: Brand.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.lg,
    backgroundColor: '#FFFFFF',
  },
  inputBoxFocused: { borderColor: Brand.navy, borderWidth: 1.5 },
  prefix: { fontSize: 17, color: Brand.text, marginLeft: Spacing.lg },
  divider: { width: 1, height: 26, backgroundColor: Brand.border, marginHorizontal: Spacing.md },
  input: { flex: 1, fontSize: 17, color: Brand.text, paddingVertical: Spacing.md },
  forgot: { alignSelf: 'flex-end', marginTop: -Spacing.sm },
  link: { fontSize: 15, fontWeight: '700', color: Brand.navy },

  error: { marginTop: Spacing.lg, borderRadius: Radius.md, padding: Spacing.md, backgroundColor: '#FDE4E4' },
  errorText: { fontSize: 14, lineHeight: 20, color: '#B91C1C' },

  primaryButton: {
    marginTop: Spacing.xl,
    minHeight: 56,
    borderRadius: Radius.md,
    backgroundColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  secondaryButton: {
    marginTop: Spacing.lg,
    minHeight: 52,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { fontSize: 16, fontWeight: '700', color: Brand.navy },
  pressed: { opacity: 0.85 },
  dimmed: { opacity: 0.6 },

  firstTime: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginTop: Spacing.xl },
  muted: { fontSize: 16, color: Brand.textSecondary },
  firstTimeLink: { fontSize: 16, fontWeight: '700', color: Brand.navy },

  spacer: { flexGrow: 1, minHeight: Spacing.xl },
  illustration: { width: '100%', aspectRatio: 1080 / 295 },
  footer: { marginTop: Spacing.md, textAlign: 'center', fontSize: 14, color: Brand.textSecondary },
});

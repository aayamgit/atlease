import { formatPhone, passwordSchema } from '@atlease/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

/** Proves the mobile number with an OTP and sets a new password (first time or forgotten). */
export default function VerifyScreen() {
  const params = useLocalSearchParams<{ phone: string; resendIn?: string; mode?: 'create' | 'forgot' }>();
  const phone = params.phone ?? '';
  const forgot = params.mode === 'forgot';
  const { resetPassword, requestOtp } = useAuth();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(Number(params.resendIn ?? 30));

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const submit = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit OTP');
      return;
    }
    const checked = passwordSchema.safeParse(password);
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Choose a longer password');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // On success the router guards move to the signed-in screens by themselves.
      await resetPassword(phone, code, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const result = await requestOtp(phone);
      setResendIn(result.resendIn);
      setCode('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send a new OTP');
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <AppText variant="heading" style={styles.heading}>
          {forgot ? 'Reset your password' : 'Create your password'}
        </AppText>
        <AppText color="textSecondary">Enter the 6-digit OTP sent by SMS to {formatPhone(phone)}, then choose a password.</AppText>
        <TextField
          label="OTP"
          value={code}
          onChangeText={(text) => {
            setCode(text.replace(/\D/g, '').slice(0, 6));
            setError(null);
          }}
          placeholder="••••••"
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={6}
          autoFocus
        />
        <TextField
          label="New password"
          value={password}
          onChangeText={setPassword}
          placeholder="At least 8 characters"
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
        />
        <TextField
          label="Confirm password"
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
        <Button title={showPassword ? 'Hide passwords' : 'Show passwords'} variant="ghost" onPress={() => setShowPassword((v) => !v)} />
        <InlineError message={error} />
        <Button title="Save password and log in" onPress={() => void submit()} loading={loading} />
        <Button
          title={resendIn > 0 ? `Resend OTP in ${resendIn}s` : 'Resend OTP'}
          variant="ghost"
          disabled={resendIn > 0}
          onPress={resend}
        />
        <Button title="Back to login" variant="ghost" onPress={() => router.back()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { marginTop: 48 },
});

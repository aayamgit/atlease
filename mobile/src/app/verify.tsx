import { formatPhone } from '@atlease/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';

export default function VerifyScreen() {
  const params = useLocalSearchParams<{ phone: string; resendIn?: string }>();
  const phone = params.phone ?? '';
  const { verifyOtp, requestOtp } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(Number(params.resendIn ?? 30));

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const submit = async (value = code) => {
    if (!/^\d{6}$/.test(value)) {
      setError('Enter the 6-digit OTP');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // On success the router guards switch to the signed-in screens by themselves.
      await verifyOtp(phone, value);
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
          Enter OTP
        </AppText>
        <AppText color="textSecondary">We sent a 6-digit code to {formatPhone(phone)}.</AppText>
        <TextField
          label="OTP"
          value={code}
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, '').slice(0, 6);
            setCode(digits);
            setError(null);
            if (digits.length === 6) void submit(digits);
          }}
          placeholder="••••••"
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={6}
          autoFocus
        />
        <InlineError message={error} />
        <Button title="Verify and continue" onPress={() => void submit()} loading={loading} />
        <Button
          title={resendIn > 0 ? `Resend OTP in ${resendIn}s` : 'Resend OTP'}
          variant="ghost"
          disabled={resendIn > 0}
          onPress={resend}
        />
        <Button title="Change number" variant="ghost" onPress={() => router.back()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { marginTop: 48 },
});

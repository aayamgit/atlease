import { formatPhone, OTP_LENGTH, passwordSchema, type HostelSummaryDTO } from '@atlease/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { uploadHostelPhotos } from '@/lib/photos';
import { clearSignupDraft, getSignupDraft } from '@/lib/signup-draft';
import { useAuth } from '@/providers/auth-provider';

type Mode = 'create' | 'forgot' | 'signup';

const TITLES: Record<Mode, string> = {
  create: 'Create password',
  forgot: 'Reset password',
  signup: 'Verify number',
};

/**
 * Proves the mobile number with an OTP and sets a password: first time, forgotten, or the last
 * step of sign up (which also creates the account, and for owners the hostel).
 */
export default function VerifyScreen() {
  const params = useLocalSearchParams<{ phone: string; resendIn?: string; mode?: Mode }>();
  const phone = params.phone ?? '';
  const mode: Mode = params.mode === 'forgot' || params.mode === 'signup' ? params.mode : 'create';
  const { resetPassword, register, requestOtp } = useAuth();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(Number(params.resendIn ?? 30));

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const signUp = async () => {
    const draft = getSignupDraft();
    if (!draft || draft.phone !== phone) {
      setError('Your sign up details were lost. Please go back and fill the form again.');
      setLoading(null);
      return;
    }
    let photoFailures = 0;
    await register(
      { phone, code, password, name: draft.name, accountType: draft.accountType, ...(draft.hostel ? { hostel: draft.hostel } : {}) },
      // Signed in, before the app moves on: upload the hostel photos chosen in the form.
      async () => {
        if (draft.photos.length === 0) return;
        const [hostel] = await api.get<HostelSummaryDTO[]>('/v1/hostels');
        if (!hostel) return;
        const { failed } = await uploadHostelPhotos(hostel.id, draft.photos, (done, total) =>
          setLoading(done < total ? `Uploading photo ${done + 1} of ${total}…` : 'Finishing…'),
        );
        photoFailures = failed;
      },
    );
    clearSignupDraft();
    if (photoFailures > 0) {
      Alert.alert('Welcome to atLease', `${photoFailures} photos could not be uploaded. You can add them again from your hostel page.`);
    }
  };

  const submit = async () => {
    if (code.length !== OTP_LENGTH) {
      setError(`Enter the ${OTP_LENGTH}-digit OTP`);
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
    setLoading(mode === 'signup' ? 'Creating your account…' : 'Saving…');
    setError(null);
    try {
      // On success the router guards move to the signed-in screens by themselves.
      if (mode === 'signup') await signUp();
      else await resetPassword(phone, code, password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_EXISTS') {
        setError(`${err.message}`);
      } else {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      }
      setLoading(null);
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
      <Screen title={TITLES[mode]} back>
        <AppText color="textSecondary">
          Enter the {OTP_LENGTH}-digit OTP sent by SMS to {formatPhone(phone)}, then choose a password for logging in.
        </AppText>
        <TextField
          label="OTP"
          value={code}
          onChangeText={(text) => {
            setCode(text.replace(/\D/g, '').slice(0, OTP_LENGTH));
            setError(null);
          }}
          placeholder={'•'.repeat(OTP_LENGTH)}
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          maxLength={OTP_LENGTH}
          autoFocus
        />
        <TextField
          label="Password"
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
        <Button
          title={loading ?? (mode === 'signup' ? 'Create account' : 'Save password and log in')}
          onPress={() => void submit()}
          loading={loading !== null && !loading.startsWith('Uploading')}
          disabled={loading !== null}
        />
        <Button
          title={resendIn > 0 ? `Resend OTP in ${resendIn}s` : 'Resend OTP'}
          variant="ghost"
          disabled={resendIn > 0 || loading !== null}
          onPress={resend}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});

import { nameSchema, normalizePhone, SIGNUP_ACCOUNT_TYPE_LABELS, SIGNUP_ACCOUNT_TYPES, type PhoneStatusDTO, type SignupAccountType } from '@atlease/shared';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { FormSection } from '@/components/form';
import { AppText, Button, InlineError, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError } from '@/lib/api';
import { setSignupDraft } from '@/lib/signup-draft';
import { useAuth } from '@/providers/auth-provider';
import { emptyHostelForm, HostelFormFields, photoList, validateHostelForm, type HostelFormState } from '@/screens/hostel-form';

const ACCOUNT_ICONS: Record<SignupAccountType, SymbolViewProps['name']> = {
  owner: { ios: 'building.2', android: 'domain', web: 'domain' },
  staff: { ios: 'person.badge.key', android: 'badge', web: 'badge' },
  student: { ios: 'graduationcap', android: 'school', web: 'school' },
  guardian: { ios: 'figure.2.and.child.holdinghands', android: 'family_restroom', web: 'family_restroom' },
};

const ACCOUNT_HINTS: Record<SignupAccountType, string> = {
  owner: 'Add your hostel or PG · 14-day free trial',
  staff: 'Your hostel adds you to its team',
  student: 'See your room, fees and notices',
  guardian: 'Follow your ward’s stay and fees',
};

/** Sign up: who you are, your details, and for owners their first hostel. The OTP comes next. */
export default function SignupScreen() {
  const theme = useTheme();
  const { requestOtp } = useAuth();
  const [accountType, setAccountType] = useState<SignupAccountType | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [hostel, setHostel] = useState<HostelFormState>(() => emptyHostelForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isOwner = accountType === 'owner';

  const submit = async () => {
    const next: Record<string, string> = {};
    if (!accountType) next.accountType = 'Choose who you are';
    const checkedName = nameSchema.safeParse(name);
    // Only owners give their name here: a hostel already added tenants and staff with theirs.
    if (isOwner && !checkedName.success) next.name = checkedName.error.issues[0]?.message ?? 'Enter your name';
    const normalized = normalizePhone(phone);
    if (!normalized) next.phone = 'Enter a valid 10-digit mobile number';
    const checkedHostel = isOwner ? validateHostelForm(hostel) : null;
    if (checkedHostel && !checkedHostel.ok) Object.assign(next, checkedHostel.errors);

    if (Object.keys(next).length > 0 || !accountType || !normalized || (isOwner && !checkedName.success)) {
      setErrors(next);
      setError('Please fill in the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      // Tenants and staff: their hostel must have added the number; then an OTP and a password.
      if (!isOwner) {
        const status = await api.post<PhoneStatusDTO>('/v1/auth/phone-status', { phone: normalized });
        if (!status.added) {
          setError('Your hostel has not added this number yet. Ask the owner or warden to add you in atLease, then come back.');
          return;
        }
        if (status.hasPassword) {
          setError('This number already has a password. Go back and log in, or tap “Forgot password?”.');
          return;
        }
        const otp = await requestOtp(normalized);
        router.push({ pathname: '/verify', params: { phone: normalized, resendIn: String(otp.resendIn), mode: 'create' } });
        return;
      }
      const result = await requestOtp(normalized);
      setSignupDraft({
        accountType,
        name: checkedName.success ? checkedName.data : name.trim(),
        phone: normalized,
        ...(checkedHostel?.ok ? { hostel: checkedHostel.hostel } : {}),
        photos: isOwner ? photoList(hostel.photos) : [],
      });
      router.push({ pathname: '/verify', params: { phone: normalized, resendIn: String(result.resendIn), mode: 'signup' } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the OTP. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        title="Sign up"
        back
        footer={<Button title={isOwner ? 'Continue · verify number' : 'Continue'} onPress={() => void submit()} loading={busy} />}>
        <FormSection title="I am a">
          <View style={styles.types}>
            {SIGNUP_ACCOUNT_TYPES.map((type) => {
              const selected = type === accountType;
              return (
                <Pressable
                  key={type}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setAccountType(type);
                    setErrors((e) => ({ ...e, accountType: '' }));
                  }}
                  style={({ pressed }) => [
                    styles.type,
                    { borderColor: selected ? theme.primary : theme.border, backgroundColor: selected ? theme.primarySoft : theme.surface },
                    pressed && styles.pressed,
                  ]}>
                  <View style={[styles.typeIcon, { backgroundColor: selected ? theme.primary : theme.surfaceMuted }]}>
                    <SymbolView name={ACCOUNT_ICONS[type]} size={24} tintColor={selected ? theme.onPrimary : theme.primary} />
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="subheading">{SIGNUP_ACCOUNT_TYPE_LABELS[type]}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {ACCOUNT_HINTS[type]}
                    </AppText>
                  </View>
                  {selected ? <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' }} size={24} tintColor={theme.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
          {errors.accountType ? (
            <AppText variant="caption" color="danger">
              {errors.accountType}
            </AppText>
          ) : null}
        </FormSection>

        <FormSection title="Your details">
          {isOwner ? (
            <TextField label="Full name" value={name} onChangeText={setName} placeholder="As on your ID" autoComplete="name" error={errors.name} />
          ) : null}
          <TextField
            label="Mobile number"
            value={phone}
            onChangeText={setPhone}
            placeholder="Enter your mobile number"
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={14}
            hint="We will send an OTP to this number"
            error={errors.phone}
          />
        </FormSection>

        {isOwner ? (
          <HostelFormFields value={hostel} onChange={setHostel} errors={errors} />
        ) : accountType ? (
          <View style={[styles.note, { backgroundColor: theme.primarySoft }]}>
            <AppText color="primary">
              Enter the number your hostel added for you. We check it, send an OTP, and you set your password. Not added yet? Ask your hostel owner or warden first.
            </AppText>
          </View>
        ) : null}

        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  types: { gap: Spacing.sm },
  type: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1.5, borderRadius: Radius.lg, padding: Spacing.md },
  typeIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  note: { borderRadius: Radius.lg, padding: Spacing.lg },
});

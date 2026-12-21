import {
  admitStudentSchema,
  paiseToRupees,
  rupeesToPaise,
  todayISO,
  type BillingCycle,
  type Gender,
  type GuardianRelation,
  type StudentDetailDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { AppText, Button, InlineError, OptionGroup, Row, Screen, TextField } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useRoleBase } from '@/lib/roles';

const GENDERS: ReadonlyArray<{ value: Gender; label: string }> = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
];
const CYCLES: ReadonlyArray<{ value: BillingCycle; label: string }> = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'half_yearly', label: 'Half-yearly' },
  { value: 'annual', label: 'Yearly' },
];
const RELATIONS: ReadonlyArray<{ value: GuardianRelation; label: string }> = [
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'guardian', label: 'Guardian' },
];

export default function AdmitStudentScreen() {
  const params = useLocalSearchParams<{ hostelId: string; bedId: string; bedLabel?: string; rent?: string; caution?: string }>();
  const base = useRoleBase();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [admissionDate, setAdmissionDate] = useState(todayISO());
  const [rent, setRent] = useState(params.rent ? String(paiseToRupees(Number(params.rent))) : '');
  const [caution, setCaution] = useState(params.caution ? String(paiseToRupees(Number(params.caution))) : '');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [admissionFee, setAdmissionFee] = useState('');
  const [institution, setInstitution] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [relation, setRelation] = useState<GuardianRelation>('father');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const payload = {
      student: {
        name,
        phone,
        gender: gender ?? undefined,
        institution: institution.trim() ? { name: institution } : undefined,
        guardians: guardianName.trim() || guardianPhone.trim() ? [{ name: guardianName, phone: guardianPhone, relation }] : [],
      },
      bedId: params.bedId,
      admissionDate,
      monthlyRent: rent ? rupeesToPaise(Number(rent)) : undefined,
      cautionMoney: caution ? rupeesToPaise(Number(caution)) : undefined,
      billing: { billingCycle, admissionFee: admissionFee ? rupeesToPaise(Number(admissionFee)) : 0 },
    };
    const parsed = admitStudentSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.map(String).join('.'), i.message])));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const student = await api.post<StudentDetailDTO>(`/v1/hostels/${params.hostelId}/admissions`, parsed.data);
      await queryClient.invalidateQueries();
      router.replace(`${base}/student/${student.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not admit. Please try again.');
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['left', 'right']} footer={<Button title="Admit student" onPress={submit} loading={saving} />}>
        <Stack.Screen options={{ title: params.bedLabel ? `Admit to ${params.bedLabel}` : 'New admission' }} />
        <TextField label="Student name" value={name} onChangeText={setName} error={errors['student.name']} />
        <TextField
          label="Student mobile number"
          prefix="+91"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          hint="The student logs in to the Atlease app with this number."
          error={errors['student.phone']}
        />
        <OptionGroup label="Gender" options={GENDERS} value={gender} onChange={setGender} error={errors['student.gender']} />
        <TextField
          label="Admission date"
          value={admissionDate}
          onChangeText={setAdmissionDate}
          placeholder="YYYY-MM-DD"
          hint="A future date reserves the bed until then."
          error={errors.admissionDate}
        />
        <Row gap={Spacing.md}>
          <TextField label="Rent / month" prefix="₹" value={rent} onChangeText={setRent} keyboardType="decimal-pad" error={errors.monthlyRent} containerStyle={styles.flex} />
          <TextField label="Caution money" prefix="₹" value={caution} onChangeText={setCaution} keyboardType="decimal-pad" error={errors.cautionMoney} containerStyle={styles.flex} />
        </Row>
        <OptionGroup label="Rent is billed" options={CYCLES} value={billingCycle} onChange={setBillingCycle} />
        <TextField
          label="Admission fee (optional, one time)"
          prefix="₹"
          value={admissionFee}
          onChangeText={setAdmissionFee}
          keyboardType="decimal-pad"
          hint="Caution money and the first rent bill are created with the admission."
          error={errors['billing.admissionFee']}
        />
        <TextField label="College / institute (optional)" value={institution} onChangeText={setInstitution} error={errors['student.institution.name']} />

        <AppText variant="subheading">Parent / guardian</AppText>
        <OptionGroup label="Relation" options={RELATIONS} value={relation} onChange={setRelation} />
        <TextField label="Name" value={guardianName} onChangeText={setGuardianName} error={errors['student.guardians.0.name']} />
        <TextField
          label="Mobile number"
          prefix="+91"
          value={guardianPhone}
          onChangeText={setGuardianPhone}
          keyboardType="phone-pad"
          error={errors['student.guardians.0.phone']}
        />
        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

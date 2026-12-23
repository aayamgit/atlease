import { formatPhone, paiseToRupees, rupeesToPaise, updateStudentSchema, type StudentDetailDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { FormSection } from '@/components/form';
import { AppText, Button, ErrorState, InlineError, LoadingState, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useStudent } from '@/lib/queries';
import {
  dmyToIso,
  emptyTenantDetails,
  formatDmyInput,
  isoToDmy,
  studentProfileFrom,
  TENANT_STEPS,
  TenantDetailsFields,
  type TenantDetails,
} from './tenant-form';

/** The tenant's saved details in the shape of the admission form. */
function detailsFrom(s: StudentDetailDTO): TenantDetails {
  const parent = s.guardians.find((g) => g.relation !== 'local_guardian');
  const local = s.guardians.find((g) => g.relation === 'local_guardian');
  return {
    ...emptyTenantDetails(),
    gender: s.gender,
    dob: s.dob ? isoToDmy(s.dob) : '',
    email: s.email ?? '',
    bloodGroup: s.bloodGroup,
    line1: s.permanentAddress?.line1 ?? '',
    state: s.permanentAddress?.state || null,
    district: s.permanentAddress?.district ?? null,
    city: s.permanentAddress?.city ?? '',
    pincode: s.permanentAddress?.pincode ?? '',
    orgType: s.institution?.type ?? null,
    orgName: s.institution?.name ?? '',
    orgDetail: s.institution?.course ?? '',
    orgAddress: s.institution?.address ?? '',
    orgPhone: s.institution?.contactPhone ?? '',
    relation: parent && (parent.relation === 'father' || parent.relation === 'mother') ? parent.relation : 'guardian',
    parentName: parent?.name ?? '',
    parentPhone: parent?.phone ?? '',
    parentPhone2: parent?.altPhone ?? '',
    localName: local?.name ?? '',
    localPhone: local?.phone ?? '',
    localAddress: local?.address ?? '',
    medical: s.medicalNotes ?? '',
  };
}

function EditTenantForm({ student }: { student: StudentDetailDTO }) {
  const queryClient = useQueryClient();
  const stay = student.currentStay;
  const [name, setName] = useState(student.name);
  const [details, setDetails] = useState<TenantDetails>(() => detailsFrom(student));
  const [leaving, setLeaving] = useState(stay?.expectedCheckoutDate ? isoToDmy(stay.expectedCheckoutDate) : '');
  const [rent, setRent] = useState(stay ? String(paiseToRupees(stay.monthlyRent)) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const err = (field: string) => errors[field] ?? errors[`student.${field}`];

  const save = async () => {
    const found: Record<string, string> = {};
    if (details.dob.trim() && !dmyToIso(details.dob)) found.dob = 'Enter the date as DD/MM/YYYY';
    const checkout = leaving.trim() ? dmyToIso(leaving) : null;
    if (stay && leaving.trim() && !checkout) found.expectedCheckoutDate = 'Enter the date as DD/MM/YYYY';
    if (stay && checkout && checkout <= stay.admissionDate) found.expectedCheckoutDate = 'Check-out date must be after the joining date';
    const rentPaise = rent.trim() ? rupeesToPaise(Number(rent)) : null;
    if (stay && (rentPaise === null || Number.isNaN(rentPaise))) found.monthlyRent = 'Enter the rent per month';

    // The phone is the tenant's login and is not changed here.
    const { phone: _phone, ...profile } = studentProfileFrom(name, student.phone, details);
    const payload = {
      ...profile,
      ...(stay && checkout ? { expectedCheckoutDate: checkout } : {}),
      ...(stay && rentPaise !== null && !Number.isNaN(rentPaise) ? { monthlyRent: rentPaise } : {}),
    };
    const parsed = updateStudentSchema.safeParse(payload);
    if (!parsed.success) for (const i of parsed.error.issues) found[i.path.map(String).join('.')] ??= i.message;
    if (Object.keys(found).length > 0 || !parsed.success) {
      setErrors(found);
      setError('Please fix the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      await api.patch(`/v1/students/${student.id}`, parsed.data);
      await queryClient.invalidateQueries();
      router.back();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(e instanceof ApiError ? e.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Screen title={`Edit ${student.name}`}>
      <FormSection title="Tenant">
        <TextField label="Name" value={name} onChangeText={setName} error={err('name')} />
        <AppText color="textSecondary">
          Mobile: {formatPhone(student.phone)} (the tenant logs in with this number, so it is not changed here)
        </AppText>
      </FormSection>

      {stay ? (
        <FormSection title="Stay">
          <TextField
            label="Estimated check-out date"
            value={leaving}
            onChangeText={(v) => setLeaving(formatDmyInput(v))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            maxLength={10}
            error={errors.expectedCheckoutDate}
          />
          <TextField
            label="Rent per month"
            prefix="₹"
            value={rent}
            onChangeText={setRent}
            keyboardType="decimal-pad"
            hint="Applies to bills made from now on. Bills already made stay as they are."
            error={errors.monthlyRent}
          />
        </FormSection>
      ) : null}

      {[1, 2, 3, 4].map((step) => (
        <FormSection key={step} title={TENANT_STEPS[step - 1]}>
          <TenantDetailsFields value={details} onChange={setDetails} err={err} step={step} />
        </FormSection>
      ))}

      <AppText variant="caption" color="textSecondary">
        Photos and ID papers are changed from the tenant’s Documents tab.
      </AppText>
      <InlineError message={error} />
      <Button title="Save changes" onPress={() => void save()} loading={saving} />
    </Screen>
  );
}

/** Edit a tenant's details, check-out date and agreed rent. */
export default function EditTenantScreen() {
  const { studentId = '' } = useLocalSearchParams<{ studentId: string }>();
  const student = useStudent(studentId);
  if (student.isLoading) return <LoadingState />;
  if (student.error || !student.data) return <ErrorState error={student.error} onRetry={() => void student.refetch()} />;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <EditTenantForm key={student.data.id} student={student.data} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });


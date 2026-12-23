import {
  DESIGNATION_ROLES,
  formatPhone,
  paiseToRupees,
  rupeesToPaise,
  STAFF_DESIGNATIONS,
  updateStaffProfileSchema,
  type Gender,
  type StaffDesignation,
  type StaffDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { FormSection, SelectField } from '@/components/form';
import { AppText, Button, ErrorState, InlineError, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { useHostels, useStaffMember } from '@/lib/queries';
import { dmyToIso, formatDmyInput, isoToDmy } from '@/screens/tenant-form';

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
] as const;
const STATUSES = [
  { value: 'active', label: 'Working' },
  { value: 'suspended', label: 'Suspended (no app access)' },
] as const;

const isKnown = (d: string | null | undefined): d is StaffDesignation => !!d && (STAFF_DESIGNATIONS as readonly string[]).includes(d);

function EditStaffForm({ staff }: { staff: StaffDTO }) {
  const queryClient = useQueryClient();
  const hostels = useHostels();
  const p = staff.profile;
  const [name, setName] = useState(staff.user.name ?? '');
  const [designation, setDesignation] = useState<StaffDesignation | null>(isKnown(p?.designation) ? p.designation : p?.designation ? 'Other' : null);
  const [otherDesignation, setOtherDesignation] = useState(p?.designation && !isKnown(p.designation) ? p.designation : '');
  const [allHostels, setAllHostels] = useState(staff.hostelAccess === 'all');
  const [hostelIds, setHostelIds] = useState<string[]>(staff.hostelIds);
  const [status, setStatus] = useState<'active' | 'suspended'>(staff.status === 'suspended' ? 'suspended' : 'active');
  const [gender, setGender] = useState<Gender | null>(p?.gender ?? null);
  const [dob, setDob] = useState(p?.dob ? isoToDmy(p.dob) : '');
  const [address, setAddress] = useState(p?.address ?? '');
  const [localAddress, setLocalAddress] = useState(p?.localAddress ?? '');
  const [emergency, setEmergency] = useState(p?.emergencyPhone ?? '');
  const [salary, setSalary] = useState(p ? String(paiseToRupees(p.monthlySalary)) : '');
  const [joining, setJoining] = useState(p?.joiningDate ? isoToDmy(p.joiningDate) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const found: Record<string, string> = {};
    if (dob.trim() && !dmyToIso(dob)) found.dob = 'Enter the date as DD/MM/YYYY';
    if (joining.trim() && !dmyToIso(joining)) found.joiningDate = 'Enter the date as DD/MM/YYYY';
    if (!allHostels && hostelIds.length === 0) found.hostelIds = 'Select at least one hostel';
    const profile = {
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(designation ? { designation: designation === 'Other' ? otherDesignation.trim() || 'Other' : designation } : {}),
      ...(gender ? { gender } : {}),
      ...(dob.trim() && dmyToIso(dob) ? { dob: dmyToIso(dob)! } : {}),
      address: address.trim(),
      localAddress: localAddress.trim(),
      ...(emergency.trim() ? { emergencyPhone: emergency.trim() } : {}),
      monthlySalary: salary.trim() ? rupeesToPaise(Number(salary)) : 0,
      ...(joining.trim() && dmyToIso(joining) ? { joiningDate: dmyToIso(joining)! } : {}),
    };
    const parsed = updateStaffProfileSchema.safeParse(profile);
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
      // Job and access (the role follows the designation), then personal details and pay.
      await api.patch(`/v1/staff/${staff.id}`, {
        ...(designation && designation !== 'Other' ? { role: DESIGNATION_ROLES[designation] } : {}),
        hostelAccess: allHostels ? 'all' : 'selected',
        hostelIds: allHostels ? [] : hostelIds,
        status,
      });
      await api.patch(`/v1/staff/${staff.id}/profile`, parsed.data);
      await queryClient.invalidateQueries();
      router.back();
    } catch (e) {
      setErrors(fieldErrors(e));
      setError(e instanceof ApiError ? e.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Screen title={`Edit ${staff.user.name ?? 'staff member'}`}>
      <FormSection title="Staff member">
        <TextField label="Full name" value={name} onChangeText={setName} error={errors.name} />
        <AppText color="textSecondary">Mobile: {formatPhone(staff.user.phone)} (their login, not changed here)</AppText>
        <SelectField
          label="Designation"
          value={designation}
          options={STAFF_DESIGNATIONS}
          placeholder="Select designation"
          onChange={(v) => setDesignation(v as StaffDesignation)}
        />
        {designation === 'Other' ? (
          <TextField label="Which job?" value={otherDesignation} onChangeText={setOtherDesignation} placeholder="e.g. Driver" />
        ) : null}
        <OptionGroup
          label="Works at"
          options={[
            { value: 'all', label: 'All hostels' },
            { value: 'selected', label: 'Selected hostels' },
          ]}
          value={allHostels ? 'all' : 'selected'}
          onChange={(v) => setAllHostels(v === 'all')}
        />
        {!allHostels ? (
          <OptionGroup
            label="Hostels"
            options={(hostels.data ?? []).map((h) => ({ value: h.id, label: `${hostelIds.includes(h.id) ? '✓ ' : ''}${h.name}` }))}
            value={null}
            onChange={(id) => setHostelIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))}
            error={errors.hostelIds}
          />
        ) : null}
        <OptionGroup label="Status" options={STATUSES} value={status} onChange={setStatus} />
      </FormSection>

      <FormSection title="Personal details & address">
        <OptionGroup label="Gender" options={GENDERS} value={gender} onChange={setGender} />
        <TextField
          label="Date of birth (optional)"
          value={dob}
          onChangeText={(v) => setDob(formatDmyInput(v))}
          placeholder="DD/MM/YYYY"
          keyboardType="number-pad"
          maxLength={10}
          error={errors.dob}
        />
        <TextField label="Permanent address" value={address} onChangeText={setAddress} multiline error={errors.address} />
        <TextField label="Local address" value={localAddress} onChangeText={setLocalAddress} multiline error={errors.localAddress} />
        <TextField label="Emergency contact number" value={emergency} onChangeText={setEmergency} keyboardType="phone-pad" error={errors.emergencyPhone} />
      </FormSection>

      <FormSection title="Salary">
        <TextField label="Monthly salary" prefix="₹" value={salary} onChangeText={setSalary} keyboardType="decimal-pad" error={errors.monthlySalary} />
        <TextField
          label="Joining date"
          value={joining}
          onChangeText={(v) => setJoining(formatDmyInput(v))}
          placeholder="DD/MM/YYYY"
          keyboardType="number-pad"
          maxLength={10}
          error={errors.joiningDate}
        />
      </FormSection>

      <AppText variant="caption" color="textSecondary">
        Photo and Aadhaar are changed from the staff member’s page.
      </AppText>
      <InlineError message={error} />
      <Button title="Save changes" onPress={() => void save()} loading={saving} />
    </Screen>
  );
}

/** Edit a staff member: name, designation, hostels, status, personal details and salary. */
export default function EditStaffScreen() {
  const { staffId = '' } = useLocalSearchParams<{ staffId: string }>();
  const staff = useStaffMember(staffId);
  if (staff.isLoading) return <LoadingState />;
  if (staff.error || !staff.data) return <ErrorState error={staff.error} onRetry={() => void staff.refetch()} />;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <EditStaffForm key={staff.data.id} staff={staff.data} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });

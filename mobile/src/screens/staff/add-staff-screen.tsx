import {
  DESIGNATION_ROLES,
  inviteStaffSchema,
  rupeesToPaise,
  STAFF_DESIGNATIONS,
  STAFF_DOCUMENT_KINDS,
  STAFF_DOCUMENT_LABELS,
  todayISO,
  type Gender,
  type StaffDesignation,
  type StaffDocumentKind,
  type StaffDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { FormSection, SelectField } from '@/components/form';
import { AppText, Button, InlineError, OptionGroup, Row, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { pickPhotos, PhotosUnavailableError, uploadStaffDocument } from '@/lib/photos';
import { useHostels } from '@/lib/queries';
import { dmyToIso, formatDmyInput, isoToDmy } from '@/screens/tenant-form';

const STEPS = ['Staff member', 'Personal details', 'Salary', 'Photo & Aadhaar'] as const;
const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
] as const;

/** Which step a field path belongs to. */
function stepOf(path: string): number {
  if (/^profile\.(gender|dob|address|localAddress|emergencyPhone)/.test(path)) return 1;
  if (/^profile\.(monthlySalary|joiningDate)/.test(path)) return 2;
  return 0;
}

/** Adds a staff member with personal details, pay, photo and Aadhaar, in steps. */
export default function AddStaffScreen() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const hostels = useHostels();

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState<StaffDesignation | null>(null);
  const [otherDesignation, setOtherDesignation] = useState('');
  const [allHostels, setAllHostels] = useState(true);
  const [hostelIds, setHostelIds] = useState<string[]>([]);
  const [gender, setGender] = useState<Gender | null>(null);
  const [dob, setDob] = useState('');
  const [address, setAddress] = useState('');
  const [localAddress, setLocalAddress] = useState('');
  const [emergency, setEmergency] = useState('');
  const [salary, setSalary] = useState('');
  const [joining, setJoining] = useState(isoToDmy(todayISO()));
  const [docs, setDocs] = useState<Partial<Record<StaffDocumentKind, string>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const payload = () => ({
    name,
    phone,
    role: designation ? DESIGNATION_ROLES[designation] : undefined,
    hostelAccess: allHostels ? 'all' : 'selected',
    hostelIds: allHostels ? [] : hostelIds,
    profile: {
      designation: designation === 'Other' ? otherDesignation.trim() || 'Other' : (designation ?? undefined),
      ...(gender ? { gender } : {}),
      ...(dob.trim() ? { dob: dmyToIso(dob) ?? dob.trim() } : {}),
      ...(address.trim() ? { address } : {}),
      ...(localAddress.trim() ? { localAddress } : {}),
      ...(emergency.trim() ? { emergencyPhone: emergency } : {}),
      monthlySalary: salary.trim() ? rupeesToPaise(Number(salary)) : 0,
      ...(joining.trim() ? { joiningDate: dmyToIso(joining) ?? joining.trim() } : {}),
    },
  });

  const problems = (): Record<string, string> => {
    const found: Record<string, string> = {};
    const parsed = inviteStaffSchema.safeParse(payload());
    if (!parsed.success) for (const i of parsed.error.issues) found[i.path.map(String).join('.')] ??= i.message;
    if (!designation) found.role = 'Choose a designation';
    if (dob.trim() && !dmyToIso(dob)) found['profile.dob'] = 'Enter the date as DD/MM/YYYY';
    if (joining.trim() && !dmyToIso(joining)) found['profile.joiningDate'] = 'Enter the date as DD/MM/YYYY';
    return found;
  };

  const next = () => {
    const here = Object.fromEntries(Object.entries(problems()).filter(([p]) => stepOf(p) === step));
    setErrors(here);
    if (Object.keys(here).length > 0) {
      setError('Please fix the highlighted fields.');
      return;
    }
    setError(null);
    setStep((s) => s + 1);
  };

  const save = async () => {
    const all = problems();
    if (Object.keys(all).length > 0) {
      setErrors(all);
      setStep(Math.min(...Object.keys(all).map(stepOf)));
      setError('Please fix the highlighted fields.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const staff = await api.post<StaffDTO>('/v1/staff', inviteStaffSchema.parse(payload()));
      let failed = 0;
      for (const [kind, uri] of Object.entries(docs) as Array<[StaffDocumentKind, string]>) {
        try {
          await uploadStaffDocument(staff.id, kind, uri);
        } catch {
          failed += 1;
        }
      }
      await queryClient.invalidateQueries();
      if (failed > 0) Alert.alert('Staff added', `${failed} photo(s) could not be uploaded. Add them again from their page.`);
      router.replace(`/owner/staff/${staff.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  const pick = async (kind: StaffDocumentKind) => {
    try {
      const [uri] = await pickPhotos(1);
      if (uri) setDocs((d) => ({ ...d, [kind]: uri }));
    } catch (e) {
      Alert.alert('Could not add the photo', e instanceof PhotosUnavailableError ? e.message : 'Please try again.');
    }
  };

  const last = step === STEPS.length - 1;
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={
          <Row gap={Spacing.md}>
            {step > 0 ? <Button title="Back" variant="secondary" onPress={() => setStep((s) => s - 1)} style={styles.flex} /> : null}
            {last ? (
              <Button title="Save staff" onPress={() => void save()} loading={saving} style={styles.flex} />
            ) : (
              <Button title="Next" onPress={next} style={styles.flex} />
            )}
          </Row>
        }>
        <Stack.Screen options={{ title: 'Add staff' }} />
        <View style={styles.progress}>
          <Row>
            <AppText variant="subheading" style={styles.flex}>
              {STEPS[step]}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Step {step + 1} of {STEPS.length}
            </AppText>
          </Row>
          <View style={styles.bars}>
            {STEPS.map((s, i) => (
              <View key={s} style={[styles.bar, { backgroundColor: i <= step ? theme.primary : theme.border }]} />
            ))}
          </View>
        </View>

        {step === 0 ? (
          <FormSection title="Staff member">
            <TextField label="Full name" value={name} onChangeText={setName} error={errors.name} />
            <TextField label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} error={errors.phone} />
            <SelectField
              label="Designation"
              value={designation}
              options={STAFF_DESIGNATIONS}
              placeholder="Select designation"
              onChange={(v) => setDesignation(v as StaffDesignation)}
              error={errors.role}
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
                options={(hostels.data ?? []).map((h) => ({ value: h.id, label: h.name }))}
                value={null}
                onChange={(id) => setHostelIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))}
                error={errors.hostelIds}
              />
            ) : null}
            {!allHostels && hostelIds.length > 0 ? (
              <AppText variant="caption" color="textSecondary">
                Selected: {(hostels.data ?? []).filter((h) => hostelIds.includes(h.id)).map((h) => h.name).join(', ')}
              </AppText>
            ) : null}
          </FormSection>
        ) : null}

        {step === 1 ? (
          <FormSection title="Personal details">
            <OptionGroup label="Gender" options={GENDERS} value={gender} onChange={setGender} />
            <TextField
              label="Date of birth (optional)"
              value={dob}
              onChangeText={(v) => setDob(formatDmyInput(v))}
              placeholder="DD/MM/YYYY"
              keyboardType="number-pad"
              maxLength={10}
              error={errors['profile.dob']}
            />
            <TextField
              label="Permanent address (optional)"
              value={address}
              onChangeText={setAddress}
              placeholder="Home address"
              multiline
              error={errors['profile.address']}
            />
            <TextField
              label="Local address (optional)"
              value={localAddress}
              onChangeText={setLocalAddress}
              placeholder="Where they stay now"
              multiline
              error={errors['profile.localAddress']}
            />
            <TextField
              label="Emergency contact number (optional)"
              value={emergency}
              onChangeText={setEmergency}
              keyboardType="phone-pad"
              error={errors['profile.emergencyPhone']}
            />
          </FormSection>
        ) : null}

        {step === 2 ? (
          <FormSection title="Salary">
            <TextField
              label="Monthly salary"
              prefix="₹"
              value={salary}
              onChangeText={setSalary}
              keyboardType="decimal-pad"
              hint="Advances given during a month are taken off that month's salary."
              error={errors['profile.monthlySalary']}
            />
            <TextField
              label="Joining date"
              value={joining}
              onChangeText={(v) => setJoining(formatDmyInput(v))}
              placeholder="DD/MM/YYYY"
              keyboardType="number-pad"
              maxLength={10}
              error={errors['profile.joiningDate']}
            />
          </FormSection>
        ) : null}

        {last ? (
          <FormSection title="Photo & Aadhaar">
            {STAFF_DOCUMENT_KINDS.map((kind) => {
              const uri = docs[kind];
              return (
                <Pressable
                  key={kind}
                  accessibilityRole="button"
                  onPress={() => void pick(kind)}
                  style={({ pressed }) => [
                    styles.doc,
                    { borderColor: uri ? theme.success : theme.border, backgroundColor: uri ? theme.successSoft : theme.surfaceMuted },
                    pressed && styles.pressed,
                  ]}>
                  {uri ? (
                    <Image source={{ uri }} style={styles.thumb} contentFit="cover" />
                  ) : (
                    <View style={[styles.thumb, styles.icon, { backgroundColor: theme.primarySoft }]}>
                      <SymbolView name={{ ios: 'camera', android: 'add_a_photo', web: 'add_a_photo' }} size={22} tintColor={theme.primary} />
                    </View>
                  )}
                  <View style={styles.flex}>
                    <AppText variant="subheading">{STAFF_DOCUMENT_LABELS[kind]}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {uri ? 'Added · tap to change' : 'Tap to add a photo'}
                    </AppText>
                  </View>
                </Pressable>
              );
            })}
          </FormSection>
        ) : null}

        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  progress: { gap: Spacing.sm },
  bars: { flexDirection: 'row', gap: 6 },
  bar: { flex: 1, height: 6, borderRadius: 3 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: Radius.md, padding: Spacing.md },
  thumb: { width: 52, height: 52, borderRadius: Radius.sm, overflow: 'hidden' },
  icon: { alignItems: 'center', justifyContent: 'center' },
});

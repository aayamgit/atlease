import {
  BLOOD_GROUPS,
  INDIA_CITIES,
  INDIA_DISTRICTS,
  INDIA_STATES,
  INSTITUTION_DETAIL_LABELS,
  INSTITUTION_TYPE_LABELS,
  INSTITUTION_TYPES,
  STUDENT_DOCUMENT_KINDS,
  STUDENT_DOCUMENT_LABELS,
  type BloodGroup,
  type Gender,
  type InstitutionType,
  type StudentDocumentKind,
} from '@atlease/shared';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { FormSection, SelectField } from '@/components/form';
import { AppText, OptionGroup, Row, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { pickPhotos, PhotosUnavailableError } from '@/lib/photos';

/** Everything about a tenant beyond name and number: the same fields as the website form. */
export interface TenantDetails {
  gender: Gender | null;
  dob: string;
  email: string;
  bloodGroup: BloodGroup | null;
  line1: string;
  state: string | null;
  district: string | null;
  city: string;
  pincode: string;
  orgType: InstitutionType | null;
  orgName: string;
  /** Class, course, degree or designation, depending on orgType. */
  orgDetail: string;
  orgAddress: string;
  orgPhone: string;
  relation: 'father' | 'mother' | 'guardian';
  parentName: string;
  parentPhone: string;
  parentPhone2: string;
  localName: string;
  localPhone: string;
  localAddress: string;
  medical: string;
  /** Local photo uris by document kind; uploaded after the admission is saved. */
  docs: Partial<Record<StudentDocumentKind, string>>;
}

export const emptyTenantDetails = (): TenantDetails => ({
  gender: null,
  dob: '',
  email: '',
  bloodGroup: null,
  line1: '',
  state: null,
  district: null,
  city: '',
  pincode: '',
  orgType: null,
  orgName: '',
  orgDetail: '',
  orgAddress: '',
  orgPhone: '',
  relation: 'father',
  parentName: '',
  parentPhone: '',
  parentPhone2: '',
  localName: '',
  localPhone: '',
  localAddress: '',
  medical: '',
  docs: {},
});

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
] as const;
const RELATIONS = [
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
  { value: 'guardian', label: 'Guardian' },
] as const;
const BLOODS = BLOOD_GROUPS.map((value) => ({ value, label: value }));
const ORG_TYPES = INSTITUTION_TYPES.map((value) => ({ value, label: INSTITUTION_TYPE_LABELS[value] }));

/** Formats typed digits as DD/MM/YYYY ("1203" -> "12/03"). */
export function formatDmyInput(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** "25/12/2004" -> "2004-12-25"; null when it is not a real date. */
export function dmyToIso(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "2004-12-25" -> "25/12/2004" */
export const isoToDmy = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

/** The student part of the admission request. Empty optional parts are left out. */
export function studentProfileFrom(name: string, phone: string, d: TenantDetails) {
  const guardians: Record<string, unknown>[] = [];
  if (d.parentName.trim() || d.parentPhone.trim()) {
    guardians.push({
      name: d.parentName,
      relation: d.relation,
      phone: d.parentPhone,
      ...(d.parentPhone2.trim() ? { altPhone: d.parentPhone2 } : {}),
      isEmergencyContact: true,
    });
  }
  if (d.localName.trim() || d.localPhone.trim()) {
    guardians.push({
      name: d.localName,
      relation: 'local_guardian',
      phone: d.localPhone,
      ...(d.localAddress.trim() ? { address: d.localAddress } : {}),
    });
  }
  const anyAddress = d.line1.trim() || d.state || d.district || d.city.trim() || d.pincode.trim();
  const anyOrg = d.orgType || d.orgName.trim() || d.orgDetail.trim() || d.orgAddress.trim() || d.orgPhone.trim();
  const detailAsked = d.orgType ? INSTITUTION_DETAIL_LABELS[d.orgType] !== null : true;
  return {
    name,
    phone,
    gender: d.gender ?? undefined,
    ...(d.dob.trim() ? { dob: dmyToIso(d.dob) ?? d.dob.trim() } : {}),
    ...(d.email.trim() ? { email: d.email.trim() } : {}),
    ...(d.bloodGroup ? { bloodGroup: d.bloodGroup } : {}),
    ...(anyAddress ? {
          permanentAddress: {
            line1: d.line1,
            ...(d.district ? { district: d.district } : {}),
            city: d.city,
            state: d.state ?? '',
            pincode: d.pincode,
          },
        } : {}),
    ...(anyOrg
      ? {
          institution: {
            ...(d.orgType ? { type: d.orgType } : {}),
            name: d.orgName,
            ...(detailAsked && d.orgDetail.trim() ? { course: d.orgDetail } : {}),
            ...(d.orgAddress.trim() ? { address: d.orgAddress } : {}),
            ...(d.orgPhone.trim() ? { contactPhone: d.orgPhone } : {}),
          },
        }
      : {}),
    guardians,
    ...(d.medical.trim() ? { medicalNotes: d.medical } : {}),
  };
}

/** The steps of the tenant form, after name, number and money. */
export const TENANT_STEPS = ['About the tenant', 'Home address', 'School / college / office', 'Parent & guardian', 'Photos & documents'] as const;

/** Which tenant step (1-based, as in TENANT_STEPS) a field path belongs to; 0 = name, number, money. */
export function tenantStepOf(path: string): number {
  const p = path.replace(/^student\./, '');
  if (p.startsWith('permanentAddress')) return 2;
  if (p.startsWith('institution')) return 3;
  if (p.startsWith('guardians') || p.startsWith('medicalNotes')) return 4;
  if (['gender', 'dob', 'email', 'bloodGroup'].some((f) => p.startsWith(f))) return 1;
  return 0;
}

/**
 * Tenant details fields. `err(path)` gives the error for a field path such as "guardians.0.phone".
 * With `step` (1-5) only that step's section is shown.
 */
export function TenantDetailsFields({
  value: d,
  onChange,
  err,
  step,
}: {
  value: TenantDetails;
  onChange: (next: TenantDetails) => void;
  err: (path: string) => string | undefined;
  step?: number | undefined;
}) {
  const show = (n: number) => step === undefined || step === n;
  const theme = useTheme();
  const set = <K extends keyof TenantDetails>(key: K, v: TenantDetails[K]) => onChange({ ...d, [key]: v });
  const districts = d.state ? (INDIA_DISTRICTS[d.state] ?? []) : [];
  const cities = d.state ? (INDIA_CITIES[d.state] ?? []) : [];
  const detailLabel = d.orgType ? INSTITUTION_DETAIL_LABELS[d.orgType] : null;

  const pickDoc = async (kind: StudentDocumentKind) => {
    try {
      const [uri] = await pickPhotos(1);
      if (uri) onChange({ ...d, docs: { ...d.docs, [kind]: uri } });
    } catch (e) {
      Alert.alert('Could not add the photo', e instanceof PhotosUnavailableError ? e.message : 'Please try again.');
    }
  };

  return (
    <>
      {show(1) ? (
      <FormSection title="About the tenant">
        <OptionGroup label="Gender" options={GENDERS} value={d.gender} onChange={(v) => set('gender', v)} error={err('gender')} />
        <TextField
          label="Date of birth"
          value={d.dob}
          onChangeText={(v) => set('dob', formatDmyInput(v))}
          placeholder="DD/MM/YYYY"
          keyboardType="number-pad"
          maxLength={10}
          error={err('dob')}
        />
        <TextField
          label="Email (optional)"
          value={d.email}
          onChangeText={(v) => set('email', v)}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="name@example.com"
          error={err('email')}
        />
        <OptionGroup label="Blood group (optional)" options={BLOODS} value={d.bloodGroup} onChange={(v) => set('bloodGroup', v)} />
      </FormSection>
      ) : null}

      {show(2) ? (
      <FormSection title="Home address">
        <TextField label="House, street, area" value={d.line1} onChangeText={(v) => set('line1', v)} error={err('permanentAddress.line1')} />
        <SelectField
          label="State"
          value={d.state}
          options={INDIA_STATES}
          placeholder="Select state"
          onChange={(v) => onChange({ ...d, state: v, district: v === d.state ? d.district : null, city: v === d.state ? d.city : '' })}
          error={err('permanentAddress.state')}
        />
        <SelectField
          label="District"
          value={d.district}
          options={districts}
          placeholder={d.state ? 'Select district' : 'Select a state first'}
          onChange={(v) => set('district', v)}
          disabled={!d.state}
          allowCustom
          error={err('permanentAddress.district')}
        />
        <Row gap={Spacing.md}>
          <View style={styles.flex}>
            <SelectField
              label="City"
              value={d.city || null}
              options={cities}
              placeholder={d.state ? 'Select city' : 'State first'}
              onChange={(v) => set('city', v)}
              disabled={!d.state}
              allowCustom
              error={err('permanentAddress.city')}
            />
          </View>
          <TextField
            label="Pincode"
            value={d.pincode}
            onChangeText={(v) => set('pincode', v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={6}
            error={err('permanentAddress.pincode')}
            containerStyle={styles.flex}
          />
        </Row>
      </FormSection>

      ) : null}

      {show(3) ? (
      <FormSection title="School / college / office">
        <OptionGroup label="Studies or works at" options={ORG_TYPES} value={d.orgType} onChange={(v) => set('orgType', v)} error={err('institution.type')} />
        {d.orgType ? (
          <>
            <TextField
              label={`${INSTITUTION_TYPE_LABELS[d.orgType]} name`}
              value={d.orgName}
              onChangeText={(v) => set('orgName', v)}
              error={err('institution.name')}
            />
            {detailLabel ? (
              <TextField label={detailLabel} value={d.orgDetail} onChangeText={(v) => set('orgDetail', v)} error={err('institution.course')} />
            ) : null}
            <TextField label="Address (optional)" value={d.orgAddress} onChangeText={(v) => set('orgAddress', v)} error={err('institution.address')} />
            <TextField
              label="Contact number (optional)"
              value={d.orgPhone}
              onChangeText={(v) => set('orgPhone', v)}
              keyboardType="phone-pad"
              error={err('institution.contactPhone')}
            />
          </>
        ) : null}
      </FormSection>

      ) : null}

      {show(4) ? (
      <>
      <FormSection title="Parent">
        <OptionGroup label="Relation" options={RELATIONS} value={d.relation} onChange={(v) => set('relation', v)} />
        <TextField label="Name" value={d.parentName} onChangeText={(v) => set('parentName', v)} error={err('guardians.0.name')} />
        <Row gap={Spacing.md}>
          <TextField label="Mobile number" value={d.parentPhone} onChangeText={(v) => set('parentPhone', v)} keyboardType="phone-pad" error={err('guardians.0.phone')} containerStyle={styles.flex} />
          <TextField label="Second number" value={d.parentPhone2} onChangeText={(v) => set('parentPhone2', v)} keyboardType="phone-pad" error={err('guardians.0.altPhone')} containerStyle={styles.flex} />
        </Row>
      </FormSection>

      <FormSection title="Local guardian (optional)">
        <TextField label="Name" value={d.localName} onChangeText={(v) => set('localName', v)} error={err('guardians.1.name')} />
        <TextField label="Mobile number" value={d.localPhone} onChangeText={(v) => set('localPhone', v)} keyboardType="phone-pad" error={err('guardians.1.phone')} />
        <TextField label="Address" value={d.localAddress} onChangeText={(v) => set('localAddress', v)} />
      </FormSection>

      <FormSection title="Anything else?">
        <TextField label="Medical conditions or allergies (optional)" value={d.medical} onChangeText={(v) => set('medical', v)} multiline />
      </FormSection>

      </>
      ) : null}

      {show(5) ? (
      <FormSection title="Photos & documents">
        <AppText variant="caption" color="textSecondary">
          Take or choose a photo of each. They upload when you tap “Admit now”.
        </AppText>
        {STUDENT_DOCUMENT_KINDS.map((kind) => {
          const uri = d.docs[kind];
          return (
            <Pressable
              key={kind}
              accessibilityRole="button"
              onPress={() => void pickDoc(kind)}
              style={({ pressed }) => [
                styles.doc,
                { borderColor: uri ? theme.success : theme.border, backgroundColor: uri ? theme.successSoft : theme.surfaceMuted },
                pressed && styles.pressed,
              ]}>
              {uri ? (
                <Image source={{ uri }} style={styles.docThumb} contentFit="cover" />
              ) : (
                <View style={[styles.docThumb, styles.docIcon, { backgroundColor: theme.primarySoft }]}>
                  <SymbolView name={{ ios: 'camera', android: 'add_a_photo', web: 'add_a_photo' }} size={22} tintColor={theme.primary} />
                </View>
              )}
              <View style={styles.flex}>
                <AppText variant="subheading">
                  {STUDENT_DOCUMENT_LABELS[kind]}
                  {kind === 'institution_id' ? ' (optional)' : ''}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {uri ? 'Added · tap to change' : 'Tap to add a photo'}
                </AppText>
              </View>
              {uri ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove"
                  hitSlop={8}
                  onPress={() => {
                    const docs = { ...d.docs };
                    delete docs[kind];
                    onChange({ ...d, docs });
                  }}>
                  <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} size={22} tintColor={theme.textSecondary} />
                </Pressable>
              ) : null}
            </Pressable>
          );
        })}
      </FormSection>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: Radius.md, padding: Spacing.md },
  docThumb: { width: 52, height: 52, borderRadius: Radius.sm, overflow: 'hidden' },
  docIcon: { alignItems: 'center', justifyContent: 'center' },
});

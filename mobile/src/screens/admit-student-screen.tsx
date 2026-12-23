import {
  admitStudentSchema,
  createInviteSchema,
  formatINR,
  INVITE_TTL_DAYS,
  normalizePhone,
  paiseToRupees,
  rupeesToPaise,
  todayISO,
  type CreatedInviteDTO,
  type StudentDocumentKind,
  type StudentDetailDTO,
} from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, Share, StyleSheet, View } from 'react-native';
import { FormSection, StepHeader } from '@/components/form';
import { AppText, Button, InlineError, Row, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { uploadStudentDocument } from '@/lib/photos';
import { useRoleBase } from '@/lib/roles';
import {
  dmyToIso,
  emptyTenantDetails,
  formatDmyInput,
  isoToDmy,
  studentProfileFrom,
  TENANT_STEP_HINTS,
  TENANT_STEPS,
  TenantDetailsFields,
  tenantStepOf,
  type TenantDetails,
} from '@/screens/tenant-form';
import { bedShort } from './tenant/parts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The first month's rent, as the server bills it: only the days from joining to the month's end,
 * rounded to the rupee. From then on rent is billed for the whole month, from the 1st.
 */
function firstMonth(monthlyPaise: number, date: string): { amount: number; days: number; total: number; label: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const total = new Date(y, mo, 0).getDate();
  if (d < 1 || d > total) return null;
  const days = total - d + 1;
  const amount = days === total ? monthlyPaise : Math.round((monthlyPaise * days) / total / 100) * 100;
  return { amount, days, total, label: `${d}–${total} ${MONTHS[mo - 1]}` };
}

const toPaise = (rupees: string) => (rupees.trim() ? rupeesToPaise(Number(rupees)) : undefined);

/**
 * Adds a tenant to the bed that was tapped. Usually the owner only enters name, number and money
 * and sends the tenant a link to fill in the rest; the full form can still be filled in here.
 */
export default function AdmitStudentScreen() {
  const params = useLocalSearchParams<{
    hostelId: string;
    bedId: string;
    bedLabel?: string;
    roomNumber?: string;
    bedCode?: string;
    rent?: string;
    caution?: string;
  }>();
  const theme = useTheme();
  const base = useRoleBase();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  // Typed as DD/MM/YYYY; the API gets YYYY-MM-DD.
  const [joining, setJoining] = useState(isoToDmy(todayISO()));
  const admissionDate = dmyToIso(joining) ?? '';
  // Required: when the tenant is expected to leave.
  const [leaving, setLeaving] = useState('');
  const expectedCheckoutDate = dmyToIso(leaving) ?? '';
  const [rent, setRent] = useState(params.rent ? String(paiseToRupees(Number(params.rent))) : '');
  const [caution, setCaution] = useState(params.caution ? String(paiseToRupees(Number(params.caution))) : '');
  const [extra, setExtra] = useState('');
  const [fullForm, setFullForm] = useState(false);
  /** Full form: 0 = name, number and money; 1-5 = TENANT_STEPS. */
  const [formStep, setFormStep] = useState(0);
  const lastStep = TENANT_STEPS.length;
  const [details, setDetails] = useState<TenantDetails>(emptyTenantDetails);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const rentPaise = toPaise(rent) ?? 0;
  const cautionPaise = toPaise(caution) ?? 0;
  const extraPaise = toPaise(extra) ?? 0;
  const first = rentPaise > 0 && admissionDate ? firstMonth(rentPaise, admissionDate) : null;
  const dueAtJoining = (first?.amount ?? 0) + cautionPaise + extraPaise;

  const issuesToErrors = (issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) =>
    Object.fromEntries(issues.map((i) => [i.path.map(String).join('.'), i.message]));

  const sendLink = async () => {
    if (!firstStepOk()) return;
    const parsed = createInviteSchema.safeParse({
      name,
      phone,
      bedId: params.bedId,
      admissionDate,
      expectedCheckoutDate,
      monthlyRent: toPaise(rent),
      cautionMoney: toPaise(caution),
      extraAmount: toPaise(extra),
    });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const invite = await api.post<CreatedInviteDTO>(`/v1/hostels/${params.hostelId}/invites`, parsed.data);
      await queryClient.invalidateQueries();
      setSaving(false);
      offerToSend(invite);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not make the link. Please try again.');
      setSaving(false);
    }
  };

  /** The link is ready: send it on WhatsApp (from atLease), by SMS from this phone, or share it. */
  const offerToSend = (invite: CreatedInviteDTO) => {
    const done = () => router.back();
    const sms = () => {
      const separator = Platform.OS === 'ios' ? '&' : '?';
      void Linking.openURL(`sms:${invite.phone}${separator}body=${encodeURIComponent(invite.message)}`)
        .catch(() => Share.share({ message: invite.message }))
        .finally(done);
    };
    const share = () => void Share.share({ message: invite.message }).finally(done);
    const whatsapp = async () => {
      try {
        const token = invite.link.split('/join/')[1] ?? '';
        await api.post(`/v1/hostels/${params.hostelId}/invites/${invite.id}/whatsapp`, { token });
        Alert.alert('Sent on WhatsApp', `${invite.name} will get the form link on WhatsApp at ${invite.phone}.`, [{ text: 'OK', onPress: done }]);
      } catch (err) {
        Alert.alert(
          'WhatsApp did not go',
          `${err instanceof ApiError ? err.message : 'Could not send on WhatsApp.'} Send the link by SMS instead?`,
          [
            { text: 'Share…', onPress: share },
            { text: 'Send SMS', onPress: sms },
          ],
          { cancelable: false },
        );
      }
    };
    Alert.alert(
      'Link ready',
      `Bed ${bedShort(invite.bed.label)} is reserved for ${invite.name}. Send the form link to ${invite.phone}. It works for ${INVITE_TTL_DAYS} days.`,
      [
        ...(invite.whatsappReady ? [{ text: 'WhatsApp', onPress: () => void whatsapp() }] : [{ text: 'Share…', onPress: share }]),
        { text: 'Send SMS', onPress: sms, style: 'default' as const },
        ...(invite.whatsappReady ? [{ text: 'Share…', onPress: share }] : []),
      ],
      { cancelable: false },
    );
  };

  const admitNow = async () => {
    if (details.dob.trim() && !dmyToIso(details.dob)) {
      setErrors({ dob: 'Enter the date as DD/MM/YYYY' });
      setFormStep(1);
      setError('Please fill in the highlighted fields.');
      return;
    }
    const payload = {
      student: studentProfileFrom(name, phone, details),
      bedId: params.bedId,
      admissionDate,
      expectedCheckoutDate,
      monthlyRent: toPaise(rent),
      cautionMoney: toPaise(caution),
      billing: { billingCycle: 'monthly', admissionFee: extraPaise },
    };
    const parsed = admitStudentSchema.safeParse(payload);
    if (!parsed.success) {
      const found = issuesToErrors(parsed.error.issues);
      setErrors(found);
      setFormStep(Math.min(...Object.keys(found).map(tenantStepOf)));
      setError('Please fill in the highlighted fields.');
      return;
    }
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const student = await api.post<StudentDetailDTO>(`/v1/hostels/${params.hostelId}/admissions`, parsed.data);
      // Photos and papers go up once the tenant exists; a failed one can be added again later.
      let failed = 0;
      for (const [kind, uri] of Object.entries(details.docs) as Array<[StudentDocumentKind, string]>) {
        try {
          await uploadStudentDocument(student.id, kind, uri);
        } catch {
          failed += 1;
        }
      }
      await queryClient.invalidateQueries();
      if (failed > 0) Alert.alert('Tenant admitted', `${failed} photo(s) could not be uploaded. Please add them again from the tenant's page.`);
      // Last page of the form: the first payment, online or in cash.
      router.replace({ pathname: `${base}/pay/[studentId]`, params: { studentId: student.id, from: 'admission' } });
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not admit. Please try again.');
      setSaving(false);
    }
  };

  /** Name, number, date and rent are filled in correctly; marks what is not. */
  const firstStepOk = () => {
    const found: Record<string, string> = {};
    if (name.trim().length < 2) found.name = 'Enter the tenant’s name';
    if (!normalizePhone(phone)) found.phone = 'Enter a valid 10-digit mobile number';
    if (!admissionDate) found.admissionDate = 'Enter the date as DD/MM/YYYY';
    if (!expectedCheckoutDate) found.expectedCheckoutDate = 'Enter the check-out date as DD/MM/YYYY';
    else if (admissionDate && expectedCheckoutDate <= admissionDate) found.expectedCheckoutDate = 'Check-out date must be after the joining date';
    if (!rentPaise) found.monthlyRent = 'Enter the rent';
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setError('Please fill in the highlighted fields.');
      return false;
    }
    setError(null);
    return true;
  };

  const nextStep = () => {
    if (formStep === 0 && !firstStepOk()) return;
    setError(null);
    setFormStep((s) => Math.min(s + 1, lastStep));
  };

  /** "Fill form here": name and money are already on screen, so go straight to the next page. */
  const startFullForm = () => {
    if (!firstStepOk()) return;
    setFullForm(true);
    setFormStep(1);
  };

  // Field errors come back as "student.name" from admissions and "name" from links.
  const err = (field: string) => errors[field] ?? errors[`student.${field}`];

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        scrollKey={fullForm ? formStep : -1}
        footer={
          <Row gap={Spacing.md}>
            {fullForm ? (
              <>
                <Button
                  title="Back"
                  variant="secondary"
                  onPress={() => (formStep === 0 ? setFullForm(false) : setFormStep((s) => s - 1))}
                  style={styles.flex}
                />
                {formStep < lastStep ? (
                  <Button title="Next" onPress={nextStep} style={styles.flex} />
                ) : (
                  <Button title="Admit now" onPress={() => void admitNow()} loading={saving} style={styles.flex} />
                )}
              </>
            ) : (
              <>
                <Button
                  title="Fill form here"
                  variant="secondary"
                  onPress={startFullForm}
                  style={styles.flex}
                />
                <Button title="Send form link" onPress={() => void sendLink()} loading={saving} style={styles.flex} />
              </>
            )}
          </Row>
        }>
        <Stack.Screen options={{ title: 'Add tenant' }} />
        {params.roomNumber || params.bedCode ? (
          <View style={[styles.bedBox, { backgroundColor: theme.primary }]}>
            <View style={styles.bedBoxItem}>
              <AppText variant="caption" style={styles.bedBoxLabel}>
                Room No
              </AppText>
              <AppText variant="title" style={styles.bedBoxValue}>
                {params.roomNumber ?? '—'}
              </AppText>
            </View>
            <View style={styles.bedBoxDivider} />
            <View style={styles.bedBoxItem}>
              <AppText variant="caption" style={styles.bedBoxLabel}>
                Bed
              </AppText>
              <AppText variant="title" style={styles.bedBoxValue}>
                {params.bedCode ?? '—'}
              </AppText>
            </View>
          </View>
        ) : null}

        {fullForm ? (
          <StepHeader
            step={formStep}
            // The payment page comes after the last one.
            total={lastStep + 2}
            title={formStep === 0 ? 'Tenant & amount' : (TENANT_STEPS[formStep - 1] ?? '')}
            hint={formStep === 0 ? 'Name, mobile number and what they pay' : TENANT_STEP_HINTS[formStep - 1]}
          />
        ) : null}

        {!fullForm || formStep === 0 ? (
        <>
        <FormSection title="Tenant">
          <TextField label="Name" value={name} onChangeText={setName} placeholder="Tenant's full name" error={err('name')} />
          <TextField
            label="Mobile number"
            value={phone}
            onChangeText={setPhone}
            placeholder="Enter mobile number"
            keyboardType="phone-pad"
            maxLength={14}
            hint={fullForm ? 'The tenant logs in to atLease with this number.' : 'The form link is sent to this number.'}
            error={err('phone')}
          />
        </FormSection>

        <FormSection title="Amount details">
          <TextField
            label="Joining date"
            value={joining}
            onChangeText={(v) => setJoining(formatDmyInput(v))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            maxLength={10}
            hint="A later date keeps the bed reserved until then."
            error={errors.admissionDate ?? (joining.length === 10 && !admissionDate ? 'Enter the date as DD/MM/YYYY' : undefined)}
          />
          <TextField
            label="Estimated check-out date"
            value={leaving}
            onChangeText={(v) => setLeaving(formatDmyInput(v))}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            maxLength={10}
            hint="Required. When the tenant is expected to leave; it can be changed later."
            error={errors.expectedCheckoutDate ?? (leaving.length === 10 && !expectedCheckoutDate ? 'Enter the date as DD/MM/YYYY' : undefined)}
          />
          <Row gap={Spacing.md}>
            <TextField label="Rent / month" prefix="₹" value={rent} onChangeText={setRent} keyboardType="decimal-pad" error={errors.monthlyRent} containerStyle={styles.flex} />
            <TextField label="Caution money" prefix="₹" value={caution} onChangeText={setCaution} keyboardType="decimal-pad" error={errors.cautionMoney} containerStyle={styles.flex} />
          </Row>
          <TextField
            label="Extra amount (optional, one time)"
            prefix="₹"
            value={extra}
            onChangeText={setExtra}
            keyboardType="decimal-pad"
            placeholder="e.g. admission fee"
            error={errors.extraAmount ?? errors['billing.admissionFee']}
          />

          {first ? (
            <View style={[styles.calc, { backgroundColor: theme.primarySoft }]}>
              <Row>
                <AppText style={styles.flex}>
                  First month ({first.label}, {first.days} {first.days === 1 ? 'day' : 'days'})
                </AppText>
                <AppText variant="subheading">{formatINR(first.amount)}</AppText>
              </Row>
              {cautionPaise > 0 ? (
                <Row>
                  <AppText style={styles.flex}>Caution money (refundable)</AppText>
                  <AppText variant="subheading">{formatINR(cautionPaise)}</AppText>
                </Row>
              ) : null}
              {extraPaise > 0 ? (
                <Row>
                  <AppText style={styles.flex}>Extra amount</AppText>
                  <AppText variant="subheading">{formatINR(extraPaise)}</AppText>
                </Row>
              ) : null}
              <View style={[styles.calcLine, { backgroundColor: theme.primary }]} />
              <Row>
                <AppText variant="subheading" style={styles.flex}>
                  Due at joining
                </AppText>
                <AppText variant="heading">{formatINR(dueAtJoining)}</AppText>
              </Row>
              <AppText variant="caption" color="textSecondary">
                After that, {formatINR(rentPaise)} every month from the 1st.
              </AppText>
            </View>
          ) : null}
        </FormSection>

        </>
        ) : null}

        {fullForm && formStep > 0 ? <TenantDetailsFields value={details} onChange={setDetails} err={err} step={formStep} /> : null}

        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  calc: { borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.sm },
  calcLine: { height: StyleSheet.hairlineWidth, opacity: 0.4 },
  /** Highlighted room and bed under the navbar. */
  bedBox: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg },
  bedBoxItem: { flex: 1, alignItems: 'center', gap: 2 },
  bedBoxLabel: { color: 'rgba(255,255,255,0.8)', textTransform: 'uppercase', letterSpacing: 1 },
  bedBoxValue: { color: '#FCD34D' },
  bedBoxDivider: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.3)' },
});

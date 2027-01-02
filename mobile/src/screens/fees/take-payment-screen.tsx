import {
  addDaysISO,
  collectPaymentSchema,
  formatINR,
  paiseToRupees,
  ROLE_LABELS,
  rupeesToPaise,
  todayISO,
  type CashCollectorDTO,
  type CashRequestDTO,
  type GatewayOrderDTO,
  type GatewayOrderResultDTO,
  type ReceiptDTO,
  OTP_LENGTH,
} from '@atlease/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { StepHeader } from '@/components/form';
import { AppText, Button, ErrorState, InlineError, LoadingState, OptionGroup, Screen, TextField } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ApiError, fieldErrors } from '@/lib/api';
import { openCashfreeCheckout } from '@/lib/cashfree-checkout';
import { invoiceTitle, useStudentAccount } from '@/lib/finance';
import { useStudent } from '@/lib/queries';
import { useCan, useRoleBase } from '@/lib/roles';

type Method = 'online' | 'cash' | 'other';

/** Money that did not come through the app or in hand. Each kind asks for its own details. */
const OTHER_KINDS = [
  { value: 'upi', label: 'UPI to another number', paidTo: 'Paid to (name and UPI number)', example: 'e.g. Ramesh, 98765 43210', reference: 'UTR / transaction ID (optional)' },
  { value: 'cheque', label: 'Cheque', paidTo: 'Cheque in whose name?', example: 'e.g. Hostel or owner name', reference: 'Cheque number' },
  { value: 'bank_transfer', label: 'Bank transfer', paidTo: 'Paid to (name and bank account)', example: 'e.g. Ramesh, SBI account', reference: 'UTR / reference (optional)' },
  { value: 'pos', label: 'Card machine', paidTo: 'Whose card machine?', example: 'e.g. Hostel office', reference: 'Slip number (optional)' },
  { value: 'other', label: 'Something else', paidTo: 'Paid to', example: 'Name of the person', reference: 'Reference (optional)' },
] as const;
type OtherKind = (typeof OTHER_KINDS)[number]['value'];

const sym = (ios: string, android: string) => ({ ios, android, web: android }) as SymbolViewProps['name'];

/**
 * Taking a tenant's payment, also the last page of adding a tenant. Online opens Cashfree on this
 * phone. Cash asks who has the money (e.g. the warden gave it to the owner); it is recorded only
 * after that person gives the OTP sent to their phone, every time. Other is for money paid
 * elsewhere (UPI to another number, cheque...), written down with who got it and the day, and
 * recorded after the owner's OTP.
 */
export default function TakePaymentScreen() {
  const { studentId = '', from } = useLocalSearchParams<{ studentId: string; from?: string }>();
  const fromAdmission = from === 'admission';
  const theme = useTheme();
  const base = useRoleBase();
  const canSeeReceipt = useCan('payment.read');
  const queryClient = useQueryClient();
  const student = useStudent(studentId);
  const account = useStudentAccount(studentId);
  const hostelId = student.data?.hostel?.id ?? '';
  const collectors = useQuery({
    queryKey: ['cash-collectors', hostelId],
    queryFn: () => api.get<CashCollectorDTO[]>(`/v1/hostels/${hostelId}/cash-collectors`),
    enabled: Boolean(hostelId),
  });

  const [method, setMethod] = useState<Method | null>(null);
  const [amountText, setAmountText] = useState<string | null>(null);
  const [collectorId, setCollectorId] = useState<string | null>(null);
  const [request, setRequest] = useState<CashRequestDTO | null>(null);
  const [otp, setOtp] = useState('');
  const [otherKind, setOtherKind] = useState<OtherKind>('upi');
  const [paidTo, setPaidTo] = useState('');
  const [reference, setReference] = useState('');
  const [day, setDay] = useState<'today' | 'yesterday' | 'older'>('today');
  const [olderDate, setOlderDate] = useState('');
  const [details, setDetails] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** The OTP sent to the owner for an Other payment, and the details it was asked for. */
  const [otherRequest, setOtherRequest] = useState<{ sent: CashRequestDTO; details: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (student.isLoading || account.isLoading) return <LoadingState />;
  if (student.error || account.error || !student.data || !account.data) {
    return <ErrorState error={student.error ?? account.error} onRetry={() => void (student.refetch(), account.refetch())} />;
  }
  const acc = account.data;
  const tenant = student.data;
  const open = acc.invoices.filter((i) => i.status === 'open' && i.balance > 0);
  const amountShown = amountText ?? (acc.outstanding > 0 ? String(paiseToRupees(acc.outstanding)) : '');
  const amount = Number(amountShown) > 0 ? rupeesToPaise(Number(amountShown)) : 0;
  const people = collectors.data ?? [];
  const collector = people.find((c) => c.id === (collectorId ?? people[0]?.id)) ?? null;

  const leave = () => router.replace(`${base}/student/${studentId}`);

  const done = async (receipt: ReceiptDTO) => {
    await queryClient.invalidateQueries();
    const fresh = await api.get<{ memberCode: string | null }>(`/v1/students/${studentId}`).catch(() => null);
    Alert.alert(
      'Payment received',
      [`${formatINR(receipt.amount)} received. Receipt ${receipt.receiptNumber}.`, fresh?.memberCode ? `Member ID: ${fresh.memberCode}` : null]
        .filter(Boolean)
        .join('\n'),
      [
        // Wardens take payments but cannot open receipts.
        ...(canSeeReceipt ? [{ text: 'See receipt', onPress: () => router.replace(`${base}/receipt/${receipt.id}`) }] : []),
        { text: 'Done', onPress: leave },
      ],
    );
  };

  const payOnline = async () => {
    setBusy(true);
    setError(null);
    try {
      const order = await api.post<GatewayOrderDTO>(`/v1/students/${studentId}/payments/orders`, {});
      const outcome = await openCashfreeCheckout(order);
      // Always ask the server: it checks with Cashfree, whatever the checkout said.
      const result = await api.post<GatewayOrderResultDTO>(`/v1/students/${studentId}/payments/orders/${order.orderId}/verify`, {});
      if (result.status === 'paid' && result.receipt) await done(result.receipt);
      else setError(outcome.error ?? result.lastAttempt?.message ?? 'The payment was not completed.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Payment could not be started.');
    } finally {
      setBusy(false);
    }
  };

  /** Cash: an OTP goes to the person who has the money; their OTP records it. */
  const cashNext = async () => {
    if (!collector) return;
    if (amount <= 0) {
      setError('Enter the amount received.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (request && collector.id === collectorId) {
        const receipt = await api.post<ReceiptDTO>(`/v1/students/${studentId}/payments/cash-confirm`, {
          amount,
          collectorId: collector.id,
          confirmationId: request.confirmationId,
          otp: otp.trim(),
        });
        await done(receipt);
        return;
      }
      const req = await api.post<CashRequestDTO>(`/v1/students/${studentId}/payments/cash-request`, { amount, collectorId: collector.id });
      if (!req.otpRequired) {
        const receipt = await api.post<ReceiptDTO>(`/v1/students/${studentId}/payments/cash-confirm`, { amount, collectorId: collector.id });
        await done(receipt);
        return;
      }
      setCollectorId(collector.id);
      setRequest(req);
      setOtp('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const kind = OTHER_KINDS.find((k) => k.value === otherKind) ?? OTHER_KINDS[0];
  const otherDetails = JSON.stringify([amount, otherKind, paidTo, reference, day, olderDate, details]);
  /** Any change to the details needs a new OTP. */
  const otherOtp = method === 'other' && otherRequest?.details === otherDetails ? otherRequest.sent : null;

  /** Other: an OTP goes to the owner; it records exactly the details it was asked for. */
  const saveOther = async () => {
    const paidOn = day === 'today' ? todayISO() : day === 'yesterday' ? addDaysISO(todayISO(), -1) : olderDate.trim();
    const parsed = collectPaymentSchema.safeParse({
      amount,
      mode: otherKind,
      paidTo: paidTo.trim(),
      reference: reference.trim() || undefined,
      paidOn,
      remarks: details.trim() || undefined,
    });
    const problems: Record<string, string> = parsed.success
      ? {}
      : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
    if (amount <= 0) problems.amount = 'Enter the amount received';
    if (!paidTo.trim()) problems.paidTo = 'Write who got the money';
    if (otherKind === 'cheque' && !reference.trim()) problems.reference = 'Write the cheque number';
    if (problems.paidOn) problems.paidOn = 'Write the date like 2027-01-31';
    else if (paidOn > todayISO()) problems.paidOn = 'The date cannot be in the future';
    setErrors(problems);
    setError(null);
    if (!parsed.success || Object.keys(problems).length > 0) return;
    setBusy(true);
    try {
      if (otherOtp) {
        await done(
          await api.post<ReceiptDTO>(`/v1/students/${studentId}/payments/other-confirm`, { confirmationId: otherOtp.confirmationId, otp: otp.trim() }),
        );
        return;
      }
      const sent = await api.post<CashRequestDTO>(`/v1/students/${studentId}/payments/other-request`, parsed.data);
      setOtp('');
      setOtherRequest({ sent, details: otherDetails });
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(err instanceof ApiError ? err.message : 'Could not save the payment. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // Changing the amount or the person needs a new OTP.
  const resetOtp = () => {
    setRequest(null);
    setOtp('');
  };

  const waitingOtp = method === 'cash' && request !== null && collector?.id === collectorId;
  const footerTitle =
    method === 'online'
      ? `Pay ${formatINR(acc.outstanding)} online`
      : method === 'cash'
        ? waitingOtp
          ? 'Confirm with OTP'
          : collector
            ? `Send OTP to ${collector.isYou ? 'my phone' : collector.name.split(' ')[0]}`
            : 'Choose who has the cash'
        : method === 'other'
          ? otherOtp
            ? 'Confirm with OTP'
            : 'Send OTP to owner'
          : 'Choose online, cash or other';

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edges={['left', 'right']}
        footer={
          <View style={styles.footer}>
            <Button
              title={footerTitle}
              disabled={!method || (method === 'online' && (!acc.onlinePayments || acc.outstanding <= 0)) || ((waitingOtp || otherOtp !== null) && otp.trim().length !== OTP_LENGTH)}
              loading={busy}
              onPress={() => void (method === 'online' ? payOnline() : method === 'other' ? saveOther() : cashNext())}
            />
            <Pressable accessibilityRole="button" onPress={leave} hitSlop={8} style={styles.later}>
              <AppText variant="label" color="textSecondary">
                {fromAdmission ? 'Pay later' : 'Cancel'}
              </AppText>
            </Pressable>
          </View>
        }>
        <Stack.Screen options={{ title: 'Payment' }} />
        {fromAdmission ? (
          <StepHeader step={6} total={7} title="Payment" hint={`${tenant.name} is added. Take the first payment now: online, cash or other.`} />
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <AppText color="textSecondary">To pay now</AppText>
          <AppText style={[styles.total, { color: acc.outstanding > 0 ? theme.danger : theme.success }]}>{formatINR(acc.outstanding)}</AppText>
          {open.map((inv) => (
            <View key={inv.id} style={[styles.line, { borderTopColor: theme.border }]}>
              <AppText style={styles.flex}>{invoiceTitle(inv)}</AppText>
              <AppText variant="subheading">{formatINR(inv.balance)}</AppText>
            </View>
          ))}
        </View>

        <AppText variant="heading">How is the tenant paying?</AppText>
        <View style={styles.methods}>
          {(
            [
              { value: 'online', title: 'Online', hint: 'Any UPI app', icon: sym('creditcard.fill', 'credit_card') },
              { value: 'cash', title: 'Cash', hint: 'Paid in hand', icon: sym('banknote.fill', 'payments') },
              { value: 'other', title: 'Other', hint: 'UPI, cheque', icon: sym('ellipsis.circle.fill', 'more_horiz') },
            ] as const
          ).map((m) => {
            const active = method === m.value;
            // Online stays off until the super admin adds this business's Cashfree keys.
            const off = m.value === 'online' && !acc.onlinePayments;
            return (
              <Pressable
                key={m.value}
                accessibilityRole="radio"
                accessibilityState={{ selected: active, disabled: off }}
                disabled={off}
                onPress={() => {
                  setMethod(m.value);
                  if (m.value !== method) {
                    resetOtp();
                    setOtherRequest(null);
                  }
                  setError(null);
                }}
                style={[
                  styles.method,
                  { backgroundColor: active ? theme.primarySoft : theme.surface, borderColor: active ? theme.primary : theme.border },
                  off && styles.methodOff,
                ]}>
                <View style={[styles.methodIcon, { backgroundColor: theme.primary }]}>
                  <SymbolView name={m.icon} size={26} tintColor={theme.onPrimary} />
                </View>
                <AppText variant="subheading">{m.title}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {off ? 'Not turned on yet' : m.hint}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {!acc.onlinePayments ? (
          <AppText variant="caption" color="textSecondary">
            Online payment is not turned on for this hostel yet, so use Cash or Other for now. atLease support turns it on once your
            Cashfree account is ready.
          </AppText>
        ) : null}

        {method === 'online' && acc.onlinePayments ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <AppText color="textSecondary">
              Cashfree opens on this phone. The tenant pays the full {formatINR(acc.outstanding)} with any UPI app, and the
              receipt is made at once.
            </AppText>
          </View>
        ) : null}

        {method === 'cash' ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <TextField
              label="Amount received (₹)"
              value={amountShown}
              onChangeText={(v) => {
                setAmountText(v.replace(/[^\d.]/g, ''));
                resetOtp();
              }}
              keyboardType="decimal-pad"
            />
            <AppText variant="label" color="textSecondary">
              Who has the cash?
            </AppText>
            {collectors.isLoading ? <LoadingState /> : null}
            {people.map((c) => {
              const active = c.id === collector?.id;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setCollectorId(c.id);
                    if (c.id !== collectorId) resetOtp();
                  }}
                  style={[styles.person, { borderColor: active ? theme.primary : theme.border, backgroundColor: active ? theme.primarySoft : theme.surface }]}>
                  <SymbolView
                    name={active ? sym('largecircle.fill.circle', 'radio_button_checked') : sym('circle', 'radio_button_unchecked')}
                    size={22}
                    tintColor={active ? theme.primary : theme.textSecondary}
                  />
                  <View style={styles.flex}>
                    <AppText variant="subheading">
                      {c.name}
                      {c.isYou ? ' (you)' : ''}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {ROLE_LABELS[c.role]}
                      {' · confirms with OTP'}
                    </AppText>
                  </View>
                </Pressable>
              );
            })}

            {waitingOtp && request ? (
              <View style={styles.otpBox}>
                <AppText>
                  OTP sent to {request.collectorName} ({request.phoneMasked}). Ask them for it. The cash is recorded only after their OTP.
                </AppText>
                <TextField
                  label="OTP"
                  value={otp}
                  onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, OTP_LENGTH))}
                  keyboardType="number-pad"
                  placeholder={`${OTP_LENGTH}-digit OTP`}
                  maxLength={OTP_LENGTH}
                />
                <Pressable hitSlop={8} onPress={resetOtp}>
                  <AppText variant="label" color="primary">
                    Send a new OTP
                  </AppText>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        {method === 'other' ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <OptionGroup
              label="How was it paid?"
              options={OTHER_KINDS}
              value={otherKind}
              onChange={(v) => {
                setOtherKind(v);
                setErrors({});
              }}
            />
            <TextField
              label="Amount received (₹)"
              value={amountShown}
              onChangeText={(v) => {
                setAmountText(v.replace(/[^\d.]/g, ''));
                resetOtp();
              }}
              keyboardType="decimal-pad"
              error={errors.amount}
            />
            <TextField label={kind.paidTo} value={paidTo} onChangeText={setPaidTo} placeholder={kind.example} maxLength={100} error={errors.paidTo} />
            <OptionGroup
              label="Payment date"
              options={[
                { value: 'today', label: 'Today' },
                { value: 'yesterday', label: 'Yesterday' },
                { value: 'older', label: 'Another date' },
              ]}
              value={day}
              onChange={setDay}
              error={day === 'older' ? null : errors.paidOn}
            />
            {day === 'older' ? (
              <TextField label="Date" value={olderDate} onChangeText={setOlderDate} placeholder="YYYY-MM-DD" maxLength={10} error={errors.paidOn} />
            ) : null}
            <TextField label={kind.reference} value={reference} onChangeText={setReference} autoCapitalize="characters" maxLength={60} error={errors.reference} />
            <TextField
              label="Other details (optional)"
              value={details}
              onChangeText={setDetails}
              placeholder="e.g. Sent by her father, bank name"
              maxLength={300}
              multiline
              error={errors.remarks}
            />
            {otherOtp ? (
              <View style={styles.otpBox}>
                <AppText>
                  OTP sent to {otherOtp.collectorName} ({otherOtp.phoneMasked}). The payment is recorded only after this OTP.
                </AppText>
                <TextField
                  label="OTP"
                  value={otp}
                  onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, OTP_LENGTH))}
                  keyboardType="number-pad"
                  placeholder={`${OTP_LENGTH}-digit OTP`}
                  maxLength={OTP_LENGTH}
                />
                <Pressable hitSlop={8} onPress={() => setOtherRequest(null)}>
                  <AppText variant="label" color="primary">
                    Send a new OTP
                  </AppText>
                </Pressable>
              </View>
            ) : (
              <AppText variant="caption" color="textSecondary">
                An OTP goes to the phone of the owner. The payment is recorded only after that OTP.
              </AppText>
            )}
          </View>
        ) : null}

        <InlineError message={error} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: 18, padding: Spacing.lg, gap: Spacing.sm },
  total: { fontSize: 32, lineHeight: 40, fontWeight: '800' },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.sm },
  methods: { flexDirection: 'row', gap: Spacing.sm },
  method: { flex: 1, alignItems: 'center', gap: 4, borderWidth: 1.5, borderRadius: Radius.lg, paddingVertical: Spacing.lg },
  methodOff: { opacity: 0.45 },
  methodIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  person: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md },
  otpBox: { gap: Spacing.sm, marginTop: Spacing.sm },
  footer: { gap: Spacing.sm },
  later: { alignSelf: 'center', paddingVertical: 4 },
});

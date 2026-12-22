import { formatINR, PAYMENT_MODE_LABELS, type StudentAccountDTO, type StudentDetailDTO } from '@atlease/shared';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { dayLabel, invoiceTitle } from '@/lib/finance';
import { useRoleBase } from '@/lib/roles';
import { Figure, IconRow, NAVY, Panel, Pill, sym } from './parts';

export function FeesTab({
  student,
  account,
}: {
  student: StudentDetailDTO;
  account: { data: StudentAccountDTO | undefined; isLoading: boolean; error: unknown; refetch: () => unknown } | null;
}) {
  const theme = useTheme();
  const base = useRoleBase();
  if (!account) return <EmptyState title="Fees are hidden" message="You do not have access to fees." />;
  if (account.isLoading) return <LoadingState />;
  if (account.error || !account.data) return <ErrorState error={account.error} onRetry={() => void account.refetch()} />;

  const acc = account.data;
  const open = acc.invoices.filter((i) => i.status === 'open');
  const closed = acc.invoices.length - open.length;

  return (
    <>
      <Panel>
        <AppText variant="subheading" style={{ color: NAVY }}>
          Total due
        </AppText>
        <AppText style={[styles.due, { color: acc.outstanding > 0 ? theme.danger : theme.success }]}>{formatINR(acc.outstanding)}</AppText>
        {acc.overdue > 0 ? (
          <AppText variant="label" color="danger">
            {formatINR(acc.overdue)} overdue
          </AppText>
        ) : null}
        <View style={[styles.figures, { borderTopColor: theme.border }]}>
          <Figure label="Advance" value={formatINR(acc.credit)} />
          <Figure label="Caution held" value={formatINR(acc.cautionHeld)} divider />
        </View>
      </Panel>

      <View style={styles.sectionHead}>
        <AppText variant="heading" style={[styles.sectionTitle, { color: NAVY }]}>
          Unpaid bills
        </AppText>
        {open.length > 0 ? <Pill label={String(open.length)} fg={theme.warning} bg={theme.warningSoft} /> : null}
      </View>
      <Panel>
        {open.length === 0 ? <AppText color="textSecondary">Nothing to pay right now.</AppText> : null}
        {open.map((invoice, i) => (
          <IconRow
            key={invoice.id}
            first={i === 0}
            icon={sym('doc.text', 'receipt_long')}
            onPress={() => router.push(`${base}/invoice/${invoice.id}`)}
            right={
              <Pill
                label={formatINR(invoice.balance)}
                fg={invoice.overdue ? theme.danger : theme.warning}
                bg={invoice.overdue ? theme.dangerSoft : theme.warningSoft}
              />
            }>
            <AppText variant="subheading">{invoiceTitle(invoice)}</AppText>
            <AppText variant="caption" color="textSecondary">
              {invoice.number} · Due {dayLabel(invoice.dueDate)}
            </AppText>
          </IconRow>
        ))}
      </Panel>

      {acc.payments.length > 0 ? (
        <>
          <AppText variant="heading" style={[styles.sectionTitle, { color: NAVY }]}>
            Payments received
          </AppText>
          <Panel>
            {acc.payments.slice(0, 10).map((r, i) => (
              <IconRow
                key={r.id}
                first={i === 0}
                icon={sym('checkmark.circle', 'check_circle')}
                onPress={() => router.push(`${base}/receipt/${r.id}`)}
                right={
                  r.status === 'void' ? (
                    <Pill label="Cancelled" fg={theme.danger} bg={theme.dangerSoft} />
                  ) : (
                    <Pill label={formatINR(r.amount)} fg={theme.success} bg={theme.successSoft} />
                  )
                }>
                <AppText variant="subheading">{PAYMENT_MODE_LABELS[r.mode]}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {r.receiptNumber} · {dayLabel(r.paidAt)}
                </AppText>
              </IconRow>
            ))}
          </Panel>
        </>
      ) : null}

      {closed > 0 ? (
        <AppText variant="caption" color="textSecondary">
          {closed} paid or cancelled bill{closed === 1 ? '' : 's'} not shown.
        </AppText>
      ) : null}

      <View style={[styles.info, { backgroundColor: theme.surface }]}>
        <IconRow first icon={sym('info.circle', 'info')}>
          <AppText color="textSecondary">
            {student.memberCode ? `Member ID ${student.memberCode}` : 'Member ID issued after first payment'}
          </AppText>
        </IconRow>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  due: { fontSize: 34, lineHeight: 42, fontWeight: '800' },
  figures: { flexDirection: 'row', gap: Spacing.md, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.md, marginTop: Spacing.xs },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 19 },
  info: { borderRadius: 16, paddingHorizontal: Spacing.lg, opacity: 0.95 },
});

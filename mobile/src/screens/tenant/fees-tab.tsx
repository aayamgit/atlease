import { formatINR, PAYMENT_MODE_LABELS, type InvoiceDTO, type ReceiptDTO, type StudentAccountDTO, type StudentDetailDTO } from '@atlease/shared';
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
  // Bills and payments together, the newest on top.
  const timeline: Array<{ type: 'payment'; at: string; receipt: ReceiptDTO } | { type: 'bill'; at: string; invoice: InvoiceDTO }> = [
    ...acc.payments.map((receipt) => ({ type: 'payment' as const, at: receipt.paidAt, receipt })),
    ...acc.invoices.map((invoice) => ({ type: 'bill' as const, at: invoice.createdAt, invoice })),
  ].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));

  const billPill = (inv: InvoiceDTO) =>
    inv.status === 'void'
      ? { label: 'Cancelled', fg: theme.textSecondary, bg: theme.surfaceMuted }
      : inv.balance <= 0
        ? { label: 'Paid', fg: theme.success, bg: theme.successSoft }
        : inv.paid > 0
          ? { label: `${formatINR(inv.balance)} left`, fg: theme.warning, bg: theme.warningSoft }
          : inv.overdue
            ? { label: 'Overdue', fg: theme.danger, bg: theme.dangerSoft }
            : { label: 'Unpaid', fg: theme.warning, bg: theme.warningSoft };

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

      <View style={styles.sectionHead}>
        <AppText variant="heading" style={[styles.sectionTitle, { color: NAVY }]}>
          All transactions
        </AppText>
        <AppText variant="caption" color="textSecondary">
          Newest first
        </AppText>
      </View>
      <Panel>
        {timeline.length === 0 ? <AppText color="textSecondary">No bills or payments yet.</AppText> : null}
        {timeline.map((t, i) =>
          t.type === 'payment' ? (
            <IconRow
              key={`p-${t.receipt.id}`}
              first={i === 0}
              icon={sym('arrow.down.circle.fill', 'south_west')}
              onPress={() => router.push(`${base}/receipt/${t.receipt.id}`)}
              right={
                <View style={styles.rightCol}>
                  <AppText variant="subheading" style={{ color: t.receipt.status === 'void' ? theme.textSecondary : theme.success }}>
                    {t.receipt.status === 'void' ? '' : '+ '}
                    {formatINR(t.receipt.amount)}
                  </AppText>
                  {t.receipt.status === 'void' ? (
                    <Pill label="Cancelled" fg={theme.danger} bg={theme.dangerSoft} />
                  ) : (
                    <Pill label="Receipt ›" fg={NAVY} bg={theme.primarySoft} />
                  )}
                </View>
              }>
              <AppText variant="subheading">Paid · {PAYMENT_MODE_LABELS[t.receipt.mode]}</AppText>
              <AppText variant="caption" color="textSecondary">
                {[
                  dayLabel(t.receipt.paidAt),
                  t.receipt.receiptNumber,
                  t.receipt.collectedBy?.name ? `to ${t.receipt.collectedBy.name}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </AppText>
            </IconRow>
          ) : (
            <IconRow
              key={`i-${t.invoice.id}`}
              first={i === 0}
              icon={sym('doc.text', 'receipt_long')}
              onPress={() => router.push(`${base}/invoice/${t.invoice.id}`)}
              right={
                <View style={styles.rightCol}>
                  <AppText variant="subheading" style={{ color: NAVY }}>
                    {formatINR(t.invoice.total)}
                  </AppText>
                  <Pill {...billPill(t.invoice)} />
                </View>
              }>
              <AppText variant="subheading">{invoiceTitle(t.invoice)}</AppText>
              <AppText variant="caption" color="textSecondary">
                Bill · {dayLabel(t.invoice.issueDate)} · {t.invoice.number}
              </AppText>
            </IconRow>
          ),
        )}
      </Panel>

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
  rightCol: { alignItems: 'flex-end', gap: 4 },
  info: { borderRadius: 16, paddingHorizontal: Spacing.lg, opacity: 0.95 },
});

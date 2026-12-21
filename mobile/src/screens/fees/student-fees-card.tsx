import { formatINR, PAYMENT_MODE_LABELS } from '@atlease/shared';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { AppText, Badge, Button, Card, ErrorState, ListRow, LoadingState, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { dayLabel, invoiceTitle, useStudentAccount } from '@/lib/finance';
import { useCan, useRoleBase } from '@/lib/roles';

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'success' }) {
  return (
    <Card style={styles.figure}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <AppText variant="subheading" color={tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'text'}>
        {value}
      </AppText>
    </Card>
  );
}

/** Fees section on the student screen: dues, advance, caution money, open bills and recent receipts. */
export function StudentFeesCard({ studentId }: { studentId: string }) {
  const base = useRoleBase();
  const canRead = useCan('fee.read');
  const canCollect = useCan('payment.collect');
  const canCharge = useCan('fee.manage');
  const account = useStudentAccount(studentId, canRead);
  if (!canRead) return null;
  if (account.isLoading) return <LoadingState />;
  if (account.error || !account.data) return <ErrorState error={account.error} onRetry={() => void account.refetch()} />;

  const acc = account.data;
  const open = acc.invoices.filter((i) => i.status === 'open');
  return (
    <Card>
      <Row>
        <AppText variant="subheading" style={styles.flex}>
          Fees
        </AppText>
        {acc.overdue > 0 ? <Badge label={`${formatINR(acc.overdue)} overdue`} tone="danger" /> : null}
      </Row>
      <Row style={styles.wrap} gap={Spacing.sm}>
        <Figure label="To pay" value={formatINR(acc.outstanding)} tone={acc.outstanding > 0 ? 'danger' : 'success'} />
        <Figure label="Advance" value={formatINR(acc.credit)} />
        <Figure label="Caution held" value={formatINR(acc.cautionHeld)} />
      </Row>
      <Row gap={Spacing.sm}>
        {canCollect ? (
          <Button title="Collect payment" onPress={() => router.push(`${base}/collect/${studentId}`)} style={styles.flex} />
        ) : null}
        {canCharge ? (
          <Button title="Add charge" variant="secondary" onPress={() => router.push(`${base}/charge/${studentId}`)} style={styles.flex} />
        ) : null}
      </Row>

      {open.length > 0 ? (
        <>
          <AppText variant="label" color="textSecondary">
            Unpaid bills
          </AppText>
          {open.map((invoice) => (
            <ListRow
              key={invoice.id}
              title={invoiceTitle(invoice)}
              subtitle={`${invoice.number} · due ${dayLabel(invoice.dueDate)}`}
              right={<Badge label={formatINR(invoice.balance)} tone={invoice.overdue ? 'danger' : 'warning'} />}
              onPress={() => router.push(`${base}/invoice/${invoice.id}`)}
            />
          ))}
        </>
      ) : null}

      {acc.payments.length > 0 ? (
        <>
          <AppText variant="label" color="textSecondary">
            Recent receipts
          </AppText>
          {acc.payments.slice(0, 5).map((receipt) => (
            <ListRow
              key={receipt.id}
              title={`${formatINR(receipt.amount)} · ${PAYMENT_MODE_LABELS[receipt.mode]}`}
              subtitle={`${receipt.receiptNumber} · ${dayLabel(receipt.paidAt)}`}
              right={receipt.status === 'void' ? <Badge label="Cancelled" tone="danger" /> : undefined}
              onPress={() => router.push(`${base}/receipt/${receipt.id}`)}
            />
          ))}
        </>
      ) : null}

      {acc.invoices.length > open.length ? (
        <AppText variant="caption" color="textSecondary">
          {acc.invoices.length - open.length} paid or cancelled bill(s) not shown.
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { flexWrap: 'wrap' },
  figure: { flex: 1, minWidth: 96, padding: Spacing.md, gap: 2 },
});

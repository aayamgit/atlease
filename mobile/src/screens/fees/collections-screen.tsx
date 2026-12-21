import { formatINR, PAYMENT_MODE_LABELS, type PaymentMode } from '@atlease/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  AppText,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  OptionGroup,
  Row,
  Screen,
  SectionHeader,
  StatTile,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { monthLabel, useCollectionsSummary, useDues, useTodayPayments } from '@/lib/finance';
import { useCan, useRoleBase } from '@/lib/roles';

type DuesFilter = 'all' | 'overdue';
const FILTERS: ReadonlyArray<{ value: DuesFilter; label: string }> = [
  { value: 'all', label: 'All dues' },
  { value: 'overdue', label: 'Overdue only' },
];

/** Owner / accountant view: this month's numbers, today's cash and who still owes money. */
export default function CollectionsScreen() {
  const base = useRoleBase();
  const canSeePayments = useCan('payment.read');
  const [filter, setFilter] = useState<DuesFilter>('all');
  const summary = useCollectionsSummary();
  const dues = useDues(filter === 'overdue');
  const today = useTodayPayments(canSeePayments);

  const refresh = () => {
    void summary.refetch();
    void dues.refetch();
    if (canSeePayments) void today.refetch();
  };

  return (
    <Screen refreshing={summary.isRefetching || dues.isRefetching} onRefresh={refresh}>
      <AppText variant="title">Collections</AppText>

      {summary.isLoading ? (
        <LoadingState />
      ) : summary.error ? (
        <ErrorState error={summary.error} onRetry={refresh} />
      ) : summary.data ? (
        <Row style={styles.wrap} gap={Spacing.md}>
          <StatTile label={`Collected · ${monthLabel(summary.data.month)}`} value={formatINR(summary.data.collected)} tone="success" />
          <StatTile label="Billed this month" value={formatINR(summary.data.billed)} />
          <StatTile label="Pending (all months)" value={formatINR(summary.data.pending)} tone="warning" />
          <StatTile
            label="Overdue"
            value={formatINR(summary.data.overdueAmount)}
            hint={`${summary.data.overdueStudents} student${summary.data.overdueStudents === 1 ? '' : 's'}`}
            tone="danger"
          />
          <StatTile label="Caution money held" value={formatINR(summary.data.cautionHeld)} hint="Refundable deposit" />
        </Row>
      ) : null}

      {canSeePayments && today.data ? (
        <>
          <SectionHeader title="Collected today" />
          <Card>
            <AppText variant="heading">{formatINR(today.data.totals.amount)}</AppText>
            <AppText variant="caption" color="textSecondary">
              {today.data.totals.count} receipt{today.data.totals.count === 1 ? '' : 's'}
              {Object.entries(today.data.totals.byMode)
                .map(([mode, amount]) => ` · ${PAYMENT_MODE_LABELS[mode as PaymentMode]} ${formatINR(amount ?? 0)}`)
                .join('')}
            </AppText>
            {today.data.data.slice(0, 10).map((r) => (
              <ListRow
                key={r.id}
                title={`${r.studentName} · ${formatINR(r.amount)}`}
                subtitle={`${r.receiptNumber} · ${PAYMENT_MODE_LABELS[r.mode]}${r.collectedBy?.name ? ` · by ${r.collectedBy.name}` : ''}`}
                right={r.status === 'void' ? <Badge label="Cancelled" tone="danger" /> : undefined}
                onPress={() => router.push(`${base}/receipt/${r.id}`)}
              />
            ))}
          </Card>
        </>
      ) : null}

      <SectionHeader title="Dues" />
      <OptionGroup label="Show" options={FILTERS} value={filter} onChange={setFilter} />
      {dues.isLoading ? (
        <LoadingState />
      ) : dues.error ? (
        <ErrorState error={dues.error} onRetry={() => void dues.refetch()} />
      ) : !dues.data?.data.length ? (
        <EmptyState title={filter === 'overdue' ? 'Nobody is overdue' : 'No pending dues'} message="Everyone has paid what is due." />
      ) : (
        <Card>
          {dues.data.data.map((d) => (
            <ListRow
              key={d.student.id}
              title={d.student.name}
              subtitle={[
                d.student.bedLabel,
                d.daysOverdue > 0 ? `${d.daysOverdue} days overdue` : `due ${d.oldestDueDate}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              right={<Badge label={formatINR(d.outstanding)} tone={d.overdue > 0 ? 'danger' : 'warning'} />}
              onPress={() => router.push(`${base}/student/${d.student.id}`)}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { flexWrap: 'wrap' } });

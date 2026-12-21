import { CHARGE_CATEGORY_LABELS, formatINR, rupeesToPaise } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AppText, Badge, Button, Card, ErrorState, InlineError, ListRow, LoadingState, Row, Screen, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { dayLabel, invoiceTitle, useInvoice } from '@/lib/finance';
import { useCan } from '@/lib/roles';

type Action = 'discount' | 'waive' | 'void' | null;

/** A bill with its lines and totals. Owners can discount, waive or cancel it. */
export default function InvoiceScreen() {
  const { invoiceId = '' } = useLocalSearchParams<{ invoiceId: string }>();
  const canApprove = useCan('discount.approve');
  const canVoid = useCan('payment.void');
  const queryClient = useQueryClient();
  const { data: invoice, isLoading, error, refetch } = useInvoice(invoiceId);
  const [action, setAction] = useState<Action>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (isLoading) return <LoadingState />;
  if (error || !invoice) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const run = async () => {
    if (reason.trim().length < 3) {
      setActionError('Write a short reason');
      return;
    }
    const labels = { discount: 'Give discount', waive: 'Waive balance', void: 'Cancel invoice' } as const;
    if (!action) return;
    if (action !== 'discount' && !(await confirmAction(`${labels[action]}?`, 'This is recorded with your name.', labels[action]))) return;
    setBusy(true);
    setActionError(null);
    try {
      const body = action === 'discount' ? { amount: rupeesToPaise(Number(amount || 0)), reason: reason.trim() } : { reason: reason.trim() };
      await api.post(`/v1/invoices/${invoice.id}/${action}`, body);
      await queryClient.invalidateQueries();
      setAction(null);
      setReason('');
      setAmount('');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not update the invoice.');
    } finally {
      setBusy(false);
    }
  };

  const statusBadge =
    invoice.status === 'void' ? (
      <Badge label="Cancelled" tone="neutral" />
    ) : invoice.status === 'paid' ? (
      <Badge label="Paid" tone="success" />
    ) : invoice.overdue ? (
      <Badge label="Overdue" tone="danger" />
    ) : (
      <Badge label="Unpaid" tone="warning" />
    );

  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: invoice.number }} />
      <Card>
        <Row>
          <AppText variant="subheading" style={{ flex: 1 }}>
            {invoiceTitle(invoice)}
          </AppText>
          {statusBadge}
        </Row>
        <AppText variant="caption" color="textSecondary">
          {invoice.number} · issued {dayLabel(invoice.issueDate)} · due {dayLabel(invoice.dueDate)}
        </AppText>
      </Card>

      <Card>
        {invoice.items.map((item, index) => (
          <ListRow
            key={`${item.category}-${index}`}
            title={item.description}
            subtitle={CHARGE_CATEGORY_LABELS[item.category]}
            right={<AppText>{formatINR(item.amount)}</AppText>}
          />
        ))}
        {invoice.discount > 0 ? <ListRow title="Discount" right={<AppText>-{formatINR(invoice.discount)}</AppText>} /> : null}
        <ListRow title="Total" right={<AppText variant="subheading">{formatINR(invoice.total)}</AppText>} />
        <ListRow title="Paid" right={<AppText>{formatINR(invoice.paid)}</AppText>} />
        {invoice.waived > 0 ? <ListRow title="Waived" right={<AppText>{formatINR(invoice.waived)}</AppText>} /> : null}
        <ListRow title="Balance" right={<AppText variant="subheading">{formatINR(invoice.balance)}</AppText>} />
      </Card>

      {invoice.notes.length > 0 ? (
        <Card>
          <AppText variant="label" color="textSecondary">
            History
          </AppText>
          {invoice.notes.map((note) => (
            <AppText key={note}>• {note}</AppText>
          ))}
        </Card>
      ) : null}

      {invoice.status === 'open' && (canApprove || canVoid) ? (
        action ? (
          <Card>
            {action === 'discount' ? (
              <TextField label="Discount amount" prefix="₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            ) : null}
            <TextField label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Scholarship, sibling discount" />
            <InlineError message={actionError} />
            <Button title="Confirm" variant={action === 'void' ? 'danger' : 'primary'} onPress={run} loading={busy} />
            <Button title="Back" variant="ghost" onPress={() => setAction(null)} />
          </Card>
        ) : (
          <>
            {canApprove ? <Button title="Give discount" variant="secondary" onPress={() => setAction('discount')} /> : null}
            {canApprove ? <Button title="Waive remaining balance" variant="secondary" onPress={() => setAction('waive')} /> : null}
            {canVoid && invoice.paid === 0 ? <Button title="Cancel invoice" variant="ghost" onPress={() => setAction('void')} /> : null}
          </>
        )
      ) : null}
    </Screen>
  );
}

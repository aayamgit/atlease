import { formatINR, PAYMENT_MODE_LABELS, type GatewayOrderDTO, type GatewayOrderResultDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AppText, Badge, Button, Card, ErrorState, InlineError, ListRow, LoadingState, Screen, SectionHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { openCashfreeCheckout } from '@/lib/cashfree-checkout';
import { dayLabel, invoiceTitle, useMyAccount } from '@/lib/finance';

/** Student's fees: what is due, paying online with Cashfree, bills and receipts. */
export default function StudentPaymentsScreen() {
  const queryClient = useQueryClient();
  const account = useMyAccount();
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  if (account.isLoading) return <LoadingState />;
  if (account.error || !account.data) return <ErrorState error={account.error} onRetry={() => void account.refetch()} />;
  const acc = account.data;

  const payNow = async () => {
    setPaying(true);
    setMessage(null);
    try {
      const order = await api.post<GatewayOrderDTO>('/v1/my/payments/orders', {});
      const outcome = await openCashfreeCheckout(order);
      // Always ask the server: it checks with Cashfree, whatever the checkout said.
      const result = await api.post<GatewayOrderResultDTO>(`/v1/my/payments/orders/${order.orderId}/verify`, {});
      if (result.status === 'paid') {
        setMessage({ tone: 'success', text: `Paid ${formatINR(result.receipt?.amount ?? order.amount)}. Receipt ${result.receipt?.receiptNumber ?? ''}` });
      } else {
        setMessage({ tone: 'error', text: outcome.error ?? result.lastAttempt?.message ?? 'The payment was not completed.' });
      }
      await queryClient.invalidateQueries();
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Payment could not be started.',
      });
    } finally {
      setPaying(false);
    }
  };

  const open = acc.invoices.filter((i) => i.status === 'open');
  return (
    <Screen refreshing={account.isRefetching} onRefresh={() => void account.refetch()}>
      <AppText variant="title">Payments</AppText>
      <Card>
        <AppText variant="caption" color="textSecondary">
          To pay now
        </AppText>
        <AppText variant="title" color={acc.outstanding > 0 ? 'danger' : 'success'}>
          {formatINR(acc.outstanding)}
        </AppText>
        {acc.overdue > 0 ? <Badge label={`${formatINR(acc.overdue)} overdue`} tone="danger" /> : null}
        {acc.credit > 0 ? (
          <AppText variant="caption" color="textSecondary">
            Advance paid: {formatINR(acc.credit)} (used for your next bills)
          </AppText>
        ) : null}
        {acc.outstanding > 0 && acc.onlinePayments ? (
          <Button title={`Pay ${formatINR(acc.outstanding)} online`} onPress={payNow} loading={paying} />
        ) : null}
        {acc.outstanding > 0 && !acc.onlinePayments ? (
          <AppText variant="caption" color="textSecondary">
            Pay at the hostel office. Online payment is not switched on for your hostel yet.
          </AppText>
        ) : null}
        {message ? (
          message.tone === 'success' ? (
            <Badge label={message.text} tone="success" />
          ) : (
            <InlineError message={message.text} />
          )
        ) : null}
      </Card>

      <Card>
        <AppText variant="caption" color="textSecondary">
          Caution money held (refundable)
        </AppText>
        <AppText variant="subheading">{formatINR(acc.cautionHeld)}</AppText>
      </Card>

      {open.length > 0 ? (
        <>
          <SectionHeader title="Unpaid bills" />
          <Card>
            {open.map((invoice) => (
              <ListRow
                key={invoice.id}
                title={invoiceTitle(invoice)}
                subtitle={`${invoice.number} · due ${dayLabel(invoice.dueDate)}`}
                right={<Badge label={formatINR(invoice.balance)} tone={invoice.overdue ? 'danger' : 'warning'} />}
              />
            ))}
          </Card>
        </>
      ) : null}

      {acc.payments.length > 0 ? (
        <>
          <SectionHeader title="Receipts" />
          <Card>
            {acc.payments.map((receipt) => (
              <ListRow
                key={receipt.id}
                title={`${formatINR(receipt.amount)} · ${PAYMENT_MODE_LABELS[receipt.mode]}`}
                subtitle={`${receipt.receiptNumber} · ${dayLabel(receipt.paidAt)}`}
                right={receipt.status === 'void' ? <Badge label="Cancelled" tone="danger" /> : <Badge label="Paid" tone="success" />}
              />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

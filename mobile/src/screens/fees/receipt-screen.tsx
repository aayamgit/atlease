import { formatINR, PAYMENT_MODE_LABELS, type ReceiptDTO } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Share, StyleSheet } from 'react-native';
import { AppText, Badge, Button, Card, ErrorState, InlineError, ListRow, LoadingState, Screen, TextField } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { dayLabel, useReceipt } from '@/lib/finance';
import { useCan } from '@/lib/roles';
import { useAuth } from '@/providers/auth-provider';

function receiptText(r: ReceiptDTO, business: string): string {
  return [
    `${business} - Payment receipt`,
    `Receipt: ${r.receiptNumber}`,
    `Student: ${r.studentName}`,
    `Amount: ${formatINR(r.amount)} (${PAYMENT_MODE_LABELS[r.mode]}${r.reference ? `, ref ${r.reference}` : ''})`,
    `Date: ${dayLabel(r.paidAt)}`,
    ...r.allocations.map((a) => `Paid against ${a.invoiceNumber}: ${formatINR(a.amount)}`),
    ...(r.unallocated > 0 ? [`Advance: ${formatINR(r.unallocated)}`] : []),
    ...(r.status === 'void' ? ['THIS RECEIPT IS CANCELLED'] : []),
  ].join('\n');
}

export default function ReceiptScreen() {
  const { paymentId = '' } = useLocalSearchParams<{ paymentId: string }>();
  const { membership } = useAuth();
  const canVoid = useCan('payment.void');
  const queryClient = useQueryClient();
  const { data: receipt, isLoading, error, refetch } = useReceipt(paymentId);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (isLoading) return <LoadingState />;
  if (error || !receipt) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const cancelReceipt = async () => {
    if (reason.trim().length < 3) {
      setActionError('Write why the receipt is being cancelled');
      return;
    }
    const ok = await confirmAction(
      'Cancel this receipt?',
      `${formatINR(receipt.amount)} will show as unpaid again on the bills it paid.`,
      'Cancel receipt',
    );
    if (!ok) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/v1/payments/${receipt.id}/void`, { reason: reason.trim() });
      await queryClient.invalidateQueries();
      setCancelling(false);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not cancel the receipt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['left', 'right']}>
      <Stack.Screen options={{ title: receipt.receiptNumber }} />
      <Card style={styles.center}>
        {receipt.status === 'void' ? <Badge label="Cancelled" tone="danger" /> : <Badge label="Paid" tone="success" />}
        <AppText variant="title">{formatINR(receipt.amount)}</AppText>
        <AppText color="textSecondary">
          {receipt.studentName} · {PAYMENT_MODE_LABELS[receipt.mode]}
        </AppText>
      </Card>
      <Card>
        <ListRow title="Receipt number" right={<AppText>{receipt.receiptNumber}</AppText>} />
        <ListRow title="Date" right={<AppText>{dayLabel(receipt.paidAt)}</AppText>} />
        {receipt.reference ? <ListRow title="Reference" right={<AppText>{receipt.reference}</AppText>} /> : null}
        {receipt.paidTo ? <ListRow title="Paid to" subtitle={receipt.paidTo} /> : null}
        {receipt.collectedBy?.name ? <ListRow title={receipt.paidTo ? 'Recorded by' : 'Collected by'} right={<AppText>{receipt.collectedBy.name}</AppText>} /> : null}
        {receipt.allocations.map((a) => (
          <ListRow key={a.invoiceId} title={`Paid ${a.invoiceNumber}`} right={<AppText>{formatINR(a.amount)}</AppText>} />
        ))}
        {receipt.unallocated > 0 ? (
          <ListRow title="Kept as advance" right={<AppText>{formatINR(receipt.unallocated)}</AppText>} />
        ) : null}
        {receipt.remarks ? <ListRow title="Remarks" subtitle={receipt.remarks} /> : null}
        {receipt.voidReason ? <ListRow title="Cancelled because" subtitle={receipt.voidReason} /> : null}
      </Card>

      {receipt.pdfUrl ? (
        <Button title="Download receipt (PDF)" onPress={() => void Linking.openURL(receipt.pdfUrl!)} />
      ) : null}
      <Button
        title="Share receipt"
        variant="secondary"
        onPress={() => {
          const text = receiptText(receipt, membership?.organization.name ?? 'Atlease');
          void Share.share({ message: receipt.pdfUrl ? `${text}\nReceipt PDF: ${receipt.pdfUrl}` : text });
        }}
      />

      {canVoid && receipt.status === 'success' && receipt.mode !== 'cashfree' ? (
        cancelling ? (
          <Card>
            <TextField label="Why cancel?" value={reason} onChangeText={setReason} placeholder="e.g. Entered twice" />
            <InlineError message={actionError} />
            <Button title="Cancel receipt" variant="danger" onPress={cancelReceipt} loading={busy} />
            <Button title="Keep it" variant="ghost" onPress={() => setCancelling(false)} />
          </Card>
        ) : (
          <Button title="Cancel this receipt" variant="ghost" onPress={() => setCancelling(true)} />
        )
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ center: { alignItems: 'center' } });

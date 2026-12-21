import { ComingSoon } from '@/screens/coming-soon-screen';

export default function CollectionsScreen() {
  return (
    <ComingSoon
      title="Collections"
      intro="Fees and payments are the next module being built."
      points={[
        'Monthly invoices with due dates, grace period and late fee',
        'Cash, UPI, bank and Cashfree online payments with receipts',
        'Pending dues and defaulters list',
        'Caution money ledger and refunds',
      ]}
    />
  );
}

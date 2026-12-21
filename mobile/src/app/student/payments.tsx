import { ComingSoon } from '@/screens/coming-soon-screen';

export default function StudentPaymentsScreen() {
  return (
    <ComingSoon
      title="Payments"
      intro="Pay hostel fees from the app."
      points={['Fee schedule and dues', 'Pay online with UPI / cards (Cashfree)', 'Download receipts', 'Caution money status']}
    />
  );
}

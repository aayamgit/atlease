import type { Metadata } from 'next';
import { LEGAL, LegalPage, List, Section } from '@/components/legal';

export const metadata: Metadata = {
  title: 'Refund & cancellation policy',
  description: 'Free trial, cancellation and refunds for atLease plans, and how payments made to hostels are refunded.',
};

export default function RefundPage() {
  return (
    <LegalPage
      title="Refund & cancellation policy"
      intro={`This policy covers two kinds of payments: the subscription a hostel owner pays to ${LEGAL.brand} (${LEGAL.company}), and the rent and other fees a tenant pays to a hostel through ${LEGAL.brand}.`}>
      <Section title="1. Free trial">
        <p>
          Every new hostel owner gets a 14-day free trial. No card or payment is needed to start. If you do not choose a plan by the end of the trial,
          your account is paused. Nothing is charged and your data is kept for 30 days in case you come back.
        </p>
      </Section>

      <Section title="2. Subscription plans (paid by hostel owners)">
        <List
          items={[
            'Plans are billed monthly or yearly in advance. Prices are shown on our website and in the app and do not include GST.',
            'You can cancel any time from the app or by writing to us. The plan stays active until the end of the period you have paid for, and it is not renewed after that.',
            'You can move to a higher plan at any time; the difference for the rest of the period is charged. A move to a lower plan starts from the next billing period.',
          ]}
        />
      </Section>

      <Section title="3. Refunds on subscriptions">
        <List
          items={[
            <>
              <b>First payment:</b> if you are not happy, ask for a refund within <b>7 days</b> of your first paid charge and we refund it in full.
            </>,
            <>
              <b>Yearly plans:</b> if you cancel after 7 days, we refund the months not yet started, minus a 2-month discount you got for paying
              yearly. Monthly plans are not refunded after 7 days.
            </>,
            <>
              <b>Wrong or double charge:</b> any amount charged by mistake or twice is refunded in full.
            </>,
            <>
              <b>Service problem:</b> if the service was not available for a long time because of a fault on our side, we add free days to your plan or
              refund that part.
            </>,
          ]}
        />
        <p>
          Approved refunds are sent to the original payment method within <b>5 to 7 working days</b>. Your bank may take a few more days to show it.
        </p>
      </Section>

      <Section title="4. Rent and fees paid to a hostel (by tenants)">
        <p>
          When a tenant pays rent, caution money or other charges, online or in cash, the money goes to the hostel, not to {LEGAL.brand}. {LEGAL.brand}{' '}
          only records the payment and makes the receipt. So:
        </p>
        <List
          items={[
            'Refunds of rent, advance and caution money are decided and paid by the hostel, as per the hostel’s own rules and your agreement with it.',
            'Caution money is usually returned by the hostel at check-out after any dues or damages are adjusted. The hostel records this in the app.',
            'If an online payment failed but money was deducted from your account, it is normally reversed by the bank or Cashfree Payments within 5 to 7 working days. If not, contact your hostel or write to us with the payment details and we will help trace it.',
            'For a payment made twice by mistake, contact the hostel; the extra amount can be refunded or kept as advance for your next bill.',
          ]}
        />
      </Section>

      <Section title="5. How to ask for a refund">
        <p>
          Email <b>{LEGAL.email}</b> (or call / WhatsApp <b>{LEGAL.phone}</b>) with your registered mobile number, the hostel name, the payment date and amount, and the reason. We reply within
          2 working days.
        </p>
      </Section>
    </LegalPage>
  );
}

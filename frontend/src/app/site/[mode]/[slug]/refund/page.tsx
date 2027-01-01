import type { Metadata } from 'next';
import { PolicyPage, SitePage, type SiteParams } from '../site';

export const metadata: Metadata = { title: { absolute: 'Refunds and cancellations' } };

export default function SiteRefund({ params }: { params: SiteParams }) {
  return (
    <SitePage params={params}>
      {(site) => (
        <PolicyPage
          site={site}
          title="Refunds and cancellations"
          sections={[
            ['Cancelling a booking or stay', ['Contact us to cancel. What you get back depends on the days stayed and the terms agreed at admission.']],
            ['Caution money', ['Caution money is refundable. It is returned after you leave, once unpaid dues and any damage are taken off.']],
            ['Rent', ['Rent for days already stayed is not refunded. Rent paid in advance for later months is settled when you leave, as agreed at admission.']],
            [
              'Failed, double or wrong payments',
              [
                'If money left your account but the payment failed, your bank or Cashfree Payments normally returns it within 5 to 7 working days.',
                'If you paid twice or paid too much, contact us. We return the extra amount or keep it as advance for your next bill, as you choose.',
              ],
            ],
            ['How refunds are paid', ['Approved refunds go to the account or UPI ID you paid from, normally within 5 to 7 working days.']],
          ]}
        />
      )}
    </SitePage>
  );
}

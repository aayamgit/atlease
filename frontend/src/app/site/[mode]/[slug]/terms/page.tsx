import type { Metadata } from 'next';
import { PolicyPage, SitePage, type SiteParams } from '../site';

export const metadata: Metadata = { title: { absolute: 'Terms and conditions' } };

export default function SiteTerms({ params }: { params: SiteParams }) {
  return (
    <SitePage params={params}>
      {(site) => (
        <PolicyPage
          site={site}
          title="Terms and conditions"
          sections={[
            ['Who we are', [`${site.name} gives rooms and beds on monthly rent. These terms apply to everyone who stays with us or pays on this website.`]],
            [
              'Admission',
              [
                'A bed is yours once your admission form is complete and accepted. The details and ID documents you give must be true.',
                'The rent, caution money, joining date and leaving date agreed at admission apply to your stay.',
              ],
            ],
            [
              'Rent and payments',
              [
                'Prices on this website are in Indian Rupees, per bed per month, and are starting prices. Your own bill shows the exact amount.',
                'Rent is paid monthly by the due date on your bill. A late fee applies only if it was agreed with you.',
                'Online payments are made by UPI through Cashfree Payments. A receipt is made once the payment is confirmed.',
              ],
            ],
            ['Staying with us', ['Please follow the house rules given to you at admission and take care of the room. Damage may be charged.']],
            ['Leaving', ['Tell us before you leave, as agreed at admission, and clear any dues. Refunds are explained on our Refunds and cancellations page.']],
          ]}
        />
      )}
    </SitePage>
  );
}

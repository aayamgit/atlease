import type { Metadata } from 'next';
import { PolicyPage, SitePage, type SiteParams } from '../site';

export const metadata: Metadata = { title: { absolute: 'Privacy policy' } };

export default function SitePrivacy({ params }: { params: SiteParams }) {
  return (
    <SitePage params={params}>
      {(site) => (
        <PolicyPage
          site={site}
          title="Privacy policy"
          sections={[
            ['What we collect', ['When you take admission we ask for your name, phone number, address, guardian details, photos and ID documents. We also keep your bills and payments.']],
            ['Why', ['To give you a room, keep residents safe, bill your rent and send you receipts and reminders.']],
            [
              'Who sees it',
              [
                `The owner and staff of ${site.name}. It is stored in the atLease software we use, whose privacy policy is at www.atlease.co.in/privacy.`,
                'Online payments are handled by Cashfree Payments. We never see your UPI PIN. We do not sell your details.',
              ],
            ],
            ['Your choices', ['Contact us to see or correct your details, or to ask for them to be removed after you leave.']],
          ]}
        />
      )}
    </SitePage>
  );
}

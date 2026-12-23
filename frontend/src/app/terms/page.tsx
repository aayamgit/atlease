import type { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL, LegalPage, List, Section } from '@/components/legal';

export const metadata: Metadata = {
  title: 'Terms of use',
  description: 'The terms for using the atLease hostel and PG management app and website.',
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of use"
      intro={`These terms apply to everyone who uses the ${LEGAL.brand} app or website: hostel owners, their staff, tenants and guardians. By using ${LEGAL.brand} you agree to them. ${LEGAL.brand} is owned and run by ${LEGAL.company} ("we", "us").`}>
      <Section title="1. The service">
        <p>
          {LEGAL.brand} is software that helps hostels and PGs manage rooms and beds, admissions, bills and receipts, staff, expenses, mess and in/out
          records. {LEGAL.brand} does not run any hostel and is not a party to the stay agreement between a hostel and its tenants.
        </p>
      </Section>

      <Section title="2. Your account">
        <List
          items={[
            'You sign in with your own mobile number. Keep your password and OTPs private; you are responsible for what is done with your account.',
            'Give correct details. A hostel owner must have the right to run the hostel they add.',
            'Owners decide which staff can use the app and what they can see. Remove staff who leave.',
          ]}
        />
      </Section>

      <Section title="3. Information you enter">
        <p>
          Hostel owners are responsible for the tenant and staff information they record, for having a lawful reason to record it, and for telling
          tenants and staff that it is kept in {LEGAL.brand}. How we handle this information is described in our{' '}
          <Link href="/privacy" className="font-semibold text-[#4F57D6] underline">
            privacy policy
          </Link>
          .
        </p>
      </Section>

      <Section title="4. Payments">
        <List
          items={[
            'Owners pay for their plan as shown on the website. See the refund and cancellation policy for trials, cancellations and refunds.',
            'Rent and fees paid by tenants go to the hostel. Online payments are handled by Cashfree Payments under its own terms.',
            'Cash is recorded only after the person who received it confirms with an OTP. Hostels should not record cash they have not received.',
          ]}
        />
      </Section>

      <Section title="5. Fair use">
        <p>Do not use {LEGAL.brand} to:</p>
        <List
          items={[
            'break any law, or record information you have no right to keep;',
            'send spam or misleading messages to tenants or anyone else;',
            'try to access other hostels’ data, or attack, copy or overload the service.',
          ]}
        />
        <p>We may suspend accounts that do this.</p>
      </Section>

      <Section title="6. Availability and changes">
        <p>
          We work to keep {LEGAL.brand} available and your data safe, but the service is provided “as is” and may sometimes be unavailable for
          maintenance or reasons outside our control. We may add, change or remove features, and we will tell you in advance about important changes.
        </p>
      </Section>

      <Section title="7. Liability">
        <p>
          To the extent the law allows, {LEGAL.brand} is not liable for indirect losses, or for disputes between a hostel and its tenants or staff. Our
          total liability for any claim is limited to the amount the hostel owner paid us in the 12 months before the claim.
        </p>
      </Section>

      <Section title="8. Ending the service">
        <p>
          You can stop using {LEGAL.brand} and ask us to delete your account at any time (see the privacy policy). We may end an account that breaks
          these terms, after notice where possible.
        </p>
      </Section>

      <Section title="9. Law">
        <p>These terms are governed by the laws of India.</p>
      </Section>
    </LegalPage>
  );
}

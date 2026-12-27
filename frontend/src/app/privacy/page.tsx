import type { Metadata } from 'next';
import { LEGAL, LegalPage, List, Section } from '@/components/legal';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'How the atLease app and website collect, use, share and protect your information.',
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={`${LEGAL.brand} is a product of ${LEGAL.company} ("we", "us"). This policy explains what information ${LEGAL.brand} collects when you use our mobile app and website (${LEGAL.website}), why we collect it, who we share it with and the choices you have. ${LEGAL.brand} is a hostel and PG management service used by hostel owners, their staff, tenants (students and working people) and their guardians.`}>
      <Section title="1. Who is responsible for your information">
        <p>
          A hostel or PG that uses {LEGAL.brand} decides what information it records about its tenants and staff. For that information, the hostel is
          responsible and {LEGAL.brand} processes it on the hostel’s behalf. For account information (your mobile number, name and login), {LEGAL.brand}
          is responsible.
        </p>
      </Section>

      <Section title="2. Information we collect">
        <p>
          <b>Account details:</b> mobile number, name, the type of account (hostel owner, warden or manager, tenant, guardian) and a password you set.
        </p>
        <p>
          <b>Hostel details</b> (entered by owners): hostel name, address, contact numbers, email, website, rooms, beds and hostel photos.
        </p>
        <p>
          <b>Tenant details</b> (entered by the hostel or by the tenant through the admission form): name, mobile number, gender, date of birth,
          email, blood group, home address, school, college or office details, parent and local guardian names and numbers, medical notes, room and
          bed, joining date, rent and caution money.
        </p>
        <p>
          <b>Photos and documents:</b> tenant and parent photos, Aadhaar card and institution or office ID card images, and staff photos and Aadhaar
          card images. We do not ask for the Aadhaar number to be typed in.
        </p>
        <p>
          <b>Staff details</b> (entered by owners): name, mobile number, designation, address, emergency number, salary, advances and joining date.
        </p>
        <p>
          <b>Payment records:</b> bills, amounts paid, payment mode, receipt numbers and who collected cash. Online payments are processed by our
          payment partner Cashfree Payments. We never see or store card numbers, UPI PINs or net banking passwords.
        </p>
        <p>
          <b>Hostel records:</b> meal attendance, the weekly menu, in and out times, night roll call, expenses and complaints.
        </p>
        <p>
          <b>Device and usage data:</b> device type, operating system, app version, IP address and a device token used to keep you logged in and to
          send notifications.
        </p>
      </Section>

      <Section title="3. App permissions">
        <List
          items={[
            <>
              <b>Camera:</b> only when you choose to take a photo of a hostel, a person or a document inside the app.
            </>,
            <>
              <b>Photos and media:</b> only when you choose a photo or document from your phone to upload.
            </>,
            <>
              <b>Phone (dialer):</b> when you tap a call button, your phone’s dialer opens with the number. The app does not make calls by itself or
              read your call log.
            </>,
            <>
              <b>Internet:</b> to sync your data with our servers.
            </>,
          ]}
        />
        <p>We do not access your contacts, SMS inbox, microphone or location.</p>
      </Section>

      <Section title="4. How we use information">
        <List
          items={[
            'To create and secure your account, including sending one-time passwords (OTP) by SMS.',
            'To run the hostel: rooms and beds, admissions, rent bills, receipts, staff, expenses, mess and in/out records.',
            'To confirm cash payments: an OTP is sent to the person who received the cash, and the payment is saved only after they confirm.',
            'To send admission form links and payment links to tenants by SMS.',
            'To give each tenant and staff member a member ID.',
            'To provide support, prevent fraud and misuse, and keep the service working and secure.',
            'To meet legal, tax and accounting requirements.',
          ]}
        />
        <p>We do not sell your information and we do not use it for advertising.</p>
      </Section>

      <Section title="5. Who can see your information">
        <List
          items={[
            'The hostel you stay at or work for: the owner and the staff the owner allows. Staff see only the hostels and sections their role needs.',
            'You: tenants can see their own stay, bills and receipts.',
            <>
              Service providers who help us run {LEGAL.brand}, only to provide their service: cloud hosting and file storage, database hosting, SMS
              delivery and Cashfree Payments for online payments.
            </>,
            'Government or law enforcement bodies, when the law requires it.',
          ]}
        />
      </Section>

      <Section title="6. Where and how we keep it safe">
        <p>
          Information is stored on secure cloud servers, which may be located outside India. Data is sent over encrypted connections (HTTPS).
          Photos and ID documents are kept in private storage and are shown only to logged-in people who are allowed to see them. Passwords are
          stored in hashed form. Access by staff is limited by role.
        </p>
      </Section>

      <Section title="7. How long we keep it">
        <p>
          We keep information while the hostel’s account is active. Payment and receipt records may be kept for up to 8 years to meet tax and
          accounting rules. When a tenant checks out, their history stays with the hostel for its records. When an account is deleted, we delete or
          anonymise the information within 30 days, except what the law requires us to keep.
        </p>
      </Section>

      <Section id="delete-account" title="8. Your choices and deleting your account">
        <List
          items={[
            'You can see and correct your details in the app, or ask your hostel to correct them.',
            'You can ask for a copy of your information.',
            <>
              To delete your account, open the app, go to <b>My profile</b> (or Account) and tap <b>Delete account</b>. Your login is closed at once. A
              hostel owner’s business data is deleted within 30 days. You can also email <b>{LEGAL.email}</b> from any address with the subject “Delete my account” and your registered
              mobile number. We confirm by OTP and complete the deletion within 30 days. Hostel owners can also ask us to delete their whole hostel
              account.
            </>,
          ]}
        />
      </Section>

      <Section title="9. Children">
        <p>
          Some tenants may be under 18 (for example school or coaching students). Their details are entered by the hostel or by the tenant with their
          parent or guardian, and the parent’s details are recorded with them. The service is meant for hostels, not for children to use on their own.
        </p>
      </Section>

      <Section title="10. Changes to this policy">
        <p>
          We may update this policy when the service changes. We will show the new date at the top of this page, and tell you in the app if the
          change is important.
        </p>
      </Section>

      <Section title="11. Grievance officer">
        <p>
          For any complaint about your information, write to our grievance officer at <b>{LEGAL.email}</b> or call <b>{LEGAL.phone}</b>. We
          acknowledge complaints within 48
          hours and resolve them within 30 days.
        </p>
      </Section>
    </LegalPage>
  );
}

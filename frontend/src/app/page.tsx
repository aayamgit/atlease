import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Icon, type IconName } from '@/components/landing/icons';
import { LEGAL } from '@/components/legal';
import { FeesMockup, HomeMockup, RoomsMockup } from '@/components/landing/mockups';

export const metadata: Metadata = {
  title: { absolute: 'atLease · Hostel & PG management app' },
  description:
    'Rooms and beds, tenants, admission forms, fees with receipts, cash confirmed by OTP, online payments, staff, expenses, mess and in/out. One app for your hostel or PG.',
};

const FEATURES: ReadonlyArray<{ icon: IconName; title: string; text: string }> = [
  { icon: 'bed', title: 'Rooms & beds', text: 'Every room and bed in colour: vacant, occupied, reserved. Add or remove beds in a tap.' },
  { icon: 'link', title: 'Admission by link', text: 'Send the tenant a link. They fill the form, upload Aadhaar and photos, and pay, from their own phone.' },
  { icon: 'receipt', title: 'Fees & receipts', text: 'Rent from the joining date, caution money, extra charges. Every payment gets a receipt.' },
  { icon: 'shield', title: 'Cash with OTP', text: 'Cash is recorded only when the person who took it confirms with an OTP. No more “I gave it to the warden”.' },
  { icon: 'wallet', title: 'Online payments', text: 'UPI, cards and net banking through Cashfree, straight to your bank account.' },
  { icon: 'staff', title: 'Staff & salary', text: 'Wardens, cooks, guards: documents, salary and advances. Less is due at month end.' },
  { icon: 'chart', title: 'Expenses', text: 'Electricity, groceries, repairs and salaries month by month, so you know what the hostel earns.' },
  { icon: 'food', title: 'Mess', text: 'Weekly menu and who ate each meal, every day.' },
  { icon: 'swap', title: 'In / out & night roll call', text: 'Log every time a tenant goes out and comes back. Mark present, absent or on leave at night.' },
  { icon: 'id', title: 'Member IDs', text: 'Every tenant and staff member gets an ID from your hostel code, like ASYN00001.' },
  { icon: 'building', title: 'Many hostels, one app', text: 'Switch between hostels and PGs from the home screen. Staff see only the hostels you give them.' },
  { icon: 'users', title: 'Roles for everyone', text: 'Owner, manager, warden, accountant, cook, guard. Each sees only what their job needs.' },
];

const STEPS = [
  { n: '1', title: 'Sign up with your mobile number', text: 'Add your hostel or PG: name, rooms, beds and photos. Your 14-day free trial starts.' },
  { n: '2', title: 'Add rooms and tenants', text: 'Tap a vacant bed and send the admission link, or fill the form yourself with the tenant.' },
  { n: '3', title: 'Collect and relax', text: 'Rent bills go out every month. Online or cash with OTP, everything lands on one screen.' },
];

const PLANS = [
  {
    name: 'Starter',
    price: '₹499',
    note: 'For one small hostel or PG',
    features: ['1 hostel or PG', 'Up to 40 beds', 'Rooms, beds and tenants', 'Admission links and documents', 'Fees, receipts and cash with OTP', 'Mess and in / out'],
    cta: 'Start free trial',
    featured: false,
  },
  {
    name: 'Growth',
    price: '₹999',
    note: 'For a busy hostel with staff',
    features: [
      'Up to 3 hostels or PGs',
      'Up to 150 beds',
      'Everything in Starter',
      'Online payments (UPI, cards)',
      'Staff, salary and advances',
      'Expenses and monthly reports',
    ],
    cta: 'Start free trial',
    featured: true,
  },
  {
    name: 'Pro',
    price: '₹1,999',
    note: 'For hostel chains',
    features: ['Unlimited hostels and beds', 'Everything in Growth', 'Staff roles per hostel', 'Priority WhatsApp support', 'Help moving your old records', 'Early access to new features'],
    cta: 'Talk to us',
    featured: false,
  },
];

const FAQ = [
  ['Is there a free trial?', 'Yes. Every plan starts with 14 days free. You do not need a card to start.'],
  [
    'How does cash with OTP work?',
    'When a tenant pays cash, you choose who took the money. An OTP goes to that person’s phone, and the payment is saved only after they enter it. So every rupee of cash is with someone who agreed to it.',
  ],
  ['Can tenants pay online?', 'Yes. Connect your Cashfree account and tenants pay by UPI, card or net banking. The money goes to your bank account and the receipt is made at once.'],
  ['Do my tenants need the app?', 'No. They can fill the admission form and pay from the link you send. If they want, they can also log in to the app with their mobile number.'],
  ['Is my data safe?', 'Your data stays in your account. Aadhaar and photos are kept in private storage, and staff only see the hostels you give them.'],
  ['Can I change plans later?', 'Yes, move up or down any time. Pay yearly and get 2 months free.'],
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-white text-[#16194A]">
      {/* ------------------------------------------------------------ nav */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#1F2266]/95 backdrop-blur">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
          <Link href="/" className="flex items-center gap-2.5 text-white">
            <Image src="/logo-white.png" alt="" width={22} height={26} priority />
            <span className="flex flex-col leading-none">
              <span className="text-xl font-extrabold tracking-tight">
                at<span className="text-[#FCD34D]">Lease</span>
              </span>
              <span className="mt-1 text-[10px] font-medium tracking-wide text-white/70">by AAYAM Career Institute</span>
            </span>
          </Link>
          <div className="hidden items-center gap-7 text-sm font-medium text-white/80 md:flex">
            <a href="#features" className="hover:text-white">
              Features
            </a>
            <a href="#how" className="hover:text-white">
              How it works
            </a>
            <a href="#pricing" className="hover:text-white">
              Pricing
            </a>
            <a href="#faq" className="hover:text-white">
              FAQ
            </a>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-semibold text-white hover:bg-white/10">
              Log in
            </Link>
            <a href="#start" className="rounded-lg bg-[#FCD34D] px-4 py-2 text-sm font-bold text-[#1F2266] hover:bg-[#fbc91f]">
              Free trial
            </a>
          </div>
        </nav>
      </header>

      {/* ----------------------------------------------------------- hero */}
      <section className="relative overflow-hidden bg-[#1F2266] text-white">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#2B2F86]" />
        <div className="pointer-events-none absolute -left-24 bottom-24 h-72 w-72 rounded-full bg-[#262A7A]" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-4 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#FCD34D]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#FCD34D]" /> Made for hostels & PGs in India
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl lg:text-[56px]">
              Run your hostel <br className="hidden sm:block" />
              from your <span className="text-[#FCD34D]">phone</span>.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-white/80">
              Rooms and beds, admissions, rent, receipts, staff, mess and in/out, all in one app. Cash is confirmed by OTP, so every rupee is
              accounted for.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#start" className="inline-flex items-center gap-2 rounded-xl bg-[#FCD34D] px-6 py-3.5 font-bold text-[#1F2266] hover:bg-[#fbc91f]">
                Start 14-day free trial <Icon name="arrow" className="h-5 w-5" />
              </a>
              <a href="#features" className="rounded-xl border border-white/30 px-6 py-3.5 font-semibold text-white hover:bg-white/10">
                See features
              </a>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80">
              {['No card needed', 'Android & web', 'Set up in 10 minutes'].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <Icon name="check" className="h-4 w-4 text-[#FCD34D]" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative flex justify-center lg:justify-end">
            <RoomsMockup className="absolute -left-2 top-16 hidden rotate-[-8deg] scale-90 opacity-95 sm:block lg:left-0" />
            <HomeMockup className="relative z-10 rotate-[3deg] sm:translate-x-16" />
          </div>
        </div>
        <div className="relative mx-auto mt-6 max-w-5xl px-5">
          <Image src="/buildings.png" alt="" width={1080} height={295} className="w-full opacity-80" priority />
        </div>
      </section>

      {/* ------------------------------------------------------ problems */}
      <section className="border-b border-slate-100 bg-[#F7F8FD]">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 sm:grid-cols-3">
          {[
            ['📒', 'No more registers', 'Beds, tenants and dues are always up to date, on your phone.'],
            ['💸', 'No missing cash', 'Cash counts only when the person who took it confirms by OTP.'],
            ['⏱️', 'Admissions in minutes', 'The tenant fills the form and pays from a link you send.'],
          ].map(([e, t, d]) => (
            <div key={t} className="flex gap-4">
              <span className="text-3xl">{e}</span>
              <div>
                <p className="font-bold">{t}</p>
                <p className="text-sm text-slate-600">{d}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------ features */}
      <section id="features" className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20">
        <p className="text-sm font-bold tracking-widest text-[#4F57D6]">FEATURES</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">Everything a hostel needs, nothing it doesn’t.</h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-slate-200 p-6 transition hover:-translate-y-0.5 hover:shadow-[0_12px_30px_rgba(31,34,102,0.10)]">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#EEF1F9] text-[#1F2266]">
                <Icon name={f.icon} />
              </span>
              <h3 className="mt-4 text-lg font-bold">{f.title}</h3>
              <p className="mt-1.5 text-slate-600">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------ showcase */}
      <section className="bg-[#EEF1F9]">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 lg:grid-cols-2">
          <div className="flex justify-center">
            <FeesMockup />
          </div>
          <div>
            <p className="text-sm font-bold tracking-widest text-[#4F57D6]">FEES THAT ADD UP</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Every bill, every payment, every receipt.</h2>
            <ul className="mt-6 grid gap-4">
              {[
                ['First month from the joining date', 'Join on the 10th, pay from the 10th. Then rent on the 1st of every month.'],
                ['Cash confirmed by OTP', 'Warden took the cash and gave it to you? You get the OTP. Without it, nothing is saved.'],
                ['Online in one tap', 'Tenants pay by UPI or card from the app or the link. Receipts are made at once.'],
                ['Everything in one list', 'Bills and payments for each tenant, newest on top, with the receipt one tap away.'],
              ].map(([t, d]) => (
                <li key={t} className="flex gap-3">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#1F2266] text-white">
                    <Icon name="check" className="h-3.5 w-3.5" />
                  </span>
                  <span>
                    <b className="block">{t}</b>
                    <span className="text-slate-600">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------- how it works */}
      <section id="how" className="mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-20">
        <p className="text-sm font-bold tracking-widest text-[#4F57D6]">HOW IT WORKS</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Up and running today.</h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="relative rounded-2xl bg-[#1F2266] p-7 text-white">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FCD34D] text-lg font-extrabold text-[#1F2266]">{s.n}</span>
              <h3 className="mt-5 text-xl font-bold">{s.title}</h3>
              <p className="mt-2 text-white/75">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* -------------------------------------------------------- pricing */}
      <section id="pricing" className="scroll-mt-20 bg-[#F7F8FD]">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <div className="text-center">
            <p className="text-sm font-bold tracking-widest text-[#4F57D6]">PRICING</p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Simple plans. 14 days free.</h2>
            <p className="mt-3 text-slate-600">Prices per month. Pay yearly and get 2 months free.</p>
          </div>
          <div className="mt-12 grid items-stretch gap-5 lg:grid-cols-3">
            {PLANS.map((p) => (
              <div
                key={p.name}
                className={`relative flex flex-col rounded-3xl p-8 ${
                  p.featured ? 'bg-[#1F2266] text-white shadow-[0_24px_60px_rgba(31,34,102,0.35)] lg:-my-4' : 'border border-slate-200 bg-white'
                }`}>
                {p.featured ? (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#FCD34D] px-4 py-1 text-xs font-extrabold text-[#1F2266]">
                    MOST POPULAR
                  </span>
                ) : null}
                <h3 className="text-xl font-bold">{p.name}</h3>
                <p className={`mt-1 text-sm ${p.featured ? 'text-white/70' : 'text-slate-500'}`}>{p.note}</p>
                <p className="mt-6">
                  <span className="text-5xl font-extrabold tracking-tight">{p.price}</span>
                  <span className={p.featured ? 'text-white/70' : 'text-slate-500'}> / month</span>
                </p>
                <ul className="mt-6 grid flex-1 content-start gap-3">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <Icon name="check" className={`mt-0.5 h-5 w-5 shrink-0 ${p.featured ? 'text-[#FCD34D]' : 'text-green-600'}`} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <a
                  href={p.cta === 'Talk to us' ? LEGAL.whatsapp : '#start'}
                  className={`mt-8 rounded-xl px-5 py-3.5 text-center font-bold ${
                    p.featured ? 'bg-[#FCD34D] text-[#1F2266] hover:bg-[#fbc91f]' : 'border-2 border-[#1F2266] text-[#1F2266] hover:bg-[#EEF1F9]'
                  }`}>
                  {p.cta}
                </a>
              </div>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-slate-500">Prices do not include GST. Online payment charges are as per your Cashfree plan.</p>
        </div>
      </section>

      {/* ------------------------------------------------------------ faq */}
      <section id="faq" className="mx-auto w-full max-w-3xl scroll-mt-20 px-5 py-20">
        <p className="text-center text-sm font-bold tracking-widest text-[#4F57D6]">FAQ</p>
        <h2 className="mt-2 text-center text-3xl font-extrabold tracking-tight sm:text-4xl">Questions owners ask</h2>
        <div className="mt-10 grid gap-3">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group rounded-2xl border border-slate-200 p-5 open:bg-[#F7F8FD]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">
                {q}
                <span className="text-xl text-[#4F57D6] transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-slate-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------ get started */}
      <section id="start" className="scroll-mt-20 px-5 pb-20">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-[#1F2266] px-6 pt-14 text-center text-white sm:px-12">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[#2B2F86]" />
          <h2 className="relative text-3xl font-extrabold tracking-tight sm:text-4xl">Start your 14-day free trial</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-white/80">
            Get the atLease app, sign up with your mobile number and add your hostel. Already on atLease? Log in on the web.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 font-bold text-[#1F2266]">
              <Icon name="phone" className="h-5 w-5" /> Android app · coming to Play Store
            </span>
            <Link href="/login" className="rounded-xl bg-[#FCD34D] px-6 py-3.5 font-bold text-[#1F2266] hover:bg-[#fbc91f]">
              Log in on the web
            </Link>
          </div>
          <Image src="/buildings.png" alt="" width={1080} height={295} className="relative mx-auto mt-10 w-full max-w-3xl opacity-80" />
        </div>
      </section>

      {/* --------------------------------------------------------- footer */}
      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-slate-500 sm:flex-row">
          <span className="flex items-center gap-2">
            <Image src="/logo-mark.png" alt="" width={17} height={20} />
            <b className="text-[#1F2266]">atLease</b> · Hostel & PG management
          </span>
          <span className="flex flex-wrap justify-center gap-x-5 gap-y-1">
            <Link href="/privacy" className="hover:text-[#1F2266]">
              Privacy policy
            </Link>
            <Link href="/refund" className="hover:text-[#1F2266]">
              Refund policy
            </Link>
            <Link href="/terms" className="hover:text-[#1F2266]">
              Terms
            </Link>
            <a href={`mailto:${LEGAL.email}`} className="hover:text-[#1F2266]">
              {LEGAL.email}
            </a>
            <a href={LEGAL.phoneHref} className="hover:text-[#1F2266]">
              {LEGAL.phone}
            </a>
          </span>
          <span>
            © {LEGAL.brand} · A product of {LEGAL.company}
          </span>
        </div>
      </footer>
    </div>
  );
}

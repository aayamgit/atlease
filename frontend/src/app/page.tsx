import Link from "next/link";

const FEATURES = [
  {
    title: "Rooms & bed occupancy",
    text: "Every hostel, floor, room and bed in one view. See vacant, occupied and reserved beds at a glance.",
    ready: true,
  },
  {
    title: "Students & stay history",
    text: "Admissions, bed transfers and checkouts with the full history kept. Students log in with their own number.",
    ready: true,
  },
  {
    title: "Fees, caution money & payments",
    text: "Monthly invoices, cash and UPI collection, Cashfree online payments, receipts and a separate caution money ledger.",
    ready: false,
  },
  {
    title: "Hostel Call",
    text: "Call students for meals, parcels or visitors with one tap and see who acknowledged.",
    ready: false,
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <span className="text-xl font-bold text-teal-700">Atlease</span>
        <Link href="/login" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
          Log in
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-16 px-6 py-16">
        <section className="flex max-w-3xl flex-col gap-6">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Run all your hostels from one place.</h1>
          <p className="text-lg text-slate-600">
            Atlease gives hostel owners, wardens and students one app for rooms and beds, admissions, fees and
            everyday hostel calls. Android, iPhone and web.
          </p>
          <div>
            <Link href="/login" className="inline-block rounded-lg bg-teal-700 px-6 py-3 font-semibold text-white hover:bg-teal-800">
              Start with your mobile number
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-semibold">{f.title}</h2>
                {!f.ready && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Coming soon</span>}
              </div>
              <p className="mt-2 text-slate-600">{f.text}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">© Atlease</footer>
    </div>
  );
}

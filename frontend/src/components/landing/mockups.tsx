import Image from 'next/image';

/*
 * Pictures of the atLease app, drawn with HTML so they stay sharp and match the real screens:
 * the home screen, Rooms & Beds, and a tenant's fees.
 */

function Phone({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative w-[270px] shrink-0 rounded-[2.6rem] border-[10px] border-[#0E1033] bg-[#EEF1F9] shadow-[0_30px_80px_rgba(14,16,51,0.45)] ${className}`}>
      <div className="absolute left-1/2 top-2 z-10 h-5 w-20 -translate-x-1/2 rounded-full bg-[#0E1033]" />
      <div className="overflow-hidden rounded-[2rem]">{children}</div>
    </div>
  );
}

function Bar({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-2 bg-[#1F2266] px-4 pb-3 pt-9 text-white">
      <Image src="/logo-white.png" alt="" width={14} height={16} />
      <span className="text-[13px] font-bold">{title}</span>
    </div>
  );
}

const ACTIONS = [
  ['🛏️', 'Room / Bed', 'bg-blue-100'],
  ['👥', 'Tenants', 'bg-green-100'],
  ['💳', 'Payments', 'bg-orange-100'],
  ['🧑‍🍳', 'Staff', 'bg-purple-100'],
  ['🧾', 'Expenses', 'bg-orange-100'],
  ['📣', 'Complaints', 'bg-blue-100'],
  ['🍽️', 'Mess', 'bg-purple-100'],
  ['🔁', 'In / Out', 'bg-green-100'],
] as const;

export function HomeMockup({ className }: { className?: string }) {
  return (
    <Phone className={className}>
      <Bar title="atLease" />
      <div className="bg-[#1F2266] px-4 pb-5">
        <p className="text-[11px] text-white/70">Good morning</p>
        <p className="text-lg font-extrabold text-white">Ravi Sharma</p>
        <div className="mt-2 flex items-center justify-between rounded-xl bg-white/10 px-3 py-2">
          <span className="text-[12px] font-semibold text-white">Aashiyana Girls Hostel ▾</span>
          <span className="rounded-full bg-[#FCD34D] px-2 py-0.5 text-[10px] font-bold text-[#1F2266]">+ Add</span>
        </div>
      </div>
      <div className="-mt-3 grid gap-2.5 rounded-t-2xl bg-[#EEF1F9] p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white p-2.5">
            <p className="text-[10px] text-slate-500">Beds occupied</p>
            <p className="text-base font-extrabold text-[#1F2266]">42 / 48</p>
            <div className="mt-1 h-1.5 rounded-full bg-slate-200">
              <div className="h-1.5 w-[87%] rounded-full bg-green-500" />
            </div>
          </div>
          <div className="rounded-xl bg-white p-2.5">
            <p className="text-[10px] text-slate-500">Pending till this month</p>
            <p className="text-base font-extrabold text-red-600">₹38,500</p>
            <p className="text-[10px] text-slate-500">6 tenants</p>
          </div>
        </div>
        <p className="px-1 text-[11px] font-bold text-[#1F2266]">Quick actions</p>
        <div className="grid grid-cols-4 gap-1.5">
          {ACTIONS.map(([icon, label, bg]) => (
            <div key={label} className="flex flex-col items-center gap-1 rounded-xl bg-white px-0.5 py-2">
              <span className={`grid h-8 w-8 place-items-center rounded-full text-sm ${bg}`}>{icon}</span>
              <span className="text-center text-[8.5px] font-semibold leading-tight text-[#1F2266]">{label}</span>
            </div>
          ))}
        </div>
        <div className="rounded-xl bg-white p-2.5">
          <p className="text-[10px] font-bold text-[#1F2266]">Today</p>
          <p className="mt-1 text-[10px] text-slate-600">✅ ₹7,500 cash from Ruchi · confirmed by OTP</p>
          <p className="text-[10px] text-slate-600">🛏️ Bed 203-B booked for Riya</p>
          <p className="text-[10px] text-slate-600">🍽️ 41 of 42 had dinner</p>
        </div>
      </div>
    </Phone>
  );
}

const BEDS: Array<[string, 'v' | 'o' | 'r' | 'm']> = [
  ['A', 'o'],
  ['B', 'o'],
  ['C', 'v'],
  ['A', 'o'],
  ['B', 'r'],
  ['A', 'v'],
  ['B', 'o'],
  ['C', 'o'],
  ['D', 'm'],
];
const BED_STYLE = {
  v: 'bg-green-50 text-green-700 ring-green-400',
  o: 'bg-blue-50 text-blue-700 ring-blue-300',
  r: 'bg-amber-50 text-amber-700 ring-amber-300',
  m: 'bg-slate-100 text-slate-500 ring-slate-300',
} as const;

export function RoomsMockup({ className }: { className?: string }) {
  const rooms = [
    { no: '101', beds: BEDS.slice(0, 3) },
    { no: '102', beds: BEDS.slice(3, 5) },
    { no: '201', beds: BEDS.slice(5, 9) },
  ];
  return (
    <Phone className={className}>
      <Bar title="Rooms & Beds" />
      <div className="grid gap-2.5 p-3">
        <div className="flex items-center justify-between rounded-xl bg-[#1F2266] p-3 text-white">
          <div>
            <p className="text-[10px] text-white/70">Beds</p>
            <p className="text-lg font-extrabold">7 of 9 taken</p>
          </div>
          <span className="rounded-full bg-[#FCD34D] px-2.5 py-1 text-[10px] font-bold text-[#1F2266]">78% occupied</span>
        </div>
        {rooms.map((r) => (
          <div key={r.no} className="rounded-xl bg-white p-2.5">
            <div className="flex justify-between">
              <span className="text-[12px] font-bold text-[#1F2266]">Room {r.no}</span>
              <span className="text-[10px] text-slate-500">₹6,500 / bed</span>
            </div>
            <div className="mt-2 flex gap-1.5">
              {r.beds.map(([code, s], i) => (
                <span key={i} className={`grid h-9 w-11 place-items-center rounded-lg text-[11px] font-bold ring-1 ${BED_STYLE[s]}`}>
                  {code}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-[9px] text-slate-500">
          <span>🟢 Vacant</span>
          <span>🔵 Occupied</span>
          <span>🟡 Reserved</span>
          <span>⚪ Maintenance</span>
        </div>
      </div>
    </Phone>
  );
}

export function FeesMockup({ className }: { className?: string }) {
  return (
    <Phone className={className}>
      <Bar title="Tenant details" />
      <div className="flex items-center gap-2.5 bg-[#1F2266] px-4 pb-6">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-[#FCD34D] text-lg font-extrabold text-[#1F2266]">R</span>
        <div>
          <p className="text-[14px] font-extrabold text-white">
            Ruchi <span className="ml-1 rounded-full bg-green-100 px-1.5 py-0.5 text-[9px] text-green-700">Active</span>
          </p>
          <p className="text-[10px] text-white/80">Room 101 · Bed A · ASYN00004</p>
        </div>
      </div>
      <div className="-mt-3 grid gap-2.5 rounded-t-2xl bg-[#EEF1F9] p-3">
        <div className="rounded-xl bg-white p-3">
          <p className="text-[10px] text-slate-500">Total due</p>
          <p className="text-xl font-extrabold text-red-600">₹8,226</p>
          <div className="mt-1 flex gap-4 border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
            <span>
              Advance <b className="text-[#1F2266]">₹0</b>
            </span>
            <span>
              Caution held <b className="text-[#1F2266]">₹5,000</b>
            </span>
          </div>
        </div>
        <p className="px-1 text-[11px] font-bold text-[#1F2266]">All transactions</p>
        <div className="grid gap-1.5 rounded-xl bg-white p-2.5 text-[10px]">
          {[
            ['💵 Paid · Cash', '22 Dec · to Ravi (OTP)', '+ ₹5,000', 'text-green-700'],
            ['🧾 Rent · 22–31 Dec', 'Bill · INV/2026-27/00002', '₹3,226', 'text-amber-600'],
            ['🧾 Caution money', 'Bill · INV/2026-27/00001', 'Paid', 'text-green-700'],
          ].map(([t, s, a, c]) => (
            <div key={t} className="flex items-center justify-between border-b border-slate-100 pb-1.5 last:border-0 last:pb-0">
              <span>
                <b className="block text-[#1F2266]">{t}</b>
                <span className="text-slate-500">{s}</span>
              </span>
              <b className={c}>{a}</b>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <span className="rounded-lg bg-[#1F2266] py-2 text-center text-[10px] font-bold text-white">Collect payment</span>
          <span className="rounded-lg border border-[#1F2266] py-2 text-center text-[10px] font-bold text-[#1F2266]">Add charge</span>
        </div>
      </div>
    </Phone>
  );
}

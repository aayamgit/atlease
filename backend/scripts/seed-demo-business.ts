/**
 * Makes a demo business with made-up data: for app store screenshots and for the reviewers' demo
 * login. Run it with messages switched off so nobody gets an SMS or WhatsApp:
 *
 *   SMS_PROVIDER=console WHATSAPP_META_TOKEN= npx tsx scripts/seed-demo-business.ts
 *
 * It goes through the API (in this process, not over the network), so the data is exactly what the
 * app would make. Stops if the demo owner already exists.
 */
import request from 'supertest';
import { env } from '../src/config/env';
import { createApp } from '../src/app';
import { connectDb, disconnectDb } from '../src/lib/db';
import { addMonths, startOfMonth } from '../src/lib/dates';
import { todayISO } from '@atlease/shared';

const OWNER_PHONE = '+919000012345';
const OWNER_PASSWORD = 'atlease-demo-2026';

async function main() {
  if (env.SMS_PROVIDER !== 'console' || env.WHATSAPP_META_TOKEN) {
    throw new Error('Run with SMS_PROVIDER=console and WHATSAPP_META_TOKEN= so no real messages go out.');
  }
  if (!env.OTP_DEV_CODE) throw new Error('Needs OTP_DEV_CODE (local only).');
  await connectDb();
  const app = createApp();
  const api = () => request(app);
  const code = env.OTP_DEV_CODE;
  const ok = async (r: request.Test, status = 200) => {
    const res = await r;
    if (res.status !== status) throw new Error(`${res.req.method} ${res.req.path} → ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    return res.body.data;
  };

  // Owner with their first hostel (or log in, if a first run stopped after this step).
  await ok(api().post('/v1/auth/otp/request').send({ phone: OWNER_PHONE }));
  const registered = await api()
    .post('/v1/auth/register')
    .send({
      phone: OWNER_PHONE,
      code,
      password: OWNER_PASSWORD,
      name: 'Rahul Mehta',
      accountType: 'owner',
      hostel: {
        name: 'Sunrise Girls Hostel',
        unitType: 'hostel',
        category: 'girls',
        totalRooms: 5,
        totalBeds: 12,
        messEnabled: true,
        address: { line1: '24 Saket Nagar', city: 'Indore', state: 'Madhya Pradesh', pincode: '452018' },
        contactPhones: [OWNER_PHONE],
        email: 'sunrise.hostel@example.com',
      },
    });
  const owner =
    registered.status === 201
      ? registered.body.data
      : await ok(api().post('/v1/auth/login').send({ phone: OWNER_PHONE, password: OWNER_PASSWORD }));
  const auth = { Authorization: `Bearer ${owner.accessToken}` };
  const hostels = await ok(api().get('/v1/hostels').set(auth));
  const hostel = hostels[0];
  const existingRooms = await ok(api().get(`/v1/hostels/${hostel.id}/rooms`).set(auth));
  if (existingRooms.length > 0) {
    console.log('The demo business already has rooms: nothing to do.');
    await disconnectDb();
    return;
  }

  // Ground floor (G01, G02) and first floor (101-103).
  const ground = await ok(api().post(`/v1/hostels/${hostel.id}/floors`).set(auth).send({ name: 'Ground floor', level: 0 }), 201);
  const first = await ok(api().post(`/v1/hostels/${hostel.id}/floors`).set(auth).send({ name: 'First floor', level: 1 }), 201);
  const groundRooms = await ok(
    api().post(`/v1/hostels/${hostel.id}/rooms/bulk`).set(auth).send({ floorId: ground.id, numbers: ['G01', 'G02'], type: 'double', ac: false, washroom: 'attached', monthlyRent: 650_000, cautionMoney: 500_000 }),
    201,
  );
  const firstRooms = await ok(
    api().post(`/v1/hostels/${hostel.id}/rooms/bulk`).set(auth).send({ floorId: first.id, numbers: ['101', '102', '103'], type: 'triple', ac: true, washroom: 'common', monthlyRent: 550_000, cautionMoney: 500_000 }),
    201,
  );
  const beds = [...groundRooms, ...firstRooms].flatMap((r: { beds: { id: string }[] }) => r.beds.map((b) => b.id));
  await ok(api().patch(`/v1/hostels/${hostel.id}/rooms/${firstRooms[2].id}`).set(auth).send({ facilities: ['Wi-Fi', 'Cupboard', 'Study table', 'Geyser'] }));

  // Staff.
  const warden = await ok(
    api().post('/v1/staff').set(auth).send({ name: 'Sunita Verma', phone: '+919000030001', role: 'warden', hostelAccess: 'all', profile: { designation: 'Hostel warden', gender: 'female', monthlySalary: 1_400_000 } }),
    201,
  );
  const cook = await ok(
    api().post('/v1/staff').set(auth).send({ name: 'Ramesh Yadav', phone: '+919000030002', role: 'mess_staff', hostelAccess: 'all', profile: { designation: 'Cook', gender: 'male', monthlySalary: 1_000_000 } }),
    201,
  );

  // Tenants: some joined two months ago (older dues), most this month.
  const thisMonth = startOfMonth(todayISO());
  const twoAgo = addMonths(thisMonth, -2);
  const tenants: Array<{ name: string; college: string; course: string; joined: string }> = [
    { name: 'Riya Sharma', college: 'DAVV Indore', course: 'B.Tech CSE', joined: twoAgo },
    { name: 'Ananya Gupta', college: 'IPS Academy', course: 'BBA', joined: twoAgo },
    { name: 'Priya Patel', college: 'Holkar Science College', course: 'B.Sc', joined: thisMonth },
    { name: 'Neha Jain', college: 'SGSITS', course: 'B.E. Civil', joined: thisMonth },
    { name: 'Sneha Iyer', college: 'Medicaps University', course: 'MBA', joined: thisMonth },
    { name: 'Kavya Reddy', college: 'DAVV Indore', course: 'M.Com', joined: thisMonth },
    { name: 'Pooja Mishra', college: 'Acropolis Institute', course: 'B.Tech IT', joined: thisMonth },
    { name: 'Aditi Singh', college: 'Prestige Institute', course: 'BCA', joined: thisMonth },
  ];
  const ids: string[] = [];
  for (const [i, t] of tenants.entries()) {
    const student = await ok(
      api()
        .post(`/v1/hostels/${hostel.id}/admissions`)
        .set(auth)
        .send({
          student: {
            name: t.name,
            phone: `+9190000200${String(i + 1).padStart(2, '0')}`,
            gender: 'female',
            institution: { type: 'college', name: t.college, course: t.course },
            guardians: [{ name: `${t.name.split(' ')[1]} family`, relation: 'father', phone: `+9190000400${String(i + 1).padStart(2, '0')}` }],
          },
          bedId: beds[i],
          admissionDate: t.joined,
          expectedCheckoutDate: '2027-06-30',
        }),
      201,
    );
    ids.push(student.id);
  }
  // Bills for the months the early tenants have been here.
  await ok(api().post('/v1/billing/run').set(auth));
  // A bed kept for someone joining soon.
  await ok(api().patch(`/v1/hostels/${hostel.id}/beds/${beds[9]}`).set(auth).send({ status: 'reserved', note: 'Reserved for Isha Kapoor · joining on 5th' }));

  // Payments: some paid in full, one partly, the rest due.
  const pay = (i: number, amount: number, mode: string, reference?: string) =>
    ok(api().post(`/v1/students/${ids[i]}/payments`).set(auth).send({ amount, mode, ...(reference ? { reference } : {}) }), 201);
  await pay(0, 2_450_000, 'upi', 'UPI 4518 2291 7765'); // three months + deposit
  await pay(2, 1_150_000, 'bank_transfer', 'NEFT HDFC0001234');
  await pay(3, 1_150_000, 'upi', 'UPI 6620 1187 0042');
  await pay(4, 500_000, 'upi', 'UPI 7731 0912 5520'); // deposit only
  await pay(5, 1_150_000, 'upi', 'UPI 2208 6612 9901');

  // Mess menu for the week.
  const day = (breakfast: string, lunch: string, snacks: string, dinner: string) => ({ breakfast, lunch, snacks, dinner });
  await ok(
    api()
      .put(`/v1/hostels/${hostel.id}/mess/menu`)
      .set(auth)
      .send({
        days: {
          mon: day('Poha, jalebi, tea', 'Dal, rice, roti, aloo gobhi', 'Samosa, tea', 'Rajma, rice, roti, salad'),
          tue: day('Aloo paratha, curd', 'Kadhi, rice, roti, bhindi', 'Biscuits, tea', 'Paneer butter masala, roti'),
          wed: day('Idli, sambhar', 'Dal makhani, rice, roti', 'Pakode, tea', 'Chole, puri, salad'),
          thu: day('Upma, tea', 'Sambhar, rice, roti, mix veg', 'Bread pakoda, tea', 'Veg pulao, raita'),
          fri: day('Sandwich, milk', 'Dal fry, jeera rice, roti', 'Namkeen, tea', 'Malai kofta, roti'),
          sat: day('Chole bhature', 'Khichdi, kadhi, papad', 'Maggi, tea', 'Veg biryani, raita'),
          sun: day('Puri bhaji', 'Special thali, gulab jamun', 'Fruit chaat', 'Dal baati, churma'),
        },
      }),
  );

  // Expenses.
  const today = todayISO();
  await ok(api().post('/v1/expenses').set(auth).send({ category: 'electricity', amount: 845_000, date: today, party: 'MPEB', payMode: 'upi' }), 201);
  await ok(api().post('/v1/expenses').set(auth).send({ category: 'groceries', amount: 1_230_000, date: today, party: 'Sharma Kirana Store', payMode: 'cash' }), 201);
  await ok(api().post('/v1/expenses').set(auth).send({ category: 'salary', amount: 1_000_000, date: today, staffId: cook.id, payMode: 'bank_transfer' }), 201);

  // A complaint from Neha to the warden, with a reply.
  await ok(api().post('/v1/auth/otp/request').send({ phone: '+919000020004' }));
  const neha = await ok(api().post('/v1/auth/otp/verify').send({ phone: '+919000020004', code }));
  const complaint = await ok(
    api()
      .post('/v1/my/complaints')
      .set({ Authorization: `Bearer ${neha.accessToken}` })
      .send({ assigneeId: warden.id, category: 'water', text: 'There is no hot water in the washroom since morning. Please check the geyser.' }),
    201,
  );
  await ok(api().post(`/v1/auth/otp/request`).send({ phone: '+919000030001' }));
  const sunita = await ok(api().post('/v1/auth/otp/verify').send({ phone: '+919000030001', code }));
  await ok(
    api()
      .post(`/v1/complaints/${complaint.id}/messages`)
      .set({ Authorization: `Bearer ${sunita.accessToken}` })
      .send({ text: 'Sorry Neha! The electrician is coming at 5 pm today to fix the geyser.' }),
  );
  await ok(
    api()
      .post(`/v1/my/complaints/${complaint.id}/messages`)
      .set({ Authorization: `Bearer ${neha.accessToken}` })
      .send({ text: 'Thank you ma’am 🙏' }),
  );

  console.log(`Demo business ready. Log in with ${OWNER_PHONE} / ${OWNER_PASSWORD} (hostel ${hostel.name}, code ${hostel.code}).`);
  // Background "payment received" sends are switched off by the env above; give them a moment to settle.
  await new Promise((r) => setTimeout(r, 1500));
  await disconnectDb();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});

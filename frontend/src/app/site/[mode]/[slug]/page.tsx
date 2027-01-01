import { formatINR, HOSTEL_CATEGORY_LABELS, ROOM_TYPE_CAPACITY, UNIT_TYPE_LABELS, type PublicSiteDTO } from '@atlease/shared';
import type { Metadata } from 'next';
import { ContactDetails, getSite, POWERED_BY, SitePage, type SiteParams } from './site';

export async function generateMetadata({ params }: { params: SiteParams }): Promise<Metadata> {
  const { site } = await getSite(params);
  const city = site.hostels.find((h) => h.city)?.city;
  return { title: { absolute: site.name }, description: `${site.name}${city ? `, ${city}` : ''}: rooms, monthly rent and contact details.` };
}

type Hostel = PublicSiteDTO['hostels'][number];

// The API sends the number of beds; the type is for the moments after a deploy when it does not yet.
const seatsOf = (r: Hostel['rooms'][number]) => r.seats ?? ROOM_TYPE_CAPACITY[r.type];
const roomName = (r: Hostel['rooms'][number]) => (seatsOf(r) ? `${seatsOf(r)} seater room` : 'Dormitory');

/** Opens WhatsApp to the hostel with the room already written; the hostel confirms and sends the admission form. */
function bookLink(hostel: Hostel, room: Hostel['rooms'][number]): string | null {
  const phone = hostel.phones[0]?.replace(/\D/g, '');
  if (!phone) return null;
  const text = `Hello, I want to book a ${roomName(room)} (${room.ac ? 'AC' : 'Non-AC'}) at ${hostel.name}. Rent shown: ${formatINR(room.fromRent)} per bed per month. Is a bed available?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

/** A business's home page: each hostel with photos, rooms and rents. */
export default function SiteHome({ params }: { params: SiteParams }) {
  return (
    <SitePage params={params}>
      {(site, base, main) => (
        <div className="mx-auto grid max-w-5xl gap-12 px-5 py-10">
          <div>
            <h1 className="text-3xl font-extrabold sm:text-4xl">{site.name}</h1>
            {main ? <p className="mt-1 text-lg font-bold text-[#4F57D6]">{POWERED_BY}</p> : null}
            <p className="mt-2 text-lg text-slate-600">Rooms on monthly rent. Pay online by UPI through Cashfree Payments and get your receipt at once.</p>
          </div>
          {site.hostels.length === 0 ? <p className="text-slate-600">Our rooms and prices will be here soon.</p> : null}
          {site.hostels.map((h) => (
            <section key={h.id} className="grid gap-5">
              <div>
                <h2 className="text-2xl font-bold">{h.name}</h2>
                <p className="text-slate-600">
                  {HOSTEL_CATEGORY_LABELS[h.category]} {UNIT_TYPE_LABELS[h.unitType]}
                  {h.messEnabled ? ' · Food available' : ''}
                </p>
                {h.address ? <p className="text-slate-600">{h.address}</p> : null}
              </div>
              {h.photos.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {h.photos.map((p) => (
                    // Photos come from our private storage through the API, so next/image cannot resize them.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={p.id}
                      src={`/api/site-photo/${site.slug}/${p.id}`}
                      alt={`${h.name}: ${p.category}`}
                      loading="lazy"
                      className="aspect-[4/3] w-full rounded-2xl bg-slate-100 object-cover"
                    />
                  ))}
                </div>
              ) : null}
              {h.rooms.length > 0 ? (
                <div>
                  <h3 className="mb-3 text-lg font-bold">Book a room</h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {h.rooms.map((r) => {
                      const book = bookLink(h, r);
                      return (
                      <div key={`${roomName(r)}-${String(r.ac)}`} className="flex flex-col rounded-2xl border border-slate-200 p-5">
                        <p className="font-bold">
                          {roomName(r)} · {r.ac ? 'AC' : 'Non-AC'}
                        </p>
                        <p className="mt-1 text-2xl font-extrabold">{formatINR(r.fromRent)}</p>
                        <p className="text-sm text-slate-600">per bed per month, starting price</p>
                        {r.fromCaution > 0 ? <p className="mt-2 text-sm text-slate-600">Refundable caution money from {formatINR(r.fromCaution)}</p> : null}
                        {book ? (
                          <a href={book} target="_blank" rel="noreferrer" className="mt-4 rounded-xl bg-[#1F2266] px-4 py-3 text-center font-bold text-white hover:bg-[#191b55]">
                            Book now
                          </a>
                        ) : null}
                      </div>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    Book now opens WhatsApp. We check that a bed is free, then send you the admission form and payment link.
                  </p>
                </div>
              ) : null}
            </section>
          ))}
          <section className="grid gap-3 rounded-2xl bg-[#EEF1F9] p-6 text-slate-700">
            <h2 className="text-2xl font-bold text-[#16194A]">Online payments</h2>
            <p>
              Residents pay rent, caution money and other hostel charges online with GPay, PhonePe, Paytm or any UPI app. Payments are processed securely by{' '}
              <b>Cashfree Payments</b>, in Indian Rupees (INR). You pay from the link we send you, and the receipt is made once the payment is confirmed.
            </p>
            <p>
              Before you pay, please read our{' '}
              <a className="font-semibold text-[#4F57D6] underline" href={`${base}/terms`}>
                Terms &amp; conditions
              </a>
              ,{' '}
              <a className="font-semibold text-[#4F57D6] underline" href={`${base}/refund`}>
                Refunds &amp; cancellations
              </a>{' '}
              and{' '}
              <a className="font-semibold text-[#4F57D6] underline" href={`${base}/privacy`}>
                Privacy policy
              </a>
              .
            </p>
          </section>
          <section>
            <h2 className="mb-4 text-2xl font-bold">Contact us</h2>
            <ContactDetails site={site} />
          </section>
        </div>
      )}
    </SitePage>
  );
}

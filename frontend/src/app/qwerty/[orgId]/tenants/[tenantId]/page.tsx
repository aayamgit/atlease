'use client';

import { formatINR, formatPhone, type StudentDetailDTO } from '@atlease/shared';
import Link from 'next/link';
import { Suspense, use } from 'react';
import { adminApi } from '@/lib/admin-client';
import { ADMIN_API, ADMIN_PATH } from '@/lib/admin-path';
import { useApi } from '@/lib/client';
import { AdminBrand } from '../../../brand';
import { shortDate } from '../../../display';
import { Photo } from '../../photo';

function Fields({ title, items }: { title: string; items: Record<string, string | null | undefined> }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-4 text-lg font-bold">{title}</h2>
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(items).map(([label, value]) => (
          <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap font-medium">{value || '\u2014'}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function TenantPageContent({ params }: { params: Promise<{ orgId: string; tenantId: string }> }) {
  const { orgId, tenantId } = use(params);
  const { data: t, error, loading } = useApi(() =>
    adminApi.get<StudentDetailDTO>('/v1/platform/organizations/' + orgId + '/tenants/' + tenantId), [orgId, tenantId]);
  const a = t?.permanentAddress;
  const school = t?.institution;
  return (
    <div className="flex-1 bg-[#F5F6FB] text-[#16194A]">
      <header className="bg-[#1F2266] p-4"><div className="mx-auto max-w-5xl"><AdminBrand /></div></header>
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 wrap-anywhere">
        <Link href={ADMIN_PATH + '/' + orgId + '#tenants'} className="font-semibold">&larr; Enrolled tenants</Link>
        {loading ? <p>Loading profile...</p> : error ? <p role="alert">{error.message}</p> : t && (
          <>
            <div className="flex flex-wrap items-center gap-5 rounded-xl bg-[#1F2266] p-5 text-white">
              {t.photoPath && <div className="w-32 text-[#16194A]"><Photo src={ADMIN_API + t.photoPath} alt={t.name} /></div>}
              <div>
                <h1 className="text-2xl font-bold">{t.name}</h1>
                <p className="capitalize text-[#FCD34D]">{t.status.replaceAll('_', ' ')} {t.memberCode}</p>
                <p>{t.hostel?.name} &middot; {t.bedLabel}</p>
              </div>
            </div>
            <Fields title="Tenant information" items={{
              Phone: formatPhone(t.phone), Email: t.email, 'Date of birth': shortDate(t.dob), Gender: t.gender,
              'Permanent address': a && [a.line1, a.line2, a.city, a.district, a.state, a.pincode].filter(Boolean).join(', '),
              'ID proof': t.idProof && t.idProof.type + ' ending ' + t.idProof.last4,
              'Blood group': t.bloodGroup, 'Food preference': t.foodPreference, 'Medical notes': t.medicalNotes,
              'Profile created': shortDate(t.createdAt),
              'Documents on file': t.documents.map((d) => d.kind.replaceAll('_', ' ')).join(', '),
            }} />
            {t.guardians.map((g, index) => (
              <Fields key={index} title={g.isEmergencyContact ? 'Emergency contact' : 'Guardian'} items={{
                Name: g.name, Relationship: g.relation, Phone: formatPhone(g.phone),
                'Alternate phone': g.altPhone, Address: g.address,
              }} />
            ))}
            {school && <Fields title="Institution" items={{
              Name: school.name, Type: school.type, Course: school.course, Year: school.year,
              'Student ID': school.studentId, Phone: school.contactPhone, Address: school.address,
            }} />}
            {t.stays.map((stay) => (
              <Fields key={stay.id} title={stay.id === t.currentStay?.id ? 'Current stay' : 'Previous stay'} items={{
                Status: stay.status, Admission: shortDate(stay.admissionDate), 'Expected checkout': shortDate(stay.expectedCheckoutDate),
                Checkout: shortDate(stay.actualCheckoutDate), 'Monthly rent': formatINR(stay.monthlyRent),
                Deposit: formatINR(stay.cautionMoney), Notes: stay.notes,
              }} />
            ))}
            {t.allocations.map((b) => (
              <Fields key={b.id} title={'Bed ' + b.bedLabel} items={{
                From: shortDate(b.from), To: shortDate(b.to), Type: b.kind, Reason: b.reason,
              }} />
            ))}
          </>
        )}
      </main>
    </div>
  );
}

/** Reading the URL's ids waits for the request, so it sits inside a Suspense boundary. */
export default function TenantPage(props: { params: Promise<{ orgId: string; tenantId: string }> }) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading…</p>}>
      <TenantPageContent {...props} />
    </Suspense>
  );
}

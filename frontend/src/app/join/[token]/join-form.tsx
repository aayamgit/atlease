'use client';

import {
  BLOOD_GROUPS,
  INDIA_DISTRICTS,
  INDIA_STATES,
  INSTITUTION_DETAIL_LABELS,
  INSTITUTION_TYPE_LABELS,
  INSTITUTION_TYPES,
  STUDENT_DOCUMENT_KINDS,
  STUDENT_DOCUMENT_LABELS,
  submitInviteSchema,
  type InstitutionType,
  type PublicInviteDTO,
  type StudentDocumentKind,
  OTP_LENGTH,
} from '@atlease/shared';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/client';
import { InvitePayment } from './payment';

/* ------------------------------------------------------------------ styles */

const input =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#1F2266] focus:ring-2 focus:ring-[#DFE6FC] disabled:bg-slate-100';
const label = 'mb-1.5 block text-sm font-semibold text-slate-700';
const primary =
  'flex-1 rounded-xl bg-[#1F2266] px-4 py-3.5 text-base font-bold text-white hover:bg-[#191b55] disabled:opacity-50';
const secondary =
  'flex-1 rounded-xl border-2 border-[#1F2266] bg-white px-4 py-3 text-base font-bold text-[#1F2266] hover:bg-[#EEF1F9] disabled:opacity-50';

const DOC_HINTS: Record<StudentDocumentKind, string> = {
  student_photo: 'A clear photo of your face',
  guardian_photo: 'Father, mother or guardian',
  student_id_proof: 'Front side, all digits readable',
  guardian_id_proof: 'Father or mother',
  institution_id: 'If you have one',
};

/** The form, one screen at a time. */
const STEPS = ['Personal details', 'Address', 'Work profile', 'Parent & guardian', 'Photos & documents', 'Verify & submit'] as const;
/** One line under each step's heading. */
const STEP_HINTS = [
  'Your name, gender, date of birth and email',
  'Your permanent home address',
  'Your school, coaching, college or office',
  'Who the hostel can call about you',
  'Your photos and ID cards (clear photos, or PDF)',
  'Check your details and confirm with the OTP',
] as const;

/** Which step a field belongs to, by the start of its path ("guardians.0.phone" -> 3). */
function stepOf(path: string): number {
  if (path.startsWith('permanentAddress')) return 1;
  if (path.startsWith('institution')) return 2;
  if (path.startsWith('guardians')) return 3;
  return 0;
}

/* ----------------------------------------------------------------- helpers */

/** Photos are made smaller (longest side 1600 px, JPEG) before upload; PDFs go as they are. */
async function prepareFile(file: File): Promise<Blob> {
  if (file.type === 'application/pdf' || !file.type.startsWith('image/')) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.75));
  return blob ?? file;
}

/** Formats typed digits as DD/MM/YYYY. */
function formatDmy(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** "25/12/2004" -> "2004-12-25"; null when it is not a real date. */
function dmyToIso(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* -------------------------------------------------------------- components */

function Field({ title, error, children, optional }: { title: string; error?: string | undefined; children: ReactNode; optional?: boolean }) {
  return (
    <label className="block">
      <span className={label}>
        {title}
        {optional ? <span className="font-normal text-slate-400"> (optional)</span> : null}
      </span>
      {children}
      {error ? <span className="mt-1 block text-sm text-red-600">{error}</span> : null}
    </label>
  );
}

/** A text box with a list to pick from; anything can still be typed. */
function ListInput({ id, value, onChange, options, placeholder, disabled }: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  placeholder: string;
  disabled?: boolean;
}) {
  return (
    <>
      <input className={input} list={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} />
      <datalist id={id}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}

/* -------------------------------------------------------------------- page */

/** The admission form (and payment after it). Reads the link's token, so the page wraps it in Suspense. */
export default function JoinForm() {
  const { token } = useParams<{ token: string }>();
  const [invite, setInvite] = useState<PublicInviteDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 1. About you
  const [name, setName] = useState('');
  const [gender, setGender] = useState('');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  // 2. Home address
  const [line1, setLine1] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  // 3. School / college / office
  const [orgType, setOrgType] = useState<InstitutionType | ''>('');
  const [orgName, setOrgName] = useState('');
  const [course, setCourse] = useState('');
  const [orgAddress, setOrgAddress] = useState('');
  const [orgPhone, setOrgPhone] = useState('');
  // 4. Parent & local guardian
  const [relation, setRelation] = useState<'father' | 'mother' | 'guardian'>('father');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentPhone2, setParentPhone2] = useState('');
  const [localName, setLocalName] = useState('');
  const [localPhone, setLocalPhone] = useState('');
  const [localAddress, setLocalAddress] = useState('');
  const [medical, setMedical] = useState('');
  // 5. Files
  const [uploaded, setUploaded] = useState<StudentDocumentKind[]>([]);
  const [uploading, setUploading] = useState<StudentDocumentKind | null>(null);

  const [step, setStep] = useState(0);
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<PublicInviteDTO>(`/v1/public/invites/${encodeURIComponent(token)}`)
      .then((data) => {
        setInvite(data);
        setName(data.name);
        setUploaded(data.documents);
      })
      .catch((err: unknown) => setLoadError(err instanceof ApiError ? err.message : 'This link could not be opened.'));
  }, [token]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  const upload = async (kind: StudentDocumentKind, file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    setError(null);
    try {
      const blob = await prepareFile(file);
      if (blob.size > 5 * 1024 * 1024) throw new Error('This file is over 5 MB. Please choose a smaller one.');
      const res = await fetch(`/api/join/${encodeURIComponent(token)}/documents?kind=${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': blob.type || file.type },
        body: blob,
      });
      const json = (await res.json().catch(() => null)) as { data?: { documents: StudentDocumentKind[] }; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? 'Upload failed. Please try again.');
      setUploaded(json?.data?.documents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(null);
    }
  };

  /** The form as the API expects it. Empty optional parts are left out. */
  const build = () => {
    const guardians = [];
    if (parentName.trim() || parentPhone.trim()) {
      guardians.push({
        name: parentName,
        relation,
        phone: parentPhone,
        ...(parentPhone2.trim() ? { altPhone: parentPhone2 } : {}),
        isEmergencyContact: true,
      });
    }
    if (localName.trim() || localPhone.trim()) {
      guardians.push({
        name: localName,
        relation: 'local_guardian',
        phone: localPhone,
        ...(localAddress.trim() ? { address: localAddress } : {}),
      });
    }
    const anyAddress = line1.trim() || city.trim() || state || district || pincode.trim();
    const anyOrg = orgType || orgName.trim() || course.trim() || orgAddress.trim() || orgPhone.trim();
    const detailAsked = orgType ? INSTITUTION_DETAIL_LABELS[orgType] !== null : true;
    return {
      code: code || '000000',
      student: {
        name,
        gender: gender || undefined,
        ...(dob.trim() ? { dob: dmyToIso(dob) ?? dob.trim() } : {}),
        ...(email.trim() ? { email } : {}),
        ...(bloodGroup ? { bloodGroup } : {}),
        ...(anyAddress ? { permanentAddress: { line1, ...(district ? { district } : {}), city, state, pincode } } : {}),
        ...(anyOrg
          ? {
              institution: {
                ...(orgType ? { type: orgType } : {}),
                name: orgName,
                ...(detailAsked && course.trim() ? { course } : {}),
                ...(orgAddress.trim() ? { address: orgAddress } : {}),
                ...(orgPhone.trim() ? { contactPhone: orgPhone } : {}),
              },
            }
          : {}),
        guardians,
        ...(medical.trim() ? { medicalNotes: medical } : {}),
      },
    };
  };

  /** All problems in the form, keyed by field path. */
  const problems = (): Record<string, string> => {
    const next: Record<string, string> = {};
    const parsed = submitInviteSchema.safeParse(build());
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.map(String).join('.').replace(/^student\./, '');
        if (key !== 'code') next[key] ??= issue.message;
      }
    }
    if (!gender) next.gender = 'Choose one';
    if (dob.trim() && !dmyToIso(dob)) next.dob = 'Enter the date as DD/MM/YYYY';
    if (!parentName.trim()) next['guardians.0.name'] ??= 'Enter your parent’s name';
    if (!parentPhone.trim()) next['guardians.0.phone'] ??= 'Enter your parent’s mobile number';
    return next;
  };

  /** Next: only this step's fields have to be right to move on. */
  const next = () => {
    const all = problems();
    const here = Object.fromEntries(Object.entries(all).filter(([path]) => stepOf(path) === step));
    setErrors(here);
    if (Object.keys(here).length > 0 && step <= 3) {
      setError('Please fix the highlighted fields.');
      return;
    }
    setError(null);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const sendOtp = async () => {
    const all = problems();
    if (Object.keys(all).length > 0) {
      // Go back to the first step with a problem.
      const first = Math.min(...Object.keys(all).map(stepOf));
      setErrors(all);
      setStep(first);
      setError('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/v1/public/invites/${encodeURIComponent(token)}/otp`);
      setOtpSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the OTP. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (code.length !== OTP_LENGTH) {
      setError(`Enter the ${OTP_LENGTH}-digit OTP`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ hostelName: string }>(`/v1/public/invites/${encodeURIComponent(token)}/submit`, build());
      setDone(result.hostelName);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------------------------------------- render */

  const shell = (children: ReactNode) => (
    <main className="min-h-screen bg-[#EEF1F9]">
      <header className="rounded-b-[28px] bg-[#1F2266] px-5 pb-6 pt-6 text-white">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="atLease" className="h-7 w-6 object-contain" />
          <span className="text-xl font-semibold">Admission form</span>
        </div>
      </header>
      <div className="mx-auto grid max-w-2xl gap-4 px-4 py-5">{children}</div>
    </main>
  );

  if (loadError) {
    return shell(
      <div className="rounded-2xl bg-white p-6 text-center">
        <p className="text-lg font-bold text-[#16194A]">This link cannot be opened</p>
        <p className="mt-2 text-slate-600">{loadError}</p>
      </div>,
    );
  }
  if (!invite) return shell(<p className="py-10 text-center text-slate-500">Loading…</p>);

  if (done || invite.status === 'submitted') {
    // The form is in: the same link now takes the first payment, online or in cash.
    return shell(
      <>
        <div className="rounded-2xl bg-white p-5 text-center">
          <p className="text-3xl">✅</p>
          <p className="mt-2 text-lg font-bold text-[#16194A]">Form submitted</p>
          <p className="mt-1 text-slate-600">
            {invite.formOnly
              ? `Thank you! Your details for bed ${invite.bedLabel} at ${done ?? invite.hostel.name} are saved. There is nothing to pay here.`
              : `Welcome to ${done ?? invite.hostel.name}! Your bed ${invite.bedLabel} is booked from ${longDate(invite.admissionDate)}.`}{' '}
            You can log in to the atLease app with your mobile number.
          </p>
        </div>
        {invite.formOnly ? null : (
          <>
        <div>
          <p className="text-xs font-bold tracking-wider text-[#1F2266]">LAST STEP</p>
          <h2 className="mt-1 text-2xl font-bold text-[#16194A]">Payment</h2>
          <p className="mt-0.5 text-sm text-slate-500">Pay online, or in cash to the hostel (confirmed with an OTP).</p>
        </div>
        <InvitePayment base={`/v1/public/invites/${encodeURIComponent(token)}/payment`} />
          </>
        )}
      </>,
    );
  }
  if (invite.status !== 'pending') {
    return shell(
      <div className="rounded-2xl bg-white p-6 text-center">
        <p className="text-lg font-bold text-[#16194A]">This link has expired</p>
        <p className="mt-2 text-slate-600">Please ask {invite.hostel.name} to send you a new link.</p>
      </div>,
    );
  }

  const districts = state ? (INDIA_DISTRICTS[state] ?? []) : [];
  const detailLabel = orgType ? INSTITUTION_DETAIL_LABELS[orgType] : null;
  const last = step === STEPS.length - 1;

  return shell(
    <>
      <div className="rounded-2xl bg-[#2F49B8] p-5 text-white">
        <p className="text-sm text-white/80">Hi {invite.name}, your bed is reserved at</p>
        <p className="mt-1 text-2xl font-bold">{invite.hostel.name}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-[#FCD34D] px-3 py-1 font-bold text-[#1F2266]">Bed {invite.bedLabel}</span>
          <span className="rounded-full bg-white/15 px-3 py-1">From {longDate(invite.admissionDate)}</span>
          {invite.hostel.city ? <span className="rounded-full bg-white/15 px-3 py-1">{invite.hostel.city}</span> : null}
        </div>
      </div>

      {/* Progress */}
      <div>
        <p className="text-xs font-bold tracking-wider text-[#1F2266]">
          STEP {step + 1} OF {STEPS.length}
        </p>
        <h2 className="mt-1 text-2xl font-bold text-[#16194A]">{STEPS[step]}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{STEP_HINTS[step]}</p>
        <div className="mt-3 flex gap-1.5">
          {STEPS.map((s, i) => (
            <div key={s} className={`h-2 flex-1 rounded-full ${i <= step ? 'bg-[#1F2266]' : 'bg-slate-300'}`} />
          ))}
        </div>
      </div>

      <section className="grid gap-4 rounded-2xl bg-white p-5 shadow-[0_6px_20px_rgba(31,34,102,0.07)]">
        {step === 0 ? (
          <>
            <Field title="Full name" error={errors.name}>
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </Field>
            <Field title="Gender" error={errors.gender}>
              <div className="flex gap-2">
                {(['male', 'female', 'other'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGender(g)}
                    className={`flex-1 rounded-xl border-2 px-3 py-2.5 font-semibold capitalize ${
                      gender === g ? 'border-[#1F2266] bg-[#DFE6FC] text-[#1F2266]' : 'border-slate-300 bg-white text-slate-600'
                    }`}>
                    {g}
                  </button>
                ))}
              </div>
            </Field>
            <Field title="Date of birth" error={errors.dob} optional>
              <input className={input} inputMode="numeric" maxLength={10} placeholder="DD/MM/YYYY" value={dob} onChange={(e) => setDob(formatDmy(e.target.value))} />
            </Field>
            <Field title="Email" error={errors.email} optional>
              <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" />
            </Field>
            <Field title="Blood group" optional>
              <select className={input} value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)}>
                <option value="">Choose</option>
                {BLOOD_GROUPS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <Field title="House, street, area" error={errors['permanentAddress.line1']}>
              <input className={input} value={line1} onChange={(e) => setLine1(e.target.value)} autoComplete="street-address" />
            </Field>
            <Field title="State" error={errors['permanentAddress.state']}>
              <select
                className={input}
                value={state}
                onChange={(e) => {
                  setState(e.target.value);
                  setDistrict('');
                }}>
                <option value="">Choose state</option>
                {INDIA_STATES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field title="District" error={errors['permanentAddress.district']}>
              <ListInput id="districts" value={district} onChange={setDistrict} options={districts} placeholder={state ? 'Choose or type' : 'Choose a state first'} disabled={!state} />
            </Field>
            <Field title="City / town" error={errors['permanentAddress.city']}>
              <input className={input} value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Indore" maxLength={80} />
            </Field>
            <Field title="Pincode" error={errors['permanentAddress.pincode']}>
              <input className={input} inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Field title="You study or work at" error={errors['institution.type']} optional>
              <div className="flex flex-wrap gap-2">
                {INSTITUTION_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrgType(t)}
                    className={`rounded-xl border-2 px-4 py-2.5 font-semibold ${
                      orgType === t ? 'border-[#1F2266] bg-[#DFE6FC] text-[#1F2266]' : 'border-slate-300 bg-white text-slate-600'
                    }`}>
                    {INSTITUTION_TYPE_LABELS[t]}
                  </button>
                ))}
              </div>
            </Field>
            {orgType ? (
              <>
                <Field title={`${INSTITUTION_TYPE_LABELS[orgType]} name`} error={errors['institution.name']}>
                  <input className={input} value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </Field>
                {detailLabel ? (
                  <Field title={detailLabel} error={errors['institution.course']} optional>
                    <input className={input} value={course} onChange={(e) => setCourse(e.target.value)} />
                  </Field>
                ) : null}
                <Field title="Address" error={errors['institution.address']} optional>
                  <input className={input} value={orgAddress} onChange={(e) => setOrgAddress(e.target.value)} />
                </Field>
                <Field title="Contact number" error={errors['institution.contactPhone']} optional>
                  <input className={input} type="tel" value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} />
                </Field>
              </>
            ) : (
              <p className="text-sm text-slate-500">Choose one above, or tap Next to skip.</p>
            )}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <p className="font-bold text-[#16194A]">Parent</p>
            <div className="flex gap-2">
              {(['father', 'mother', 'guardian'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRelation(r)}
                  className={`flex-1 rounded-xl border-2 px-3 py-2 font-semibold capitalize ${
                    relation === r ? 'border-[#1F2266] bg-[#DFE6FC] text-[#1F2266]' : 'border-slate-300 bg-white text-slate-600'
                  }`}>
                  {r}
                </button>
              ))}
            </div>
            <Field title="Name" error={errors['guardians.0.name']}>
              <input className={input} value={parentName} onChange={(e) => setParentName(e.target.value)} />
            </Field>
            <Field title="Mobile number" error={errors['guardians.0.phone']}>
              <input className={input} type="tel" value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} />
            </Field>
            <Field title="Second number" error={errors['guardians.0.altPhone']} optional>
              <input className={input} type="tel" value={parentPhone2} onChange={(e) => setParentPhone2(e.target.value)} />
            </Field>

            <p className="mt-2 font-bold text-[#16194A]">
              Local guardian <span className="font-normal text-slate-400">(optional)</span>
            </p>
            <Field title="Name" error={errors['guardians.1.name']}>
              <input className={input} value={localName} onChange={(e) => setLocalName(e.target.value)} />
            </Field>
            <Field title="Mobile number" error={errors['guardians.1.phone']}>
              <input className={input} type="tel" value={localPhone} onChange={(e) => setLocalPhone(e.target.value)} />
            </Field>
            <Field title="Address" optional>
              <input className={input} value={localAddress} onChange={(e) => setLocalAddress(e.target.value)} />
            </Field>
            <Field title="Medical conditions or allergies" optional>
              <textarea className={input} rows={2} value={medical} onChange={(e) => setMedical(e.target.value)} />
            </Field>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <p className="text-sm text-slate-500">Photos or PDFs, up to 5 MB each. Tap to choose; they upload right away.</p>
            {STUDENT_DOCUMENT_KINDS.map((kind) => {
              const isDone = uploaded.includes(kind);
              return (
                <label
                  key={kind}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed p-3.5 ${
                    isDone ? 'border-green-500 bg-green-50' : 'border-slate-300 bg-slate-50 hover:border-[#1F2266]'
                  }`}>
                  <span className="text-2xl">{isDone ? '✅' : '📎'}</span>
                  <span className="flex-1">
                    <span className="block font-semibold text-[#16194A]">
                      {STUDENT_DOCUMENT_LABELS[kind]}
                      {kind === 'institution_id' ? <span className="font-normal text-slate-400"> (optional)</span> : null}
                    </span>
                    <span className="block text-sm text-slate-500">
                      {uploading === kind ? 'Uploading…' : isDone ? 'Uploaded · tap to replace' : DOC_HINTS[kind]}
                    </span>
                  </span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    disabled={uploading !== null}
                    onChange={(e) => {
                      void upload(kind, e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              );
            })}
          </>
        ) : null}

        {last ? (
          !otpSent ? (
            <>
              <p className="text-slate-700">
                Check your details, then we send an OTP to <b>{invite.phoneMasked}</b> to make sure it is you.
              </p>
              <ul className="grid gap-1 text-sm text-slate-600">
                <li>• {name} · {gender || 'gender not chosen'}</li>
                {state ? <li>• {[city, district, state].filter(Boolean).join(', ')}</li> : null}
                {orgType ? <li>• {INSTITUTION_TYPE_LABELS[orgType]}: {orgName}</li> : null}
                {parentName ? <li>• {relation}: {parentName} · {parentPhone}</li> : null}
                <li>• {uploaded.length} of {STUDENT_DOCUMENT_KINDS.length} documents uploaded</li>
              </ul>
            </>
          ) : (
            <>
              <p className="text-slate-700">Enter the {OTP_LENGTH}-digit OTP sent by SMS to {invite.phoneMasked}.</p>
              <input
                className={`${input} text-center text-2xl tracking-[0.5em]`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={OTP_LENGTH}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder={'•'.repeat(OTP_LENGTH)}
                autoFocus
              />
            </>
          )
        ) : null}
      </section>

      {error ? <p className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p> : null}

      <div className="sticky bottom-0 -mx-4 flex gap-3 bg-[#EEF1F9]/95 px-4 py-3 backdrop-blur">
        {step > 0 ? (
          <button type="button" className={secondary} disabled={busy} onClick={() => (otpSent ? setOtpSent(false) : setStep((s) => s - 1))}>
            Back
          </button>
        ) : null}
        {!last ? (
          <button type="button" className={primary} disabled={uploading !== null} onClick={next}>
            Next
          </button>
        ) : !otpSent ? (
          <button type="button" className={primary} disabled={busy || uploading !== null} onClick={() => void sendOtp()}>
            {busy ? 'Sending OTP…' : 'Send OTP'}
          </button>
        ) : (
          <button type="button" className={primary} disabled={busy} onClick={() => void submit()}>
            {busy ? 'Submitting…' : 'Submit form'}
          </button>
        )}
      </div>
    </>,
  );
}

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AdminBrand } from '../pubhhpv4fw/brand';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_PATH } from '@/lib/admin-path';
import { useApi } from '@/lib/client';

/**
 * Super admin: make WhatsApp templates and send them to Meta for review, see their status, test
 * an approved one on a phone, delete one. Talks to /v1/platform/whatsapp on the API.
 */

type Button =
  | { type: 'URL'; text: string; url: string; example?: string }
  | { type: 'QUICK_REPLY'; text: string }
  | { type: 'PHONE_NUMBER'; text: string; phone: string };

type Form = {
  name: string;
  language: string;
  category: 'UTILITY' | 'MARKETING';
  header: string;
  body: string;
  bodyExamples: string[];
  footer: string;
  buttons: Button[];
};

type MetaComponent = {
  type: string;
  format?: string;
  text?: string;
  buttons?: { type: string; text?: string; url?: string; phone_number?: string }[];
};
type Template = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  rejectedReason: string | null;
  components: MetaComponent[];
};

const EMPTY: Form = { name: '', language: 'en', category: 'UTILITY', header: '', body: '', bodyExamples: [], footer: '', buttons: [] };
const SITE = 'https://www.atlease.co.in';

/** The three templates the Atlease app sends. Same names and variable order as the API code. */
const PRESETS: { label: string; form: Form }[] = [
  {
    label: 'Admission form link',
    form: {
      ...EMPTY,
      name: 'admission_form_link',
      body: 'Hi {{1}}, your bed at {{2}} is reserved. Please fill your admission form using the button below to complete your joining.',
      bodyExamples: ['Ravi', 'Atlease PG'],
      buttons: [{ type: 'URL', text: 'Fill admission form', url: `${SITE}/join/{{1}}`, example: 'abc123xyz' }],
    },
  },
  {
    label: 'Rent reminder',
    form: {
      ...EMPTY,
      name: 'payment_reminder',
      body: 'Hello {{1}}, this is a reminder from {{2}}. Your rent for {{3}} of Rs {{4}} is due. Please pay using the button below. Ignore this message if you have already paid.',
      bodyExamples: ['Ravi', 'Atlease PG', 'January 2027', '6,000'],
      buttons: [{ type: 'URL', text: 'Pay rent', url: `${SITE}/pay/{{1}}`, example: 'abc123xyz' }],
    },
  },
  {
    label: 'Payment received',
    form: {
      ...EMPTY,
      name: 'paymnt_cofrm',
      body: 'Hi {{1}}, we have received your payment at {{2}}.\n\nAmount: Rs {{3}}\nFor: {{4}}\nReceipt no: {{5}}\n\nTap the button below to download your receipt. Thank you!',
      bodyExamples: ['Ravi', 'Atlease PG', '6,000', 'January 2027', 'RCP-0001'],
      buttons: [{ type: 'URL', text: 'Download receipt', url: `${SITE}/r/{{1}}`, example: 'Ab12Cd34Ef56Gh78' }],
    },
  },
];

const variablesOf = (text: string) => [...new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
const fill = (text: string, values: string[]) => text.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n) => values[Number(n) - 1] || all);

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-600';
const label = 'mb-1 block text-xs font-semibold text-slate-600';

const STATUS_STYLE: Record<string, string> = {
  APPROVED: 'bg-emerald-100 text-emerald-800',
  PENDING: 'bg-amber-100 text-amber-800',
  IN_APPEAL: 'bg-amber-100 text-amber-800',
  REJECTED: 'bg-red-100 text-red-800',
  PAUSED: 'bg-orange-100 text-orange-800',
  DISABLED: 'bg-slate-200 text-slate-700',
};

function Preview({ form }: { form: Form }) {
  return (
    <div className="rounded-2xl bg-[#E5DDD5] p-4">
      <div className="max-w-sm rounded-lg rounded-tl-none bg-white p-3 text-sm shadow-sm">
        {form.header && <p className="mb-1 font-bold">{form.header}</p>}
        <p className="whitespace-pre-wrap">{form.body ? fill(form.body, form.bodyExamples) : <span className="text-slate-400">Message text will show here</span>}</p>
        {form.footer && <p className="mt-1 text-xs text-slate-500">{form.footer}</p>}
        {form.buttons.length > 0 && (
          <div className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {form.buttons.map((b, i) => (
              <p key={i} className="py-2 text-center font-medium text-sky-600">
                {b.type === 'URL' ? '↗ ' : b.type === 'PHONE_NUMBER' ? '✆ ' : '↩ '}
                {b.text || 'Button'}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TemplateForm({ form, setForm, onCreated }: { form: Form; setForm: (f: Form) => void; onCreated: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const vars = variablesOf(form.body);

  const setBody = (body: string) => {
    const count = variablesOf(body).length;
    setForm({ ...form, body, bodyExamples: Array.from({ length: count }, (_, i) => form.bodyExamples[i] ?? '') });
  };
  const setButton = (i: number, b: Button) => setForm({ ...form, buttons: form.buttons.map((x, j) => (j === i ? b : x)) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const created = await api.post<{ status: string }>('/v1/platform/whatsapp/templates', {
        ...form,
        header: form.header || undefined,
        footer: form.footer || undefined,
      });
      setMessage({ ok: true, text: `Sent to Meta. Status: ${created.status}. Approval usually takes a few minutes.` });
      onCreated();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-bold">New template</h2>
        {PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => { setForm(p.form); setMessage(null); }}
            className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
            {p.label}
          </button>
        ))}
        <button type="button" onClick={() => { setForm(EMPTY); setMessage(null); }} className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold hover:bg-slate-50">
          Clear
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label className={label} htmlFor="t-name">Name (small letters, numbers, _)</label>
          <input id="t-name" className={input} required value={form.name} placeholder="payment_reminder"
            onChange={(e) => setForm({ ...form, name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
        </div>
        <div>
          <label className={label} htmlFor="t-cat">Category</label>
          <select id="t-cat" className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as Form['category'] })}>
            <option value="UTILITY">Utility (rent, receipts, forms)</option>
            <option value="MARKETING">Marketing (offers)</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="t-lang">Language</label>
          <select id="t-lang" className={input} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
            <option value="en">English (en)</option>
            <option value="en_US">English US (en_US)</option>
            <option value="hi">Hindi (hi)</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="t-header">Header (optional)</label>
          <input id="t-header" className={input} maxLength={60} value={form.header} onChange={(e) => setForm({ ...form, header: e.target.value })} />
        </div>
      </div>

      <div>
        <label className={label} htmlFor="t-body">Message text. Use {'{{1}}'}, {'{{2}}'}… for values that change</label>
        <textarea id="t-body" className={`${input} min-h-32`} required maxLength={1024} value={form.body} onChange={(e) => setBody(e.target.value)}
          placeholder="Hello {{1}}, your rent of Rs {{2}} is due." />
        <p className="mt-1 text-right text-xs text-slate-500">{form.body.length}/1024</p>
      </div>

      {vars.length > 0 && (
        <div>
          <p className={label}>Sample values (Meta needs them to review)</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {vars.map((v, i) => (
              <div key={v} className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-xs font-mono text-slate-500">{`{{${v}}}`}</span>
                <input className={input} required value={form.bodyExamples[i] ?? ''} aria-label={`Sample for {{${v}}}`}
                  onChange={(e) => setForm({ ...form, bodyExamples: form.bodyExamples.map((x, j) => (j === i ? e.target.value : x)) })} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <label className={label} htmlFor="t-footer">Footer (optional)</label>
        <input id="t-footer" className={input} maxLength={60} value={form.footer} onChange={(e) => setForm({ ...form, footer: e.target.value })} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <p className={`${label} mb-0 mr-auto`}>Buttons</p>
          {form.buttons.length < 3 && (
            <>
              <button type="button" className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
                onClick={() => setForm({ ...form, buttons: [...form.buttons, { type: 'URL', text: '', url: `${SITE}/`, example: '' }] })}>+ Link</button>
              <button type="button" className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
                onClick={() => setForm({ ...form, buttons: [...form.buttons, { type: 'QUICK_REPLY', text: '' }] })}>+ Quick reply</button>
              <button type="button" className="rounded-lg border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50"
                onClick={() => setForm({ ...form, buttons: [...form.buttons, { type: 'PHONE_NUMBER', text: '', phone: '+91' }] })}>+ Call</button>
            </>
          )}
        </div>
        {form.buttons.map((b, i) => (
          <div key={i} className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[8rem_1fr_auto]">
            <input className={input} required maxLength={25} placeholder="Button text" value={b.text} aria-label="Button text"
              onChange={(e) => setButton(i, { ...b, text: e.target.value })} />
            {b.type === 'URL' && (
              <div className="flex flex-col gap-2">
                <input className={input} required value={b.url} aria-label="Link" placeholder={`${SITE}/pay/{{1}}`}
                  onChange={(e) => setButton(i, { ...b, url: e.target.value })} />
                {b.url.includes('{{') && (
                  <input className={input} required value={b.example ?? ''} aria-label="Sample for {{1}} in the link" placeholder="Sample for {{1}} in the link, e.g. abc123"
                    onChange={(e) => setButton(i, { ...b, example: e.target.value })} />
                )}
              </div>
            )}
            {b.type === 'PHONE_NUMBER' && (
              <input className={input} required value={b.phone} aria-label="Phone number" onChange={(e) => setButton(i, { ...b, phone: e.target.value })} />
            )}
            {b.type === 'QUICK_REPLY' && <span className="self-center text-xs text-slate-500">Quick reply</span>}
            <button type="button" onClick={() => setForm({ ...form, buttons: form.buttons.filter((_, j) => j !== i) })}
              className="self-start rounded-lg px-2 py-2 text-xs font-semibold text-red-700 hover:bg-red-50">Remove</button>
          </div>
        ))}
        <p className="text-xs text-slate-500">For a link that changes per tenant, end it with {'{{1}}'}, like {SITE}/pay/{'{{1}}'}.</p>
      </div>

      <div>
        <p className={label}>Preview</p>
        <Preview form={form} />
      </div>

      {message && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}
      <button disabled={busy} className="rounded-lg bg-[#1F2266] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2b2f85] disabled:opacity-60">
        {busy ? 'Sending to Meta…' : 'Submit to Meta for approval'}
      </button>
    </form>
  );
}

function TestSend({ t }: { t: Template }) {
  const body = t.components.find((c) => c.type === 'BODY')?.text ?? '';
  const vars = variablesOf(body);
  const hasLink = (t.components.find((c) => c.type === 'BUTTONS')?.buttons ?? []).some((b) => b.type === 'URL' && b.url?.includes('{{'));
  const [phone, setPhone] = useState('');
  const [params, setParams] = useState<string[]>(vars.map(() => ''));
  const [buttonParam, setButtonParam] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.post('/v1/platform/whatsapp/test', { name: t.name, language: t.language, phone, params, buttonParam: hasLink ? buttonParam : undefined });
      setMessage({ ok: true, text: 'Meta accepted it. Check the phone.' });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="mt-3 flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
      <input className={input} required inputMode="tel" placeholder="Mobile number, e.g. 9876543210" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Mobile number" />
      {vars.map((v, i) => (
        <input key={v} className={input} required placeholder={`Value for {{${v}}}`} aria-label={`Value for {{${v}}}`} value={params[i] ?? ''}
          onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
      ))}
      {hasLink && (
        <input className={input} required placeholder="End of the link ({{1}} in the button URL)" aria-label="Link button value" value={buttonParam} onChange={(e) => setButtonParam(e.target.value)} />
      )}
      {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
      <button disabled={busy} className="self-start rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
        {busy ? 'Sending…' : 'Send test'}
      </button>
    </form>
  );
}

function TemplateRow({ t, onCopy, onDeleted }: { t: Template; onCopy: (f: Form) => void; onDeleted: () => void }) {
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const body = t.components.find((c) => c.type === 'BODY')?.text ?? '';

  function copy() {
    const header = t.components.find((c) => c.type === 'HEADER' && c.format === 'TEXT')?.text ?? '';
    const footer = t.components.find((c) => c.type === 'FOOTER')?.text ?? '';
    const buttons: Button[] = (t.components.find((c) => c.type === 'BUTTONS')?.buttons ?? []).flatMap((b): Button[] => {
      if (b.type === 'URL') return [{ type: 'URL', text: b.text ?? '', url: b.url ?? '', example: '' }];
      if (b.type === 'QUICK_REPLY') return [{ type: 'QUICK_REPLY', text: b.text ?? '' }];
      if (b.type === 'PHONE_NUMBER') return [{ type: 'PHONE_NUMBER', text: b.text ?? '', phone: b.phone_number ?? '' }];
      return [];
    });
    const category = t.category === 'MARKETING' ? 'MARKETING' : 'UTILITY';
    onCopy({ name: `${t.name}_v2`, language: t.language, category, header, body, bodyExamples: variablesOf(body).map(() => ''), footer, buttons });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function remove() {
    if (!window.confirm(`Delete template "${t.name}" from Meta? Every language of this name goes.`)) return;
    setError('');
    try {
      await api.delete(`/v1/platform/whatsapp/templates?name=${encodeURIComponent(t.name)}`);
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <li className="border-b border-slate-100 p-4 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto font-mono text-sm font-semibold wrap-anywhere">{t.name}</p>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{t.language}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize">{t.category.toLowerCase()}</span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[t.status] ?? 'bg-slate-100'}`}>{t.status}</span>
      </div>
      <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">{body}</p>
      {t.rejectedReason && <p className="mt-1 text-xs font-semibold text-red-700">Rejected: {t.rejectedReason}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      <div className="mt-2 flex gap-3 text-xs font-semibold">
        {t.status === 'APPROVED' && (
          <button onClick={() => setTesting(!testing)} className="text-emerald-700 hover:underline">{testing ? 'Close test' : 'Send test'}</button>
        )}
        <button onClick={copy} className="text-indigo-700 hover:underline">Copy to form</button>
        <button onClick={remove} className="text-red-700 hover:underline">Delete</button>
      </div>
      {testing && <TestSend t={t} />}
    </li>
  );
}

export default function WabaTemplatePage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const list = useApi(() => api.get<Template[]>('/v1/platform/whatsapp/templates'), []);

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[#F5F6FB] text-[#16194A] [&_button:enabled]:cursor-pointer">
      <header className="bg-[#1F2266] text-white">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4 sm:px-6">
          <AdminBrand />
          <Link href="/wachat" className="ml-auto rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">WhatsApp chat</Link>
          <Link href={ADMIN_PATH} className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">Back to admin</Link>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-2 lg:col-span-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">WhatsApp templates</h1>
          <p className="text-sm text-slate-600">Make a template here and it goes straight to Meta for approval. Approved ones can be tested on any number.</p>
        </div>

        <TemplateForm form={form} setForm={setForm} onCreated={list.reload} />

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-200 p-4">
            <h2 className="mr-auto text-lg font-bold">On Meta {list.data && <span className="ml-1 rounded-full bg-indigo-50 px-2 py-1 text-sm">{list.data.length}</span>}</h2>
            <button onClick={list.reload} className="rounded-lg bg-[#FCD34D] px-3 py-1.5 text-sm font-semibold hover:bg-amber-300">Refresh</button>
          </div>
          {list.error && <p role="alert" className="p-4 text-sm text-red-700">{list.error.message}</p>}
          {!list.data && !list.error && <p className="p-4 text-sm text-slate-500">Loading templates…</p>}
          {list.data?.length === 0 && <p className="p-4 text-sm text-slate-500">No templates yet.</p>}
          <ul>
            {list.data?.map((t) => <TemplateRow key={t.id} t={t} onCopy={setForm} onDeleted={list.reload} />)}
          </ul>
        </section>
      </main>
    </div>
  );
}

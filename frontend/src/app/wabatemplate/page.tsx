'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AdminBrand } from '../qwerty/brand';
import { WhatsAppFileField, type UploadedFile } from '@/components/whatsapp-file-field';
import { adminApi as api } from '@/lib/admin-client';
import { ADMIN_PATH } from '@/lib/admin-path';
import { useApi } from '@/lib/client';
import { BulkSend } from './bulk-send';
import { saveDraft, useDraft } from './draft';
import { input, Preview, TemplateForm } from './template-form';
import { bodyOf, canEdit, canSend, EMPTY, fitsForm, headerFileOf, hasLinkVariable, languageName, partOf, sendPayload, toForm, variablesOf, type Form, type Template } from './templates';

/**
 * Super admin: every WhatsApp template on Meta in a table, with view, test, code, copy, edit and
 * delete. Creating and editing open on their own screen. Talks to /v1/platform/whatsapp on the API.
 */

const STATUS_STYLE: Record<string, string> = {
  APPROVED: 'bg-emerald-700 text-white',
  PENDING: 'bg-amber-100 text-amber-800',
  IN_APPEAL: 'bg-amber-100 text-amber-800',
  REJECTED: 'bg-red-100 text-red-800',
  PAUSED: 'bg-orange-100 text-orange-800',
  DISABLED: 'bg-slate-200 text-slate-700',
};

/** Line icons, 24x24. */
const ICONS = {
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  filter: 'M3 5h18l-7 8v6l-4 2v-8L3 5Z',
  refresh: 'M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 20v-5.5h-5.5',
  view: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  send: 'M21 3 3 10.5l7 3.5 3.5 7L21 3ZM10 14 21 3',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6',
  copy: 'M9 9h11v11H9V9ZM5 15H4V4h11v1',
  edit: 'M11 5H4v15h15v-7M18.5 3.5a2.1 2.1 0 0 1 3 3L12 16l-4 1 1-4 9.5-9.5Z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3.5a4 4 0 0 1 0 7.5m2 3.5a5 5 0 0 1 4 4.5v2',
  text: 'M6 3h8l5 5v13H6V3Zm8 0v5h5M9 13h7m-7 4h7',
  media: 'M3 5h18v14H3V5Zm0 11 5-5 4 4 3-3 6 6M15.5 9.5h.01',
} as const;

function Icon({ name, className = 'size-5' }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function RowAction({ icon, name, onClick, disabled, why }: { icon: keyof typeof ICONS; name: string; onClick: () => void; disabled?: boolean; why?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={name} title={disabled && why ? why : name}
      className="rounded p-2 text-slate-600 enabled:hover:bg-slate-200 enabled:hover:text-slate-900 disabled:opacity-30">
      <Icon name={icon} />
    </button>
  );
}

const openModal = (el: HTMLDialogElement | null) => {
  if (el && !el.open) el.showModal();
};

function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog ref={openModal} onClose={onClose} aria-label={title}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg ${wide ? 'max-w-3xl' : 'max-w-lg'} bg-white p-0 text-[#16194A] shadow-xl backdrop:bg-black/50`}>
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        <h2 className="mr-auto font-bold wrap-anywhere">{title}</h2>
        <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1 text-sm font-semibold hover:bg-slate-50">Close</button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

function TestSend({ t }: { t: Template }) {
  const vars = variablesOf(bodyOf(t));
  const hasLink = hasLinkVariable(t);
  const headerFile = headerFileOf(t);
  const [media, setMedia] = useState<UploadedFile | null>(null);
  const [phone, setPhone] = useState('');
  // Starts with the samples the template was reviewed with.
  const form = toForm(t);
  const link = form.buttons.find((b) => b.type === 'URL' && b.url.includes('{{'));
  const [params, setParams] = useState<string[]>(form.bodyExamples);
  const [buttonParam, setButtonParam] = useState((link?.type === 'URL' && link.example) || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api.post('/v1/platform/whatsapp/test', { name: t.name, language: t.language, phone, params, buttonParam: hasLink ? buttonParam : undefined, media: media ? { id: media.id, fileName: media.fileName } : undefined });
      setMessage({ ok: true, text: 'Meta accepted it. Check the phone.' });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
    <div className="sm:sticky sm:top-0 sm:order-2">
      <Preview form={{ ...form, bodyExamples: params, ...(media && { headerUrl: media.localUrl, headerFileName: media.fileName }) }} />
    </div>
    <form onSubmit={send} className="flex min-w-0 flex-col gap-2">
      <input className={input} required inputMode="tel" placeholder="Mobile number, e.g. 9876543210" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Mobile number" />
      {headerFile && <WhatsAppFileField format={headerFile} use="send" saved={Boolean(form.headerUrl)} fileName={media?.fileName ?? ''} onUploaded={setMedia} />}
      {vars.map((v, i) => (
        <label key={v} className="flex items-center gap-2">
          <span className="w-10 shrink-0 font-mono text-xs text-slate-600">{`{{${v}}}`}</span>
          <input className={input} required placeholder={`Value for {{${v}}}`} value={params[i] ?? ''}
            onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
        </label>
      ))}
      {hasLink && (
        <label className="text-xs text-slate-600">
          End of the button link
          <input className={`${input} mt-1 text-[#16194A]`} required value={buttonParam} onChange={(e) => setButtonParam(e.target.value)} />
          {link?.type === 'URL' && <span className="mt-1 block break-all">{link.url.replace(/\{\{\s*\d+\s*\}\}/, buttonParam || '{{1}}')}</span>}
        </label>
      )}
      {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
      <button disabled={busy || (headerFile !== null && !media && !form.headerUrl)} className="self-start rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
        {busy ? 'Sending…' : 'Send test'}
      </button>
    </form>
    </div>
  );
}

function CodeView({ t }: { t: Template }) {
  const code = JSON.stringify(sendPayload(t), null, 2);
  const [note, setNote] = useState('');
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-600">What a program sends to Meta to use this template.</p>
      <pre className="overflow-x-auto rounded bg-slate-900 p-3 text-xs text-slate-100">{code}</pre>
      <button type="button" className={`${toolbar} self-start`}
        onClick={() => navigator.clipboard.writeText(code).then(() => setNote('Copied'), () => setNote('Could not copy. Select the text instead.'))}>
        <Icon name="copy" className="size-4" /> Copy code
      </button>
      <p role="status" className="text-sm text-slate-600">{note}</p>
    </div>
  );
}

const toolbar = 'inline-flex items-center gap-1.5 rounded bg-cyan-700 px-3 py-2 text-sm font-semibold text-white hover:bg-cyan-800 disabled:opacity-60';
const mediaHeader = (t: Template) => ['IMAGE', 'VIDEO', 'DOCUMENT', 'LOCATION'].includes(partOf(t, 'HEADER')?.format ?? '');

type Screen = { kind: 'list' } | { kind: 'bulk'; templateId: string } | { kind: 'form'; initial: Form; editId?: string };
type Open = { kind: 'view' | 'test' | 'code'; t: Template } | null;

export default function WabaTemplatePage() {
  const list = useApi(() => api.get<Template[]>('/v1/platform/whatsapp/templates'), []);
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const draft = useDraft();
  const [open, setOpen] = useState<Open>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ status: '', category: '', language: '' });
  const [showFilters, setShowFilters] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const all = list.data ?? [];
  // "payment reminder" finds payment_reminder too.
  const wanted = search.trim().toLowerCase().replace(/\s+/g, '_');
  const shown = all.filter(
    (t) =>
      t.name.toLowerCase().includes(wanted) &&
      (!filters.status || t.status === filters.status) &&
      (!filters.category || t.category === filters.category) &&
      (!filters.language || t.language === filters.language),
  );
  const filterCount = Object.values(filters).filter(Boolean).length;

  const openForm = (initial: Form, editId?: string) => {
    setMessage(null);
    setScreen({ kind: 'form', initial, editId });
    window.scrollTo({ top: 0 });
  };

  const openBulk = (templateId: string) => {
    setMessage(null);
    setScreen({ kind: 'bulk', templateId });
    window.scrollTo({ top: 0 });
  };

  async function remove(t: Template) {
    if (!window.confirm(`Delete template "${t.name}" from Meta? Every language of this name goes.`)) return;
    setMessage(null);
    try {
      await api.delete(`/v1/platform/whatsapp/templates?name=${encodeURIComponent(t.name)}`);
      setMessage({ ok: true, text: `"${t.name}" is deleted.` });
      list.reload();
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    }
  }

  const actions = (t: Template) => (
    <>
      <RowAction icon="view" name={`View ${t.name}`} onClick={() => setOpen({ kind: 'view', t })} />
      <RowAction icon="send" name={`Send a test of ${t.name}`} disabled={t.status !== 'APPROVED' || !fitsForm(t)}
        why={t.status !== 'APPROVED' ? 'Only an approved template can be sent' : 'This kind of template cannot be tested here'} onClick={() => setOpen({ kind: 'test', t })} />
      <RowAction icon="people" name={`Bulk send ${t.name}`} disabled={!canSend(t)} why="Only an approved template can be sent" onClick={() => openBulk(t.id)} />
      <RowAction icon="code" name={`Code for ${t.name}`} disabled={!fitsForm(t)} why="No code for this kind of template" onClick={() => setOpen({ kind: 'code', t })} />
      <RowAction icon="copy" name={`Copy ${t.name}`} disabled={!fitsForm(t)} why="This kind of template cannot be copied here"
        onClick={() => openForm({ ...toForm(t), headerUrl: '', name: `${t.name}_v2` })} />
      <RowAction icon="edit" name={`Edit ${t.name}`} disabled={!canEdit(t)}
        why={fitsForm(t) ? 'Meta does not allow editing in this status' : 'Edit this kind of template in WhatsApp Manager'} onClick={() => openForm(toForm(t), t.id)} />
      <RowAction icon="trash" name={`Delete ${t.name}`} onClick={() => remove(t)} />
    </>
  );

  const filterSelect = (key: keyof typeof filters, name: string, show: (v: string) => string = (v) => v) => (
    <label className="text-xs font-semibold text-slate-600">
      {name}
      <select className={`${input} mt-1 font-normal`} value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
        <option value="">All</option>
        {[...new Set(all.map((t) => t[key]))].sort().map((v) => <option key={v} value={v}>{show(v)}</option>)}
      </select>
    </label>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[#F5F6FB] text-[#16194A] [&_button:enabled]:cursor-pointer">
      <header className="bg-[#1F2266] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
          <AdminBrand />
          <Link href="/wachat" className="ml-auto rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">WhatsApp chat</Link>
          <Link href={ADMIN_PATH} className="rounded-lg border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">Back to admin</Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">
            {screen.kind === 'list' ? 'WhatsApp templates' : screen.kind === 'bulk' ? 'Bulk send' : screen.editId ? 'Edit template' : 'Create template'}
          </h1>
          {screen.kind === 'form' && (
            <button type="button" onClick={() => setScreen({ kind: 'list' })} className="text-sm font-semibold text-indigo-800 hover:underline">All templates</button>
          )}
        </div>
        {message && <p role="status" className={`rounded px-3 py-2 text-sm ${message.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{message.text}</p>}

        {screen.kind === 'bulk' ? (
          <BulkSend templates={all.filter(canSend)} templateId={screen.templateId} onBack={() => setScreen({ kind: 'list' })} />
        ) : screen.kind === 'form' ? (
          <TemplateForm initial={screen.initial} editId={screen.editId} onCancel={() => setScreen({ kind: 'list' })}
            onDone={(text) => {
              setMessage({ ok: true, text });
              setScreen({ kind: 'list' });
              list.reload();
            }} />
        ) : (
          <>
          {draft && (
            <div className="flex flex-wrap items-center gap-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="mr-auto wrap-anywhere">Draft: <b>{draft.name}</b> is not sent to Meta yet.</p>
              <button type="button" onClick={() => openForm({ ...EMPTY, ...draft })} className="font-semibold hover:underline">Continue</button>
              <button type="button" onClick={() => window.confirm(`Delete the draft "${draft.name}"?`) && saveDraft(null)} className="font-semibold text-red-700 hover:underline">Delete draft</button>
            </div>
          )}
          <section className="border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 p-4 sm:p-6">
              <label className="relative block w-full max-w-lg">
                <span className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"><Icon name="search" className="size-4" /></span>
                <input type="search" className={`${input} pl-10`} placeholder="Search with template name…" aria-label="Search with template name" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button type="button" className={toolbar} onClick={() => openForm(EMPTY)}><Icon name="plus" className="size-4" /> Create Template</button>
                <button type="button" className={toolbar} disabled={!all.some(canSend)} onClick={() => openBulk('')}><Icon name="people" className="size-4" /> Bulk Send</button>
                <button type="button" className={toolbar} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
                  <Icon name="filter" className="size-4" /> Filters{filterCount > 0 && ` (${filterCount})`}
                </button>
                <button type="button" className={toolbar} disabled={list.loading} onClick={list.reload}><Icon name="refresh" className="size-4" /> {list.loading ? 'Loading…' : 'Refresh'}</button>
              </div>
              {showFilters && (
                <div className="grid gap-3 rounded bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                  {filterSelect('status', 'Status')}
                  {filterSelect('category', 'Category')}
                  {filterSelect('language', 'Language', languageName)}
                  <button type="button" onClick={() => setFilters({ status: '', category: '', language: '' })} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50">Clear</button>
                </div>
              )}
            </div>

            {list.error && <p role="alert" className="px-4 pb-4 text-sm text-red-700 sm:px-6">{list.error.message}</p>}
            {!list.data && !list.error && <p className="px-4 pb-6 text-sm text-slate-500 sm:px-6">Loading templates…</p>}
            {list.data && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[60rem] text-left">
                  <thead className="border-y border-slate-200 bg-slate-100 text-sm uppercase">
                    <tr>
                      {['Status', 'Type', 'Name', 'Variable format', 'Category', 'Language', 'Action'].map((h) => <th key={h} scope="col" className="px-4 py-4 font-semibold first:pl-6">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((t) => (
                      <tr key={t.id} className="border-b border-slate-200 last:border-0 hover:bg-slate-50">
                        <td className="py-4 pr-4 pl-6">
                          <span className={`rounded px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${STATUS_STYLE[t.status] ?? 'bg-slate-200'}`}>{t.status.replaceAll('_', ' ')}</span>
                        </td>
                        <td className={`p-4 ${mediaHeader(t) ? 'text-blue-600' : 'text-slate-600'}`}>
                          <span title={mediaHeader(t) ? 'Media' : 'Text'}><Icon name={mediaHeader(t) ? 'media' : 'text'} /><span className="sr-only">{mediaHeader(t) ? 'Media' : 'Text'}</span></span>
                        </td>
                        <td className="p-4">
                          <span className="wrap-anywhere">{t.name}</span>
                          {t.rejectedReason && <span className="block text-xs font-semibold text-red-700">Rejected: {t.rejectedReason}</span>}
                        </td>
                        <td className="p-4 text-sm">{!bodyOf(t).includes('{{') ? 'NONE' : /\{\{\s*\d/.test(bodyOf(t)) ? 'POSITIONAL' : 'NAMED'}</td>
                        <td className="p-4 text-sm">{t.category}</td>
                        <td className="p-4 text-sm">{languageName(t.language)}</td>
                        <td className="px-2 py-2"><div className="flex">{actions(t)}</div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {shown.length === 0 && <p className="p-6 text-sm text-slate-500">{all.length ? 'No template matches this search.' : 'No templates yet. Press Create Template to make one.'}</p>}
              </div>
            )}
          </section>
          </>
        )}
      </main>

      {open && (
        <Modal key={`${open.kind}${open.t.id}`} title={open.kind === 'test' ? `Send test: ${open.t.name}` : open.t.name} wide={open.kind === 'test'} onClose={() => setOpen(null)}>
          {open.kind === 'view' && (
            <>
              {mediaHeader(open.t) && !headerFileOf(open.t) && <p className="mb-2 text-sm text-slate-600">This template also has a {partOf(open.t, 'HEADER')?.format?.toLowerCase()} on top.</p>}
              <Preview form={toForm(open.t)} />
            </>
          )}
          {open.kind === 'test' && <TestSend t={open.t} />}
          {open.kind === 'code' && <CodeView t={open.t} />}
        </Modal>
      )}
    </div>
  );
}

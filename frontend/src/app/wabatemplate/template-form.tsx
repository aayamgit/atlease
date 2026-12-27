'use client';

import { useRef, useState } from 'react';
import { HEADER_FILES, HeaderFilePreview, WhatsAppFileField } from '@/components/whatsapp-file-field';
import { adminApi as api } from '@/lib/admin-client';
import { saveDraft } from './draft';
import { fill, LANGUAGES, languageName, PRESETS, SITE, variablesOf, type Button, type Form } from './templates';

export const input =
  'w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600';
const title = 'block text-sm font-semibold';
const hint = 'mb-3 text-xs text-slate-600';
const quiet = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50';

/** Draws WhatsApp's own marks: *bold*, _italic_, ~strike~ and ```code```. */
function formatted(text: string) {
  return text.split(/(```[^`]+```|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w)|~[^~\n]+~)/).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('```')) return <code key={i}>{part.slice(3, -3)}</code>;
    const inner = part.slice(1, -1);
    if (part[0] === '*') return <strong key={i}>{inner}</strong>;
    return part[0] === '_' ? <em key={i}>{inner}</em> : <s key={i}>{inner}</s>;
  });
}

export function Preview({ form }: { form: Form }) {
  return (
    <div className="min-h-64 rounded bg-[#E5DDD5] p-4">
      <div className="max-w-sm rounded-lg rounded-tl-none bg-white p-3 text-sm shadow-sm">
        {form.headerFormat !== 'TEXT' && <HeaderFilePreview format={form.headerFormat} url={form.headerUrl} fileName={form.headerFileName} />}
        {form.headerFormat === 'TEXT' && form.header && <p className="mb-1 font-bold wrap-anywhere">{form.header}</p>}
        <p className="whitespace-pre-wrap wrap-anywhere">
          {form.body ? formatted(fill(form.body, form.bodyExamples)) : <span className="text-slate-500">Your message shows here</span>}
        </p>
        {form.footer && <p className="mt-1 text-xs text-slate-500 wrap-anywhere">{form.footer}</p>}
        {form.buttons.length > 0 && (
          <div className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {form.buttons.map((b, i) => (
              <p key={i} className="py-2 text-center font-medium text-sky-700">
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

const CATEGORIES = [
  { value: 'UTILITY', name: 'Utility', about: 'Rent reminders, receipts, admission forms and other messages about a stay.' },
  { value: 'MARKETING', name: 'Marketing', about: 'Offers, promotions and news about your hostels.' },
] as const;

/** Step 1: what the template is called, its language and its category. */
function DetailsStep({ form, setForm, onNext, onCancel }: { form: Form; setForm: (f: Form) => void; onNext: () => void; onCancel: () => void }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onNext();
      }}
      className="mx-auto flex w-full max-w-3xl flex-col gap-3"
    >
      <section className="flex flex-col gap-5 rounded border border-slate-200 bg-white p-4 sm:p-5">
        <div>
          <label className={title} htmlFor="t-name">Template name</label>
          <p className={hint} id="t-name-hint">Small letters, numbers and _ only. It cannot be changed later.</p>
          <input id="t-name" className={input} required maxLength={512} aria-describedby="t-name-hint" placeholder="payment_reminder" value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />
        </div>
        <div>
          <label className={title} htmlFor="t-lang">Template language</label>
          <p className={hint}>The language the message is written in.</p>
          <select id="t-lang" className={input} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
            {[...new Set([...Object.keys(LANGUAGES), form.language])].map((code) => <option key={code} value={code}>{languageName(code)}</option>)}
          </select>
        </div>
      </section>

      <fieldset className="rounded border border-slate-200 bg-white p-4 sm:p-5">
        <legend className="sr-only">Template category</legend>
        <p className={title}>Template category</p>
        <p className={hint}>Meta checks that the message matches the category.</p>
        <div className="flex flex-col gap-2">
          {CATEGORIES.map((c) => (
            <label key={c.value} className="flex cursor-pointer items-start gap-3 rounded border border-slate-200 p-4 hover:bg-slate-50 has-checked:border-[#1F2266] has-checked:bg-indigo-50">
              <input type="radio" name="category" className="mt-1 accent-[#1F2266]" checked={form.category === c.value} onChange={() => setForm({ ...form, category: c.value })} />
              <span>
                <span className="block text-sm font-semibold">{c.name}</span>
                <span className="text-xs text-slate-600">{c.about}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-between gap-2">
        <button type="button" onClick={onCancel} className={quiet}>Cancel</button>
        <button className="rounded bg-[#1F2266] px-5 py-2 text-sm font-semibold text-white hover:bg-[#2b2f85]">Next →</button>
      </div>
    </form>
  );
}

const EMOJIS = ['👋', '✅', '🔔', '📅', '💰', '🧾', '📝', '🏠', '🛏️', '👇', '🙏', '🎉', '⏰', '⚠️', '📍', '📞', '💳', '🔗', '⭐', '❤️', '😊', '👍', '🎁', '📢'];

/** The message text with emoji, bold, italic, strike, code and variable buttons. */
function BodyEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [emojis, setEmojis] = useState(false);

  /** Puts `before` and `after` around the selected text, or at the cursor. */
  function insert(before: string, after = '') {
    const el = area.current;
    if (!el) return;
    const { selectionStart: from, selectionEnd: to } = el;
    const next = value.slice(0, from) + before + value.slice(from, to) + after + value.slice(to);
    if (next.length > 1024) return;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from + before.length, to + before.length);
    });
  }
  const nextVariable = (variablesOf(value).at(-1) ?? 0) + 1;
  const tool = 'min-w-9 rounded px-2 py-1.5 text-sm hover:bg-slate-200';

  return (
    <div>
      <label className={title} htmlFor="t-body">Body</label>
      <p className={hint}>The message. Use {'{ }'} to add a value that changes for each person, like a name or an amount.</p>
      <textarea ref={area} id="t-body" className={`${input} min-h-48`} required maxLength={1024} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Hello {{1}}, your rent of ₹{{2}} is due." />
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <span className="mr-auto text-xs text-slate-600">Characters: {value.length}/1024</span>
        <button type="button" className={tool} aria-label="Emoji" title="Emoji" aria-expanded={emojis} onClick={() => setEmojis(!emojis)}>😊</button>
        <button type="button" className={`${tool} font-bold`} aria-label="Bold" title="Bold" onClick={() => insert('*', '*')}>B</button>
        <button type="button" className={`${tool} italic`} aria-label="Italic" title="Italic" onClick={() => insert('_', '_')}>I</button>
        <button type="button" className={`${tool} line-through`} aria-label="Strikethrough" title="Strikethrough" onClick={() => insert('~', '~')}>S</button>
        <button type="button" className={`${tool} font-mono`} aria-label="Code" title="Code" onClick={() => insert('```', '```')}>{'</>'}</button>
        <button type="button" className={`${tool} font-mono`} aria-label={`Add variable ${nextVariable}`} title={`Add variable {{${nextVariable}}}`} onClick={() => insert(`{{${nextVariable}}}`)}>{'{ }'}</button>
      </div>
      {emojis && (
        <div className="mt-1 flex flex-wrap gap-1 rounded border border-slate-200 bg-slate-50 p-2">
          {EMOJIS.map((e) => <button key={e} type="button" aria-label={`Add ${e}`} className="size-9 rounded text-lg hover:bg-slate-200" onClick={() => insert(e)}>{e}</button>)}
        </div>
      )}
    </div>
  );
}

const BUTTON_NAMES = { URL: 'Visit website', PHONE_NUMBER: 'Call phone number', QUICK_REPLY: 'Quick reply' } as const;
const BUTTON_LIMITS = { URL: 2, PHONE_NUMBER: 1, QUICK_REPLY: 10 } as const;

function ButtonsEditor({ buttons, onChange }: { buttons: Button[]; onChange: (b: Button[]) => void }) {
  const set = (i: number, b: Button) => onChange(buttons.map((x, j) => (j === i ? b : x)));
  const count = (type: Button['type']) => buttons.filter((b) => b.type === type).length;

  function add(type: Button['type']) {
    const b: Button = type === 'URL' ? { type, text: '', url: `${SITE}/`, example: '' } : type === 'PHONE_NUMBER' ? { type, text: '', phone: '+91' } : { type, text: '' };
    // Meta wants quick replies together, not mixed between the other buttons.
    const last = buttons.findLastIndex((x) => (x.type === 'QUICK_REPLY') === (type === 'QUICK_REPLY'));
    const at = last < 0 ? buttons.length : last + 1;
    onChange([...buttons.slice(0, at), b, ...buttons.slice(at)]);
  }

  return (
    <div>
      <p className={title}>Buttons <Optional /></p>
      <p className={hint}>Let people reply or take action. For a link that changes per person, end it with {'{{1}}'}, like {SITE}/pay/{'{{1}}'}.</p>
      <div className="flex flex-col gap-3">
        {buttons.map((b, i) => (
          <div key={i} className="rounded border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center">
              <span className="mr-auto text-xs font-semibold text-slate-600">{BUTTON_NAMES[b.type]}</span>
              <button type="button" aria-label={`Remove button ${i + 1}`} onClick={() => onChange(buttons.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">Remove</button>
            </div>
            <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
              <input className={input} required maxLength={25} placeholder="Button text" aria-label="Button text" value={b.text} onChange={(e) => set(i, { ...b, text: e.target.value })} />
              {b.type === 'URL' && (
                <div className="flex flex-col gap-2">
                  <input className={input} required aria-label="Website link" value={b.url} onChange={(e) => set(i, { ...b, url: e.target.value })} />
                  {b.url.includes('{{') && (
                    <input className={input} required aria-label="Sample for {{1}} in the link" placeholder="Sample for {{1}} in the link, e.g. abc123" value={b.example ?? ''} onChange={(e) => set(i, { ...b, example: e.target.value })} />
                  )}
                </div>
              )}
              {b.type === 'PHONE_NUMBER' && <input className={input} required type="tel" aria-label="Phone number" value={b.phone} onChange={(e) => set(i, { ...b, phone: e.target.value })} />}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {(['QUICK_REPLY', 'PHONE_NUMBER', 'URL'] as const).map((type) => (
            <button key={type} type="button" className={`${quiet} disabled:opacity-40`} disabled={count(type) >= BUTTON_LIMITS[type] || buttons.length >= 10} onClick={() => add(type)}>
              + {BUTTON_NAMES[type]} <span className="font-normal text-slate-600">(max {BUTTON_LIMITS[type]})</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const Optional = () => <span className="ml-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">Optional</span>;

/** Makes a new template in two steps, or with `editId` changes the message of one that is on Meta already. */
export function TemplateForm({ initial, editId, onDone, onCancel }: { initial: Form; editId?: string; onDone: (message: string) => void; onCancel: () => void }) {
  const [form, setForm] = useState<Form>(initial);
  const [step, setStep] = useState<1 | 2>(editId ? 2 : 1);
  const [withHeader, setWithHeader] = useState(initial.headerFormat !== 'TEXT' || Boolean(initial.header));
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const vars = variablesOf(form.body);
  // Editing one of the app's own templates: its ready text can be put in with one press.
  const ready = editId ? PRESETS.find((p) => p.form.name === initial.name && p.form.language === initial.language)?.form : undefined;

  const go = (to: 1 | 2) => {
    setError('');
    setWithHeader(form.headerFormat !== 'TEXT' || Boolean(form.header));
    setStep(to);
    window.scrollTo({ top: 0 });
  };
  // An edit may keep the file Meta already has.
  const keepsFile = Boolean(editId) && form.headerFormat === initial.headerFormat;
  const noFile = { headerHandle: '', headerFileName: '', headerUrl: '' };

  function pickHeader(choice: 'NONE' | Form['headerFormat']) {
    setWithHeader(choice !== 'NONE');
    const headerFormat = choice === 'NONE' ? 'TEXT' : choice;
    if (headerFormat === form.headerFormat) return choice === 'NONE' && setForm({ ...form, header: '' });
    setForm({ ...form, ...noFile, header: '', headerFormat, ...(editId && headerFormat === initial.headerFormat && { headerUrl: initial.headerUrl }) });
  }

  const setBody = (body: string) => setForm({ ...form, body, bodyExamples: variablesOf(body).map((_, i) => form.bodyExamples[i] ?? '') });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.headerFormat !== 'TEXT' && !form.headerHandle && !keepsFile) {
      setError(`Choose a sample ${HEADER_FILES[form.headerFormat].name} for the header.`);
      window.scrollTo({ top: 0 });
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = { ...form, headerUrl: undefined, headerFileName: undefined, headerHandle: form.headerHandle || undefined, header: form.header || undefined, footer: form.footer || undefined };
      if (editId) {
        await api.put(`/v1/platform/whatsapp/templates/${encodeURIComponent(editId)}`, payload);
        onDone(`"${form.name}" is changed and sent to Meta for review.`);
      } else {
        const created = await api.post<{ status: string }>('/v1/platform/whatsapp/templates', payload);
        saveDraft(null);
        onDone(`"${form.name}" is sent to Meta. Status: ${created.status}.`);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const steps = !editId && (
    <ol className="flex gap-6 text-sm">
      {['Name and category', 'Message'].map((name, i) => (
        <li key={name} aria-current={step === i + 1 ? 'step' : undefined} className="flex items-center gap-2 text-slate-600 aria-[current=step]:font-semibold aria-[current=step]:text-[#16194A]">
          <span className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${step >= i + 1 ? 'bg-[#1F2266] text-white' : 'bg-slate-200'}`}>{i + 1}</span>
          {name}
        </li>
      ))}
    </ol>
  );

  if (step === 1) {
    return (
      <>
        <div className="mx-auto w-full max-w-3xl">{steps}</div>
        <DetailsStep form={form} setForm={setForm} onNext={() => go(2)} onCancel={onCancel} />
      </>
    );
  }

  return (
    <>
      {steps}
      <form onSubmit={submit} className="rounded border border-slate-200 bg-white p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={editId ? onCancel : () => go(1)} className="rounded bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800">← Back</button>
          <p className="mr-auto text-sm wrap-anywhere"><b>{form.name}</b> · {languageName(form.language)} · {form.category === 'UTILITY' ? 'Utility' : 'Marketing'}</p>
          {!editId && (
            <button type="button" className={quiet}
              onClick={() => (saveDraft({ ...form, ...noFile }) ? onDone(`"${form.name}" is saved as a draft on this browser.${form.headerHandle ? ' Choose the header file again when you continue.' : ''}`) : setError('This browser did not let the draft be saved.'))}>
              Save as draft
            </button>
          )}
          <button disabled={busy || uploading} className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
            {busy ? 'Sending to Meta…' : 'Submit to Meta'}
          </button>
        </div>
        {error && <p role="alert" className="mb-5 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {editId && (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="min-w-60 flex-1">Meta reviews the template again after a change, and messages using it may not go out until it is approved. An approved template can be edited once a day.</p>
            {ready && ready.body !== form.body && (
              <button type="button" className={quiet} onClick={() => setForm({ ...form, body: ready.body, bodyExamples: ready.bodyExamples })}>Use the ready text with emojis</button>
            )}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <div className="flex min-w-0 flex-col gap-7">
            <div>
              <p className={title}>Header <Optional /></p>
              <p className={hint}>A bold title, photo, video or PDF above the message.</p>
              <div className="flex flex-wrap gap-2">
                {([['NONE', 'None'], ['TEXT', 'Text'], ['IMAGE', 'Photo'], ['VIDEO', 'Video'], ['DOCUMENT', 'PDF']] as const).map(([value, name]) => (
                  <button key={value} type="button" disabled={uploading} aria-pressed={value === 'NONE' ? !withHeader : withHeader && form.headerFormat === value} onClick={() => pickHeader(value)}
                    className="rounded bg-slate-100 px-3 py-1.5 text-sm font-semibold hover:bg-slate-200 aria-pressed:bg-[#1F2266] aria-pressed:text-white">
                    {name}
                  </button>
                ))}
              </div>
              {withHeader && form.headerFormat === 'TEXT' && (
                <>
                  <input className={`${input} mt-2`} required maxLength={60} aria-label="Header text" placeholder="Header text" value={form.header} onChange={(e) => setForm({ ...form, header: e.target.value })} />
                  <p className="mt-1 text-xs text-slate-600">Meta does not allow emojis here. {form.header.length}/60</p>
                </>
              )}
              {form.headerFormat !== 'TEXT' && (
                <div className="mt-2">
                  <WhatsAppFileField key={form.headerFormat} format={form.headerFormat} use="sample" fileName={form.headerFileName || (keepsFile && !form.headerHandle ? 'The current file stays' : '')} onBusy={setUploading}
                    onUploaded={(f) => {
                      setError('');
                      setForm((cur) => ({ ...cur, headerHandle: f?.id ?? '', headerFileName: f?.fileName ?? '', headerUrl: f?.localUrl ?? (keepsFile ? initial.headerUrl : '') }));
                    }} />
                  <p className="mt-1 text-xs text-slate-600">This is a sample for Meta&apos;s review. Each message can carry a different file.</p>
                </div>
              )}
            </div>

            <BodyEditor value={form.body} onChange={setBody} />

            {vars.length > 0 && (
              <div>
                <p className={title}>Sample values</p>
                <p className={hint}>Meta reads the message with these to review it. Do not use a real tenant&apos;s details.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {vars.map((v, i) => (
                    <label key={v} className="flex items-center gap-2">
                      <span className="w-12 shrink-0 font-mono text-xs text-slate-600">{`{{${v}}}`}</span>
                      <input className={input} required value={form.bodyExamples[i] ?? ''} onChange={(e) => setForm({ ...form, bodyExamples: form.bodyExamples.map((x, j) => (j === i ? e.target.value : x)) })} />
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className={title} htmlFor="t-footer">Footer <Optional /></label>
              <p className={hint}>A short grey line under the message. {form.footer.length}/60</p>
              <input id="t-footer" className={input} maxLength={60} placeholder="Footer text" value={form.footer} onChange={(e) => setForm({ ...form, footer: e.target.value })} />
            </div>

            <ButtonsEditor buttons={form.buttons} onChange={(buttons) => setForm({ ...form, buttons })} />
          </div>

          <aside className="lg:sticky lg:top-4">
            <p className={`${title} mb-2`}>Preview</p>
            <Preview form={form} />
          </aside>
        </div>
      </form>
    </>
  );
}

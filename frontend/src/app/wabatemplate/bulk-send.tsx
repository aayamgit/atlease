'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { WhatsAppFileField, type UploadedFile } from '@/components/whatsapp-file-field';
import { adminApi as api } from '@/lib/admin-client';
import { readRecipients, type Recipient } from './recipients';
import { input, Preview } from './template-form';
import { headerFileOf, languageName, toForm, type Template } from './templates';

/** The API takes this many numbers in one request. */
const BATCH = 20;
const MOST = 1000;

type Result = { phone: string; ok: boolean; error: string | null };
const quiet = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50';
const heading = 'text-sm font-semibold';

/** Sends one approved template to a list of numbers, a batch at a time. */
export function BulkSend({ templates, templateId, onBack }: { templates: Template[]; templateId: string; onBack: () => void }) {
  const [id, setId] = useState(templateId);
  const [running, setRunning] = useState(false);
  const t = templates.find((x) => x.id === id);

  return (
    <div className="flex flex-col gap-4 rounded border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" disabled={running} onClick={onBack} className="rounded bg-slate-700 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">← Back</button>
        <label className="min-w-0 flex-1 sm:max-w-md">
          <span className={heading}>Template</span>
          <select className={`${input} mt-1`} disabled={running} value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose an approved template</option>
            {templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({languageName(x.language)})</option>)}
          </select>
        </label>
      </div>
      {t && <BulkForm key={t.id} t={t} running={running} setRunning={setRunning} />}
    </div>
  );
}

function BulkForm({ t, running, setRunning }: { t: Template; running: boolean; setRunning: (r: boolean) => void }) {
  const form = toForm(t);
  const headerFile = headerFileOf(t);
  const link = form.buttons.find((b) => b.type === 'URL' && b.url.includes('{{'));
  const [params, setParams] = useState<string[]>(() => form.bodyExamples.map(() => ''));
  const [linkParam, setLinkParam] = useState('');
  const [list, setList] = useState('');
  const [media, setMedia] = useState<UploadedFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [total, setTotal] = useState(0);
  const [note, setNote] = useState('');
  const stop = useRef(false);
  const picker = useRef<HTMLInputElement>(null);

  const hasLink = Boolean(link);
  const { people, problems, repeated } = useMemo(() => readRecipients(list, { params, linkParam: hasLink ? linkParam.trim() : null }), [list, params, linkParam, hasLink]);
  const first = people[0];
  const failed = results.filter((r) => !r.ok);
  const sent = results.length - failed.length;
  const columns = ['Mobile number', ...params.map((_, i) => `{{${i + 1}}}`), ...(hasLink ? ['link end'] : [])];

  // Closing the page stops the sending half way: ask first.
  useEffect(() => {
    if (!running) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [running]);

  async function send() {
    const everyone: Recipient[] = people;
    if (!window.confirm(`Send "${t.name}" to ${everyone.length} ${everyone.length === 1 ? 'number' : 'numbers'} on WhatsApp now? Meta charges for each message.`)) return;
    stop.current = false;
    setRunning(true);
    setNote('');
    setTotal(everyone.length);
    let done: Result[] = [];
    setResults(done);
    for (let i = 0; i < everyone.length; i += BATCH) {
      if (stop.current) {
        setNote('Stopped.');
        break;
      }
      const batch = everyone.slice(i, i + BATCH);
      try {
        const data = await api.post<{ results: Result[] }>('/v1/platform/whatsapp/inbox/bulk', {
          name: t.name,
          language: t.language,
          recipients: batch,
          ...(media && { media: { id: media.id, fileName: media.fileName } }),
        });
        done = [...done, ...data.results];
        setResults(done);
        if (data.results.length >= 5 && data.results.every((r) => !r.ok)) {
          setNote(`Stopped: Meta refused all of the last ${data.results.length} messages.`);
          break;
        }
      } catch (err) {
        // The answer was lost, so some of this batch may have gone out: never send it again by itself.
        setNote(`Stopped: ${(err as Error).message} Some of these ${batch.length} may have been sent, check WhatsApp chat first: ${batch.map((p) => p.phone).join(', ')}`);
        done = [...done, ...batch.map((p) => ({ phone: p.phone, ok: false, error: 'Not known if it was sent' }))];
        setResults(done);
        break;
      }
    }
    // What is left stays in the list, so nobody gets the message twice by pressing Send again.
    const tried = new Set(done.map((r) => r.phone));
    const cell = (v: string) => (/[",]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
    setList(everyone.filter((p) => !tried.has(p.phone)).map((p) => [p.phone, ...p.params, ...(p.linkParam ? [p.linkParam] : [])].map(cell).join(', ')).join('\n'));
    setRunning(false);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <fieldset disabled={running} className="flex min-w-0 flex-col gap-6">
        {headerFile && (
          <div>
            <p className={`${heading} mb-1`}>File on top</p>
            <WhatsAppFileField format={headerFile} use="send" saved={Boolean(form.headerUrl)} fileName={media?.fileName ?? ''} onUploaded={setMedia} onBusy={setUploading} />
          </div>
        )}

        {(params.length > 0 || hasLink) && (
          <div>
            <p className={heading}>Same for everyone</p>
            <p className="mb-2 text-xs text-slate-600">Used when a line in the list has no value of its own.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {params.map((p, i) => (
                <label key={i} className="flex items-center gap-2">
                  <span className="w-10 shrink-0 font-mono text-xs text-slate-600">{`{{${i + 1}}}`}</span>
                  <input className={input} value={p} placeholder={`e.g. ${form.bodyExamples[i] || 'value'}`} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
                </label>
              ))}
              {hasLink && (
                <label className="flex items-center gap-2">
                  <span className="w-10 shrink-0 text-xs text-slate-600">Link end</span>
                  <input className={input} value={linkParam} placeholder="End of the button link" onChange={(e) => setLinkParam(e.target.value)} />
                </label>
              )}
            </div>
          </div>
        )}

        <div>
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <div className="mr-auto">
              <label className={heading} htmlFor="b-list">Mobile numbers</label>
              <p className="text-xs text-slate-600">One person per line, or copy the cells from Excel. Order: {columns.join(', ')}. Only the number is a must if the values above are filled.</p>
            </div>
            <input ref={picker} type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-label="CSV file"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) setList(await file.text());
              }} />
            <button type="button" className={quiet} onClick={() => picker.current?.click()}>Upload CSV</button>
          </div>
          <textarea id="b-list" className={`${input} min-h-48 font-mono`} value={list} onChange={(e) => setList(e.target.value)}
            placeholder={['9876543210', '9123456780'].map((n) => [n, ...form.bodyExamples.map((x) => (x.includes(',') ? `"${x}"` : x))].join(', ')).join('\n')} />
          <p role="status" className="mt-1 text-sm">
            <b>{people.length}</b> ready{repeated > 0 && `, ${repeated} repeated (sent once)`}{problems.length > 0 && <span className="text-red-700">, {problems.length} with a problem (will be left out)</span>}
          </p>
          {people.length > MOST && <p role="alert" className="text-sm text-red-700">Send to at most {MOST} numbers at a time.</p>}
          {problems.length > 0 && (
            <ul className="mt-2 max-h-40 overflow-y-auto rounded bg-red-50 px-3 py-2 text-xs text-red-800">
              {problems.slice(0, 50).map((p) => <li key={p.line} className="wrap-anywhere">Line {p.line}: {p.why} <span className="text-slate-600">({p.text})</span></li>)}
              {problems.length > 50 && <li>…and {problems.length - 50} more</li>}
            </ul>
          )}
        </div>
      </fieldset>

      <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-4">
        <p className={heading}>{first ? `Preview for ${first.phone}` : 'Preview'}</p>
        <Preview form={{ ...form, bodyExamples: first?.params ?? params, ...(media && { headerUrl: media.localUrl, headerFileName: media.fileName }) }} />
        {running ? (
          <button type="button" onClick={() => { stop.current = true; setNote('Stopping after this batch…'); }} className="rounded bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800">Stop</button>
        ) : (
          <button type="button" onClick={send} disabled={!people.length || people.length > MOST || uploading || (headerFile !== null && !media && !form.headerUrl)}
            className="rounded bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            Send to {people.length} {people.length === 1 ? 'number' : 'numbers'}
          </button>
        )}
        {total > 0 && (
          <div className="text-sm">
            <progress className="w-full accent-emerald-700" max={total} value={results.length} aria-label="Sent so far" />
            <p role="status">{results.length} of {total} done: <b className="text-emerald-800">{sent} accepted</b>, <b className="text-red-700">{failed.length} failed</b></p>
          </div>
        )}
        {note && <p role="status" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 wrap-anywhere">{note}</p>}
        {failed.length > 0 && (
          <div>
            <ul className="max-h-48 overflow-y-auto rounded bg-red-50 px-3 py-2 text-xs text-red-800">
              {failed.map((r) => <li key={r.phone} className="wrap-anywhere"><b>{r.phone}</b>: {r.error}</li>)}
            </ul>
            <button type="button" className={`${quiet} mt-2`} onClick={() => navigator.clipboard.writeText(failed.map((r) => r.phone).join('\n')).then(() => setNote('Failed numbers copied.'), () => setNote('Could not copy the numbers.'))}>Copy failed numbers</button>
          </div>
        )}
        <p className="text-xs text-slate-600">Send only to people who agreed to get messages: many blocks make Meta limit the number. Delivery shows in WhatsApp chat.</p>
      </aside>
    </div>
  );
}

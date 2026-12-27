'use client';

import { useRef, useState } from 'react';
import { adminApi as api } from '@/lib/admin-client';

/** Header files WhatsApp templates may have. The server checks the same types and sizes. */
export const HEADER_FILES = {
  IMAGE: { name: 'Photo', types: ['image/jpeg', 'image/png'], hint: 'JPG or PNG, up to 5 MB', max: 5 },
  VIDEO: { name: 'Video', types: ['video/mp4'], hint: 'MP4, up to 16 MB', max: 16 },
  DOCUMENT: { name: 'PDF', types: ['application/pdf'], hint: 'PDF, up to 100 MB', max: 100 },
} as const;
export type HeaderFile = keyof typeof HEADER_FILES;
export const isHeaderFile = (format: string | null | undefined): format is HeaderFile => typeof format === 'string' && Object.hasOwn(HEADER_FILES, format);

export type UploadedFile = { id: string; fileName: string; /** Shows the file on this page only. */ localUrl: string };

/**
 * Picks a header file and uploads it at once, straight to the API: the website's proxy cannot carry
 * big files. `sample` is for Meta's review, `send` for a message going out.
 */
export function WhatsAppFileField({ format, use, fileName, saved, onUploaded, onBusy }: {
  format: HeaderFile;
  use: 'sample' | 'send';
  fileName: string;
  /** The template already has a file, used when none is chosen here. */
  saved?: boolean;
  onUploaded: (file: UploadedFile | null) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { name, types, hint, max } = HEADER_FILES[format];
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload(file: File) {
    setError('');
    if (!(types as readonly string[]).includes(file.type)) return setError(`Choose a ${name.toLowerCase()} file: ${hint}.`);
    if (file.size > max * 1024 * 1024) return setError(`This file is ${(file.size / 1024 / 1024).toFixed(1)} MB. ${hint}.`);
    setBusy(true);
    onBusy?.(true);
    onUploaded(null);
    try {
      const { url } = await api.post<{ url: string }>('/v1/platform/whatsapp/file-link', { use });
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file }).catch(() => {
        throw new Error('Could not reach the Atlease server to upload the file.');
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? `Upload failed (${res.status})`);
      onUploaded({ ...(json.data as { id: string; fileName: string }), localUrl: URL.createObjectURL(file) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }

  return (
    <div>
      <input ref={picker} type="file" className="sr-only" tabIndex={-1} aria-label={`${name} file`} accept={types.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }} />
      <button type="button" disabled={busy} onClick={() => picker.current?.click()}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded border border-dashed border-slate-400 bg-slate-50 px-3 py-3 text-left text-sm hover:bg-slate-100 disabled:opacity-60">
        <span className="font-semibold">{busy ? 'Uploading…' : fileName || saved ? `Change ${name.toLowerCase()}` : `Choose ${name.toLowerCase()}`}</span>
        <span className="min-w-0 text-xs text-slate-600 wrap-anywhere">{busy ? hint : fileName ? `✓ ${fileName}` : saved ? `✓ The template's own ${name === 'PDF' ? name : name.toLowerCase()} goes with the message` : hint}</span>
      </button>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** The header file as it looks on top of a message. */
export function HeaderFilePreview({ format, url, fileName }: { format: HeaderFile; url: string; fileName: string }) {
  if (format === 'DOCUMENT') return <p className="mb-2 rounded bg-slate-100 px-3 py-4 text-sm wrap-anywhere">📄 {fileName || 'Document.pdf'}</p>;
  if (!url) return <p className="mb-2 grid h-36 place-items-center rounded bg-slate-200 text-sm text-slate-600">{format === 'IMAGE' ? '📷 Photo' : '🎥 Video'}</p>;
  if (format === 'VIDEO') return <video src={url} controls className="mb-2 max-h-60 w-full rounded bg-black" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="Header photo" className="mb-2 max-h-60 w-full rounded object-cover" />;
}

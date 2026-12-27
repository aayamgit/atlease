/** WhatsApp templates: the shapes, the three the app sends, and helpers shared by the list and the form. */

import { isHeaderFile, type HeaderFile } from '@/components/whatsapp-file-field';

export type Button =
  | { type: 'URL'; text: string; url: string; example?: string }
  | { type: 'QUICK_REPLY'; text: string }
  | { type: 'PHONE_NUMBER'; text: string; phone: string };

export type Form = {
  name: string;
  language: string;
  category: 'UTILITY' | 'MARKETING';
  headerFormat: 'TEXT' | HeaderFile;
  /** Text header. */
  header: string;
  /** File header: what Meta gave for the uploaded sample, its name, and a link to show it here. */
  headerHandle: string;
  headerFileName: string;
  headerUrl: string;
  body: string;
  bodyExamples: string[];
  footer: string;
  buttons: Button[];
};

export type MetaComponent = {
  type: string;
  format?: string;
  text?: string;
  example?: { body_text?: string[][]; header_handle?: string[] };
  buttons?: { type: string; text?: string; url?: string; phone_number?: string; example?: string[] }[];
};
export type Template = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  rejectedReason: string | null;
  components: MetaComponent[];
};

export const EMPTY: Form = { name: '', language: 'en', category: 'UTILITY', headerFormat: 'TEXT', header: '', headerHandle: '', headerFileName: '', headerUrl: '', body: '', bodyExamples: [], footer: '', buttons: [] };
export const SITE = 'https://www.atlease.co.in';

/** The three templates the Atlease app sends. Same names and variable order as the API code. */
export const PRESETS: { label: string; form: Form }[] = [
  {
    label: 'Admission form link',
    form: {
      ...EMPTY,
      name: 'admission_form_link',
      body: 'Hi {{1}} 👋\n\n✅ Your bed at *{{2}}* is reserved.\n\n📝 Please fill your admission form using the button below to complete your joining.',
      bodyExamples: ['Ravi', 'Atlease PG'],
      buttons: [{ type: 'URL', text: 'Fill admission form', url: `${SITE}/join/{{1}}`, example: 'abc123xyz' }],
    },
  },
  {
    label: 'Rent reminder',
    form: {
      ...EMPTY,
      name: 'payment_reminder',
      body: 'Hello {{1}} 👋\n\n🔔 This is a rent reminder from *{{2}}*.\n\n📅 Month: {{3}}\n💰 Amount due: *₹{{4}}*\n\nPlease pay using the button below 👇\n\n✅ Ignore this message if you have already paid.',
      bodyExamples: ['Ravi', 'Atlease PG', 'January 2027', '6,000'],
      buttons: [{ type: 'URL', text: 'Pay rent', url: `${SITE}/pay/{{1}}`, example: 'abc123xyz' }],
    },
  },
  {
    label: 'Payment received',
    form: {
      ...EMPTY,
      name: 'paymnt_cofrm',
      body: 'Hi {{1}} 👋\n\n✅ We have received your payment at *{{2}}*.\n\n💰 Amount: *₹{{3}}*\n📅 For: {{4}}\n🧾 Receipt no: {{5}}\n\nTap the button below to download your receipt 👇\n\nThank you! 🙏',
      bodyExamples: ['Ravi', 'Atlease PG', '6,000', 'January 2027', 'RCP-0001'],
      buttons: [{ type: 'URL', text: 'Download receipt', url: `${SITE}/r/{{1}}`, example: 'Ab12Cd34Ef56Gh78' }],
    },
  },
];

export const variablesOf = (text: string) => [...new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
export const fill = (text: string, values: string[]) => text.replace(/\{\{\s*(\d+)\s*\}\}/g, (all, n) => values[Number(n) - 1] || all);


export const partOf = (t: Template, type: string) => t.components.find((c) => c.type === type);
export const bodyOf = (t: Template) => partOf(t, 'BODY')?.text ?? '';
export const buttonsOf = (t: Template) => partOf(t, 'BUTTONS')?.buttons ?? [];
export const hasLinkVariable = (t: Template) => buttonsOf(t).some((b) => b.type === 'URL' && b.url?.includes('{{'));

export const LANGUAGES: Record<string, string> = { en: 'English', en_US: 'English (US)', en_GB: 'English (UK)', hi: 'Hindi', gu: 'Gujarati', mr: 'Marathi' };
export const languageName = (code: string) => LANGUAGES[code] ?? code;

/** True when this page's form can hold the whole template, so nothing is lost by saving it again. */
export function fitsForm(t: Template): boolean {
  const header = partOf(t, 'HEADER');
  return (
    t.category !== 'AUTHENTICATION' &&
    t.components.every((c) => ['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(c.type)) &&
    (!header || isHeaderFile(header.format) || (header.format === 'TEXT' && !header.text?.includes('{{'))) &&
    // Named variables ({{first_name}}) are not supported by the form.
    !/\{\{(?!\s*\d+\s*\}\})/.test(bodyOf(t)) &&
    buttonsOf(t).every((b) => ['URL', 'QUICK_REPLY', 'PHONE_NUMBER'].includes(b.type))
  );
}

export const canSend = (t: Template) => fitsForm(t) && t.status === 'APPROVED';
export const canEdit = (t: Template) => fitsForm(t) && ['APPROVED', 'REJECTED', 'PAUSED'].includes(t.status);

/** The header's file type, or null when the header is text or missing. */
export function headerFileOf(t: Template): HeaderFile | null {
  const format = partOf(t, 'HEADER')?.format;
  return isHeaderFile(format) ? format : null;
}

/** A template from Meta as form values, with the samples it was reviewed with. */
export function toForm(t: Template): Form {
  const samples = partOf(t, 'BODY')?.example?.body_text?.[0] ?? [];
  const file = headerFileOf(t);
  return {
    ...EMPTY,
    name: t.name,
    language: t.language,
    category: t.category === 'MARKETING' ? 'MARKETING' : 'UTILITY',
    headerFormat: file ?? 'TEXT',
    header: partOf(t, 'HEADER')?.text ?? '',
    headerUrl: (file && partOf(t, 'HEADER')?.example?.header_handle?.[0]) || '',
    body: bodyOf(t),
    bodyExamples: variablesOf(bodyOf(t)).map((_, i) => samples[i] ?? ''),
    footer: partOf(t, 'FOOTER')?.text ?? '',
    buttons: buttonsOf(t).flatMap((b): Button[] => {
      if (b.type === 'URL') {
        const url = b.url ?? '';
        const prefix = url.split('{{')[0] ?? '';
        const sample = b.example?.[0] ?? '';
        return [{ type: 'URL', text: b.text ?? '', url, example: sample.startsWith(prefix) ? sample.slice(prefix.length) : sample }];
      }
      if (b.type === 'QUICK_REPLY') return [{ type: 'QUICK_REPLY', text: b.text ?? '' }];
      if (b.type === 'PHONE_NUMBER') return [{ type: 'PHONE_NUMBER', text: b.text ?? '', phone: b.phone_number ?? '' }];
      return [];
    }),
  };
}

/** The message a program sends to Meta to use this template. */
export function sendPayload(t: Template) {
  const samples = partOf(t, 'BODY')?.example?.body_text?.[0] ?? [];
  const vars = variablesOf(bodyOf(t));
  const link = buttonsOf(t).findIndex((b) => b.type === 'URL' && b.url?.includes('{{'));
  const components: unknown[] = [];
  const file = headerFileOf(t)?.toLowerCase();
  if (file) components.push({ type: 'header', parameters: [{ type: file, [file]: { link: 'https://example.com/your-file' } }] });
  if (vars.length) components.push({ type: 'body', parameters: vars.map((v, i) => ({ type: 'text', text: samples[i] ?? `value ${v}` })) });
  if (link >= 0) components.push({ type: 'button', sub_type: 'url', index: String(link), parameters: [{ type: 'text', text: 'abc123xyz' }] });
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '91XXXXXXXXXX',
    type: 'template',
    template: { name: t.name, language: { code: t.language }, components },
  };
}

import { normalizePhone } from '@atlease/shared';
import { Router } from 'express';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { parse } from '../../lib/validate';
import { authenticate, requireSuperAdmin } from '../../middleware/auth';
import { metaGraph, metaIds } from '../notifications/meta-graph';
import { downloadHeaderSample, HEADER_FILES, headerFileComponent, isHeaderFile, savedHeaderMedia, uploadTemplateSample } from '../whatsapp-inbox/cloud-api';
import { templateFileLink } from '../whatsapp-inbox/media-links';

/**
 * Super admin: WhatsApp message templates on the Atlease WhatsApp account, straight on Meta.
 * Mounted at /v1/platform/whatsapp.
 *   GET    /templates          every template with its review status
 *   POST   /templates          send a new template to Meta for review
 *   PUT    /templates/:id      change an existing template's text; Meta reviews it again
 *   DELETE /templates?name=    delete a template (every language of that name)
 *   POST   /file-link          a signed link to upload a header photo, video or PDF
 *   POST   /test               send an approved template to one number
 */
export const platformWhatsappRouter = Router();
platformWhatsappRouter.use(authenticate, requireSuperAdmin);

type MetaComponent = {
  type: string;
  format?: string;
  text?: string;
  example?: { header_handle?: string[] };
  buttons?: { type: string; text?: string; url?: string; phone_number?: string }[];
};
type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  rejected_reason?: string;
  components: MetaComponent[];
};

/** {{1}}, {{2}}, … found in a text, as numbers, without repeats, in order. */
const variablesOf = (text: string) => [...new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

const text = (max: number) => z.string().trim().min(1).max(max);
const buttonSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('URL'), text: text(25), url: text(2000), example: z.string().trim().max(2000).optional() }),
  z.object({ type: z.literal('QUICK_REPLY'), text: text(25) }),
  z.object({ type: z.literal('PHONE_NUMBER'), text: text(25), phone: text(20) }),
]);

const createSchema = z
  .object({
    name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, 'Name: only small letters, numbers and _ (e.g. payment_reminder)'),
    language: z.string().trim().min(2).max(15).default('en'),
    category: z.enum(['UTILITY', 'MARKETING']),
    header: z.string().trim().max(60).optional(),
    headerFormat: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT']).default('TEXT'),
    /** From a file-link upload. An edit may leave it out to keep the file Meta has. */
    headerHandle: z.string().trim().max(5000).optional(),
    body: text(1024),
    bodyExamples: z.array(z.string().trim().min(1, 'Fill a sample for every variable').max(200)).default([]),
    footer: z.string().trim().max(60).optional(),
    buttons: z.array(buttonSchema).max(10).default([]),
  })
  .superRefine((t, ctx) => {
    const vars = variablesOf(t.body);
    if (vars.some((v, i) => v !== i + 1)) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'Body variables must be {{1}}, {{2}}, {{3}}… with no number skipped' });
    }
    if (vars.length !== t.bodyExamples.length) {
      ctx.addIssue({ code: 'custom', path: ['bodyExamples'], message: `Body has ${vars.length} variables: give ${vars.length} samples` });
    }
    if (/^\s*\{\{|\}\}\s*$/.test(t.body)) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'Meta does not allow the body to start or end with a variable' });
    }
    if (t.header?.includes('{{')) ctx.addIssue({ code: 'custom', path: ['header'], message: 'Header cannot have variables here' });
    if (t.footer?.includes('{{')) ctx.addIssue({ code: 'custom', path: ['footer'], message: 'Footer cannot have variables' });
    t.buttons.forEach((b, i) => {
      if (b.type !== 'URL') return;
      if (!/^https?:\/\//.test(b.url)) ctx.addIssue({ code: 'custom', path: ['buttons', i, 'url'], message: 'Button URL must start with https://' });
      const dynamic = b.url.includes('{{');
      if (dynamic && !/\{\{1\}\}$/.test(b.url)) {
        ctx.addIssue({ code: 'custom', path: ['buttons', i, 'url'], message: 'A link button can have only {{1}}, at the very end of the URL' });
      }
      if (dynamic && !b.example) ctx.addIssue({ code: 'custom', path: ['buttons', i, 'example'], message: 'Give a sample value for the link button' });
    });
  });

/** The template as Meta wants it. */
function componentsOf(t: z.infer<typeof createSchema>, handle = t.headerHandle) {
  const components: Record<string, unknown>[] = [];
  if (isHeaderFile(t.headerFormat)) {
    if (!handle) throw badRequest(`Choose a sample ${HEADER_FILES[t.headerFormat].what} for the header`);
    components.push({ type: 'HEADER', format: t.headerFormat, example: { header_handle: [handle] } });
  } else if (t.header) components.push({ type: 'HEADER', format: 'TEXT', text: t.header });
  components.push({
    type: 'BODY',
    text: t.body,
    ...(t.bodyExamples.length > 0 && { example: { body_text: [t.bodyExamples] } }),
  });
  if (t.footer) components.push({ type: 'FOOTER', text: t.footer });
  if (t.buttons.length > 0) {
    components.push({
      type: 'BUTTONS',
      buttons: t.buttons.map((b) => {
        if (b.type === 'QUICK_REPLY') return { type: 'QUICK_REPLY', text: b.text };
        if (b.type === 'PHONE_NUMBER') return { type: 'PHONE_NUMBER', text: b.text, phone_number: b.phone };
        const dynamic = b.url.includes('{{1}}');
        return { type: 'URL', text: b.text, url: b.url, ...(dynamic && { example: [b.url.replace('{{1}}', b.example ?? '')] }) };
      }),
    });
  }
  return components;
}

platformWhatsappRouter.get('/templates', async (_req, res) => {
  const { wabaId } = metaIds();
  const out: MetaTemplate[] = [];
  let after = '';
  do {
    const q = new URLSearchParams({ fields: 'id,name,language,status,category,rejected_reason,components', limit: '100' });
    if (after) q.set('after', after);
    const page = await metaGraph<{ data: MetaTemplate[]; paging?: { next?: string; cursors?: { after?: string } } }>(
      `${wabaId}/message_templates?${q.toString()}`,
    );
    out.push(...page.data);
    after = page.paging?.next ? (page.paging.cursors?.after ?? '') : '';
  } while (after && out.length < 1000);
  res.json({
    data: out.map((t) => ({
      id: t.id,
      name: t.name,
      language: t.language,
      status: t.status,
      category: t.category,
      rejectedReason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : null,
      components: t.components,
    })),
  });
});

platformWhatsappRouter.post('/templates', async (req, res) => {
  const { wabaId } = metaIds();
  const t = parse(createSchema, req.body);
  const components = componentsOf(t);
  const created = await metaGraph<{ id: string; status: string; category: string }>(`${wabaId}/message_templates`, {
    method: 'POST',
    body: { name: t.name, language: t.language, category: t.category, parameter_format: 'POSITIONAL', components },
  });
  await audit(req, { action: 'whatsapp_template.create', entityType: 'WhatsAppTemplate', entityId: created.id, meta: { name: t.name, language: t.language } });
  res.status(201).json({ data: created });
});

/** Meta wants the sample file with every edit: takes the one it shows for the template and uploads it again. */
async function sampleAgain(t: MetaTemplate, format: keyof typeof HEADER_FILES): Promise<string | undefined> {
  const header = t.components.find((c) => c.type === 'HEADER');
  const file = header?.format === format ? await downloadHeaderSample(format, header.example?.header_handle?.[0]) : null;
  if (!file) return undefined;
  const up = await uploadTemplateSample(file.body, file.mimeType, `sample.${file.mimeType.split('/')[1]}`);
  if (!up.ok) throw new AppError(502, 'META_ERROR', up.error);
  return up.handle;
}

platformWhatsappRouter.post('/file-link', (req, res) => {
  const { use } = parse(z.object({ use: z.enum(['sample', 'send']) }), req.body);
  metaIds();
  const url = templateFileLink(use);
  if (!url) throw new AppError(503, 'PUBLIC_API_URL_NOT_SET', 'Set PUBLIC_API_URL on the server to send files.');
  res.json({ data: { url } });
});

/** Meta lets only these be edited; one in review has to be decided first. */
const EDITABLE = ['APPROVED', 'REJECTED', 'PAUSED'];

platformWhatsappRouter.put('/templates/:id', async (req, res) => {
  const { wabaId } = metaIds();
  const t = parse(createSchema, req.body);
  // The id must be a template of our own account; name and language never change.
  const found = await metaGraph<{ data: MetaTemplate[] }>(
    `${wabaId}/message_templates?${new URLSearchParams({ name: t.name, fields: 'id,name,language,status,category,components', limit: '100' }).toString()}`,
  );
  const current = found.data.find((x) => x.id === req.params.id && x.name === t.name && x.language === t.language);
  if (!current) throw notFound('Template');
  if (!EDITABLE.includes(current.status)) throw badRequest(`This template is ${current.status.toLowerCase()}. It cannot be edited now.`);
  const handle = isHeaderFile(t.headerFormat) && !t.headerHandle ? await sampleAgain(current, t.headerFormat) : t.headerHandle;
  await metaGraph(current.id, { method: 'POST', body: { components: componentsOf(t, handle) } });
  await audit(req, { action: 'whatsapp_template.edit', entityType: 'WhatsAppTemplate', entityId: current.id, meta: { name: t.name, language: t.language } });
  res.json({ data: { id: current.id } });
});

platformWhatsappRouter.delete('/templates', async (req, res) => {
  const { wabaId } = metaIds();
  const { name } = parse(z.object({ name: z.string().trim().regex(/^[a-z0-9_]{1,512}$/) }), req.query);
  await metaGraph(`${wabaId}/message_templates?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
  await audit(req, { action: 'whatsapp_template.delete', entityType: 'WhatsAppTemplate', meta: { name } });
  res.status(204).end();
});

const testSchema = z.object({
  name: z.string().trim().min(1),
  language: z.string().trim().min(2),
  phone: z.string().trim().min(1),
  params: z.array(z.string().trim().min(1, 'Fill every variable')).default([]),
  buttonParam: z.string().trim().optional(),
  media: z.object({ id: z.string().regex(/^\d{1,40}$/), fileName: z.string().trim().max(200).optional() }).optional(),
});

platformWhatsappRouter.post('/test', async (req, res) => {
  const { wabaId, phoneNumberId } = metaIds();
  const input = parse(testSchema, req.body);
  const phone = normalizePhone(input.phone);
  if (!phone) throw badRequest('Enter a valid mobile number');

  const found = await metaGraph<{ data: MetaTemplate[] }>(
    `${wabaId}/message_templates?${new URLSearchParams({ name: input.name, fields: 'name,language,status,components' }).toString()}`,
  );
  const template = found.data.find((t) => t.name === input.name && t.language === input.language);
  if (!template) throw notFound('Template');
  if (template.status !== 'APPROVED') throw badRequest(`This template is ${template.status.toLowerCase()}, not approved yet`);

  const bodyVars = variablesOf(template.components.find((c) => c.type === 'BODY')?.text ?? '');
  if (input.params.length !== bodyVars.length) throw badRequest(`This template needs ${bodyVars.length} values`);
  const buttons = template.components.find((c) => c.type === 'BUTTONS')?.buttons ?? [];
  const linkIndex = buttons.findIndex((b) => b.type === 'URL' && b.url?.includes('{{'));
  if (linkIndex >= 0 && !input.buttonParam) throw badRequest('Fill the link button value');

  const header = template.components.find((c) => c.type === 'HEADER');
  const format = header?.format;
  // No file chosen: the one the template was made with.
  const media = input.media ?? (isHeaderFile(format) ? await savedHeaderMedia(template.name, format, header?.example?.header_handle?.[0]) : null);
  if (isHeaderFile(format) && !media) throw badRequest(`Choose the ${HEADER_FILES[format].what} for the top of the message`);

  const components: Record<string, unknown>[] = [];
  if (isHeaderFile(format) && media) components.push(headerFileComponent(format, media));
  if (bodyVars.length > 0) components.push({ type: 'body', parameters: input.params.map((p) => ({ type: 'text', text: p })) });
  if (linkIndex >= 0) {
    components.push({ type: 'button', sub_type: 'url', index: String(linkIndex), parameters: [{ type: 'text', text: input.buttonParam }] });
  }
  const sent = await metaGraph<{ messages?: { id: string; message_status?: string }[] }>(`${phoneNumberId}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      // The number has been on more than one messaging account: name ours, or Meta may not find the template.
      messaging_account_id: wabaId,
      recipient_type: 'individual',
      to: phone.replace(/^\+/, ''),
      type: 'template',
      template: { name: template.name, language: { code: template.language }, components },
    },
  });
  await audit(req, { action: 'whatsapp_template.test', entityType: 'WhatsAppTemplate', meta: { name: template.name, to: phone } });
  res.json({ data: { messageId: sent.messages?.[0]?.id ?? null, status: sent.messages?.[0]?.message_status ?? null } });
});

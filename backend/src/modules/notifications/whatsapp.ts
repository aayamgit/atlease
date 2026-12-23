/**
 * WhatsApp Business template messages through wa0.in (the Aayam account). Only approved templates
 * can be sent; their variables go in as body parameters and, for a link button, the part of the
 * URL after the fixed prefix.
 */
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';

export const whatsappReady = () => Boolean(env.WHATSAPP_API_URL && env.WHATSAPP_API_KEY);

export interface WhatsAppTemplate {
  name: string;
  /** {{1}}, {{2}}, … of the body, in order. */
  body: string[];
  /** The variable part of the first URL button, if the template has one. */
  button?: string;
}

/** Sends one template message. Resolves with the provider's queue id; throws when it is refused. */
export async function sendWhatsAppTemplate(phone: string, template: WhatsAppTemplate): Promise<string | null> {
  if (!env.WHATSAPP_API_URL || !env.WHATSAPP_API_KEY) throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'WhatsApp is not set up yet.');
  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: template.body.map((text) => ({ type: 'text', text })) },
  ];
  if (template.button !== undefined) {
    components.push({ type: 'button', sub_type: 'url', index: 0, parameters: [{ type: 'text', text: template.button }] });
  }
  const payload = {
    // Their API wants the number with country code and no "+": 91XXXXXXXXXX.
    to: phone.replace(/^\+/, ''),
    recipient_type: 'individual',
    type: 'template',
    template: { language: { policy: 'deterministic', code: env.WHATSAPP_TEMPLATE_LANGUAGE }, name: template.name, components },
  };

  type Reply = { message?: { queue_id?: string; message_status?: string }; success?: boolean; error?: string; meta?: { developer_message?: string } };
  let reply: Reply | null = null;
  let status = 0;
  try {
    const res = await fetch(env.WHATSAPP_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': env.WHATSAPP_API_KEY },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    status = res.status;
    reply = (await res.json().catch(() => null)) as Reply | null;
  } catch (err) {
    logger.error({ err, template: template.name }, 'WhatsApp request failed');
    throw new AppError(502, 'WHATSAPP_FAILED', 'Could not send the WhatsApp message. Please try again.');
  }
  const queueId = reply?.message?.queue_id ?? null;
  if (status !== 200 || !queueId || reply?.success === false) {
    logger.error({ status, template: template.name, error: reply?.error ?? reply?.meta?.developer_message }, 'WhatsApp refused the message');
    throw new AppError(502, 'WHATSAPP_FAILED', 'WhatsApp did not accept the message. Please try again or send it by SMS.');
  }
  logger.info({ template: template.name, queueId }, 'WhatsApp message queued');
  return queueId;
}

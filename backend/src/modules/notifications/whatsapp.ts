/**
 * Automatic WhatsApp messages (admission link, rent reminder, receipt) from the atLease number,
 * through Meta's Cloud API. Only approved templates can be sent; their variables go in as body
 * parameters and, for a link button, the part of the URL after the fixed prefix.
 */
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { chatConfigured, sendTemplateByName } from '../whatsapp-inbox/cloud-api';
import { chatFor, sendOut, waIdOf } from '../whatsapp-inbox/inbox.service';

export const whatsappReady = chatConfigured;

export interface WhatsAppTemplate {
  name: string;
  /** {{1}}, {{2}}, … of the body, in order. */
  body: string[];
  /** The variable part of the first URL button, if the template has one. */
  button?: string;
}

/**
 * Sends one template message; throws when WhatsApp refuses it. It is kept in the person's live
 * chat, where its delivery shows, but without the button's secret link code.
 */
export async function sendWhatsAppTemplate(phone: string, template: WhatsAppTemplate): Promise<void> {
  if (!whatsappReady()) throw new AppError(503, 'WHATSAPP_NOT_SET_UP', 'WhatsApp is not set up yet.');
  const chat = await chatFor(waIdOf(phone));
  const message = await sendOut(
    chat,
    { name: 'atLease (automatic)' },
    { type: 'template', text: template.body.join(' · '), templateName: template.name },
    () => sendTemplateByName(chat.waId, template.name, env.WHATSAPP_TEMPLATE_LANGUAGE, template.body, template.button),
  );
  if (message.status === 'failed') {
    logger.error({ template: template.name, error: message.error }, 'WhatsApp refused the message');
    throw new AppError(502, 'WHATSAPP_FAILED', 'WhatsApp did not accept the message. Please try again.');
  }
}

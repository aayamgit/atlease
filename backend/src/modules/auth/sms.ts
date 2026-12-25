import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { DLT } from './dlt-templates';

/** What goes into a rent reminder SMS. */
export interface ReminderSms {
  name: string;
  amount: string;
  /** Which month(s) the rent is for, e.g. "January 2027" or "Nov 2026 to Jan 2027". */
  month: string;
  hostel: string;
  link: string;
}

/** What goes into a payment received SMS. */
export interface ReceiptSms {
  name: string;
  amount: string;
  month: string;
  hostel: string;
  /** Receipt number, e.g. RCPT-2026-00012. */
  receipt: string;
  link: string;
}

export interface SmsProvider {
  readonly name: string;
  /** Resolves with the gateway's job id, when it gives one. */
  sendOtp(phone: string, code: string): Promise<string | null | void>;
  /** False when no DLT template for receipts is set up: no receipt SMS then. */
  readonly canSendReceipts: boolean;
  sendReceipt(phone: string, receipt: ReceiptSms): Promise<void>;
  /** False when no DLT template for reminders is set up: reminders then skip SMS. */
  readonly canSendReminders: boolean;
  sendReminder(phone: string, reminder: ReminderSms): Promise<void>;
}

/** Fills {name}, {amount}, {month}, {hostel} and {link} into a reminder template. */
export const fillReminder = (template: string, r: ReminderSms) =>
  template
    .replaceAll('{name}', r.name)
    .replaceAll('{amount}', r.amount)
    .replaceAll('{month}', r.month)
    .replaceAll('{hostel}', r.hostel)
    .replaceAll('{link}', r.link);

/** Fills {name}, {amount}, {month}, {hostel}, {receipt} and {link} into a receipt template. */
export const fillReceipt = (template: string, r: ReceiptSms) =>
  template
    .replaceAll('{name}', r.name)
    .replaceAll('{amount}', r.amount)
    .replaceAll('{month}', r.month)
    .replaceAll('{hostel}', r.hostel)
    .replaceAll('{receipt}', r.receipt)
    .replaceAll('{link}', r.link);

const DEV_RECEIPT_TEXT = 'Hi {name}, we received Rs {amount} for {month} at {hostel}. Receipt {receipt}: {link} - atLease';

const DEV_REMINDER_TEXT = 'Hi {name}, your rent of Rs {amount} for {month} at {hostel} is due. Pay by cash or online: {link} - atLease';

/** Development only: prints the OTP to the API logs instead of sending an SMS. */
const consoleProvider: SmsProvider = {
  name: 'console',
  async sendOtp(phone, code) {
    logger.warn({ phone }, `[console SMS] OTP for ${phone} is ${code}`);
  },
  canSendReminders: true,
  async sendReminder(phone, reminder) {
    logger.warn({ phone }, `[console SMS] ${fillReminder(env.SMS_REMINDER_TEMPLATE ?? DEV_REMINDER_TEXT, reminder)}`);
  },
  canSendReceipts: true,
  async sendReceipt(phone, receipt) {
    logger.warn({ phone }, `[console SMS] ${fillReceipt(env.SMS_RECEIPT_TEMPLATE ?? DEV_RECEIPT_TEXT, receipt)}`);
  },
};

export interface SmsGatewayHubConfig {
  apiUrl: string;
  apiKey: string;
  senderId: string;
  entityId: string;
  templateId: string;
  /** DLT-registered text with "{otp}" where the code goes. */
  template: string;
  /** DLT-registered reminder text and its template id, when set up. */
  reminderTemplate?: string | undefined;
  reminderTemplateId?: string | undefined;
  /** DLT-registered payment received text and its template id, when set up. */
  receiptTemplate?: string | undefined;
  receiptTemplateId?: string | undefined;
  channel: string;
  route?: string | undefined;
}

/**
 * SMSGatewayHub HTTP API (India). Indian operators only deliver texts that match a DLT-registered
 * template for the sender ID, so the message is built from the registered template.
 */
export function smsGatewayHubProvider(config: SmsGatewayHubConfig): SmsProvider {
  const send = async (phone: string, text: string, templateId: string, what: string) => {
    // Kept running without the key, so the reason is saved on the OTP instead of a failed deploy.
    if (!config.apiKey) throw new AppError(503, 'SMS_NOT_SET_UP', 'SMS_API_KEY is not set on the server.');
    const params = new URLSearchParams({
      APIKey: config.apiKey,
      senderid: config.senderId,
      channel: config.channel,
      DCS: '0',
      flashsms: '0',
      // Their API wants the number with country code and no "+": 91XXXXXXXXXX.
      number: phone.replace(/^\+/, ''),
      text,
      EntityId: config.entityId,
      dlttemplateid: templateId,
      ...(config.route ? { route: config.route } : {}),
    });
    type HubResponse = { ErrorCode?: string; ErrorMessage?: string; JobId?: string };
    let body: HubResponse | null = null;
    try {
      const res = await fetch(`${config.apiUrl}?${params.toString()}`, { signal: AbortSignal.timeout(30_000) });
      body = (await res.json().catch(() => null)) as HubResponse | null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      logger.error({ err, phone }, 'SMSGatewayHub request failed');
      throw new AppError(502, 'SMS_FAILED', `Could not send the ${what} SMS. Please try again.`);
    }
    const ok = body?.ErrorCode === '000' || body?.ErrorCode === '0';
    if (!ok) {
      logger.error({ phone, errorCode: body?.ErrorCode, errorMessage: body?.ErrorMessage }, `SMSGatewayHub rejected the ${what} SMS`);
      throw new AppError(502, 'SMS_FAILED', `Could not send the ${what} SMS. Please try again.`, {
        errorCode: body?.ErrorCode,
        errorMessage: body?.ErrorMessage,
      });
    }
    logger.info({ phone, jobId: body?.JobId }, `${what} SMS sent`);
    return body?.JobId ? String(body.JobId) : null;
  };
  return {
    name: 'smsgatewayhub',
    sendOtp: (phone, code) => send(phone, config.template.replaceAll('{otp}', code), config.templateId, 'OTP'),
    canSendReminders: Boolean(config.reminderTemplate && config.reminderTemplateId),
    async sendReminder(phone, reminder) {
      if (!config.reminderTemplate || !config.reminderTemplateId) throw new AppError(503, 'SMS_NOT_SET_UP', 'Reminder SMS is not set up yet.');
      await send(phone, fillReminder(config.reminderTemplate, reminder), config.reminderTemplateId, 'reminder');
    },
    canSendReceipts: Boolean(config.receiptTemplate && config.receiptTemplateId),
    async sendReceipt(phone, receipt) {
      if (!config.receiptTemplate || !config.receiptTemplateId) throw new AppError(503, 'SMS_NOT_SET_UP', 'Receipt SMS is not set up yet.');
      await send(phone, fillReceipt(config.receiptTemplate, receipt), config.receiptTemplateId, 'receipt');
    },
  };
}

let configured: SmsProvider | undefined;

export function getSmsProvider(): SmsProvider {
  if (configured) return configured;
  switch (env.SMS_PROVIDER) {
    case 'console':
      configured = consoleProvider;
      break;
    case 'smsgatewayhub':
      configured = smsGatewayHubProvider({
        apiUrl: env.SMS_API_URL,
        apiKey: env.SMS_API_KEY ?? '',
        senderId: DLT.senderId,
        entityId: DLT.entityId,
        templateId: DLT.otp.templateId,
        template: DLT.otp.text,
        reminderTemplate: env.SMS_REMINDER_TEMPLATE,
        reminderTemplateId: env.SMS_REMINDER_TEMPLATE_ID,
        receiptTemplate: env.SMS_RECEIPT_TEMPLATE,
        receiptTemplateId: env.SMS_RECEIPT_TEMPLATE_ID,
        channel: env.SMS_CHANNEL,
        route: env.SMS_ROUTE,
      });
      break;
  }
  return configured;
}

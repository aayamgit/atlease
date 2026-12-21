import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';

export interface SmsProvider {
  readonly name: string;
  sendOtp(phone: string, code: string): Promise<void>;
}

/** Development only: prints the OTP to the API logs instead of sending an SMS. */
const consoleProvider: SmsProvider = {
  name: 'console',
  async sendOtp(phone, code) {
    logger.warn({ phone }, `[console SMS] OTP for ${phone} is ${code}`);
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
  channel: string;
  route?: string | undefined;
}

/**
 * SMSGatewayHub HTTP API (India). Indian operators only deliver texts that match a DLT-registered
 * template for the sender ID, so the message is built from the registered template.
 */
export function smsGatewayHubProvider(config: SmsGatewayHubConfig): SmsProvider {
  return {
    name: 'smsgatewayhub',
    async sendOtp(phone, code) {
      const params = new URLSearchParams({
        APIKey: config.apiKey,
        senderid: config.senderId,
        channel: config.channel,
        DCS: '0',
        flashsms: '0',
        // Their API wants the number with country code and no "+": 91XXXXXXXXXX.
        number: phone.replace(/^\+/, ''),
        text: config.template.replaceAll('{otp}', code),
        EntityId: config.entityId,
        dlttemplateid: config.templateId,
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
        throw new AppError(502, 'SMS_FAILED', 'Could not send the OTP SMS. Please try again.');
      }
      const ok = body?.ErrorCode === '000' || body?.ErrorCode === '0';
      if (!ok) {
        logger.error({ phone, errorCode: body?.ErrorCode, errorMessage: body?.ErrorMessage }, 'SMSGatewayHub rejected the OTP SMS');
        throw new AppError(502, 'SMS_FAILED', 'Could not send the OTP SMS. Please try again.');
      }
      logger.info({ phone, jobId: body?.JobId }, 'OTP SMS sent');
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
        senderId: env.SMS_SENDER_ID ?? '',
        entityId: env.SMS_DLT_ENTITY_ID ?? '',
        templateId: env.SMS_DLT_TEMPLATE_ID ?? '',
        template: env.SMS_OTP_TEMPLATE ?? '',
        channel: env.SMS_CHANNEL,
        route: env.SMS_ROUTE,
      });
      break;
  }
  return configured;
}

import { env } from '../../config/env';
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

export function getSmsProvider(): SmsProvider {
  switch (env.SMS_PROVIDER) {
    case 'console':
      return consoleProvider;
  }
}

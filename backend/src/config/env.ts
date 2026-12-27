import { normalizePhone, OTP_LENGTH } from '@atlease/shared';
import { z } from 'zod';

// Local development reads apps/api/.env. Production (DigitalOcean) and tests set real env vars.
if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: fall back to the process environment.
  }
}

/**
 * An SMS text. Hosting dashboards keep quotes pasted from a .env file ("..."), which would put them
 * into the SMS, and operators then drop it for not matching the DLT template. So outer quotes go.
 */
const smsText = z
  .string()
  .transform((s) => s.trim().replace(/^(["'])([\s\S]*)\1$/, '$2').trim())
  .optional();

/**
 * A token or id. Pasting into a hosting dashboard can bring quotes, spaces, a line break or an
 * invisible character (such as a zero-width space) along, which breaks the Authorization header.
 * These values are plain ASCII with no quotes, so anything else goes.
 */
const tokenValue = z
  .string()
  .transform((s) => s.replace(/[^\x21-\x7E]/g, '').replace(/["'`]/g, '') || undefined)
  .optional();

const csv = z
  .string()
  .default('')
  .transform((s) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Number of proxies in front of the app (DigitalOcean App Platform adds one). */
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),

    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
    /** 32-byte key as 64 hex chars, used to encrypt ID numbers at rest. */
    DATA_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Fa-f0-9]{64}$/, 'DATA_ENCRYPTION_KEY must be 64 hex characters (32 bytes)'),

    /** Browser origins allowed to call the API directly. The web apps call it server-side, so this is usually empty. */
    CORS_ORIGINS: csv,
    /**
     * Shared with the two Next.js apps. Requests carrying it may tell the API the real visitor IP,
     * so rate limits count visitors and not the web server.
     */
    BFF_SHARED_SECRET: z.string().min(32, 'BFF_SHARED_SECRET must be at least 32 characters').optional(),
    /** Phone numbers (comma separated) that get the super admin panel. */
    SUPER_ADMIN_PHONES: csv.transform((list) =>
      list.map((p) => normalizePhone(p)).filter((p): p is string => p !== null),
    ),
    TRIAL_DAYS: z.coerce.number().int().min(0).max(365).default(14),

    /**
     * Unset: SMSGatewayHub in production, the log ("console") elsewhere. Sender, entity id and the
     * OTP template are fixed DLT values in modules/auth/dlt-templates.ts; only the API key is here.
     */
    SMS_PROVIDER: z.enum(['console', 'smsgatewayhub']).optional(),
    /** SMSGatewayHub (India, DLT). */
    SMS_API_URL: z.url().default('https://www.smsgatewayhub.com/api/mt/SendSMS'),
    SMS_API_KEY: z.string().optional().or(z.literal('').transform(() => undefined)),
    /**
     * Rent reminder SMS: its own DLT template and id. The text may use {name}, {amount}, {month},
     * {hostel} and {link}. Without both, reminders go by app notification only.
     */
    SMS_REMINDER_TEMPLATE: smsText,
    SMS_REMINDER_TEMPLATE_ID: z.string().optional(),
    /**
     * Payment received SMS with the receipt link: its own DLT template and id. The text may use
     * {name}, {amount}, {month}, {hostel}, {receipt} and {link}. Without both, no receipt SMS.
     */
    SMS_RECEIPT_TEMPLATE: smsText,
    SMS_RECEIPT_TEMPLATE_ID: z.string().optional(),

    /** WhatsApp Business messages through wa0.in (Aayam). Off unless the URL and key are set. */
    WHATSAPP_API_URL: z.url().optional(),
    WHATSAPP_API_KEY: z.string().optional(),
    WHATSAPP_WABA_ID: tokenValue,
    /** Meta WhatsApp Cloud API (graph.facebook.com): access token, sending number's id and Graph version. Used by the admin's template page. */
    WHATSAPP_META_TOKEN: tokenValue,
    WHATSAPP_PHONE_NUMBER_ID: tokenValue,
    WHATSAPP_API_VERSION: tokenValue.transform((v) => v ?? 'v25.0'),
    /**
     * Live chat on the same Meta number. The app secret (Meta app -> App settings -> Basic) checks
     * each webhook's X-Hub-Signature-256; without it every webhook is refused. The verify token is
     * any long random string, typed again in Meta's webhook setup.
     */
    WHATSAPP_APP_SECRET: tokenValue,
    WHATSAPP_VERIFY_TOKEN: tokenValue,
    /** Approved template names. The form link one: body {{1}} name, {{2}} hostel; URL button {{1}} = link code. */
    WHATSAPP_FORM_TEMPLATE: z.string().default('admission_form_link'),
    /** Rent reminder: body {{1}} name, {{2}} hostel, {{3}} month, {{4}} amount; URL button {{1}} = pay link code. */
    WHATSAPP_REMINDER_TEMPLATE: z.string().default('payment_reminder'),
    /** Payment received: body {{1}} name, {{2}} hostel, {{3}} amount, {{4}} month, {{5}} receipt no.; URL button {{1}} = receipt code. */
    WHATSAPP_RECEIPT_TEMPLATE: z.string().default('paymnt_cofrm'),
    WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('en'),
    /** 2 = transactional on most SMSGatewayHub accounts; some accounts use "OTP". */
    SMS_CHANNEL: z.string().default('2'),
    /** Route id from the SMSGatewayHub panel, if the account needs one. */
    SMS_ROUTE: z.string().optional(),
    /** How long an OTP works. Keep it equal to what the SMS text promises. */
    OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
    /** Fixed OTP for local development and tests. Refused in production. */
    OTP_DEV_CODE: z
      .string()
      .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `OTP_DEV_CODE must be ${OTP_LENGTH} digits`)
      .optional(),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(30),

    /** Firebase service account JSON, base64 encoded. Push notifications are off without it. */
    FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().optional(),
    /** iPhone notifications go straight to Apple: the .p8 key file in base64, its Key ID and the Team ID. */
    APNS_KEY_BASE64: tokenValue,
    APNS_KEY_ID: tokenValue,
    APNS_TEAM_ID: tokenValue,
    /** The iPhone app's bundle id. */
    APNS_TOPIC: tokenValue.transform((v) => v ?? 'com.atlease.app'),

    /**
     * Photo storage: AWS S3 or any S3-compatible service (DigitalOcean Spaces). Photo upload is
     * off until bucket and keys are set. Leave STORAGE_ENDPOINT empty for AWS S3.
     */
    STORAGE_ENDPOINT: z.url().optional().or(z.literal('').transform(() => undefined)),
    STORAGE_REGION: z.string().default('us-east-1'),
    STORAGE_BUCKET: z.string().optional().or(z.literal('').transform(() => undefined)),
    STORAGE_ACCESS_KEY_ID: z.string().optional().or(z.literal('').transform(() => undefined)),
    STORAGE_SECRET_ACCESS_KEY: z.string().optional().or(z.literal('').transform(() => undefined)),
    /** Folder inside the bucket, so one bucket can serve several environments. */
    STORAGE_PREFIX: z.string().default('atlease'),

    /** The owner website (Next.js). Admission links point here: <PUBLIC_WEB_URL>/join/<token>. */
    PUBLIC_WEB_URL: z.url().default('http://localhost:3000'),

    /** Public https address of this API, e.g. https://api.atlease.in. Cashfree sends payment webhooks here. */
    PUBLIC_API_URL: z.url().optional().or(z.literal('').transform(() => undefined)),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.OTP_DEV_CODE) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_DEV_CODE'],
        message: 'OTP_DEV_CODE must not be set in production: anyone could log in as anyone',
      });
    }
  })
  .transform((env) => ({
    ...env,
    SMS_PROVIDER: env.SMS_PROVIDER ?? (env.NODE_ENV === 'production' ? 'smsgatewayhub' : 'console'),
  }));

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
  // The logger depends on this config, so report straight to stderr.
  console.error(`Invalid environment configuration:\n${lines.join('\n')}`);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;

import { normalizePhone } from '@atlease/shared';
import { z } from 'zod';

// Local development reads apps/api/.env. Production (DigitalOcean) and tests set real env vars.
if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: fall back to the process environment.
  }
}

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

    SMS_PROVIDER: z.enum(['console']).default('console'),
    /** Fixed OTP for local development and tests. Refused in production. */
    OTP_DEV_CODE: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(30),

    /** Firebase service account JSON, base64 encoded. Push notifications are off without it. */
    FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().optional(),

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
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
  // The logger depends on this config, so report straight to stderr.
  console.error(`Invalid environment configuration:\n${lines.join('\n')}`);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;

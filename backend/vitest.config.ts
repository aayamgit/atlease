import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    // Test files share one in-memory replica set, so run them one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-only-secret-that-is-long-enough-1234',
      DATA_ENCRYPTION_KEY: 'a'.repeat(64),
      OTP_DEV_CODE: '123456',
      OTP_RESEND_COOLDOWN_SECONDS: '0',
      SUPER_ADMIN_PHONES: '+919000000001',
      BFF_SHARED_SECRET: 'test-bff-secret-test-bff-secret-12345',
    },
  },
});

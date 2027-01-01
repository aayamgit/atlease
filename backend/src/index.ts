import { createApp } from './app';
import { env } from './config/env';
import { connectDb, disconnectDb } from './lib/db';
import { logger } from './lib/logger';
import { startBillingScheduler } from './lib/scheduler';
import { backfillMemberCodes } from './modules/members/member-codes';
import { syncGatewayIndexes } from './modules/gateway/gateway.service';
import { backfillSiteSlugs } from './modules/sites/sites.service';

async function main(): Promise<void> {
  if (env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console') {
    logger.warn('SMS_PROVIDER is "console": OTPs only appear in these logs. Connect an SMS provider before launch.');
  }
  await connectDb();

  const server = createApp().listen(env.PORT, () => {
    logger.info(`Atlease API listening on port ${env.PORT}`);
  });
  const stopScheduler = startBillingScheduler();
  void backfillMemberCodes();
  void syncGatewayIndexes();
  void backfillSiteSlugs();

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Shutting down');
    stopScheduler();
    server.close(() => {
      disconnectDb()
        .catch((err) => logger.error({ err }, 'Error while closing MongoDB'))
        .finally(() => process.exit(0));
    });
    // Do not hang forever on open keep-alive connections.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'API failed to start');
  process.exit(1);
});

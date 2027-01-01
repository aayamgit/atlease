import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { notFound } from './lib/errors';
import { logger } from './lib/logger';
import { authenticate, requireMembership } from './middleware/auth';
import { resolveClientIp } from './middleware/client-ip';
import { errorHandler } from './middleware/error-handler';
import { platformUpiRouter, upiClaimsRouter } from './modules/upi/upi.routes';
import { platformSiteRouter, publicSitesRouter } from './modules/sites/sites.routes';
import { authRouter, meRouter } from './modules/auth/auth.routes';
import { billingRouter } from './modules/billing/billing.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { cashfreeWebhookRouter, gatewayRouter } from './modules/gateway/gateway.routes';
import { platformGatewayRouter } from './modules/gateway/platform-gateway.routes';
import { platformStaffRouter } from './modules/platform/platform-staff.routes';
import { platformTransactionsRouter } from './modules/platform/platform-transactions.routes';
import { platformWhatsappRouter } from './modules/platform/platform-whatsapp.routes';
import { platformWhatsappInboxRouter, whatsappFilesRouter, whatsappWebhookRouter } from './modules/whatsapp-inbox/inbox.routes';
import { hostelsRouter } from './modules/hostels/hostels.routes';
import { organizationRouter } from './modules/organization/organization.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { publicInvitesRouter } from './modules/invites/invites.routes';
import { publicPayRouter } from './modules/reminders/pay-link.routes';
import { publicReceiptsRouter } from './modules/billing/receipt-public.routes';
import { expensesRouter } from './modules/expenses/expenses.routes';
import { staffRouter } from './modules/staff/staff.routes';
import { studentSelfRouter, studentsRouter } from './modules/students/students.routes';
import { notificationsRouter, staffComplaintsRouter, tenantComplaintsRouter } from './modules/complaints/complaints.routes';
import { bellRouter, myBellRouter } from './modules/bell/bell.routes';

function v1Router(): Router {
  const v1 = Router();
  v1.use('/auth', authRouter);
  v1.use('/me', meRouter);
  v1.use('/organization', organizationRouter);
  // Before the general platform routes: Cashfree keys per business and per hostel.
  v1.use('/platform/organizations/:orgId/payment-gateways', platformGatewayRouter);
  v1.use('/platform/organizations/:orgId/site', platformSiteRouter);
  v1.use('/platform/organizations/:orgId/hostels/:hostelId/upi', platformUpiRouter);
  v1.use('/platform/organizations/:orgId/staff', platformStaffRouter);
  v1.use('/platform/organizations/:orgId/hostels/:hostelId/transactions', platformTransactionsRouter);
  v1.use('/platform/whatsapp/inbox', platformWhatsappInboxRouter);
  v1.use('/platform/whatsapp', platformWhatsappRouter);
  v1.use('/platform', platformRouter);
  // No login: a tenant opens their admission link from an SMS. The link's secret is the key.
  v1.use('/public/invites', publicInvitesRouter);
  // No login: a tenant pays from the link in a rent reminder.
  v1.use('/public/pay', publicPayRouter);
  // No login: the receipt PDF from the link in a payment message.
  v1.use('/public/receipts', publicReceiptsRouter);
  // Each business's own website.
  v1.use('/public/sites', publicSitesRouter);

  // Everything below acts inside one organization.
  const org = Router();
  org.use(authenticate, requireMembership);
  org.use('/dashboard', dashboardRouter);
  org.use('/hostels', hostelsRouter);
  org.use('/students', studentsRouter);
  org.use('/staff', staffRouter);
  org.use('/expenses', expensesRouter);
  org.use('/my/complaints', tenantComplaintsRouter);
  org.use('/my/bell', myBellRouter);
  org.use('/my', studentSelfRouter);
  org.use('/complaints', staffComplaintsRouter);
  org.use('/notifications', notificationsRouter);
  org.use('/bell', bellRouter);
  org.use('/upi-claims', upiClaimsRouter);
  org.use(billingRouter);
  org.use(gatewayRouter);
  v1.use(org);
  return v1;
}

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(resolveClientIp);

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    }),
  );
  app.use(helmet());
  // WhatsApp chat files: the browser loads and uploads them here on signed links, from the
  // website's origin and with raw bodies, so this comes before the global CORS and JSON parser.
  app.use('/v1/public/whatsapp', whatsappFilesRouter);
  // The mobile app and the web apps' servers do not need CORS. Only listed browser origins get it.
  app.use(cors({ origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : false }));
  // Webhooks need the exact raw body to check signatures, so they come before the JSON parser.
  app.use('/v1/webhooks/cashfree', cashfreeWebhookRouter);
  app.use('/v1/webhooks/whatsapp', whatsappWebhookRouter);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', db: mongoose.connection.readyState === 1 ? 'up' : 'down' });
  });
  app.use('/v1', v1Router());

  app.use(() => {
    throw notFound('Route');
  });
  app.use(errorHandler);
  return app;
}

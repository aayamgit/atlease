import { todayISO } from '@atlease/shared';
import { runBillingJobs } from '../modules/billing/invoices';
import { runAutoReminders } from '../modules/reminders/reminders.service';
import { logger } from './logger';

const HOUR = 60 * 60_000;

/**
 * Runs billing every hour (and shortly after start-up): activates reservations whose date has
 * come, issues rent invoices for new periods and applies late fees. Every step is idempotent, so
 * several API instances may run it at once. Returns a function that stops the schedule.
 */
export function startBillingScheduler(): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runBillingJobs(todayISO());
      if (result.activated || result.invoiced || result.lateFees) logger.info(result, 'Billing jobs finished');
    } catch {
      // runBillingJobs already logged it; try again next hour.
    }
    try {
      // 1st to 8th of the month, mornings: remind tenants who owe money (once a day each).
      await runAutoReminders();
    } catch (err) {
      logger.error({ err }, 'Automatic rent reminders failed');
    } finally {
      running = false;
    }
  };
  const first = setTimeout(run, 15_000);
  const timer = setInterval(run, HOUR);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

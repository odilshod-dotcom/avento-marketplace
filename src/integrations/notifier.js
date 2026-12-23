// INTEGRATION INTERFACE: customer / partner notifications (email, SMS, push).
//
// AVENTO calls notify() on key events (application submitted, status changed, voucher issued).
// The default driver only writes to the log, because no email/SMS provider is configured.
// To integrate a real provider, implement a driver with the shape { send({ to, subject, text }) }
// and register it with setNotifier(). Failures in a driver never break the business transaction.
import { logger } from '../lib/logger.js';

const logDriver = {
  name: 'log',
  async send({ to, subject }) { logger.info('notification (log driver, not delivered)', { to, subject }); },
};
let driver = logDriver;

export const setNotifier = (d) => { driver = d; };
export function notify(msg) {
  Promise.resolve().then(() => driver.send(msg)).catch((e) => logger.error('notifier failed', { err: e.message }));
}

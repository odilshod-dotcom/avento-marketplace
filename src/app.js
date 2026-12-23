import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from './config.js';
import { requestLogger, sameOrigin, apiNotFound, errorHandler } from './middleware/common.js';
import { router as publicRouter } from './routes/public.js';
import { router as customerRouter } from './routes/customer.js';
import { router as partnerRouter } from './routes/partner.js';
import { router as adminRouter } from './routes/admin.js';
import { router as insuranceRouter } from './routes/insurance.js';
import { router as newsRouter, mediaRouter } from './routes/news.js';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');

// The customer page alone may load the Telegram SDK and be framed by Telegram Web (Mini App). Admin, partner and API stay unframeable.
const isCustomerPage = (req) => req.path === '/';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': [(req) => (isCustomerPage(req) ? "'self' https://telegram.org" : "'self'")], 'style-src': ["'self'"], 'img-src': ["'self'", 'data:'],
        'connect-src': ["'self'"], 'form-action': ["'self'"], 'frame-ancestors': [(req) => (isCustomerPage(req) ? 'https://web.telegram.org' : "'none'")],
        'upgrade-insecure-requests': config.https ? [] : null,
      },
    },
    hsts: config.https,
  }));
  app.use(requestLogger);

  app.use('/api', rateLimit({ windowMs: 60e3, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'Too many requests. Please slow down.' } } }));
  const authLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true,
    message: { error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } } });
  app.use(['/api/auth/login', '/api/auth/register', '/api/partner/auth/login', '/api/partner/auth/register', '/api/admin/auth/login'], authLimiter);
  const voucherLimiter = rateLimit({ windowMs: 60e3, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'Too many voucher checks. Try again shortly.' } } });
  app.use(['/api/vouchers/check', '/api/partner/vouchers'], voucherLimiter);

  app.use('/api', express.json({ limit: '50kb' }), sameOrigin, (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use('/api/admin', adminRouter);
  app.use('/api/partner', partnerRouter);
  // Insurance requests stay off in production until INSURANCE_ENABLED=true (the page is still a draft).
  const insuranceOn = !config.isProd || process.env.INSURANCE_ENABLED === 'true';
  if (insuranceOn) app.use('/api', insuranceRouter);
  app.use('/api', publicRouter, newsRouter, customerRouter);
  app.use('/api', apiNotFound);
  app.use('/media', mediaRouter);

  // Three independent front-ends + shared design system. Each can be deployed separately later.
  app.use('/shared', express.static(join(web, 'shared'), { maxAge: config.isProd ? '1h' : 0 }));
  app.use('/admin', (_req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex'); next(); }, express.static(join(web, 'admin')));
  app.use('/glass', express.static(join(web, 'glass')));
  app.use('/partner', express.static(join(web, 'partner')));
  if (!config.isProd) app.use('/insurance', express.static(join(web, '..', 'drafts', 'site', 'insurance')));
  app.use('/', express.static(join(web, 'site')));
  app.use(errorHandler);
  return app;
}

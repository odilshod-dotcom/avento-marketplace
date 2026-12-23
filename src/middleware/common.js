import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';
import { AppError } from '../lib/errors.js';

export function requestLogger(req, res, next) {
  req.id = randomUUID().slice(0, 8);
  const start = process.hrtime.bigint();
  res.setHeader('X-Request-Id', req.id);
  res.on('finish', () => {
    if (!req.originalUrl.startsWith('/api')) return;
    logger.info('request', {
      id: req.id, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode,
      ms: Math.round(Number(process.hrtime.bigint() - start) / 1e6), user: req.user?.id,
    });
  });
  next();
}

/** CSRF defence in depth: cookies are SameSite=Lax, and state-changing requests must be same-origin. */
export function sameOrigin(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    let host; try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.headers.host) throw new AppError(403, 'bad_origin', 'Cross-origin request blocked');
  }
  next();
}

export function apiNotFound(_req, _res, next) { next(new AppError(404, 'not_found', 'Unknown API endpoint')); }

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'bad_json', message: 'Malformed JSON' } });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'Request too large' } });
  logger.error('unhandled error', { id: req.id, path: req.originalUrl, err: err.message, stack: err.stack });
  res.status(500).json({ error: { code: 'internal', message: 'Something went wrong', requestId: req.id } });
}

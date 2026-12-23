import { createApp } from './app.js';
import { migrate } from './migrate.js';
import { ensureBaseData } from './seed.js';
import { purgeExpiredSessions } from './middleware/auth.js';
import { startBot } from './bot/telegram.js';
import { config } from './config.js';
import { logger } from './lib/logger.js';

migrate();
ensureBaseData();
const app = createApp();
const server = app.listen(config.port, config.host, () => logger.info('AVENTO listening', { host: config.host, port: config.port, env: config.env }));
startBot();
const timer = setInterval(purgeExpiredSessions, 3600e3); timer.unref();

function shutdown(sig) {
  logger.info('shutting down', { sig });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10e3).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

const env = process.env;
const isProd = env.NODE_ENV === 'production';

export const config = {
  env: env.NODE_ENV || 'development',
  isProd,
  port: Number(env.PORT || 3000),
  dbPath: env.DB_PATH || 'data/avento.db',
  sessionDays: Number(env.SESSION_DAYS || 14),
  host: env.HOST || '0.0.0.0',
  // true when users reach the site over HTTPS (HSTS, upgrade-insecure-requests, Secure cookies). Set HTTPS=false for plain-HTTP LAN installs.
  https: env.HTTPS ? env.HTTPS === 'true' : isProd,
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.HTTPS ? env.HTTPS === 'true' : isProd,
  trustProxy: env.TRUST_PROXY === 'true',
  // Public https:// address of the site and the BotFather token. The Telegram bot starts only when both are set.
  publicUrl: env.PUBLIC_URL || '',
  telegramToken: (env.TELEGRAM_BOT_TOKEN || '').trim(),
  logLevel: env.LOG_LEVEL || 'info',
  adminEmail: env.ADMIN_EMAIL || 'admin@avento.local',
  adminPassword: env.ADMIN_PASSWORD || '',
  backupDir: env.BACKUP_DIR || 'data/backups',
  backupKeep: Number(env.BACKUP_KEEP || 14),
};

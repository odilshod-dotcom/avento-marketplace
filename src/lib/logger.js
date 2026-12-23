import { config } from '../config.js';
const levels = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const min = levels[config.logLevel] ?? 20;

function emit(level, msg, meta) {
  if (levels[level] < min) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta });
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line + '\n');
}
export const logger = {
  debug: (m, x) => emit('debug', m, x),
  info: (m, x) => emit('info', m, x),
  warn: (m, x) => emit('warn', m, x),
  error: (m, x) => emit('error', m, x),
};

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { db, all, run, tx } from './db.js';
import { logger } from './lib/logger.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export function migrate() {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set(all('SELECT name FROM _migrations').map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let applied = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(dir, f), 'utf8');
    tx(() => { db.exec(sql); run('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)', f, new Date().toISOString()); });
    logger.info('migration applied', { name: f });
    applied++;
  }
  return applied;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const n = migrate();
  console.log(n ? `Applied ${n} migration(s).` : 'Database is up to date.');
}

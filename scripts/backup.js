// Consistent online backup of the SQLite database using the engine's backup API (safe while the server runs).
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../src/config.js';

mkdirSync(config.backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = join(config.backupDir, `avento-${stamp}.db`);
const src = new DatabaseSync(config.dbPath);
await backup(src, target);
src.close();
console.log(`Backup written: ${target}`);

const files = readdirSync(config.backupDir).filter((f) => /^avento-.*\.db$/.test(f)).sort();
for (const f of files.slice(0, Math.max(0, files.length - config.backupKeep))) {
  rmSync(join(config.backupDir, f)); console.log(`Pruned old backup: ${f}`);
}

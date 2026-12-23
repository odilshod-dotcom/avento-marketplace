// Thin data-access layer over node:sqlite. Swapping the database engine later only touches this file
// (plus SQL dialect details in the migrations).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';

if (config.dbPath !== ':memory:') mkdirSync(dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
const clean = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

export const all = (sql, ...p) => stmt(sql).all(...clean(p)).map((r) => ({ ...r }));
export const get = (sql, ...p) => { const r = stmt(sql).get(...clean(p)); return r ? { ...r } : undefined; };
export const run = (sql, ...p) => {
  const r = stmt(sql).run(...clean(p));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
};

/** Run fn inside an immediate (write-locking) transaction. Not re-entrant. */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

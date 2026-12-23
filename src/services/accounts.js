import { get, run, tx, now } from '../db.js';
import { hashPassword, verifyPassword, slugify } from '../lib/security.js';
import { AppError, conflict, unauthorized } from '../lib/errors.js';
import { getSettings } from './site.js';

const MAX_FAILS = 5;
const LOCK_MIN = 15;
// Pre-computed so unknown emails cost the same as wrong passwords (timing side channel).
const DUMMY = hashPassword('dummy-password-1');

export function authenticate(email, password, kind) {
  const u = get('SELECT * FROM users WHERE email = ? AND kind = ?', email, kind);
  const fail = () => unauthorized('Incorrect email or password');
  if (!u) { verifyPassword(password, DUMMY); throw fail(); }
  if (u.locked_until && u.locked_until > now()) throw new AppError(429, 'locked', 'Too many failed attempts. Try again in a few minutes.');
  if (!verifyPassword(password, u.password_hash)) {
    const fails = u.failed_logins + 1;
    if (fails >= MAX_FAILS) run('UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?', new Date(Date.now() + LOCK_MIN * 60e3).toISOString().replace(/\.\d{3}Z$/, 'Z'), u.id);
    else run('UPDATE users SET failed_logins = ? WHERE id = ?', fails, u.id);
    throw fail();
  }
  if (u.status !== 'active') throw new AppError(403, 'disabled', 'This account is disabled');
  run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', u.id);
  return u;
}

export function registerCustomer({ name, email, password, phone }) {
  if (!getSettings().registration_open) throw new AppError(403, 'registration_closed', 'Registration is currently closed');
  if (get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('An account with this email already exists', 'email_taken');
  const r = run('INSERT INTO users (email, password_hash, name, phone, kind) VALUES (?,?,?,?,?)',
    email, hashPassword(password), name, phone || null, 'customer');
  return r.id;
}

export function registerPartner({ name, email, password, phone, businessName, city }) {
  if (!getSettings().registration_open) throw new AppError(403, 'registration_closed', 'Registration is currently closed');
  if (get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('An account with this email already exists', 'email_taken');
  return tx(() => {
    const u = run('INSERT INTO users (email, password_hash, name, phone, kind) VALUES (?,?,?,?,?)',
      email, hashPassword(password), name, phone || null, 'partner');
    let slug = slugify(businessName), n = 1;
    while (get('SELECT 1 FROM partners WHERE slug = ?', slug)) slug = `${slugify(businessName)}-${++n}`;
    const status = getSettings().partner_auto_approve ? 'approved' : 'pending';
    run('INSERT INTO partners (user_id, business_name, slug, city, phone, status) VALUES (?,?,?,?,?,?)',
      u.id, businessName, slug, city || '', phone || '', status);
    return u.id;
  });
}

export function changePassword(userId, current, next) {
  const u = get('SELECT * FROM users WHERE id = ?', userId);
  if (!verifyPassword(current, u.password_hash)) throw new AppError(422, 'validation_failed', 'Current password is incorrect', { current: 'Incorrect password' });
  run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(next), now(), userId);
  // Sign out other sessions.
  run('DELETE FROM sessions WHERE user_id = ?', userId);
}

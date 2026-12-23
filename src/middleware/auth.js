import { all, get, run, now } from '../db.js';
import { config } from '../config.js';
import { randomToken, sha256 } from '../lib/security.js';
import { unauthorized, forbidden } from '../lib/errors.js';

// One cookie per audience so a person can be signed in to the customer site and the admin console at once.
export const AUDIENCES = {
  customer: { cookie: 'avento_c', kind: 'customer', path: '/' },
  partner: { cookie: 'avento_p', kind: 'partner', path: '/' },
  admin: { cookie: 'avento_a', kind: 'staff', path: '/' },
};

function readCookie(req, name) {
  const h = req.headers.cookie;
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// Telegram Web shows the customer site in an iframe, where a Lax cookie is never sent. That client marks its requests, and gets a cookie
// partitioned to the embedding site, so it is useless to any other page. Requires HTTPS.
const cookieScope = (req, audience) => (audience === 'customer' && config.cookieSecure && req.get('X-Avento-Embed') === '1'
  ? { sameSite: 'none', partitioned: true } : { sameSite: 'lax' });

export function startSession(res, userId, audience) {
  const token = randomToken();
  const expires = new Date(Date.now() + config.sessionDays * 86400e3);
  run('INSERT INTO sessions (token_hash, user_id, audience, expires_at, created_at) VALUES (?,?,?,?,?)',
    sha256(token), userId, audience, expires.toISOString(), now());
  res.cookie(AUDIENCES[audience].cookie, token, {
    httpOnly: true, ...cookieScope(res.req, audience), secure: config.cookieSecure, path: '/', expires,
  });
}

export function endSession(req, res, audience) {
  const a = AUDIENCES[audience];
  const token = readCookie(req, a.cookie);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(a.cookie, { path: '/', httpOnly: true, secure: config.cookieSecure, ...cookieScope(req, audience) });
}

/** Resolve the signed-in user for an audience, or null. */
export function currentUser(req, audience) {
  const a = AUDIENCES[audience];
  const token = readCookie(req, a.cookie);
  if (!token) return null;
  const row = get(
    `SELECT u.id, u.email, u.name, u.phone, u.kind, u.status, u.role_id, r.name AS role_name, r.permissions
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN roles r ON r.id = u.role_id
      WHERE s.token_hash = ? AND s.audience = ? AND s.expires_at > ?`,
    sha256(token), audience, now());
  if (!row || row.status !== 'active' || row.kind !== a.kind) return null;
  row.permissions = row.permissions ? JSON.parse(row.permissions) : [];
  delete row.status;
  return row;
}

export const can = (user, perm) => user.permissions.includes('*') || user.permissions.includes(perm);

/** Require a signed-in user for the audience; optionally a permission (admin) . */
export const requireAuth = (audience, permission) => (req, _res, next) => {
  const user = currentUser(req, audience);
  if (!user) throw unauthorized();
  if (permission && !can(user, permission)) throw forbidden();
  req.user = user;
  if (audience === 'partner') {
    req.partner = get('SELECT * FROM partners WHERE user_id = ?', user.id);
    if (!req.partner) throw forbidden('No partner profile');
  }
  next();
};

export function purgeExpiredSessions() {
  run('DELETE FROM sessions WHERE expires_at <= ?', now());
}

export function loadUserWithRole(userId) {
  const row = get(
    `SELECT u.id, u.email, u.name, u.phone, u.kind, u.role_id, r.name AS role_name, r.permissions
       FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?`, userId);
  if (row) row.permissions = row.permissions ? JSON.parse(row.permissions) : [];
  return row;
}

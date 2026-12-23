import { all, get, run, now } from '../db.js';

export const SETTING_DEFAULTS = {
  platform_name: 'AVENTO',
  support_email: 'support@avento.local',
  currency: 'USD',
  registration_open: true,
  partner_auto_approve: false,
  min_lead_hours: 2,
};
export const CONTENT_DEFAULTS = {
  hero_title: 'Car services from independent providers, in one place.',
  hero_subtitle: 'Compare independent providers and send one request.',
  about_title: 'About AVENTO',
  about_text: 'AVENTO is a marketplace. Independent providers set services and prices; you send one request.',
  about_points: JSON.stringify([
    { title: 'Independent providers', text: 'Reviewed by AVENTO before they appear.' },
    { title: 'One request, tracked', text: 'Send one request and follow its status.' },
    { title: 'Your data stays yours', text: 'Providers see your details only after they accept.' },
  ]),
  how_title: 'How AVENTO works',
  how_steps: JSON.stringify([
    { title: 'Find', text: 'Browse and compare services.' },
    { title: 'Request', text: 'Send a request. The provider confirms.' },
    { title: 'Save', text: 'Earn vouchers for other partners.' },
  ]),
  rewards_title: 'AVENTO Rewards',
  rewards_text: 'Complete a service, get a single-use voucher.',
  disclaimer: 'Services are provided by independent partners.',
  footer_text: 'Independent car services in one place.',
};

function decode(v) { try { return JSON.parse(v); } catch { return v; } }

export function getSettings() {
  const out = { ...SETTING_DEFAULTS };
  for (const r of all('SELECT key, value FROM settings')) if (r.key in out) out[r.key] = decode(r.value);
  return out;
}
export function getContent() {
  const out = { ...CONTENT_DEFAULTS };
  for (const r of all('SELECT key, value FROM content')) if (r.key in out) out[r.key] = r.value;
  return out;
}
export function putKV(table, entries) {
  for (const [k, v] of Object.entries(entries)) {
    run(`INSERT INTO ${table} (key, value, updated_at) VALUES (?,?,?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      k, table === 'settings' ? JSON.stringify(v) : String(v), now());
  }
}
export const publicSettings = () => {
  const s = getSettings();
  return { platform_name: s.platform_name, support_email: s.support_email, currency: s.currency, registration_open: s.registration_open };
};

export function audit(req, action, entity, entityId, meta) {
  run('INSERT INTO audit_log (actor_user_id, action, entity, entity_id, meta, ip, created_at) VALUES (?,?,?,?,?,?,?)',
    req.user?.id ?? null, action, entity, entityId == null ? null : String(entityId), meta ? JSON.stringify(meta) : null, req.ip, now());
}

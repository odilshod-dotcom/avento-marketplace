import { Router } from 'express';
import { all, get, run, tx, now } from '../db.js';
import { parse, z, text, optText, email, password, phone, id, time, bool } from '../lib/validate.js';
import { AppError, notFound, forbidden } from '../lib/errors.js';
import { requireAuth, startSession, endSession, currentUser } from '../middleware/auth.js';
import { authenticate, registerPartner, changePassword } from '../services/accounts.js';
import { changeStatus, viewForPartner, STATUSES } from '../services/applications.js';
import { verifyForPartner } from '../services/vouchers.js';

export const router = Router();
const auth = requireAuth('partner');

const partnerView = (p) => p && ({
  id: p.id, business_name: p.business_name, slug: p.slug, description: p.description, city: p.city, address: p.address,
  phone: p.phone, website: p.website, status: p.status, rewards_participating: !!p.rewards_participating,
});
const meView = (u, p) => ({ user: { id: u.id, email: u.email, name: u.name }, partner: partnerView(p) });

router.post('/auth/register', (req, res) => {
  const b = parse(z.object({ name: text(2, 100), email, password, phone, businessName: text(2, 120), city: optText(80) }), req.body);
  const uid = registerPartner(b);
  startSession(res, uid, 'partner');
  const u = get('SELECT * FROM users WHERE id = ?', uid);
  res.status(201).json(meView(u, get('SELECT * FROM partners WHERE user_id = ?', uid)));
});
router.post('/auth/login', (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body);
  const u = authenticate(b.email, b.password, 'partner');
  startSession(res, u.id, 'partner');
  res.json(meView(u, get('SELECT * FROM partners WHERE user_id = ?', u.id)));
});
router.post('/auth/logout', (req, res) => { endSession(req, res, 'partner'); res.json({ ok: true }); });
router.get('/auth/me', (req, res) => {
  const u = currentUser(req, 'partner');
  res.json(u ? meView(u, get('SELECT * FROM partners WHERE user_id = ?', u.id)) : { user: null, partner: null });
});
router.post('/auth/password', auth, (req, res) => {
  const b = parse(z.object({ current: z.string().min(1), next: password }), req.body);
  changePassword(req.user.id, b.current, b.next);
  startSession(res, req.user.id, 'partner');
  res.json({ ok: true });
});

// ---- business profile
router.get('/profile', auth, (req, res) => res.json(partnerView(req.partner)));
router.patch('/profile', auth, (req, res) => {
  const b = parse(z.object({
    business_name: text(2, 120), description: optText(2000), city: optText(80), address: optText(200),
    phone: z.string().trim().max(30).optional().default(''), website: z.string().trim().max(200).optional().default('')
      .refine((v) => !v || /^https?:\/\//i.test(v), 'Must start with http:// or https://'),
    rewards_participating: bool,
  }), req.body);
  run(`UPDATE partners SET business_name=?, description=?, city=?, address=?, phone=?, website=?, rewards_participating=?, updated_at=? WHERE id=?`,
    b.business_name, b.description, b.city, b.address, b.phone, b.website, b.rewards_participating, now(), req.partner.id);
  res.json(partnerView(get('SELECT * FROM partners WHERE id = ?', req.partner.id)));
});

// ---- services & pricing
const serviceBody = z.object({
  category_id: id, title: text(3, 120), description: optText(2000),
  price: z.coerce.number().min(0).max(1e7), price_type: z.enum(['fixed', 'from']).default('fixed'),
  duration_min: z.coerce.number().int().min(5).max(1440).optional().nullable().transform((v) => v ?? null), active: bool.default(true),
});
const svcRow = (r) => ({ ...r, active: !!r.active });

router.get('/services', auth, (req, res) => {
  res.json(all(`SELECT s.*, c.name AS category_name FROM services s JOIN categories c ON c.id = s.category_id
                 WHERE s.partner_id = ? ORDER BY s.active DESC, s.title`, req.partner.id).map(svcRow));
});
function assertCategory(cid) {
  if (!get('SELECT 1 FROM categories WHERE id = ? AND active = 1', cid)) throw new AppError(422, 'validation_failed', 'Unknown category', { category_id: 'Choose a category' });
}
router.post('/services', auth, (req, res) => {
  const b = parse(serviceBody, req.body); assertCategory(b.category_id);
  const r = run(`INSERT INTO services (partner_id, category_id, title, description, price_cents, price_type, duration_min, active, created_at, updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?)`, req.partner.id, b.category_id, b.title, b.description, Math.round(b.price * 100), b.price_type, b.duration_min, b.active, now(), now());
  res.status(201).json(svcRow(get('SELECT * FROM services WHERE id = ?', r.id)));
});
function ownService(req) {
  const s = get('SELECT * FROM services WHERE id = ? AND partner_id = ?', parse(id, req.params.id), req.partner.id);
  if (!s) throw notFound('Service not found');
  return s;
}
router.patch('/services/:id', auth, (req, res) => {
  const s = ownService(req);
  const b = parse(serviceBody, req.body); assertCategory(b.category_id);
  run(`UPDATE services SET category_id=?, title=?, description=?, price_cents=?, price_type=?, duration_min=?, active=?, updated_at=? WHERE id=?`,
    b.category_id, b.title, b.description, Math.round(b.price * 100), b.price_type, b.duration_min, b.active, now(), s.id);
  res.json(svcRow(get('SELECT * FROM services WHERE id = ?', s.id)));
});
router.delete('/services/:id', auth, (req, res) => {
  const s = ownService(req);
  if (get('SELECT 1 FROM applications WHERE service_id = ? LIMIT 1', s.id)) {
    run('UPDATE services SET active = 0, updated_at = ? WHERE id = ?', now(), s.id);
    return res.json({ archived: true });
  }
  run('DELETE FROM services WHERE id = ?', s.id);
  res.json({ deleted: true });
});

// ---- availability (weekly opening hours)
router.get('/availability', auth, (req, res) => {
  res.json(all('SELECT weekday, opens, closes FROM availability WHERE partner_id = ? ORDER BY weekday, opens', req.partner.id));
});
router.put('/availability', auth, (req, res) => {
  const b = parse(z.object({
    windows: z.array(z.object({ weekday: z.coerce.number().int().min(0).max(6), opens: time, closes: time })
      .refine((w) => w.opens < w.closes, 'Closing time must be after opening time')).max(28),
  }), req.body);
  tx(() => {
    run('DELETE FROM availability WHERE partner_id = ?', req.partner.id);
    for (const w of b.windows) run('INSERT OR IGNORE INTO availability (partner_id, weekday, opens, closes) VALUES (?,?,?,?)', req.partner.id, w.weekday, w.opens, w.closes);
  });
  res.json(all('SELECT weekday, opens, closes FROM availability WHERE partner_id = ? ORDER BY weekday, opens', req.partner.id));
});

// ---- incoming applications & bookings
const APP_SELECT = `SELECT a.*, u.name AS customer_name, v.code AS voucher_code
  FROM applications a JOIN users u ON u.id = a.customer_id LEFT JOIN vouchers v ON v.id = a.voucher_id`;

router.get('/applications', auth, (req, res) => {
  const status = req.query.status;
  if (status && !STATUSES.includes(status)) throw new AppError(422, 'validation_failed', 'Unknown status');
  const rows = status
    ? all(`${APP_SELECT} WHERE a.partner_id = ? AND a.status = ? ORDER BY a.preferred_at IS NULL, a.preferred_at, a.id DESC`, req.partner.id, status)
    : all(`${APP_SELECT} WHERE a.partner_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 200`, req.partner.id);
  res.json(rows.map(viewForPartner));
});
router.get('/applications/:id', auth, (req, res) => {
  const a = get(`${APP_SELECT} WHERE a.id = ? AND a.partner_id = ?`, parse(id, req.params.id), req.partner.id);
  if (!a) throw notFound('Application not found');
  const events = all('SELECT status, note, created_at FROM application_events WHERE application_id = ? ORDER BY id', a.id);
  res.json({ ...viewForPartner(a), events });
});
router.post('/applications/:id/status', auth, (req, res) => {
  if (req.partner.status !== 'approved') throw forbidden('Your business profile must be approved first');
  const b = parse(z.object({ status: z.enum(['accepted', 'rejected', 'completed']), note: optText(500) }), req.body);
  const a = get('SELECT id FROM applications WHERE id = ? AND partner_id = ?', parse(id, req.params.id), req.partner.id);
  if (!a) throw notFound('Application not found');
  changeStatus(a.id, 'partner', req.user.id, b.status, b.note);
  res.json(viewForPartner(get(`${APP_SELECT} WHERE a.id = ?`, a.id)));
});

// ---- voucher verification
router.get('/vouchers/:code', auth, (req, res) => res.json(verifyForPartner(req.params.code, req.partner.id)));

// ---- analytics
router.get('/analytics', auth, (req, res) => {
  const pid = req.partner.id;
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of all('SELECT status, COUNT(*) n FROM applications WHERE partner_id = ? GROUP BY status', pid)) byStatus[r.status] = r.n;
  const money = get(`SELECT COALESCE(SUM(total_cents),0) revenue, COALESCE(SUM(discount_cents),0) discounts
                       FROM applications WHERE partner_id = ? AND status = 'completed'`, pid);
  const since = new Date(Date.now() - 29 * 86400e3).toISOString().slice(0, 10);
  const counts = Object.fromEntries(all(`SELECT substr(created_at,1,10) d, COUNT(*) n FROM applications WHERE partner_id = ? AND substr(created_at,1,10) >= ? GROUP BY d`, pid, since).map((r) => [r.d, r.n]));
  const daily = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10); daily.push({ date: d, count: counts[d] || 0 }); }
  const top = all(`SELECT service_title AS title, COUNT(*) n, SUM(total_cents) revenue FROM applications
                    WHERE partner_id = ? AND status = 'completed' GROUP BY service_id ORDER BY n DESC LIMIT 5`, pid);
  const vouchers = get('SELECT COUNT(*) n FROM voucher_redemptions WHERE partner_id = ? AND released_at IS NULL', pid).n;
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const decided = byStatus.accepted + byStatus.completed + byStatus.rejected;
  const upcoming = all(`SELECT a.id, a.ref, a.service_title, a.preferred_at, u.name AS customer_name FROM applications a JOIN users u ON u.id = a.customer_id
                         WHERE a.partner_id = ? AND a.status = 'accepted' AND a.preferred_at IS NOT NULL ORDER BY a.preferred_at LIMIT 5`, pid)
    .map((r) => ({ ...r, customer_name: r.customer_name }));
  res.json({ byStatus, total, revenue_cents: money.revenue, discounts_cents: money.discounts, daily, top, vouchers_redeemed: vouchers, upcoming,
    acceptance_rate: decided ? Math.round(((byStatus.accepted + byStatus.completed) / decided) * 100) : null });
});

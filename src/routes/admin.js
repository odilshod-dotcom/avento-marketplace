import express, { Router } from 'express';
import { all, get, run, tx, now } from '../db.js';
import { parse, z, text, optText, email, password, id, bool, pageQuery } from '../lib/validate.js';
import { AppError, notFound, conflict, forbidden } from '../lib/errors.js';
import { requireAuth, startSession, endSession, currentUser, loadUserWithRole } from '../middleware/auth.js';
import { authenticate, changePassword } from '../services/accounts.js';
import { changeStatus, STATUSES } from '../services/applications.js';
import { createVoucher, addDays, effectiveStatus, normalizeCode } from '../services/vouchers.js';
import { getContent, getSettings, putKV, audit, CONTENT_DEFAULTS } from '../services/site.js';
import { hashPassword, slugify } from '../lib/security.js';

export const router = Router();
const need = (perm) => requireAuth('admin', perm);
const anyStaff = requireAuth('admin');

export const PERMISSIONS = {
  'customers.manage': 'Customers',
  'partners.manage': 'Partners',
  'services.manage': 'Services',
  'categories.manage': 'Categories',
  'applications.manage': 'Applications',
  'discounts.manage': 'Reward rules',
  'vouchers.manage': 'Vouchers',
  'content.manage': 'Website content',
  'settings.manage': 'Platform settings',
  'staff.manage': 'Employees, roles & audit log',
};

const meView = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role_name, permissions: u.permissions });

router.post('/auth/login', (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body);
  const u = authenticate(b.email, b.password, 'staff');
  startSession(res, u.id, 'admin');
  req.user = u;
  audit(req, 'login', 'user', u.id);
  res.json({ user: meView(loadUserWithRole(u.id)) });
});
router.post('/auth/logout', (req, res) => { endSession(req, res, 'admin'); res.json({ ok: true }); });
router.get('/auth/me', (req, res) => {
  const u = currentUser(req, 'admin');
  res.json({ user: u ? meView(u) : null });
});
router.post('/auth/password', anyStaff, (req, res) => {
  const b = parse(z.object({ current: z.string().min(1), next: password }), req.body);
  changePassword(req.user.id, b.current, b.next);
  startSession(res, req.user.id, 'admin');
  audit(req, 'password_change', 'user', req.user.id);
  res.json({ ok: true });
});
router.get('/permissions', anyStaff, (_req, res) => res.json(PERMISSIONS));
router.get('/partner-options', anyStaff, (_req, res) => {
  res.json(all('SELECT id, business_name, status FROM partners ORDER BY business_name'));
});

const like = (s) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
const paged = (q, total, items) => ({ items, total, page: q.page, pageSize: q.pageSize });
const offset = (q) => (q.page - 1) * q.pageSize;

// ---- insurance requests (contain personal data: applications staff only)
router.get('/insurance-requests', need('applications.manage'), (req, res) => {
  const q = parse(pageQuery, req.query);
  const total = get('SELECT COUNT(*) n FROM insurance_requests').n;
  res.json(paged(q, total, all('SELECT * FROM insurance_requests ORDER BY id DESC LIMIT ? OFFSET ?', q.pageSize, offset(q))));
});

// ---- dashboard
router.get('/dashboard', anyStaff, (_req, res) => {
  const n = (sql, ...a) => get(sql, ...a).n;
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of all('SELECT status, COUNT(*) n FROM applications GROUP BY status')) byStatus[r.status] = r.n;
  res.json({
    customers: n(`SELECT COUNT(*) n FROM users WHERE kind='customer'`),
    partners: n(`SELECT COUNT(*) n FROM partners WHERE status='approved'`),
    pending_partners: n(`SELECT COUNT(*) n FROM partners WHERE status='pending'`),
    services: n('SELECT COUNT(*) n FROM services WHERE active = 1'),
    applications: byStatus,
    vouchers_active: n(`SELECT COUNT(*) n FROM vouchers WHERE status='active' AND expires_at > ?`, now()),
    vouchers_redeemed: n('SELECT COUNT(*) n FROM voucher_redemptions WHERE released_at IS NULL'),
    discounts_cents: n('SELECT COALESCE(SUM(discount_cents),0) n FROM voucher_redemptions WHERE released_at IS NULL'),
    gmv_cents: n(`SELECT COALESCE(SUM(total_cents),0) n FROM applications WHERE status='completed'`),
  });
});

// ---- customers
router.get('/customers', need('customers.manage'), (req, res) => {
  const q = parse(pageQuery.extend({ q: z.string().trim().max(80).optional() }), req.query);
  const cond = q.q ? `AND (u.name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')` : '';
  const a = q.q ? [like(q.q), like(q.q)] : [];
  const total = get(`SELECT COUNT(*) n FROM users u WHERE u.kind='customer' ${cond}`, ...a).n;
  const items = all(`SELECT u.id, u.name, u.email, u.phone, u.status, u.created_at,
      (SELECT COUNT(*) FROM applications WHERE customer_id = u.id) AS applications
      FROM users u WHERE u.kind='customer' ${cond} ORDER BY u.id DESC LIMIT ? OFFSET ?`, ...a, q.pageSize, offset(q));
  res.json(paged(q, total, items));
});
router.patch('/customers/:id', need('customers.manage'), (req, res) => {
  const b = parse(z.object({ status: z.enum(['active', 'disabled']) }), req.body);
  const uid = parse(id, req.params.id);
  const r = run(`UPDATE users SET status = ?, updated_at = ? WHERE id = ? AND kind = 'customer'`, b.status, now(), uid);
  if (!r.changes) throw notFound('Customer not found');
  if (b.status === 'disabled') run('DELETE FROM sessions WHERE user_id = ?', uid);
  audit(req, `customer_${b.status}`, 'user', uid);
  res.json({ ok: true });
});

// ---- partners
router.get('/partners', need('partners.manage'), (req, res) => {
  const q = parse(pageQuery.extend({
    q: z.string().trim().max(80).optional(), status: z.enum(['pending', 'approved', 'suspended']).optional(),
  }), req.query);
  const w = []; const a = [];
  if (q.q) { w.push(`(p.business_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')`); a.push(like(q.q), like(q.q)); }
  if (q.status) { w.push('p.status = ?'); a.push(q.status); }
  const cond = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) n FROM partners p JOIN users u ON u.id = p.user_id ${cond}`, ...a).n;
  const items = all(`SELECT p.id, p.business_name, p.city, p.status, p.rewards_participating, p.created_at, u.email, u.name AS owner_name,
      (SELECT COUNT(*) FROM services WHERE partner_id = p.id) AS services,
      (SELECT COUNT(*) FROM applications WHERE partner_id = p.id) AS applications
      FROM partners p JOIN users u ON u.id = p.user_id ${cond}
      ORDER BY (p.status = 'pending') DESC, p.id DESC LIMIT ? OFFSET ?`, ...a, q.pageSize, offset(q));
  res.json(paged(q, total, items.map((i) => ({ ...i, rewards_participating: !!i.rewards_participating }))));
});
router.patch('/partners/:id', need('partners.manage'), (req, res) => {
  const b = parse(z.object({
    status: z.enum(['pending', 'approved', 'suspended']).optional(), rewards_participating: bool.optional(),
  }), req.body);
  const p = get('SELECT * FROM partners WHERE id = ?', parse(id, req.params.id));
  if (!p) throw notFound('Partner not found');
  run('UPDATE partners SET status = ?, rewards_participating = ?, updated_at = ? WHERE id = ?',
    b.status ?? p.status, b.rewards_participating ?? p.rewards_participating, now(), p.id);
  if (b.status === 'suspended') run('DELETE FROM sessions WHERE user_id = ?', p.user_id);
  audit(req, 'partner_update', 'partner', p.id, b);
  res.json({ ok: true });
});

// ---- categories
const catBody = z.object({
  name: text(2, 80), description: optText(300), sort_order: z.coerce.number().int().min(0).max(9999).default(0), active: bool.default(true),
});
router.get('/categories', anyStaff, (_req, res) => {
  res.json(all(`SELECT c.*, (SELECT COUNT(*) FROM services WHERE category_id = c.id) AS services
                  FROM categories c ORDER BY sort_order, name`).map((c) => ({ ...c, active: !!c.active })));
});
router.post('/categories', need('categories.manage'), (req, res) => {
  const b = parse(catBody, req.body);
  let slug = slugify(b.name); let n = 1;
  while (get('SELECT 1 FROM categories WHERE slug = ?', slug)) slug = `${slugify(b.name)}-${++n}`;
  const r = run('INSERT INTO categories (slug, name, description, sort_order, active) VALUES (?,?,?,?,?)', slug, b.name, b.description, b.sort_order, b.active);
  audit(req, 'category_create', 'category', r.id);
  res.status(201).json(get('SELECT * FROM categories WHERE id = ?', r.id));
});
router.patch('/categories/:id', need('categories.manage'), (req, res) => {
  const b = parse(catBody, req.body);
  const r = run('UPDATE categories SET name=?, description=?, sort_order=?, active=? WHERE id=?', b.name, b.description, b.sort_order, b.active, parse(id, req.params.id));
  if (!r.changes) throw notFound('Category not found');
  audit(req, 'category_update', 'category', req.params.id);
  res.json({ ok: true });
});
router.delete('/categories/:id', need('categories.manage'), (req, res) => {
  const cid = parse(id, req.params.id);
  if (get('SELECT 1 FROM services WHERE category_id = ? LIMIT 1', cid)) throw conflict('This category has services. Deactivate it instead.', 'in_use');
  if (get('SELECT 1 FROM reward_rules WHERE trigger_category_id = ? OR target_category_id = ? LIMIT 1', cid, cid)
    || get('SELECT 1 FROM vouchers WHERE category_id = ? LIMIT 1', cid)) {
    throw conflict('This category is used by reward rules or vouchers. Deactivate it instead.', 'in_use');
  }
  run('DELETE FROM categories WHERE id = ?', cid);
  audit(req, 'category_delete', 'category', cid);
  res.json({ ok: true });
});

// ---- promotions (shown on the public home page)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional().nullable().transform((v) => v || null);
const promoBody = z.object({
  title: text(3, 100), body: optText(400), badge: z.string().trim().max(16).optional().default(''),
  service_id: id.optional().nullable().transform((v) => v ?? null), category_id: id.optional().nullable().transform((v) => v ?? null),
  starts_on: day, ends_on: day, sort_order: z.coerce.number().int().min(0).max(9999).default(0), active: bool.default(true),
});
const promoRow = (p) => ({ ...p, active: !!p.active, starts_on: p.starts_at ? p.starts_at.slice(0, 10) : null, ends_on: p.ends_at ? p.ends_at.slice(0, 10) : null });
router.get('/promotions', anyStaff, (_req, res) => {
  res.json(all(`SELECT pr.*, c.name AS category_name, s.title AS service_title FROM promotions pr
                  LEFT JOIN categories c ON c.id = pr.category_id LEFT JOIN services s ON s.id = pr.service_id ORDER BY pr.sort_order, pr.id DESC`).map(promoRow));
});
function promoWrite(b) {
  if (b.starts_on && b.ends_on && b.ends_on < b.starts_on) throw new AppError(422, 'validation_failed', 'Invalid dates', { ends_on: 'Must not be before the start date' });
  if (b.service_id && !get('SELECT 1 FROM services WHERE id = ?', b.service_id)) throw new AppError(422, 'validation_failed', 'Invalid service', { service_id: 'Unknown service' });
  if (b.category_id && !get('SELECT 1 FROM categories WHERE id = ?', b.category_id)) throw new AppError(422, 'validation_failed', 'Invalid category', { category_id: 'Unknown category' });
  return [b.title, b.body, b.badge || null, b.service_id, b.category_id, b.starts_on ? `${b.starts_on}T00:00:00Z` : null, b.ends_on ? `${b.ends_on}T23:59:59Z` : null, b.sort_order, b.active ? 1 : 0];
}
router.post('/promotions', need('discounts.manage'), (req, res) => {
  const r = run('INSERT INTO promotions (title, body, badge, service_id, category_id, starts_at, ends_at, sort_order, active) VALUES (?,?,?,?,?,?,?,?,?)', ...promoWrite(parse(promoBody, req.body)));
  audit(req, 'promotion_create', 'promotion', r.id);
  res.status(201).json(promoRow(get('SELECT * FROM promotions WHERE id = ?', r.id)));
});
router.patch('/promotions/:id', need('discounts.manage'), (req, res) => {
  const r = run('UPDATE promotions SET title=?, body=?, badge=?, service_id=?, category_id=?, starts_at=?, ends_at=?, sort_order=?, active=?, updated_at=? WHERE id=?',
    ...promoWrite(parse(promoBody, req.body)), now(), parse(id, req.params.id));
  if (!r.changes) throw notFound('Promotion not found');
  audit(req, 'promotion_update', 'promotion', req.params.id);
  res.json({ ok: true });
});
router.delete('/promotions/:id', need('discounts.manage'), (req, res) => {
  run('DELETE FROM promotions WHERE id = ?', parse(id, req.params.id));
  audit(req, 'promotion_delete', 'promotion', req.params.id);
  res.json({ ok: true });
});

// ---- services (admin can manage any partner's services)
const svcBody = z.object({
  partner_id: id, category_id: id, title: text(3, 120), description: optText(2000), price: z.coerce.number().min(0).max(1e7),
  price_type: z.enum(['fixed', 'from']).default('fixed'),
  duration_min: z.coerce.number().int().min(5).max(1440).optional().nullable().transform((v) => v ?? null),
  active: bool.default(true),
});
function checkRefs(b) {
  if (!get('SELECT 1 FROM partners WHERE id = ?', b.partner_id)) throw new AppError(422, 'validation_failed', 'Unknown partner', { partner_id: 'Choose a partner' });
  if (!get('SELECT 1 FROM categories WHERE id = ?', b.category_id)) throw new AppError(422, 'validation_failed', 'Unknown category', { category_id: 'Choose a category' });
}
router.get('/services', need('services.manage'), (req, res) => {
  const q = parse(pageQuery.extend({ q: z.string().trim().max(80).optional() }), req.query);
  const cond = q.q ? `WHERE (s.title LIKE ? ESCAPE '\\' OR p.business_name LIKE ? ESCAPE '\\')` : '';
  const a = q.q ? [like(q.q), like(q.q)] : [];
  const total = get(`SELECT COUNT(*) n FROM services s JOIN partners p ON p.id = s.partner_id ${cond}`, ...a).n;
  const items = all(`SELECT s.id, s.title, s.description, s.price_cents, s.price_type, s.duration_min, s.active, s.partner_id, s.category_id,
      p.business_name, c.name AS category_name
      FROM services s JOIN partners p ON p.id = s.partner_id JOIN categories c ON c.id = s.category_id ${cond}
      ORDER BY s.id DESC LIMIT ? OFFSET ?`, ...a, q.pageSize, offset(q));
  res.json(paged(q, total, items.map((i) => ({ ...i, active: !!i.active }))));
});
router.post('/services', need('services.manage'), (req, res) => {
  const b = parse(svcBody, req.body); checkRefs(b);
  const r = run(`INSERT INTO services (partner_id, category_id, title, description, price_cents, price_type, duration_min, active, created_at, updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?)`,
    b.partner_id, b.category_id, b.title, b.description, Math.round(b.price * 100), b.price_type, b.duration_min, b.active, now(), now());
  audit(req, 'service_create', 'service', r.id);
  res.status(201).json({ id: r.id });
});
router.patch('/services/:id', need('services.manage'), (req, res) => {
  const b = parse(svcBody, req.body); checkRefs(b);
  const r = run(`UPDATE services SET partner_id=?, category_id=?, title=?, description=?, price_cents=?, price_type=?, duration_min=?, active=?, updated_at=? WHERE id=?`,
    b.partner_id, b.category_id, b.title, b.description, Math.round(b.price * 100), b.price_type, b.duration_min, b.active, now(), parse(id, req.params.id));
  if (!r.changes) throw notFound('Service not found');
  audit(req, 'service_update', 'service', req.params.id);
  res.json({ ok: true });
});
router.delete('/services/:id', need('services.manage'), (req, res) => {
  const sid = parse(id, req.params.id);
  if (get('SELECT 1 FROM applications WHERE service_id = ? LIMIT 1', sid)) {
    run('UPDATE services SET active = 0, updated_at = ? WHERE id = ?', now(), sid);
    audit(req, 'service_archive', 'service', sid);
    return res.json({ archived: true });
  }
  run('DELETE FROM services WHERE id = ?', sid);
  audit(req, 'service_delete', 'service', sid);
  res.json({ deleted: true });
});

// ---- applications
router.get('/applications', need('applications.manage'), (req, res) => {
  const q = parse(pageQuery.extend({ q: z.string().trim().max(80).optional(), status: z.enum(STATUSES).optional() }), req.query);
  const w = []; const a = [];
  if (q.q) { w.push(`(a.ref LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR p.business_name LIKE ? ESCAPE '\\')`); a.push(like(q.q), like(q.q), like(q.q)); }
  if (q.status) { w.push('a.status = ?'); a.push(q.status); }
  const cond = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const from = `FROM applications a JOIN users u ON u.id = a.customer_id JOIN partners p ON p.id = a.partner_id
                LEFT JOIN vouchers v ON v.id = a.voucher_id ${cond}`;
  const total = get(`SELECT COUNT(*) n ${from}`, ...a).n;
  const items = all(`SELECT a.id, a.ref, a.status, a.service_title, a.preferred_at, a.price_cents, a.discount_cents, a.total_cents, a.created_at,
      u.name AS customer_name, u.email AS customer_email, p.business_name AS partner_name, v.code AS voucher_code
      ${from} ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...a, q.pageSize, offset(q));
  res.json(paged(q, total, items));
});
router.post('/applications/:id/status', need('applications.manage'), (req, res) => {
  const b = parse(z.object({ status: z.enum(STATUSES), note: optText(500) }), req.body);
  const aid = parse(id, req.params.id);
  changeStatus(aid, 'admin', req.user.id, b.status, b.note);
  audit(req, 'application_status', 'application', aid, b);
  res.json({ ok: true });
});

// ---- reward rules (automatic discounts)
const ruleBody = z.object({
  name: text(3, 120),
  trigger_category_id: id.optional().nullable().transform((v) => v ?? null),
  target_category_id: id.optional().nullable().transform((v) => v ?? null),
  discount_type: z.enum(['percent', 'fixed']), discount_value: z.coerce.number().positive(),
  valid_days: z.coerce.number().int().min(1).max(730).default(90), active: bool.default(true),
}).superRefine((v, ctx) => {
  if (v.discount_type === 'percent' && (v.discount_value > 100 || !Number.isInteger(v.discount_value))) {
    ctx.addIssue({ code: 'custom', path: ['discount_value'], message: 'Percent must be a whole number from 1 to 100' });
  }
});
const stored = (b) => ({ ...b, discount_value: b.discount_type === 'percent' ? b.discount_value : Math.round(b.discount_value * 100) });
router.get('/reward-rules', need('discounts.manage'), (_req, res) => {
  res.json(all(`SELECT r.*, t.name AS trigger_name, g.name AS target_name,
      (SELECT COUNT(*) FROM vouchers WHERE rule_id = r.id) AS issued
      FROM reward_rules r LEFT JOIN categories t ON t.id = r.trigger_category_id
      LEFT JOIN categories g ON g.id = r.target_category_id ORDER BY r.id DESC`).map((r) => ({ ...r, active: !!r.active })));
});
router.post('/reward-rules', need('discounts.manage'), (req, res) => {
  const b = stored(parse(ruleBody, req.body));
  const r = run(`INSERT INTO reward_rules (name, trigger_category_id, target_category_id, discount_type, discount_value, valid_days, active)
                 VALUES (?,?,?,?,?,?,?)`, b.name, b.trigger_category_id, b.target_category_id, b.discount_type, b.discount_value, b.valid_days, b.active);
  audit(req, 'rule_create', 'reward_rule', r.id);
  res.status(201).json({ id: r.id });
});
router.patch('/reward-rules/:id', need('discounts.manage'), (req, res) => {
  const b = stored(parse(ruleBody, req.body));
  const r = run(`UPDATE reward_rules SET name=?, trigger_category_id=?, target_category_id=?, discount_type=?, discount_value=?, valid_days=?, active=? WHERE id=?`,
    b.name, b.trigger_category_id, b.target_category_id, b.discount_type, b.discount_value, b.valid_days, b.active, parse(id, req.params.id));
  if (!r.changes) throw notFound('Rule not found');
  audit(req, 'rule_update', 'reward_rule', req.params.id);
  res.json({ ok: true });
});
router.delete('/reward-rules/:id', need('discounts.manage'), (req, res) => {
  const rid = parse(id, req.params.id);
  if (get('SELECT 1 FROM vouchers WHERE rule_id = ? LIMIT 1', rid)) {
    run('UPDATE reward_rules SET active = 0 WHERE id = ?', rid);
    return res.json({ archived: true });
  }
  run('DELETE FROM reward_rules WHERE id = ?', rid);
  audit(req, 'rule_delete', 'reward_rule', rid);
  res.json({ deleted: true });
});

// ---- vouchers
router.get('/vouchers', need('vouchers.manage'), (req, res) => {
  const q = parse(pageQuery.extend({
    q: z.string().trim().max(80).optional(), status: z.enum(['active', 'redeemed', 'revoked', 'expired']).optional(),
  }), req.query);
  const w = []; const a = [];
  if (q.q) { w.push(`(v.code LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')`); a.push(like(normalizeCode(q.q)), like(q.q)); }
  if (q.status === 'expired') { w.push(`v.status = 'active' AND v.expires_at <= ?`); a.push(now()); }
  else if (q.status === 'active') { w.push(`v.status = 'active' AND v.expires_at > ?`); a.push(now()); }
  else if (q.status) { w.push('v.status = ?'); a.push(q.status); }
  const cond = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const from = `FROM vouchers v LEFT JOIN users u ON u.id = v.owner_user_id LEFT JOIN categories c ON c.id = v.category_id ${cond}`;
  const total = get(`SELECT COUNT(*) n ${from}`, ...a).n;
  const items = all(`SELECT v.id, v.code, v.discount_type, v.discount_value, v.status, v.expires_at, v.note, v.created_at,
      u.email AS owner_email, c.name AS category_name,
      (SELECT group_concat(p.business_name, ', ') FROM voucher_partners vp JOIN partners p ON p.id = vp.partner_id WHERE vp.voucher_id = v.id) AS partners
      ${from} ORDER BY v.id DESC LIMIT ? OFFSET ?`, ...a, q.pageSize, offset(q));
  for (const v of items) v.status = effectiveStatus(v);
  res.json(paged(q, total, items));
});
router.post('/vouchers', need('vouchers.manage'), (req, res) => {
  const b = parse(z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,24}$/, 'Letters, numbers and dashes, 4-24 characters')
      .optional().or(z.literal('').transform(() => undefined)),
    discount_type: z.enum(['percent', 'fixed']), discount_value: z.coerce.number().positive(),
    owner_email: email.optional().or(z.literal('').transform(() => undefined)),
    category_id: id.optional().nullable().transform((v) => v ?? null),
    partner_ids: z.array(id).max(50).default([]), valid_days: z.coerce.number().int().min(1).max(730).default(90), note: optText(200),
  }).superRefine((v, ctx) => {
    if (v.discount_type === 'percent' && (v.discount_value > 100 || !Number.isInteger(v.discount_value))) {
      ctx.addIssue({ code: 'custom', path: ['discount_value'], message: 'Percent must be a whole number from 1 to 100' });
    }
  }), req.body);
  let owner = null;
  if (b.owner_email) {
    owner = get(`SELECT id FROM users WHERE email = ? AND kind = 'customer'`, b.owner_email);
    if (!owner) throw new AppError(422, 'validation_failed', 'No customer with that email', { owner_email: 'No customer with that email' });
  }
  for (const pid of b.partner_ids) {
    if (!get('SELECT 1 FROM partners WHERE id = ?', pid)) throw new AppError(422, 'validation_failed', 'Unknown partner', { partner_ids: 'Unknown partner' });
  }
  const v = tx(() => createVoucher({
    code: b.code, discount_type: b.discount_type, discount_value: b.discount_type === 'percent' ? b.discount_value : Math.round(b.discount_value * 100),
    owner_user_id: owner?.id ?? null, category_id: b.category_id, expires_at: addDays(b.valid_days), note: b.note, created_by: req.user.id,
  }, b.partner_ids));
  audit(req, 'voucher_create', 'voucher', v.id, { code: v.code });
  res.status(201).json(v);
});
router.post('/vouchers/:id/revoke', need('vouchers.manage'), (req, res) => {
  const r = run(`UPDATE vouchers SET status = 'revoked' WHERE id = ? AND status = 'active'`, parse(id, req.params.id));
  if (!r.changes) throw conflict('Only active vouchers can be revoked');
  audit(req, 'voucher_revoke', 'voucher', req.params.id);
  res.json({ ok: true });
});
router.get('/redemptions', need('vouchers.manage'), (req, res) => {
  const q = parse(pageQuery, req.query);
  const total = get('SELECT COUNT(*) n FROM voucher_redemptions').n;
  const items = all(`SELECT vr.id, v.code, a.ref, p.business_name AS partner_name, u.email AS customer_email, vr.discount_cents, vr.redeemed_at, vr.released_at
      FROM voucher_redemptions vr JOIN vouchers v ON v.id = vr.voucher_id JOIN applications a ON a.id = vr.application_id
      JOIN partners p ON p.id = vr.partner_id JOIN users u ON u.id = vr.user_id ORDER BY vr.id DESC LIMIT ? OFFSET ?`, q.pageSize, offset(q));
  res.json(paged(q, total, items));
});

// ---- news (shown at the end of the public home page)
const newsBody = z.object({
  title: text(3, 160), body: optText(10000), published_on: z.string().date('Use YYYY-MM-DD'), active: bool.default(true),
});
const NEWS_COLS = 'id, title, body, published_on, active, image IS NOT NULL AS has_image';
const newsRow = (n) => ({ ...n, active: !!n.active, has_image: !!n.has_image });
router.get('/news', need('content.manage'), (_req, res) => {
  res.json(all(`SELECT ${NEWS_COLS} FROM news ORDER BY published_on DESC, id DESC`).map(newsRow));
});
router.post('/news', need('content.manage'), (req, res) => {
  const b = parse(newsBody, req.body);
  const r = run('INSERT INTO news (title, body, published_on, active) VALUES (?,?,?,?)', b.title, b.body, b.published_on, b.active);
  audit(req, 'news_create', 'news', r.id);
  res.status(201).json(newsRow(get(`SELECT ${NEWS_COLS} FROM news WHERE id = ?`, r.id)));
});
router.patch('/news/:id', need('content.manage'), (req, res) => {
  const b = parse(newsBody, req.body);
  const r = run('UPDATE news SET title=?, body=?, published_on=?, active=?, updated_at=? WHERE id=?', b.title, b.body, b.published_on, b.active, now(), parse(id, req.params.id));
  if (!r.changes) throw notFound('News not found');
  audit(req, 'news_update', 'news', req.params.id);
  res.json({ ok: true });
});
// The cover is sent as the raw file. The type comes from the bytes, not from the header.
function imageType(b) {
  if (!Buffer.isBuffer(b)) return null;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
router.put('/news/:id/image', need('content.manage'), express.raw({ type: 'image/*', limit: '3mb' }), (req, res) => {
  const type = imageType(req.body);
  if (!type) throw new AppError(422, 'validation_failed', 'Use a JPG, PNG or WebP picture', { image: 'Use a JPG, PNG or WebP picture' });
  const r = run('UPDATE news SET image=?, image_type=?, updated_at=? WHERE id=?', req.body, type, now(), parse(id, req.params.id));
  if (!r.changes) throw notFound('News not found');
  audit(req, 'news_image', 'news', req.params.id);
  res.json({ ok: true });
});
router.delete('/news/:id', need('content.manage'), (req, res) => {
  const r = run('DELETE FROM news WHERE id = ?', parse(id, req.params.id));
  if (!r.changes) throw notFound('News not found');
  audit(req, 'news_delete', 'news', req.params.id);
  res.json({ ok: true });
});

// ---- website content & settings
router.get('/content', need('content.manage'), (_req, res) => res.json({ values: getContent(), keys: Object.keys(CONTENT_DEFAULTS) }));
router.put('/content', need('content.manage'), (req, res) => {
  const shape = Object.fromEntries(Object.keys(CONTENT_DEFAULTS).map((k) => [k, z.string().max(4000).optional()]));
  const b = parse(z.object(shape).strict(), req.body);
  for (const key of ['how_steps', 'about_points']) {
    if (!b[key]) continue;
    try {
      const s = JSON.parse(b[key]);
      if (!Array.isArray(s) || s.some((x) => typeof x.title !== 'string' || typeof x.text !== 'string')) throw new Error('shape');
    } catch { throw new AppError(422, 'validation_failed', 'Invalid list', { [key]: 'Must be a JSON list of {title, text}' }); }
  }
  putKV('content', b);
  audit(req, 'content_update', 'content', null, { keys: Object.keys(b) });
  res.json({ values: getContent() });
});
router.get('/settings', need('settings.manage'), (_req, res) => res.json(getSettings()));
router.put('/settings', need('settings.manage'), (req, res) => {
  const b = parse(z.object({
    platform_name: text(2, 60), support_email: email, currency: z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO code'),
    registration_open: bool, partner_auto_approve: bool, min_lead_hours: z.coerce.number().int().min(0).max(168),
  }), req.body);
  try { new Intl.NumberFormat('en', { style: 'currency', currency: b.currency }); }
  catch { throw new AppError(422, 'validation_failed', 'Unknown currency', { currency: 'Unknown currency code' }); }
  putKV('settings', b);
  audit(req, 'settings_update', 'settings', null, b);
  res.json(getSettings());
});

// ---- employees, roles & audit log
const permList = z.array(z.enum(Object.keys(PERMISSIONS))).max(20);
router.get('/roles', need('staff.manage'), (_req, res) => {
  res.json(all(`SELECT r.*, (SELECT COUNT(*) FROM users WHERE role_id = r.id) AS members FROM roles r ORDER BY r.is_system DESC, r.name`)
    .map((r) => ({ ...r, permissions: JSON.parse(r.permissions), is_system: !!r.is_system })));
});
router.post('/roles', need('staff.manage'), (req, res) => {
  const b = parse(z.object({ name: text(2, 60), permissions: permList }), req.body);
  if (get('SELECT 1 FROM roles WHERE name = ?', b.name)) throw conflict('A role with this name exists');
  const r = run('INSERT INTO roles (name, permissions) VALUES (?,?)', b.name, JSON.stringify([...new Set(b.permissions)]));
  audit(req, 'role_create', 'role', r.id);
  res.status(201).json({ id: r.id });
});
router.patch('/roles/:id', need('staff.manage'), (req, res) => {
  const b = parse(z.object({ name: text(2, 60), permissions: permList }), req.body);
  const role = get('SELECT * FROM roles WHERE id = ?', parse(id, req.params.id));
  if (!role) throw notFound('Role not found');
  if (role.is_system) throw forbidden('System roles cannot be edited');
  run('UPDATE roles SET name = ?, permissions = ? WHERE id = ?', b.name, JSON.stringify([...new Set(b.permissions)]), role.id);
  audit(req, 'role_update', 'role', role.id, b);
  res.json({ ok: true });
});
router.delete('/roles/:id', need('staff.manage'), (req, res) => {
  const role = get('SELECT * FROM roles WHERE id = ?', parse(id, req.params.id));
  if (!role) throw notFound('Role not found');
  if (role.is_system) throw forbidden('System roles cannot be deleted');
  if (get('SELECT 1 FROM users WHERE role_id = ? LIMIT 1', role.id)) throw conflict('Reassign the employees in this role first', 'in_use');
  run('DELETE FROM roles WHERE id = ?', role.id);
  audit(req, 'role_delete', 'role', role.id);
  res.json({ ok: true });
});

router.get('/staff', need('staff.manage'), (_req, res) => {
  res.json(all(`SELECT u.id, u.name, u.email, u.status, u.role_id, r.name AS role_name, u.created_at
                  FROM users u JOIN roles r ON r.id = u.role_id WHERE u.kind = 'staff' ORDER BY u.id`));
});
router.post('/staff', need('staff.manage'), (req, res) => {
  const b = parse(z.object({ name: text(2, 100), email, password, role_id: id }), req.body);
  if (!get('SELECT 1 FROM roles WHERE id = ?', b.role_id)) throw new AppError(422, 'validation_failed', 'Unknown role', { role_id: 'Choose a role' });
  if (get('SELECT 1 FROM users WHERE email = ?', b.email)) throw conflict('An account with this email already exists', 'email_taken');
  const r = run(`INSERT INTO users (email, password_hash, name, kind, role_id) VALUES (?,?,?,'staff',?)`, b.email, hashPassword(b.password), b.name, b.role_id);
  audit(req, 'staff_create', 'user', r.id);
  res.status(201).json({ id: r.id });
});
router.patch('/staff/:id', need('staff.manage'), (req, res) => {
  const b = parse(z.object({ role_id: id, status: z.enum(['active', 'disabled']) }), req.body);
  const uid = parse(id, req.params.id);
  if (uid === req.user.id) throw forbidden('You cannot change your own role or status');
  const u = get(`SELECT * FROM users WHERE id = ? AND kind = 'staff'`, uid);
  if (!u) throw notFound('Employee not found');
  if (!get('SELECT 1 FROM roles WHERE id = ?', b.role_id)) throw new AppError(422, 'validation_failed', 'Unknown role', { role_id: 'Choose a role' });
  run('UPDATE users SET role_id = ?, status = ?, updated_at = ? WHERE id = ?', b.role_id, b.status, now(), uid);
  run('DELETE FROM sessions WHERE user_id = ?', uid);
  audit(req, 'staff_update', 'user', uid, b);
  res.json({ ok: true });
});
router.get('/audit-log', need('staff.manage'), (req, res) => {
  const q = parse(pageQuery, req.query);
  const total = get('SELECT COUNT(*) n FROM audit_log').n;
  const items = all(`SELECT l.id, l.action, l.entity, l.entity_id, l.meta, l.ip, l.created_at, u.email AS actor
      FROM audit_log l LEFT JOIN users u ON u.id = l.actor_user_id ORDER BY l.id DESC LIMIT ? OFFSET ?`, q.pageSize, offset(q));
  res.json(paged(q, total, items));
});

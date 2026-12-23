import { Router } from 'express';
import { all, get, run, now } from '../db.js';
import { parse, z, text, optText, email, password, phone, id, pageQuery } from '../lib/validate.js';
import { notFound } from '../lib/errors.js';
import { requireAuth, startSession, endSession, currentUser } from '../middleware/auth.js';
import { authenticate, registerCustomer, changePassword } from '../services/accounts.js';
import { submitApplication, changeStatus, viewForCustomer } from '../services/applications.js';
import { checkVoucher, effectiveStatus } from '../services/vouchers.js';

export const router = Router();
const auth = requireAuth('customer');

const meView = (u) => ({ id: u.id, email: u.email, name: u.name, phone: u.phone });

router.post('/auth/register', (req, res) => {
  const b = parse(z.object({ name: text(2, 100), email, password, phone }), req.body);
  const uid = registerCustomer(b);
  startSession(res, uid, 'customer');
  res.status(201).json({ user: meView(get('SELECT * FROM users WHERE id = ?', uid)) });
});
router.post('/auth/login', (req, res) => {
  const b = parse(z.object({ email, password: z.string().min(1).max(200) }), req.body);
  const u = authenticate(b.email, b.password, 'customer');
  startSession(res, u.id, 'customer');
  res.json({ user: meView(u) });
});
router.post('/auth/logout', (req, res) => { endSession(req, res, 'customer'); res.json({ ok: true }); });
router.get('/auth/me', (req, res) => {
  const u = currentUser(req, 'customer');
  res.json({ user: u ? meView(u) : null });
});

router.patch('/me', auth, (req, res) => {
  const b = parse(z.object({ name: text(2, 100), phone }), req.body);
  run('UPDATE users SET name = ?, phone = ?, updated_at = ? WHERE id = ?', b.name, b.phone || null, now(), req.user.id);
  res.json({ user: meView(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});
router.post('/me/password', auth, (req, res) => {
  const b = parse(z.object({ current: z.string().min(1), next: password }), req.body);
  changePassword(req.user.id, b.current, b.next);
  startSession(res, req.user.id, 'customer');
  res.json({ ok: true });
});

// ---- favorites
router.get('/me/favorites', auth, (req, res) => {
  res.json(all(`SELECT s.id, s.title, s.price_cents, s.price_type, c.name AS category_name, p.business_name, p.slug AS partner_slug, p.city,
                       s.active AND p.status = 'approved' AS available
                  FROM favorites f JOIN services s ON s.id = f.service_id JOIN partners p ON p.id = s.partner_id
                  JOIN categories c ON c.id = s.category_id WHERE f.user_id = ? ORDER BY f.created_at DESC`, req.user.id));
});
router.put('/me/favorites/:id', auth, (req, res) => {
  const sid = parse(id, req.params.id);
  if (!get('SELECT 1 FROM services WHERE id = ?', sid)) throw notFound('Service not found');
  run('INSERT OR IGNORE INTO favorites (user_id, service_id) VALUES (?,?)', req.user.id, sid);
  res.json({ ok: true });
});
router.delete('/me/favorites/:id', auth, (req, res) => {
  run('DELETE FROM favorites WHERE user_id = ? AND service_id = ?', req.user.id, parse(id, req.params.id));
  res.json({ ok: true });
});

// ---- cart (saved services; ordering itself is the request flow on the service page)
router.get('/me/cart', auth, (req, res) => {
  res.json(all(`SELECT s.id, s.title, s.price_cents, s.price_type, s.duration_min, c.name AS category_name, c.slug AS category_slug, p.business_name, p.slug AS partner_slug, p.city,
                       (s.active = 1 AND p.status = 'approved') AS available
                  FROM cart_items ci JOIN services s ON s.id = ci.service_id JOIN partners p ON p.id = s.partner_id
                  JOIN categories c ON c.id = s.category_id WHERE ci.user_id = ? ORDER BY ci.created_at DESC`, req.user.id));
});
router.put('/me/cart/:id', auth, (req, res) => {
  const sid = parse(id, req.params.id);
  if (!get(`SELECT 1 FROM services s JOIN partners p ON p.id = s.partner_id WHERE s.id = ? AND s.active = 1 AND p.status = 'approved'`, sid)) throw notFound('Service not found');
  run('INSERT OR IGNORE INTO cart_items (user_id, service_id) VALUES (?,?)', req.user.id, sid);
  res.json({ ok: true });
});
router.delete('/me/cart/:id', auth, (req, res) => {
  run('DELETE FROM cart_items WHERE user_id = ? AND service_id = ?', req.user.id, parse(id, req.params.id));
  res.json({ ok: true });
});

// ---- applications
const APP_SELECT = `SELECT a.*, p.business_name AS partner_name, p.slug AS partner_slug, v.code AS voucher_code
  FROM applications a JOIN partners p ON p.id = a.partner_id LEFT JOIN vouchers v ON v.id = a.voucher_id`;

router.post('/applications', auth, (req, res) => {
  const b = parse(z.object({
    serviceId: id, preferredAt: z.string().max(16).optional().nullable().transform((v) => v || null),
    note: optText(1000), phone, voucherCode: z.string().trim().max(40).optional().nullable().transform((v) => v || null),
  }), req.body);
  const a = submitApplication(req.user, b);
  res.status(201).json({ application: viewForCustomer(get(`${APP_SELECT} WHERE a.id = ?`, a.id)) });
});
router.get('/me/applications', auth, (req, res) => {
  res.json(all(`${APP_SELECT} WHERE a.customer_id = ? ORDER BY a.created_at DESC, a.id DESC`, req.user.id).map(viewForCustomer));
});
router.get('/me/applications/:id', auth, (req, res) => {
  const a = get(`${APP_SELECT} WHERE a.id = ? AND a.customer_id = ?`, parse(id, req.params.id), req.user.id);
  if (!a) throw notFound('Application not found');
  const events = all('SELECT status, note, created_at FROM application_events WHERE application_id = ? ORDER BY id', a.id);
  res.json({ ...viewForCustomer(a), events });
});
router.post('/me/applications/:id/cancel', auth, (req, res) => {
  const a = get('SELECT id FROM applications WHERE id = ? AND customer_id = ?', parse(id, req.params.id), req.user.id);
  if (!a) throw notFound('Application not found');
  changeStatus(a.id, 'customer', req.user.id, 'cancelled');
  res.json({ application: viewForCustomer(get(`${APP_SELECT} WHERE a.id = ?`, a.id)) });
});

// ---- vouchers
/** Preview only. The authoritative check happens again when the application is submitted. */
router.post('/vouchers/check', auth, (req, res) => {
  const b = parse(z.object({ code: z.string().trim().min(1).max(40), serviceId: id }), req.body);
  const svc = get(`SELECT s.* FROM services s JOIN partners p ON p.id = s.partner_id WHERE s.id = ? AND s.active = 1 AND p.status = 'approved'`, b.serviceId);
  if (!svc) throw notFound('Service not found');
  const { voucher, discount } = checkVoucher({ code: b.code, userId: req.user.id, service: svc });
  res.json({ code: voucher.code, discount_cents: discount, total_cents: svc.price_cents - discount, expires_at: voucher.expires_at });
});
router.get('/me/vouchers', auth, (req, res) => {
  const rows = all(`SELECT v.id, v.code, v.discount_type, v.discount_value, v.status, v.expires_at, v.note, c.name AS category_name
                      FROM vouchers v LEFT JOIN categories c ON c.id = v.category_id WHERE v.owner_user_id = ? ORDER BY v.created_at DESC, v.id DESC`, req.user.id);
  for (const v of rows) v.status = effectiveStatus(v);
  res.json(rows);
});

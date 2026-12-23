import { Router } from 'express';
import { all, get, now } from '../db.js';
import { parse, z, pageQuery } from '../lib/validate.js';
import { notFound } from '../lib/errors.js';
import { currentUser } from '../middleware/auth.js';
import { getContent, publicSettings } from '../services/site.js';

export const router = Router();

router.get('/health', (_req, res) => { get('SELECT 1'); res.json({ status: 'ok' }); });

router.get('/bootstrap', (_req, res) => {
  res.json({
    settings: publicSettings(),
    content: getContent(),
    categories: all('SELECT id, slug, name, description FROM categories WHERE active = 1 ORDER BY sort_order, name'),
  });
});

const SERVICE_COLS = `s.id, s.title, s.description, s.price_cents, s.price_type, s.duration_min,
  c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
  p.id AS partner_id, p.business_name, p.slug AS partner_slug, p.city, p.rewards_participating`;
const SERVICE_FROM = `FROM services s JOIN partners p ON p.id = s.partner_id JOIN categories c ON c.id = s.category_id
  WHERE s.active = 1 AND p.status = 'approved' AND c.active = 1`;

const listQuery = pageQuery.extend({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  city: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  rewards: z.enum(['1']).optional(),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'newest']).default('relevance'),
});
const SORTS = { relevance: 's.id DESC', price_asc: 's.price_cents ASC', price_desc: 's.price_cents DESC', newest: 's.created_at DESC' };

router.get('/services', (req, res) => {
  const q = parse(listQuery, req.query);
  const where = []; const args = [];
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(`(s.title LIKE ? ESCAPE '\\' OR s.description LIKE ? ESCAPE '\\' OR p.business_name LIKE ? ESCAPE '\\')`);
    args.push(like, like, like);
  }
  if (q.category) { where.push('c.slug = ?'); args.push(q.category); }
  if (q.city) { where.push('p.city = ? COLLATE NOCASE'); args.push(q.city); }
  if (q.minPrice != null) { where.push('s.price_cents >= ?'); args.push(Math.round(q.minPrice * 100)); }
  if (q.maxPrice != null) { where.push('s.price_cents <= ?'); args.push(Math.round(q.maxPrice * 100)); }
  if (q.rewards) where.push('p.rewards_participating = 1');
  const cond = where.length ? ' AND ' + where.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) AS n ${SERVICE_FROM}${cond}`, ...args).n;
  const items = all(`SELECT ${SERVICE_COLS} ${SERVICE_FROM}${cond} ORDER BY ${SORTS[q.sort]} LIMIT ? OFFSET ?`,
    ...args, q.pageSize, (q.page - 1) * q.pageSize);
  const user = currentUser(req, 'customer');
  if (user && items.length) {
    const favs = new Set(all('SELECT service_id FROM favorites WHERE user_id = ?', user.id).map((r) => r.service_id));
    for (const i of items) i.is_favorite = favs.has(i.id);
  }
  res.json({ items, total, page: q.page, pageSize: q.pageSize });
});

router.get('/cities', (_req, res) => {
  res.json(all(`SELECT DISTINCT p.city FROM partners p JOIN services s ON s.partner_id = p.id
                 WHERE p.status = 'approved' AND s.active = 1 AND p.city != '' ORDER BY p.city`).map((r) => r.city));
});

router.get('/services/:id', (req, res) => {
  const s = get(`SELECT ${SERVICE_COLS} ${SERVICE_FROM} AND s.id = ?`, Number(req.params.id));
  if (!s) throw notFound('Service not found');
  const partner = get(`SELECT id, business_name, slug, description, city, address, phone, website, rewards_participating
                         FROM partners WHERE id = ?`, s.partner_id);
  const hours = all('SELECT weekday, opens, closes FROM availability WHERE partner_id = ? ORDER BY weekday, opens', s.partner_id);
  const user = currentUser(req, 'customer');
  if (user) s.is_favorite = !!get('SELECT 1 FROM favorites WHERE user_id = ? AND service_id = ?', user.id, s.id);
  res.json({ ...s, long_description: s.description, partner, hours });
});

router.get('/partners/:slug', (req, res) => {
  const p = get(`SELECT id, business_name, slug, description, city, address, phone, website, rewards_participating
                   FROM partners WHERE slug = ? AND status = 'approved'`, req.params.slug);
  if (!p) throw notFound('Provider not found');
  const services = all(`SELECT ${SERVICE_COLS} ${SERVICE_FROM} AND p.id = ? ORDER BY c.sort_order, s.title`, p.id);
  const hours = all('SELECT weekday, opens, closes FROM availability WHERE partner_id = ? ORDER BY weekday, opens', p.id);
  res.json({ ...p, services, hours });
});

// Promotions currently running (active flag + optional date window). Linked service/category lets the page deep-link into the catalog.
router.get('/promotions', (_req, res) => {
  const t = now();
  res.json(all(`SELECT pr.id, pr.title, pr.body, pr.badge, pr.service_id, pr.ends_at, c.slug AS category_slug, c.name AS category_name, s.title AS service_title
      FROM promotions pr LEFT JOIN categories c ON c.id = pr.category_id LEFT JOIN services s ON s.id = pr.service_id
     WHERE pr.active = 1 AND (pr.starts_at IS NULL OR pr.starts_at <= ?) AND (pr.ends_at IS NULL OR pr.ends_at >= ?)
     ORDER BY pr.sort_order, pr.id DESC LIMIT 12`, t, t));
});

// Main products: the most requested available services (newest first when nothing has been requested yet).
router.get('/featured', (_req, res) => {
  res.json(all(`SELECT ${SERVICE_COLS}, (SELECT COUNT(*) FROM applications a WHERE a.service_id = s.id) AS requests
      ${SERVICE_FROM} ORDER BY requests DESC, s.id DESC LIMIT 6`));
});

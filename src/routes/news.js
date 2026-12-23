import { Router } from 'express';
import { all, get } from '../db.js';
import { parse, id, pageQuery } from '../lib/validate.js';
import { notFound } from '../lib/errors.js';

// Publish dates are calendar days in Uzbekistan, whatever time zone the server runs in.
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const LIVE = 'active = 1 AND published_on <= ?';
const COLS = 'id, title, body, published_on, updated_at, image IS NOT NULL AS has_image';
const view = ({ has_image, updated_at, ...n }) => ({ ...n, image_url: has_image ? `/media/news/${n.id}?v=${encodeURIComponent(updated_at)}` : null });

export const router = Router();
router.get('/news', (req, res) => {
  const q = parse(pageQuery, req.query); const t = today();
  const total = get(`SELECT COUNT(*) AS n FROM news WHERE ${LIVE}`, t).n;
  const items = all(`SELECT ${COLS} FROM news WHERE ${LIVE} ORDER BY published_on DESC, id DESC LIMIT ? OFFSET ?`, t, q.pageSize, (q.page - 1) * q.pageSize);
  res.json({ items: items.map(view), total, page: q.page, pageSize: q.pageSize });
});
router.get('/news/:id', (req, res) => {
  const n = get(`SELECT ${COLS} FROM news WHERE ${LIVE} AND id = ?`, today(), parse(id, req.params.id));
  if (!n) throw notFound('News not found');
  res.json(view(n));
});

// Covers live outside /api so they are cacheable and do not count towards the API rate limit.
export const mediaRouter = Router();
mediaRouter.get('/news/:id', (req, res) => {
  const n = get(`SELECT image, image_type FROM news WHERE ${LIVE} AND id = ? AND image IS NOT NULL`, today(), parse(id, req.params.id));
  if (!n) throw notFound('Image not found');
  res.set({ 'Content-Type': n.image_type, 'Cache-Control': 'public, max-age=86400' }).send(Buffer.from(n.image));
});

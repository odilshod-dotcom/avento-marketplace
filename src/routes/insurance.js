import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { run, now } from '../db.js';
import { parse, z, text } from '../lib/validate.js';

export const router = Router();

const limiter = rateLimit({ windowMs: 15 * 60e3, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: { code: 'rate_limited', message: 'Слишком много заявок. Попробуйте позже.' } } });

const code = (re, message) => z.string().trim().toUpperCase().transform((v) => v.replace(/\s+/g, '')).pipe(z.string().regex(re, message));
const passport = code(/^[A-Z]{2}\d{7}$/, 'Паспорт: 2 буквы и 7 цифр');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Укажите дату');
const vehicle = {
  plate: code(/^\d{2}[A-Z0-9]{5,7}$/, 'Номер: код региона и номер, латиницей'),
  techSeries: code(/^[A-Z]{3}$/, 'Серия техпаспорта: 3 буквы'),
  techNumber: code(/^\d{7}$/, 'Номер техпаспорта: 7 цифр'),
};
const person = {
  name: text(5, 120),
  phone: z.string().trim().transform((v) => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+?\d{9,15}$/, 'Проверьте номер телефона')),
  passport,
  birthDate: date,
  region: text(2, 60),
  district: text(2, 60),
  address: text(3, 250),
};
const base = { plan: text(1, 60), quoted: z.string().trim().max(60).default(''), consent: z.literal(true, { message: 'Нужно согласие' }), ...person };
const drivers = z.array(z.object({ name: text(5, 120), license: text(5, 20) })).max(5).default([]);

const schema = z.discriminatedUnion('product', [
  z.object({ product: z.literal('osago'), ...base, ...vehicle, term: z.enum(['6', '12']), limited: z.boolean(), drivers }),
  z.object({ product: z.literal('mini'), ...base, ...vehicle }),
  z.object({ product: z.literal('kasko'), ...base, ...vehicle, carValue: z.number().int().positive().max(600_000_000) }),
  z.object({ product: z.literal('home'), ...base, cadastre: text(5, 40) }),
]);

router.post('/insurance-requests', limiter, (req, res) => {
  const { product, plan, quoted, name, phone, consent, ...details } = parse(schema, req.body);
  const r = run('INSERT INTO insurance_requests (product, plan, quoted, name, phone, details, created_at) VALUES (?,?,?,?,?,?,?)',
    product, plan, quoted, name, phone, JSON.stringify(details), now());
  res.status(201).json({ id: r.id });
});

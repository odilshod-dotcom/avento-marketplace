import { z } from 'zod';
import { AppError } from './errors.js';

export { z };

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const fields = {};
    for (const i of r.error.issues) fields[i.path.join('.') || '_'] = i.message;
    throw new AppError(422, 'validation_failed', 'Please check the highlighted fields', fields);
  }
  return r.data;
}

export const text = (min, max) => z.string().trim().min(min).max(max);
export const optText = (max) => z.string().trim().max(max).optional().default('');
export const email = z.string().trim().toLowerCase().email().max(200);
export const password = z.string().min(10, 'Use at least 10 characters').max(200)
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Include letters and numbers');
export const phone = z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Invalid phone number').optional().default('');
export const id = z.coerce.number().int().positive();
export const bool = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean);
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

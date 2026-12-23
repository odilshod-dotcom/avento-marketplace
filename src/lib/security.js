import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(actual, expected);
}
export const randomToken = () => randomBytes(32).toString('base64url');
export const sha256 = (v) => createHash('sha256').update(v).digest('hex');

// Crockford-like alphabet: no 0/O/1/I/L to avoid transcription errors.
const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function chunk(n) {
  const b = randomBytes(n); let s = '';
  for (const x of b) s += ALPHA[x % ALPHA.length];
  return s;
}
export const voucherCode = () => `AVT-${chunk(4)}-${chunk(4)}`;
export const appRef = () => `APP-${chunk(6)}`;
export const slugify = (s) =>
  s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'item';

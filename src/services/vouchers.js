// AVENTO Rewards: voucher rules. ALL voucher validation lives here, on the server.
// The client may preview a voucher, but redemption always re-validates inside the DB transaction.
import { all, get, run, now } from '../db.js';
import { AppError, notFound } from '../lib/errors.js';
import { voucherCode } from '../lib/security.js';

export const normalizeCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');

export function discountCents(v, priceCents) {
  const raw = v.discount_type === 'percent' ? Math.round((priceCents * v.discount_value) / 100) : v.discount_value;
  return Math.max(0, Math.min(raw, priceCents));
}
export const discountLabel = (v) => (v.discount_type === 'percent' ? `${v.discount_value}% off` : { fixedCents: v.discount_value });

const invalid = (code, msg) => new AppError(422, code, msg);

/** Effective status including time-based expiry. */
export function effectiveStatus(v) {
  if (v.status === 'active' && v.expires_at <= now()) return 'expired';
  return v.status;
}

function partnerEligible(voucher, partnerId) {
  const restricted = all('SELECT partner_id FROM voucher_partners WHERE voucher_id = ?', voucher.id).map((r) => r.partner_id);
  if (restricted.length) return restricted.includes(partnerId);
  const p = get('SELECT rewards_participating FROM partners WHERE id = ?', partnerId);
  return !!p?.rewards_participating;
}

/**
 * Validate a voucher for a given customer and service. Throws a coded AppError when it cannot be used.
 * Unknown codes and codes owned by someone else are indistinguishable to the caller on purpose.
 */
export function checkVoucher({ code, userId, service }) {
  const v = get('SELECT * FROM vouchers WHERE code = ?', normalizeCode(code));
  if (!v || (v.owner_user_id && v.owner_user_id !== userId)) throw invalid('voucher_invalid', 'This voucher code is not valid');
  const st = effectiveStatus(v);
  if (st === 'revoked') throw invalid('voucher_revoked', 'This voucher is no longer valid');
  if (st === 'redeemed') throw invalid('voucher_used', 'This voucher has already been used');
  if (st === 'expired') throw invalid('voucher_expired', 'This voucher has expired');
  if (!partnerEligible(v, service.partner_id)) throw invalid('voucher_partner', 'This voucher cannot be used with this provider');
  if (v.category_id && v.category_id !== service.category_id) throw invalid('voucher_category', 'This voucher does not apply to this type of service');
  return { voucher: v, discount: discountCents(v, service.price_cents) };
}

/** Atomically consume a voucher (single use). Must run inside tx(). */
export function consumeVoucher(voucherId) {
  const r = run(`UPDATE vouchers SET status = 'redeemed' WHERE id = ? AND status = 'active' AND expires_at > ?`, voucherId, now());
  if (r.changes !== 1) throw invalid('voucher_used', 'This voucher has already been used');
}

/** Give the voucher back when the application it was spent on is rejected or cancelled. Inside tx(). */
export function releaseVoucher(applicationId) {
  const red = get('SELECT * FROM voucher_redemptions WHERE application_id = ? AND released_at IS NULL', applicationId);
  if (!red) return;
  run('UPDATE voucher_redemptions SET released_at = ? WHERE id = ?', now(), red.id);
  run(`UPDATE vouchers SET status = 'active' WHERE id = ? AND status = 'redeemed'`, red.voucher_id);
}

function insertVoucher(fields, partnerIds = []) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = fields.code || voucherCode();
    try {
      const r = run(
        `INSERT INTO vouchers (code, discount_type, discount_value, owner_user_id, category_id, expires_at, rule_id, source_application_id, note, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        code, fields.discount_type, fields.discount_value, fields.owner_user_id ?? null, fields.category_id ?? null,
        fields.expires_at, fields.rule_id ?? null, fields.source_application_id ?? null, fields.note || '', fields.created_by ?? null, now());
      for (const pid of partnerIds) run('INSERT OR IGNORE INTO voucher_partners (voucher_id, partner_id) VALUES (?,?)', r.id, pid);
      return get('SELECT * FROM vouchers WHERE id = ?', r.id);
    } catch (e) {
      if (!/UNIQUE/.test(e.message) || fields.code) throw fields.code ? new AppError(409, 'code_taken', 'That voucher code already exists') : e;
    }
  }
  throw new Error('could not generate a unique voucher code');
}
export const createVoucher = insertVoucher;

export const addDays = (days) => new Date(Date.now() + days * 86400e3).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Issue vouchers for every active reward rule triggered by a completed application. Idempotent. Inside tx(). */
export function issueRewards(app, categoryId) {
  const rules = all(
    'SELECT * FROM reward_rules WHERE active = 1 AND (trigger_category_id IS NULL OR trigger_category_id = ?)', categoryId);
  const issued = [];
  for (const rule of rules) {
    if (get('SELECT 1 FROM vouchers WHERE source_application_id = ? AND rule_id = ?', app.id, rule.id)) continue;
    issued.push(insertVoucher({
      discount_type: rule.discount_type, discount_value: rule.discount_value, owner_user_id: app.customer_id,
      category_id: rule.target_category_id, expires_at: addDays(rule.valid_days), rule_id: rule.id,
      source_application_id: app.id, note: rule.name,
    }));
  }
  return issued;
}

/** What a partner may learn about a code at the counter. Never reveals the owner. */
export function verifyForPartner(code, partnerId) {
  const v = get('SELECT * FROM vouchers WHERE code = ?', normalizeCode(code));
  if (!v) throw notFound('Voucher not found');
  const st = effectiveStatus(v);
  const mine = get(
    `SELECT a.ref, a.status, a.service_title, vr.discount_cents, vr.redeemed_at, vr.released_at
       FROM voucher_redemptions vr JOIN applications a ON a.id = vr.application_id
      WHERE vr.voucher_id = ? AND vr.partner_id = ? ORDER BY vr.id DESC LIMIT 1`, v.id, partnerId);
  const eligible = partnerEligible(v, partnerId);
  let result = st;
  if (st === 'active' && !eligible) result = 'not_eligible';
  return {
    code: v.code, result, eligible, discount_type: v.discount_type, discount_value: v.discount_value,
    expires_at: v.expires_at, category_id: v.category_id, application: mine || null,
  };
}

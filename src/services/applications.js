import { all, get, run, tx, now } from '../db.js';
import { AppError, badRequest, notFound, conflict } from '../lib/errors.js';
import { appRef } from '../lib/security.js';
import { getSettings } from './site.js';
import { checkVoucher, consumeVoucher, releaseVoucher, issueRewards } from './vouchers.js';
import { notify } from '../integrations/notifier.js';

export const STATUSES = ['submitted', 'accepted', 'rejected', 'completed', 'cancelled'];
const TRANSITIONS = {
  partner: { submitted: ['accepted', 'rejected'], accepted: ['completed', 'rejected'] },
  customer: { submitted: ['cancelled'], accepted: ['cancelled'] },
  admin: { submitted: ['accepted', 'rejected', 'completed', 'cancelled'], accepted: ['rejected', 'completed', 'cancelled'] },
};

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** preferred is "YYYY-MM-DDTHH:MM" in the provider's local time. */
function checkSlot(partnerId, preferred) {
  if (!preferred) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(preferred);
  if (!m) throw badRequest('Invalid date and time', 'bad_slot');
  const d = new Date(`${preferred}:00Z`);
  if (Number.isNaN(d.getTime())) throw badRequest('Invalid date and time', 'bad_slot');
  const lead = getSettings().min_lead_hours;
  if (d.getTime() < Date.now() + lead * 3600e3) throw new AppError(422, 'slot_too_soon', `Choose a time at least ${lead} hours from now`);
  const windows = all('SELECT weekday, opens, closes FROM availability WHERE partner_id = ?', partnerId);
  if (windows.length) {
    const mins = toMin(`${m[4]}:${m[5]}`);
    const ok = windows.some((w) => w.weekday === d.getUTCDay() && mins >= toMin(w.opens) && mins < toMin(w.closes));
    if (!ok) throw new AppError(422, 'slot_unavailable', 'The provider is not available at that time. Please check their opening hours.');
  }
  return preferred;
}

export function submitApplication(user, input) {
  const result = tx(() => {
    const svc = get(
      `SELECT s.*, p.status AS partner_status, c.active AS cat_active
         FROM services s JOIN partners p ON p.id = s.partner_id JOIN categories c ON c.id = s.category_id
        WHERE s.id = ?`, input.serviceId);
    if (!svc || !svc.active || svc.partner_status !== 'approved' || !svc.cat_active) throw notFound('This service is not available');
    const preferred = checkSlot(svc.partner_id, input.preferredAt);

    let discount = 0, voucher = null;
    if (input.voucherCode) {
      const chk = checkVoucher({ code: input.voucherCode, userId: user.id, service: svc });
      voucher = chk.voucher; discount = chk.discount;
      consumeVoucher(voucher.id);
    }
    const total = svc.price_cents - discount;
    let ref = appRef();
    while (get('SELECT 1 FROM applications WHERE ref = ?', ref)) ref = appRef();

    const a = run(
      `INSERT INTO applications (ref, customer_id, partner_id, service_id, preferred_at, note, contact_phone, service_title,
                                 price_cents, discount_cents, total_cents, voucher_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ref, user.id, svc.partner_id, svc.id, preferred, input.note, input.phone || user.phone || '', svc.title,
      svc.price_cents, discount, total, voucher?.id ?? null, now(), now());
    run('INSERT INTO application_events (application_id, status, actor_user_id, note, created_at) VALUES (?,?,?,?,?)',
      a.id, 'submitted', user.id, '', now());
    if (voucher) {
      run('INSERT INTO voucher_redemptions (voucher_id, application_id, partner_id, user_id, discount_cents, redeemed_at) VALUES (?,?,?,?,?,?)',
        voucher.id, a.id, svc.partner_id, user.id, discount, now());
    }
    return { id: a.id, partnerUserId: get('SELECT user_id FROM partners WHERE id = ?', svc.partner_id).user_id, ref };
  });
  const pu = get('SELECT email FROM users WHERE id = ?', result.partnerUserId);
  notify({ to: pu.email, subject: `New AVENTO request ${result.ref}`, text: 'You have a new service request.' });
  return get('SELECT * FROM applications WHERE id = ?', result.id);
}

/** actor: 'customer' | 'partner' | 'admin' */
export function changeStatus(appId, actor, actorUserId, next, note = '') {
  const out = tx(() => {
    const a = get('SELECT * FROM applications WHERE id = ?', appId);
    if (!a) throw notFound('Application not found');
    if (!STATUSES.includes(next)) throw badRequest('Unknown status');
    const allowed = TRANSITIONS[actor]?.[a.status] || [];
    if (!allowed.includes(next)) throw conflict(`An application that is ${a.status} cannot be set to ${next}`, 'bad_transition');

    run('UPDATE applications SET status = ?, updated_at = ?, completed_at = ?, partner_note = CASE WHEN ? = \'partner\' AND ? != \'\' THEN ? ELSE partner_note END WHERE id = ?',
      next, now(), next === 'completed' ? now() : null, actor, note, note, a.id);
    run('INSERT INTO application_events (application_id, status, actor_user_id, note, created_at) VALUES (?,?,?,?,?)',
      a.id, next, actorUserId, note, now());
    if (next === 'rejected' || next === 'cancelled') releaseVoucher(a.id);
    let rewards = [];
    if (next === 'completed') {
      const cat = get('SELECT category_id FROM services WHERE id = ?', a.service_id).category_id;
      rewards = issueRewards(a, cat);
    }
    return { a: get('SELECT * FROM applications WHERE id = ?', a.id), rewards };
  });
  const cu = get('SELECT email FROM users WHERE id = ?', out.a.customer_id);
  notify({ to: cu.email, subject: `Your AVENTO request ${out.a.ref} is ${next}`, text: `Status: ${next}` });
  for (const v of out.rewards) notify({ to: cu.email, subject: 'You earned an AVENTO reward', text: `Voucher ${v.code}` });
  return out;
}

/** Shape an application for each audience. Partners see limited customer data until they accept. */
export function viewForCustomer(a) {
  return {
    id: a.id, ref: a.ref, status: a.status, service_id: a.service_id, service_title: a.service_title,
    partner_id: a.partner_id, partner_name: a.partner_name, partner_slug: a.partner_slug, preferred_at: a.preferred_at, note: a.note,
    price_cents: a.price_cents, discount_cents: a.discount_cents, total_cents: a.total_cents,
    voucher_code: a.voucher_code ?? null, partner_note: a.partner_note, created_at: a.created_at, updated_at: a.updated_at,
  };
}
export function viewForPartner(a) {
  const revealed = a.status === 'accepted' || a.status === 'completed';
  const parts = String(a.customer_name || '').split(' ');
  return {
    id: a.id, ref: a.ref, status: a.status, service_id: a.service_id, service_title: a.service_title,
    preferred_at: a.preferred_at, note: a.note, price_cents: a.price_cents, discount_cents: a.discount_cents,
    total_cents: a.total_cents, voucher_code: a.voucher_code ?? null, partner_note: a.partner_note,
    created_at: a.created_at, updated_at: a.updated_at,
    // Contact details are only released once the partner has accepted the request.
    customer_name: revealed ? a.customer_name : `${parts[0]} ${parts.length > 1 ? parts[parts.length - 1][0] + '.' : ''}`.trim(),
    customer_phone: revealed ? a.contact_phone : null,
    contact_hidden: !revealed,
  };
}

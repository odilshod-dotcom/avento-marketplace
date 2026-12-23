import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { client, close, futureSlot, base } from './helpers.js';
import { run, get } from '../src/db.js';

after(close);

const admin = client();
const customer = client();
const other = client();
const partnerA = client(); // insurance, participates in rewards
const partnerB = client(); // car wash, participates
const partnerC = client(); // does not participate
let insSvc, washSvc, noRewardSvc, cats;

test('setup: accounts, approval, services', async () => {
  let r = await admin.post('/api/admin/auth/login', { email: 'root@test.local', password: 'Root-pass-12345' });
  assert.equal(r.status, 200);
  cats = Object.fromEntries((await admin.get('/api/admin/categories')).body.map((c) => [c.slug, c.id]));

  for (const [c, name, email] of [[partnerA, 'Alpha Insurance', 'a@t.local'], [partnerB, 'Bravo Wash', 'b@t.local'], [partnerC, 'Charlie Tires', 'c@t.local']]) {
    r = await c.post('/api/partner/auth/register', { name: 'Owner', email, password: 'Passw0rd-long', businessName: name, city: 'Metropolis' });
    assert.equal(r.status, 201);
    assert.equal(r.body.partner.status, 'pending');
  }
  // pending partners are not visible
  assert.equal((await client().get('/api/services')).body.total, 0);

  const partners = (await admin.get('/api/admin/partners')).body.items;
  for (const p of partners) {
    r = await admin.patch(`/api/admin/partners/${p.id}`, { status: 'approved', rewards_participating: p.business_name !== 'Charlie Tires' });
    assert.equal(r.status, 200);
  }
  const mk = async (c, cat, title, price) => (await c.post('/api/partner/services', { category_id: cats[cat], title, price })).body.id;
  insSvc = await mk(partnerA, 'insurance', 'Motor policy', 120);
  washSvc = await mk(partnerB, 'car-wash', 'Full wash', 30);
  noRewardSvc = await mk(partnerC, 'tire-services', 'Tire swap', 40);
  await partnerB.put('/api/partner/availability', { windows: [{ weekday: 1, opens: '09:00', closes: '17:00' }] });

  for (const [c, email] of [[customer, 'cust@t.local'], [other, 'other@t.local']]) {
    r = await c.post('/api/auth/register', { name: 'Jane Doe', email, password: 'Passw0rd-long', phone: '+1555000' });
    assert.equal(r.status, 201);
  }
});

test('catalog search and filters', async () => {
  const c = client();
  assert.equal((await c.get('/api/services')).body.total, 3);
  assert.equal((await c.get('/api/services?q=wash')).body.total, 1);
  assert.equal((await c.get('/api/services?category=insurance')).body.items[0].title, 'Motor policy');
  assert.equal((await c.get('/api/services?minPrice=35')).body.total, 2);
  assert.equal((await c.get('/api/services?rewards=1')).body.total, 2);
  assert.equal((await c.get("/api/services?q=%25")).body.total, 0, 'wildcards are escaped');
});

test('availability is enforced and bad input is rejected', async () => {
  let r = await customer.post('/api/applications', { serviceId: washSvc, preferredAt: futureSlot(2) }); // Tuesday: closed
  assert.equal(r.status, 422); assert.equal(r.body.error.code, 'slot_unavailable');
  r = await customer.post('/api/applications', { serviceId: washSvc, preferredAt: '2020-01-06T10:00' });
  assert.equal(r.body.error.code, 'slot_too_soon');
  r = await customer.post('/api/applications', { serviceId: 'x' });
  assert.equal(r.status, 422);
  r = await client().post('/api/applications', { serviceId: washSvc });
  assert.equal(r.status, 401);
});

let rewardCode, appId;
test('completing an insurance request issues a single-use reward voucher', async () => {
  let r = await customer.post('/api/applications', { serviceId: insSvc, note: 'Please call', preferredAt: null });
  assert.equal(r.status, 201); appId = r.body.application.id;
  assert.equal(r.body.application.total_cents, 12000);

  // Partner sees limited customer info until accepting
  let pv = (await partnerA.get(`/api/partner/applications/${appId}`)).body;
  assert.equal(pv.contact_hidden, true); assert.equal(pv.customer_phone, null); assert.equal(pv.customer_name, 'Jane D.');
  assert.equal(JSON.stringify(pv).includes('cust@t.local'), false, 'email never exposed to partners');

  // other partners cannot touch it
  assert.equal((await partnerB.get(`/api/partner/applications/${appId}`)).status, 404);
  assert.equal((await partnerB.post(`/api/partner/applications/${appId}/status`, { status: 'accepted' })).status, 404);

  // invalid transition
  assert.equal((await partnerA.post(`/api/partner/applications/${appId}/status`, { status: 'completed' })).status, 409);
  assert.equal((await partnerA.post(`/api/partner/applications/${appId}/status`, { status: 'accepted' })).status, 200);
  pv = (await partnerA.get(`/api/partner/applications/${appId}`)).body;
  assert.equal(pv.customer_name, 'Jane Doe'); assert.equal(pv.customer_phone, '+1555000');
  assert.equal((await partnerA.post(`/api/partner/applications/${appId}/status`, { status: 'completed' })).status, 200);

  const vs = (await customer.get('/api/me/vouchers')).body;
  assert.equal(vs.length, 1);
  assert.equal(vs[0].discount_type, 'percent'); assert.equal(vs[0].discount_value, 10); assert.equal(vs[0].status, 'active');
  rewardCode = vs[0].code;
  assert.equal((await other.get('/api/me/vouchers')).body.length, 0);

  // completing again is blocked, so no duplicate rewards
  assert.equal((await admin.post(`/api/admin/applications/${appId}/status`, { status: 'completed' })).status, 409);
  assert.equal((await customer.get('/api/me/vouchers')).body.length, 1);
});

test('voucher validation is server-side: owner, partner restriction, single use', async () => {
  // someone else's voucher looks like an unknown code
  let r = await other.post('/api/vouchers/check', { code: rewardCode, serviceId: washSvc });
  assert.equal(r.body.error.code, 'voucher_invalid');
  r = await other.post('/api/applications', { serviceId: washSvc, voucherCode: rewardCode });
  assert.equal(r.status, 422); assert.equal(r.body.error.code, 'voucher_invalid');

  // non-participating partner
  r = await customer.post('/api/applications', { serviceId: noRewardSvc, voucherCode: rewardCode });
  assert.equal(r.body.error.code, 'voucher_partner');

  // preview then redeem
  r = await customer.post('/api/vouchers/check', { code: rewardCode.toLowerCase(), serviceId: washSvc });
  assert.equal(r.status, 200); assert.equal(r.body.discount_cents, 300); assert.equal(r.body.total_cents, 2700);
  r = await customer.post('/api/applications', { serviceId: washSvc, voucherCode: rewardCode });
  assert.equal(r.status, 201);
  assert.equal(r.body.application.discount_cents, 300); assert.equal(r.body.application.total_cents, 2700);
  const washApp = r.body.application.id;

  // single use
  r = await customer.post('/api/applications', { serviceId: washSvc, voucherCode: rewardCode });
  assert.equal(r.body.error.code, 'voucher_used');
  assert.equal(get('SELECT COUNT(*) n FROM voucher_redemptions').n, 1);

  // partner can verify the code at the counter, without owner info
  const v = (await partnerB.get(`/api/partner/vouchers/${rewardCode}`)).body;
  assert.equal(v.result, 'redeemed'); assert.equal(v.application.status, 'submitted');
  assert.equal(JSON.stringify(v).includes('t.local'), false);
  assert.equal((await partnerC.get(`/api/partner/vouchers/${rewardCode}`)).body.application, null);

  // rejection returns the voucher
  assert.equal((await partnerB.post(`/api/partner/applications/${washApp}/status`, { status: 'rejected', note: 'Closed' })).status, 200);
  assert.equal((await customer.get('/api/me/vouchers')).body[0].status, 'active');
  assert.equal(get('SELECT COUNT(*) n FROM voucher_redemptions WHERE released_at IS NULL').n, 0);

  // and it can be used again, then customer cancel also releases
  r = await customer.post('/api/applications', { serviceId: washSvc, voucherCode: rewardCode });
  assert.equal(r.status, 201);
  assert.equal((await customer.post(`/api/me/applications/${r.body.application.id}/cancel`)).status, 200);
  assert.equal((await customer.get('/api/me/vouchers')).body[0].status, 'active');
});

test('expired and revoked vouchers are refused', async () => {
  run(`UPDATE vouchers SET expires_at = '2020-01-01T00:00:00Z' WHERE code = ?`, rewardCode);
  let r = await customer.post('/api/applications', { serviceId: washSvc, voucherCode: rewardCode });
  assert.equal(r.body.error.code, 'voucher_expired');

  r = await admin.post('/api/admin/vouchers', { discount_type: 'fixed', discount_value: 5, valid_days: 30, category_id: cats['car-wash'] });
  assert.equal(r.status, 201);
  const code = r.body.code;
  assert.equal((await customer.post('/api/applications', { serviceId: insSvc, voucherCode: code })).body.error.code, 'voucher_category');
  assert.equal((await admin.post(`/api/admin/vouchers/${r.body.id}/revoke`)).status, 200);
  assert.equal((await customer.post('/api/applications', { serviceId: washSvc, voucherCode: code })).body.error.code, 'voucher_revoked');
});

test('concurrent redemption of one voucher only succeeds once', async () => {
  const r = await admin.post('/api/admin/vouchers', { discount_type: 'percent', discount_value: 20, valid_days: 5, partner_ids: [] });
  const code = r.body.code;
  // bearer voucher, partner B participates
  const results = await Promise.all([customer, other, customer, other].map((c) => c.post('/api/applications', { serviceId: washSvc, voucherCode: code })));
  assert.equal(results.filter((x) => x.status === 201).length, 1);
});

test('role-based access control and CSRF origin check', async () => {
  // customer / partner sessions never reach admin APIs
  assert.equal((await customer.get('/api/admin/customers')).status, 401);
  assert.equal((await partnerA.get('/api/admin/dashboard')).status, 401);
  assert.equal((await admin.get('/api/partner/services')).status, 401);
  // limited staff role
  const roles = (await admin.get('/api/admin/roles')).body;
  const content = roles.find((x) => x.name === 'Content Editor');
  let r = await admin.post('/api/admin/staff', { name: 'Ed', email: 'ed@t.local', password: 'Passw0rd-long', role_id: content.id });
  assert.equal(r.status, 201);
  const ed = client();
  await ed.post('/api/admin/auth/login', { email: 'ed@t.local', password: 'Passw0rd-long' });
  assert.equal((await ed.get('/api/admin/content')).status, 200);
  assert.equal((await ed.get('/api/admin/customers')).status, 403);
  assert.equal((await ed.get('/api/admin/staff')).status, 403);
  // system role cannot be edited, self lockout prevented
  assert.equal((await admin.patch(`/api/admin/roles/${roles[0].id}`, { name: 'xx', permissions: [] })).status, 403);
  // cross-origin state change is blocked
  const res = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('admin content & settings drive the public site; audit log records changes', async () => {
  let r = await admin.put('/api/admin/content', { hero_title: 'Hello Avento' });
  assert.equal(r.status, 200);
  assert.equal((await client().get('/api/bootstrap')).body.content.hero_title, 'Hello Avento');
  r = await admin.put('/api/admin/settings', { platform_name: 'AVENTO', support_email: 's@t.local', currency: 'EUR', registration_open: true, partner_auto_approve: false, min_lead_hours: 2 });
  assert.equal(r.status, 200);
  assert.equal((await client().get('/api/bootstrap')).body.settings.currency, 'EUR');
  assert.ok((await admin.get('/api/admin/audit-log')).body.total > 5);
});

test('login lockout and password rules', async () => {
  const c = client();
  assert.equal((await c.post('/api/auth/register', { name: 'Weak', email: 'w@t.local', password: 'short' })).status, 422);
  await c.post('/api/auth/register', { name: 'Lock Me', email: 'lock@t.local', password: 'Passw0rd-long' });
  const d = client();
  for (let i = 0; i < 5; i++) assert.equal((await d.post('/api/auth/login', { email: 'lock@t.local', password: 'wrong-pass-1' })).status, 401);
  assert.equal((await d.post('/api/auth/login', { email: 'lock@t.local', password: 'Passw0rd-long' })).status, 429);
});

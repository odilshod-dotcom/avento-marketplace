import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { client, close } from './helpers.js';

after(close);
const admin = client(); const customer = client(); const guest = client(); const partner = client();
let svc; let catId;

test('setup: approved partner with one service', async () => {
  await admin.post('/api/admin/auth/login', { email: 'root@test.local', password: 'Root-pass-12345' });
  catId = (await admin.get('/api/admin/categories')).body[0].id;
  let r = await partner.post('/api/partner/auth/register', { name: 'Owner', email: 'p@t.local', password: 'Passw0rd-long', businessName: 'Alpha Garage', city: 'Metropolis' });
  assert.equal(r.status, 201);
  const p = (await admin.get('/api/admin/partners')).body.items[0];
  await admin.patch(`/api/admin/partners/${p.id}`, { status: 'approved', rewards_participating: true });
  svc = (await partner.post('/api/partner/services', { category_id: catId, title: 'Oil change', price: 50 })).body.id;
  r = await customer.post('/api/auth/register', { name: 'Jane Doe', email: 'c@t.local', password: 'Passw0rd-long' });
  assert.equal(r.status, 201);
});

test('cart requires an account and only accepts available services', async () => {
  assert.equal((await guest.get('/api/me/cart')).status, 401);
  assert.equal((await guest.put(`/api/me/cart/${svc}`)).status, 401);
  assert.equal((await customer.put('/api/me/cart/99999')).status, 404);
  assert.equal((await customer.put(`/api/me/cart/${svc}`)).status, 200);
  assert.equal((await customer.put(`/api/me/cart/${svc}`)).status, 200); // idempotent
  const cart = (await customer.get('/api/me/cart')).body;
  assert.equal(cart.length, 1);
  assert.equal(cart[0].title, 'Oil change');
  // carts are private to their owner
  const other = client(); await other.post('/api/auth/register', { name: 'Other', email: 'o@t.local', password: 'Passw0rd-long' });
  assert.equal((await other.get('/api/me/cart')).body.length, 0);
  assert.equal((await customer.del(`/api/me/cart/${svc}`)).status, 200);
  assert.equal((await customer.get('/api/me/cart')).body.length, 0);
});

test('promotions: admin manages them, the public sees only running ones', async () => {
  assert.equal((await guest.get('/api/promotions')).body.length, 0);
  assert.equal((await guest.post('/api/admin/promotions', { title: 'x' })).status, 401);
  assert.equal((await customer.post('/api/admin/promotions', { title: 'Nope nope' })).status, 401);

  let r = await admin.post('/api/admin/promotions', { title: 'Spring check', body: 'Free tyre pressure check', badge: '-15%', category_id: catId, service_id: svc });
  assert.equal(r.status, 201);
  const live = r.body.id;
  const past = (await admin.post('/api/admin/promotions', { title: 'Old promo', starts_on: '2020-01-01', ends_on: '2020-02-01' })).body.id;
  const future = (await admin.post('/api/admin/promotions', { title: 'Future promo', starts_on: '2099-01-01' })).body.id;
  const off = (await admin.post('/api/admin/promotions', { title: 'Hidden promo', active: false })).body.id;
  assert.ok(past && future && off);

  let pub = (await guest.get('/api/promotions')).body;
  assert.deepEqual(pub.map((p) => p.title), ['Spring check']);
  assert.equal(pub[0].service_title, 'Oil change');
  assert.equal((await admin.get('/api/admin/promotions')).body.length, 4);

  r = await admin.post('/api/admin/promotions', { title: 'Bad dates', starts_on: '2026-05-02', ends_on: '2026-05-01' });
  assert.equal(r.status, 422);
  r = await admin.post('/api/admin/promotions', { title: 'Bad service', service_id: 424242 });
  assert.equal(r.status, 422);

  assert.equal((await admin.patch(`/api/admin/promotions/${live}`, { title: 'Spring check', active: false })).status, 200);
  assert.equal((await guest.get('/api/promotions')).body.length, 0);
  assert.equal((await admin.del(`/api/admin/promotions/${live}`)).status, 200);
});

test('featured products and about content are public', async () => {
  const f = (await guest.get('/api/featured')).body;
  assert.equal(f.length, 1);
  assert.equal(f[0].title, 'Oil change');
  const b = (await guest.get('/api/bootstrap')).body;
  assert.ok(b.content.about_title && JSON.parse(b.content.about_points).length === 3);
  const bad = await admin.put('/api/admin/content', { about_points: '{"nope":1}' });
  assert.equal(bad.status, 422);
});

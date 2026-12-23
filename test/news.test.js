import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { client, close, base } from './helpers.js';

after(close);
const admin = client(); const guest = client();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('news: staff manage it, the public sees only published items, newest first', async () => {
  await admin.post('/api/admin/auth/login', { email: 'root@test.local', password: 'Root-pass-12345' });
  assert.equal((await guest.get('/api/news')).body.total, 0);
  assert.equal((await guest.post('/api/admin/news', { title: 'Nope', published_on: '2026-01-01' })).status, 401);
  assert.equal((await admin.post('/api/admin/news', { title: 'Bad date', published_on: '2026-02-31' })).status, 422);

  const add = async (b) => { const r = await admin.post('/api/admin/news', b); assert.equal(r.status, 201); return r.body.id; };
  const older = await add({ title: 'Older', published_on: '2026-01-01' });
  const newer = await add({ title: 'Newer', body: 'Text', published_on: '2026-02-01' });
  const future = await add({ title: 'Future', published_on: '2099-01-01' });
  const hidden = await add({ title: 'Hidden', published_on: '2026-01-05', active: false });

  assert.deepEqual((await guest.get('/api/news')).body.items.map((n) => n.id), [newer, older]);
  assert.equal((await guest.get(`/api/news/${newer}`)).body.body, 'Text');
  for (const id of [future, hidden, 9999]) assert.equal((await guest.get(`/api/news/${id}`)).status, 404);
  assert.equal((await admin.get('/api/admin/news')).body.length, 4);

  assert.equal((await admin.patch(`/api/admin/news/${newer}`, { title: 'Newer', published_on: '2026-02-01', active: false })).status, 200);
  assert.equal((await guest.get('/api/news')).body.total, 1);
  assert.equal((await admin.del(`/api/admin/news/${older}`)).status, 200);
  assert.equal((await guest.get('/api/news')).body.total, 0);
});

test('news cover: checked by content, served only for published items', async () => {
  const login = await fetch(`${base}/api/admin/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'root@test.local', password: 'Root-pass-12345' }) });
  const Cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const id = (await admin.post('/api/admin/news', { title: 'Cover', published_on: '2026-01-01' })).body.id;
  const put = (body, cookie = Cookie) => fetch(`${base}/api/admin/news/${id}/image`, { method: 'PUT', headers: { 'Content-Type': 'image/png', Cookie: cookie }, body });
  assert.equal((await put(PNG, '')).status, 401);
  assert.equal((await put(Buffer.from('<svg onload=alert(1)>'))).status, 422);
  assert.equal((await put(PNG)).status, 200);

  const url = (await guest.get(`/api/news/${id}`)).body.image_url;
  const img = await fetch(base + url);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  await admin.patch(`/api/admin/news/${id}`, { title: 'Cover', published_on: '2026-01-01', active: false });
  assert.equal((await fetch(base + url)).status, 404);
});

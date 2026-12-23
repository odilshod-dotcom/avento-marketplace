import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { base, close, client } from './helpers.js';
import { config } from '../src/config.js';
const { replyTo, runBot, appUrl, pickLang } = await import('../src/bot/telegram.js');
after(close);

const SITE = 'https://shop.test';
const msg = (text, extra = {}) => ({ update_id: 7, message: { text, chat: { id: 5, type: 'private' }, from: { first_name: 'Ali', language_code: 'ru' }, ...extra } });

test('bot replies with Mini App buttons in the user language', () => {
  const r = replyTo(msg('/start'), SITE);
  assert.match(r.text, /Здравствуйте, Ali/);
  const buttons = r.reply_markup.inline_keyboard.flat();
  assert.equal(buttons[0].web_app.url, 'https://shop.test/');
  assert.ok(buttons.some((b) => b.web_app?.url === appUrl(SITE, '/account/requests')));
  assert.notEqual(replyTo(msg('/help'), SITE).text, r.text);
  assert.equal(pickLang('uz'), 'uz'); assert.equal(pickLang('fr'), 'en'); assert.equal(pickLang(undefined), 'en');
});
test('bot stays silent in groups', () => {
  assert.equal(replyTo(msg('/start', { chat: { id: -1, type: 'group' } }), SITE), null);
  assert.equal(replyTo({ update_id: 1 }, SITE), null);
});
test('polling survives errors, advances the offset and stops on a bad token', async () => {
  const calls = []; let polls = 0;
  const call = async (method, body) => {
    calls.push([method, body]);
    if (method === 'getMe') return { username: 'x' };
    if (method === 'setMyCommands') throw new Error('setup failure');
    if (method !== 'getUpdates') return true;
    polls++;
    if (polls === 1) throw new Error('network');
    if (polls === 2) return [msg('/start')];
    throw Object.assign(new Error('Unauthorized'), { code: 401 });
  };
  await runBot({ call, base: SITE, pause: async () => {} });
  assert.equal(calls.filter(([m]) => m === 'sendMessage').length, 1);
  assert.equal(calls.filter(([m]) => m === 'getUpdates').at(-1)[1].offset, 8);
});
test('only the customer page may be framed, and only by Telegram Web', async () => {
  const csp = async (p) => (await fetch(base + p)).headers.get('content-security-policy');
  assert.match(await csp('/'), /frame-ancestors https:\/\/web\.telegram\.org(;|$)/);
  assert.match(await csp('/'), /script-src 'self' https:\/\/telegram\.org(;|$)/);
  for (const p of ['/admin/', '/ADMIN/', '/partner/', '/api/health', '/index.html']) {
    assert.match(await csp(p), /frame-ancestors 'none'/, p); assert.doesNotMatch(await csp(p), /telegram/, p);
  }
});
test('embedded sign-in gets a partitioned cookie; normal sign-in stays SameSite=Lax', async () => {
  const c = client(); const cred = { email: 'tg@test.local', password: 'Customer-pass-1' };
  await c.post('/api/auth/register', { ...cred, name: 'Tg User', phone: '' });
  const login = (h) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(cred) });
  const was = config.cookieSecure; config.cookieSecure = true;
  try {
    assert.match((await login({})).headers.get('set-cookie'), /SameSite=Lax/);
    const embedded = (await login({ 'X-Avento-Embed': '1' })).headers.get('set-cookie');
    assert.match(embedded, /SameSite=None/); assert.match(embedded, /Partitioned/); assert.match(embedded, /Secure/); assert.match(embedded, /HttpOnly/);
  } finally { config.cookieSecure = was; }
});

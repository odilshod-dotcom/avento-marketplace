process.env.DB_PATH = ':memory:';
process.env.LOG_LEVEL = 'silent';
process.env.ADMIN_EMAIL = 'root@test.local';
process.env.ADMIN_PASSWORD = 'Root-pass-12345';

const { createApp } = await import('../src/app.js');
const { ensureBaseData } = await import('../src/seed.js');
ensureBaseData();

const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
export const base = `http://127.0.0.1:${server.address().port}`;
export const close = () => server.close();

/** Minimal client with its own cookie jar. */
export function client() {
  const jar = new Map();
  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
    }
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, headers: res.headers };
  }
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b),
    put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p) };
}

export const futureSlot = (weekday, hour = 10) => {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + 7);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00`;
};

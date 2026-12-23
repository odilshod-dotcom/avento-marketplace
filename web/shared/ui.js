// AVENTO shared UI kit: DOM builder, API client, router, forms, dialogs. No framework, no innerHTML
// (all content is inserted as text nodes, so user-supplied data cannot inject markup).

// ---------- DOM ----------
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs != null && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export function mount(root, ...kids) { root.replaceChildren(); append(root, kids); return root; }

// ---------- formatting ----------
let currency = 'USD';
export const setCurrency = (c) => { currency = c || 'USD'; };
export function money(cents, cur = currency) {
  const v = (cents ?? 0) / 100;
  return new Intl.NumberFormat(loc(), { style: 'currency', currency: cur, minimumFractionDigits: v % 1 ? 2 : 0 }).format(v);
}
export const priceLabel = (s) => (s.price_type === 'from' ? `From ${money(s.price_cents)}` : money(s.price_cents));
export const discountText = (v) => (v.discount_type === 'percent' ? `${v.discount_value}% off` : `${money(v.discount_value)} off`);
const loc = () => document.documentElement.lang || undefined;
export const fmtDate = (iso) => (iso ? new Intl.DateTimeFormat(loc(), { dateStyle: 'medium' }).format(new Date(iso)) : '—');
export const fmtDateTime = (iso) => (iso ? new Intl.DateTimeFormat(loc(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '—');
/** Slot strings are "YYYY-MM-DDTHH:MM" in the provider's local time: render without timezone shifting. */
export const fmtSlot = (s) => (s ? new Intl.DateTimeFormat(loc(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`${s}:00Z`)) : 'Flexible');
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const BADGES = {
  submitted: ['info', 'Submitted'], accepted: ['ok', 'Accepted'], completed: ['ok', 'Completed'], rejected: ['bad', 'Declined'],
  cancelled: ['', 'Cancelled'], active: ['ok', 'Active'], approved: ['ok', 'Approved'], pending: ['warn', 'Pending review'],
  suspended: ['bad', 'Suspended'], disabled: ['bad', 'Disabled'], redeemed: ['', 'Used'], expired: ['', 'Expired'], revoked: ['bad', 'Revoked'],
  inactive: ['', 'Inactive'], valid: ['ok', 'Valid'], not_eligible: ['warn', 'Not valid here'],
};
export function badge(status, label) {
  const [kind, text] = BADGES[status] || ['', status];
  return h('span', { class: `badge ${kind}` }, label || text);
}

// ---------- API ----------
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || 'Request failed');
    this.status = status; this.code = body?.error?.code; this.fields = body?.error?.details || {};
  }
}
const EMBED = window.top !== window.self ? { 'X-Avento-Embed': '1' } : {}; // inside Telegram Web's iframe, see cookieScope() on the server
export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method, credentials: 'same-origin',
      headers: { ...EMBED, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch { throw new ApiError(0, { error: { message: 'Network error. Check your connection.' } }); }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json);
  return json;
}
export const qs = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== '' && v != null) p.set(k, v);
  const s = p.toString(); return s ? `?${s}` : '';
};

// ---------- router (hash based) ----------
export function createRouter(root, routes, { onRoute, fallback, swap, loader = true } = {}) {
  const compiled = routes.map(([pattern, handler]) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    return { re, keys, handler };
  });
  let token = 0;
  async function render() {
    const my = ++token;
    const [path, query = ''] = location.hash.slice(1).split('?');
    const params = {}; let hit = null;
    for (const r of compiled) {
      const m = r.re.exec(path || '/');
      if (m) { r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); hit = r; break; }
    }
    const ctx = { params, query: Object.fromEntries(new URLSearchParams(query)), path: path || '/' };
    onRoute?.(ctx);
    if (loader) mount(root, h('div', { class: 'page-loading' }, h('div', { class: 'spinner', role: 'status', 'aria-label': 'Loading' })));
    try {
      const node = await (hit ? hit.handler(ctx) : fallback?.(ctx));
      if (my !== token || node === undefined) return;
      if (node instanceof Redirect) { location.hash = node.to; return; }
      if (swap) await swap(root, node, ctx, () => my === token);
      else { mount(root, h('div', { class: 'fade-in' }, node)); window.scrollTo(0, 0); }
      document.dispatchEvent(new CustomEvent('routed'));
    } catch (e) {
      if (my !== token) return;
      if (e instanceof Redirect) { location.hash = e.to; return; }
      mount(root, errorState(e));
    }
  }
  addEventListener('hashchange', render);
  return { render, go: (to) => { location.hash = to; } };
}
export class Redirect { constructor(to) { this.to = to; } }
export function errorState(e) {
  return h('div', { class: 'empty' }, h('h3', 'Something went wrong'), h('p', e?.message || 'Please try again.'),
    h('p', { style: { marginTop: '16px' } }, h('button', { class: 'btn btn-secondary', onclick: () => location.reload() }, 'Reload')));
}
export const emptyState = (title, text, action) => h('div', { class: 'empty' }, h('h3', title), text && h('p', text), action && h('div', { style: { marginTop: '16px' } }, action));

// ---------- forms ----------
export function field({ label, name, type = 'text', value = '', hint, required, options, rows, placeholder, autocomplete, min, max, step, full, maxlength }) {
  let control;
  const common = { name, id: `f-${name}`, required, placeholder, autocomplete, 'aria-describedby': `e-${name}` };
  if (type === 'select') {
    control = h('select', { ...common, class: 'select' }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)));
  } else if (type === 'textarea') {
    control = h('textarea', { ...common, class: 'textarea', rows: rows || 4, maxlength }, value ?? '');
  } else if (type === 'checkbox') {
    return h('div', { class: `field${full ? ' full' : ''}` }, h('label', { class: 'check' }, h('input', { type: 'checkbox', name, checked: !!value }), label),
      hint && h('span', { class: 'hint' }, hint), h('span', { class: 'error', id: `e-${name}`, hidden: true }));
  } else {
    control = h('input', { ...common, class: 'input', type, value: value ?? '', min, max, step, maxlength });
  }
  return h('div', { class: `field${full ? ' full' : ''}`, 'data-field': name },
    h('label', { class: 'label', for: `f-${name}` }, label, required || (type === 'select' && options?.[0] && String(options[0].value) !== '') ? '' : h('span', { class: 'muted', style: { fontWeight: 400 } }, ' (optional)')),
    control, hint && h('span', { class: 'hint' }, hint), h('span', { class: 'error', id: `e-${name}`, hidden: true }));
}
export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else out[el.name] = el.value;
  }
  return out;
}
export function showErrors(form, err) {
  for (const f of form.querySelectorAll('.field')) { f.classList.remove('invalid'); const e = f.querySelector('.error'); if (e) e.hidden = true; }
  let top = form.querySelector('.form-error'); if (top) top.remove();
  const fields = err?.fields || {}; let shown = 0;
  for (const [name, msg] of Object.entries(fields)) {
    const f = form.querySelector(`[data-field="${CSS.escape(name)}"]`);
    if (f) { f.classList.add('invalid'); const e = f.querySelector('.error'); e.textContent = msg; e.hidden = false; shown++; }
  }
  if (err && (!shown || err.code !== 'validation_failed')) {
    form.prepend(h('div', { class: 'form-error', role: 'alert', style: { marginBottom: '16px' } }, err.message));
  }
  form.querySelector('.invalid .input, .invalid .select, .invalid .textarea')?.focus();
}
/** Wire a form: disables the submit button while running, maps API validation errors onto fields. */
export function onSubmit(form, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    btn?.setAttribute('aria-busy', 'true'); showErrors(form, null);
    try { await fn(readForm(form), form); }
    catch (e) { if (e instanceof ApiError) showErrors(form, e); else throw e; }
    finally { btn?.removeAttribute('aria-busy'); }
  });
  return form;
}

// ---------- dialogs & toasts ----------
export function openModal({ title, body, actions = [], onClose }) {
  const dlg = h('dialog', { class: 'modal', 'aria-label': title });
  const close = () => { dlg.close(); dlg.remove(); onClose?.(); };
  dlg.append(...[
    h('div', { class: 'modal-head' }, h('h3', title), h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Close', onclick: close }, '✕')),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-foot' }, actions.map((a) => h('button', { class: `btn ${a.kind || 'btn-secondary'}`, onclick: () => a.onClick ? a.onClick(close) : close() }, a.label))) : null].filter(Boolean));
  dlg.addEventListener('cancel', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
  return { close, el: dlg };
}
/** Modal containing a form. onSave(values) should throw ApiError to show errors, resolve to close. */
export function formModal({ title, fields, submitLabel = 'Save', onSave, intro }) {
  const form = h('form', { novalidate: true }, intro && h('p', { class: 'muted small', style: { marginBottom: '16px' } }, intro),
    h('div', { class: 'form-grid' }, fields), h('button', { type: 'submit', hidden: true }, ''));
  let m;
  const submitBtn = h('button', { class: 'btn btn-primary', type: 'submit', form: 'modal-form' }, submitLabel);
  form.id = 'modal-form';
  onSubmit(form, async (vals) => { await onSave(vals); m.close(); });
  m = openModal({ title, body: form });
  m.el.append(h('div', { class: 'modal-foot' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => m.close() }, 'Cancel'), submitBtn));
  form.querySelector('button[hidden]')?.remove();
  form.querySelector('input,select,textarea')?.focus();
  return m;
}
export function confirmDialog(message, { confirmLabel = 'Confirm', danger = false, title = 'Are you sure?' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v, close) => { if (!done) { done = true; resolve(v); } close?.(); };
    openModal({
      title, body: h('p', message), onClose: () => finish(false),
      actions: [{ label: 'Cancel', onClick: (c) => finish(false, c) }, { label: confirmLabel, kind: danger ? 'btn-danger' : 'btn-primary', onClick: (c) => finish(true, c) }],
    });
  });
}
let toastHost;
export function toast(msg, kind = '') {
  if (!toastHost) { toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastHost); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  toastHost.append(t); setTimeout(() => t.remove(), 4200);
}
/** Run an async action with error toast. */
export async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { if (e instanceof ApiError) { toast(e.message, 'bad'); return undefined; } throw e; }
}

// ---------- data display ----------
export function table(columns, rows, emptyMsg = 'Nothing here yet') {
  if (!rows.length) return emptyState(emptyMsg);
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', h('tr', columns.map((c) => h('th', { class: c.class }, c.label)))),
    h('tbody', rows.map((r) => h('tr', columns.map((c) => h('td', { class: c.class }, c.render ? c.render(r) : r[c.key] ?? '—')))))));
}
export function pager({ page, pageSize, total }, go) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  return h('div', { class: 'pager' }, h('span', `${from}–${Math.min(total, page * pageSize)} of ${total}`),
    h('span', { class: 'row', style: { gap: '8px' } },
      h('button', { class: 'btn btn-secondary btn-sm', disabled: page <= 1, onclick: () => go(page - 1) }, 'Previous'),
      h('button', { class: 'btn btn-secondary btn-sm', disabled: page >= pages, onclick: () => go(page + 1) }, 'Next')));
}
export function copyButton(text, label = 'Copy') {
  const b = h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => { b.textContent = label; }, 1500); } catch { toast('Copy failed', 'bad'); }
  } }, label);
  return b;
}
export function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

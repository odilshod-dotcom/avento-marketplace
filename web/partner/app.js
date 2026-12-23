import {
  h, mount, api, ApiError, createRouter, field, onSubmit, toast, act, confirmDialog, formModal, emptyState, badge,
  money, priceLabel, discountText, fmtDate, fmtDateTime, fmtSlot, setCurrency, WEEKDAYS, table,
} from '/shared/ui.js';
import { initSettings } from '/shared/settings.js?v=2';
import { initDots } from '/shared/dots.js';
import { applyLanguage } from '/shared/i18n.js?v=2';


const root = document.getElementById('root');
const state = { user: null, partner: null, categories: [], settings: {} };
const A = '/api/partner';

// ---------- shell ----------
const NAV = [['/', 'Overview'], ['/requests', 'Requests'], ['/services', 'Services & pricing'], ['/availability', 'Availability'], ['/vouchers', 'Verify voucher'], ['/profile', 'Business profile']];
let content;

function renderShell() {
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar' },
    h('a', { class: 'logo', href: '#/', 'aria-label': 'AVENTO Partner' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' }), h('small', 'Partner')),
    h('nav', { class: 'side-nav', 'aria-label': 'Partner' }, NAV.map(([to, label]) => h('a', { href: `#${to}`, 'data-to': to }, label))),
    h('div', { class: 'side-foot stack' }, h('div', h('strong', state.partner.business_name), h('div', { class: 'muted tiny' }, state.user.email)),
      h('div', badge(state.partner.status)),
      h('button', { class: 'btn btn-secondary btn-sm', onclick: async () => { await api('POST', `${A}/auth/logout`); location.hash = '#/login'; location.reload(); } }, 'Sign out')));
  content = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  mount(root, h('div', { class: 'shell' }, sidebar, h('div',
    h('div', { class: 'shell-top' }, h('span', { class: 'logo' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' })), h('button', { class: 'btn btn-secondary btn-sm', onclick: () => sidebar.classList.toggle('open') }, 'Menu')), content)));
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) sidebar.classList.remove('open'); });
  return content;
}
function markNav(path) {
  for (const a of document.querySelectorAll('.side-nav a')) {
    const to = a.dataset.to; a.setAttribute('aria-current', (to === '/' ? path === '/' : path.startsWith(to)) ? 'page' : 'false');
  }
}
const head = (title, ...actions) => h('div', { class: 'main-head' }, h('h1', title), h('div', { class: 'row' }, actions));
const pendingNotice = () => state.partner.status === 'approved' ? null : h('div', { class: `notice ${state.partner.status === 'pending' ? 'warn' : 'info'}`, style: { marginBottom: '24px' } },
  state.partner.status === 'pending' ? 'Your business is awaiting approval by AVENTO. You can set up services and opening hours now; they become visible to customers once approved.'
    : 'Your business is suspended. Contact AVENTO support.');

// ---------- routes ----------
let router;
function startRouter() {
  const main = renderShell();
  router = createRouter(main, [
    ['/', overview], ['/requests', requests], ['/requests/:id', requestDetail], ['/services', services], ['/availability', availability],
    ['/vouchers', vouchers], ['/profile', profile],
  ], { onRoute: (c) => markNav(c.path), fallback: () => emptyState('Page not found') });
  router.render();
}

async function overview() {
  const d = await api('GET', `${A}/analytics`);
  const max = Math.max(1, ...d.daily.map((x) => x.count));
  const pendingCount = d.byStatus.submitted;
  return h('div', [head('Overview'), pendingNotice(),
    pendingCount ? h('div', { class: 'notice info', style: { marginBottom: '24px' } }, `You have ${pendingCount} new request${pendingCount > 1 ? 's' : ''} waiting. `, h('a', { href: '#/requests?status=submitted' }, 'Review now →')) : null,
    h('div', { class: 'stats' },
      stat('New requests', d.byStatus.submitted), stat('Accepted', d.byStatus.accepted), stat('Completed', d.byStatus.completed),
      stat('Revenue (completed)', money(d.revenue_cents)), stat('Vouchers honoured', d.vouchers_redeemed), stat('Acceptance rate', d.acceptance_rate == null ? '—' : `${d.acceptance_rate}%`)),
    h('div', { class: 'form-grid', style: { marginTop: '24px', alignItems: 'start' } },
      h('div', { class: 'card stack' }, h('h3', 'Requests, last 30 days'),
        h('div', { class: 'bars', role: 'img', 'aria-label': `Daily requests, ${d.daily.reduce((a, b) => a + b.count, 0)} in total` },
          d.daily.map((x) => h('span', { class: x.count ? '' : 'zero', style: { height: `${Math.max(2, (x.count / max) * 100)}%` }, title: `${x.date}: ${x.count}` }))),
        h('div', { class: 'row between tiny muted' }, h('span', fmtDate(d.daily[0].date)), h('span', 'Today'))),
      h('div', { class: 'card stack' }, h('h3', 'Upcoming bookings'),
        d.upcoming.length ? h('ul', { class: 'stack small', style: { listStyle: 'none', padding: 0, margin: 0 } }, d.upcoming.map((u) => h('li', h('a', { href: `#/requests/${u.id}` }, u.service_title),
          h('div', { class: 'muted' }, `${fmtSlot(u.preferred_at)} · ${u.customer_name}`)))) : h('p', { class: 'muted small' }, 'No accepted bookings with a scheduled time.'))),
    d.top.length ? h('div', { class: 'card flush', style: { marginTop: '24px' } }, h('div', { class: 'card-head' }, h('h3', 'Top services')),
      table([{ label: 'Service', key: 'title' }, { label: 'Completed', class: 'num', key: 'n' }, { label: 'Revenue', class: 'num', render: (r) => money(r.revenue) }], d.top)) : null]);
}
const stat = (k, v) => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v));

async function requests(ctx) {
  const status = ctx.query.status || '';
  const rows = await api('GET', `${A}/applications${status ? `?status=${status}` : ''}`);
  const tabs = [['', 'All'], ['submitted', 'New'], ['accepted', 'Accepted'], ['completed', 'Completed'], ['rejected', 'Declined'], ['cancelled', 'Cancelled']];
  return h('div', [head('Requests'),
    h('nav', { class: 'tabs', style: { marginBottom: '16px' } }, tabs.map(([s, l]) => h('a', { href: `#/requests${s ? `?status=${s}` : ''}`, 'aria-current': s === status ? 'page' : null }, l))),
    h('div', { class: 'card flush' }, table([
      { label: 'Request', render: (r) => [h('a', { href: `#/requests/${r.id}` }, r.service_title), h('div', { class: 'mono tiny muted' }, r.ref)] },
      { label: 'Customer', render: (r) => r.customer_name }, { label: 'Preferred time', render: (r) => fmtSlot(r.preferred_at) },
      { label: 'Total', class: 'num', render: (r) => money(r.total_cents) }, { label: 'Status', render: (r) => badge(r.status) },
      { label: '', class: 'actions', render: (r) => r.status === 'submitted' ? [
        h('button', { class: 'btn btn-primary btn-sm', onclick: () => changeStatus(r, 'accepted') }, 'Accept'),
        h('button', { class: 'btn btn-secondary btn-sm', onclick: () => changeStatus(r, 'rejected', true) }, 'Decline')] : null },
    ], rows, 'No requests in this view'))]);
}
async function changeStatus(r, status, askNote) {
  const run = async (note) => { await act(async () => { await api('POST', `${A}/applications/${r.id}/status`, { status, note: note || '' }); router.render(); }, status === 'accepted' ? 'Request accepted' : status === 'completed' ? 'Marked as completed' : 'Request declined'); };
  if (askNote || status === 'completed') {
    formModal({ title: status === 'rejected' ? 'Decline request' : 'Mark as completed', submitLabel: status === 'rejected' ? 'Decline' : 'Mark completed',
      intro: status === 'completed' ? 'Confirm the service was delivered. The customer may receive a reward voucher.' : 'The customer will see your note.',
      fields: [field({ label: 'Note to customer', name: 'note', type: 'textarea', rows: 3, full: true, maxlength: 500 })], onSave: (v) => run(v.note) });
  } else await run('');
}
async function requestDetail(ctx) {
  const a = await api('GET', `${A}/applications/${ctx.params.id}`).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!a) return emptyState('Request not found', null, h('a', { class: 'btn btn-primary', href: '#/requests' }, 'All requests'));
  return h('div', [head(a.service_title, badge(a.status)),
    h('div', { class: 'form-grid', style: { alignItems: 'start' } },
      h('div', { class: 'card stack' }, h('dl', { class: 'kv' }, h('dt', 'Reference'), h('dd', { class: 'mono' }, a.ref), h('dt', 'Customer'), h('dd', a.customer_name),
        h('dt', 'Phone'), h('dd', a.contact_hidden ? h('span', { class: 'muted' }, 'Shown after you accept') : a.customer_phone || '—'),
        h('dt', 'Preferred time'), h('dd', fmtSlot(a.preferred_at)), h('dt', 'Notes'), h('dd', a.note || '—'),
        h('dt', 'Price'), h('dd', money(a.price_cents)), a.voucher_code ? [h('dt', 'Voucher'), h('dd', h('span', { class: 'mono' }, a.voucher_code), ` (− ${money(a.discount_cents)})`)] : null,
        h('dt', 'Customer pays'), h('dd', h('strong', money(a.total_cents))), h('dt', 'Received'), h('dd', fmtDateTime(a.created_at))),
        a.voucher_code ? h('div', { class: 'notice info small' }, 'A voucher was applied. Charge the customer the amount above.') : null,
        h('div', { class: 'row' }, a.status === 'submitted' ? [h('button', { class: 'btn btn-primary', onclick: () => changeStatus(a, 'accepted') }, 'Accept'), h('button', { class: 'btn btn-secondary', onclick: () => changeStatus(a, 'rejected', true) }, 'Decline')] : null,
          a.status === 'accepted' ? [h('button', { class: 'btn btn-primary', onclick: () => changeStatus(a, 'completed') }, 'Mark completed'), h('button', { class: 'btn btn-secondary', onclick: () => changeStatus(a, 'rejected', true) }, 'Decline')] : null)),
      h('div', { class: 'card' }, h('h3', { style: { marginBottom: '16px' } }, 'History'), h('ol', { class: 'timeline' }, a.events.map((e) => h('li', h('strong', { style: { textTransform: 'capitalize' } }, e.status), ` · ${fmtDateTime(e.created_at)}`, e.note ? h('div', { class: 'muted' }, e.note) : null)))))]);
}

// ---------- services ----------
const priceDisplay = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
async function services() {
  const rows = await api('GET', `${A}/services`);
  const edit = (s) => formModal({ title: s ? 'Edit service' : 'Add service', submitLabel: s ? 'Save changes' : 'Add service', fields: [
    field({ label: 'Title', name: 'title', value: s?.title, required: true, full: true }),
    field({ label: 'Category', name: 'category_id', type: 'select', value: s?.category_id, options: state.categories.map((c) => ({ value: c.id, label: c.name })) }),
    field({ label: 'Duration (minutes)', name: 'duration_min', type: 'number', min: 5, value: s?.duration_min ?? '' }),
    field({ label: `Price (${state.settings.currency})`, name: 'price', type: 'number', step: '0.01', min: 0, value: s ? priceDisplay(s.price_cents) : '', required: true }),
    field({ label: 'Price type', name: 'price_type', type: 'select', value: s?.price_type || 'fixed', options: [{ value: 'fixed', label: 'Fixed price' }, { value: 'from', label: 'Starting from' }] }),
    field({ label: 'Description', name: 'description', type: 'textarea', value: s?.description, full: true, maxlength: 2000 }),
    field({ label: 'Visible to customers', name: 'active', type: 'checkbox', value: s ? s.active : true, full: true })],
  onSave: async (v) => {
    const body = { ...v, duration_min: v.duration_min || null };
    if (s) await api('PATCH', `${A}/services/${s.id}`, body); else await api('POST', `${A}/services`, body);
    toast(s ? 'Service updated' : 'Service added'); router.render();
  } });
  return h('div', [head('Services & pricing', h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'Add service')), pendingNotice(),
    h('div', { class: 'card flush' }, table([
      { label: 'Service', render: (s) => [h('strong', s.title), h('div', { class: 'tiny muted' }, s.category_name)] }, { label: 'Price', class: 'num', render: priceLabel },
      { label: 'Duration', render: (s) => (s.duration_min ? `${s.duration_min} min` : '—') }, { label: 'Status', render: (s) => badge(s.active ? 'active' : 'inactive') },
      { label: '', class: 'actions', render: (s) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(s) }, 'Edit'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => {
          if (!(await confirmDialog(`Remove “${s.title}”? If it has requests it will be hidden instead of deleted.`, { confirmLabel: 'Remove', danger: true }))) return;
          await act(async () => { const r = await api('DELETE', `${A}/services/${s.id}`); toast(r.archived ? 'Service hidden (it has request history)' : 'Service deleted'); router.render(); });
        } }, 'Remove')] },
    ], rows, 'No services yet. Add your first service to appear in the marketplace.'))]);
}

// ---------- availability ----------
async function availability() {
  const windows = await api('GET', `${A}/availability`);
  const list = h('div', { class: 'stack' });
  const addRow = (w = { weekday: 1, opens: '09:00', closes: '18:00' }) => {
    const row = h('div', { class: 'row', 'data-row': '' },
      h('select', { class: 'select', 'aria-label': 'Day', style: { width: '160px' }, name: 'weekday' }, [1, 2, 3, 4, 5, 6, 0].map((d) => h('option', { value: d, selected: d === w.weekday }, WEEKDAYS[d]))),
      h('input', { class: 'input', type: 'time', name: 'opens', value: w.opens, 'aria-label': 'Opens', style: { width: '130px' } }), h('span', { class: 'muted' }, 'to'),
      h('input', { class: 'input', type: 'time', name: 'closes', value: w.closes, 'aria-label': 'Closes', style: { width: '130px' } }),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => row.remove() }, 'Remove'));
    list.append(row);
  };
  windows.forEach(addRow);
  const err = h('div', { class: 'form-error', hidden: true, role: 'alert' });
  return h('div', [head('Availability'), pendingNotice(),
    h('div', { class: 'card stack', style: { maxWidth: '720px' } },
      h('p', { class: 'muted small' }, 'Customers can only request times inside these weekly opening hours. Leave the list empty to accept requests for any time (you then confirm the time with the customer).'),
      list, err, h('div', { class: 'row' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => addRow() }, 'Add opening hours'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async (e) => {
          err.hidden = true;
          const payload = [...list.querySelectorAll('[data-row]')].map((r) => ({ weekday: Number(r.querySelector('[name=weekday]').value), opens: r.querySelector('[name=opens]').value, closes: r.querySelector('[name=closes]').value }));
          try { await api('PUT', `${A}/availability`, { windows: payload }); toast('Availability saved'); }
          catch (ex) { if (!(ex instanceof ApiError)) throw ex; err.textContent = ex.message === 'Please check the highlighted fields' ? 'Each window needs valid times, and closing must be after opening.' : ex.message; err.hidden = false; }
        } }, 'Save availability')))]);
}

// ---------- voucher verification ----------
function vouchers() {
  const out = h('div');
  const form = h('form', { class: 'card stack', style: { maxWidth: '560px' }, novalidate: true },
    h('p', { class: 'muted small' }, 'Enter the code a customer shows you. AVENTO checks it on the server and tells you whether it is valid at your business. Vouchers are applied when the customer sends a request and cannot be reused.'),
    h('div', { class: 'field' }, h('label', { class: 'label', for: 'vc' }, 'Voucher code'), h('input', { class: 'input mono', id: 'vc', name: 'code', placeholder: 'AVT-XXXX-XXXX', autocomplete: 'off', required: true })),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Verify'));
  onSubmit(form, async (v) => {
    mount(out);
    try {
      const r = await api('GET', `${A}/vouchers/${encodeURIComponent(v.code.trim())}`);
      const label = { active: 'valid', redeemed: 'redeemed', expired: 'expired', revoked: 'revoked', not_eligible: 'not_eligible' }[r.result];
      mount(out, h('div', { class: 'card stack', style: { maxWidth: '560px', marginTop: '16px' } }, h('div', { class: 'row between' }, h('span', { class: 'mono', style: { fontSize: '1.125rem', fontWeight: 600 } }, r.code), badge(label === 'valid' ? 'valid' : label, r.result === 'redeemed' ? 'Already used' : undefined)),
        h('dl', { class: 'kv' }, h('dt', 'Discount'), h('dd', discountText(r)), h('dt', 'Expires'), h('dd', fmtDate(r.expires_at)),
          r.application ? [h('dt', 'Used on request'), h('dd', h('span', { class: 'mono' }, r.application.ref), ` · ${r.application.status}${r.application.released_at ? ' (voucher returned)' : ''}`)] : null),
        r.result === 'active' ? h('p', { class: 'small muted' }, 'This voucher is valid at your business. The customer must apply it when sending a request through AVENTO.') : null,
        r.result === 'not_eligible' ? h('p', { class: 'small muted' }, 'This voucher is restricted and cannot be used at your business. Enable Rewards participation in your business profile to accept general vouchers.') : null));
    } catch (e) { if (!(e instanceof ApiError)) throw e; mount(out, h('div', { class: 'notice', style: { maxWidth: '560px', marginTop: '16px' } }, e.status === 404 ? 'No voucher with that code.' : e.message)); }
  });
  return h('div', [head('Verify voucher'), form, out]);
}

// ---------- profile ----------
function profile() {
  const p = state.partner;
  const f1 = h('form', { class: 'card stack', novalidate: true, style: { maxWidth: '720px' } }, h('h3', 'Business profile'), h('div', { class: 'form-grid' },
    field({ label: 'Business name', name: 'business_name', value: p.business_name, required: true, full: true }),
    field({ label: 'City', name: 'city', value: p.city }), field({ label: 'Phone', name: 'phone', value: p.phone, type: 'tel' }),
    field({ label: 'Address', name: 'address', value: p.address, full: true }), field({ label: 'Website', name: 'website', value: p.website, type: 'url', placeholder: 'https://', full: true }),
    field({ label: 'Description', name: 'description', type: 'textarea', value: p.description, full: true, maxlength: 2000 }),
    field({ label: 'Accept AVENTO Rewards vouchers', name: 'rewards_participating', type: 'checkbox', value: p.rewards_participating, full: true,
      hint: 'Participating businesses can be chosen by customers who hold reward vouchers. You agree to honour the discount shown on the request.' })),
  h('div', h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save profile')));
  onSubmit(f1, async (v) => { state.partner = await api('PATCH', `${A}/profile`, v); toast('Profile saved'); });
  const f2 = h('form', { class: 'card stack', novalidate: true, style: { maxWidth: '720px' } }, h('h3', 'Change password'),
    field({ label: 'Current password', name: 'current', type: 'password', required: true, autocomplete: 'current-password' }),
    field({ label: 'New password', name: 'next', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters, with letters and numbers.' }),
    h('div', h('button', { class: 'btn btn-primary', type: 'submit' }, 'Update password')));
  onSubmit(f2, async (v, form) => { await api('POST', `${A}/auth/password`, v); form.reset(); toast('Password updated'); });
  return h('div', { class: 'stack-lg' }, head('Business profile'), pendingNotice(), f1, f2);
}

// ---------- auth ----------
function authScreen(mode) {
  const login = mode === 'login';
  const form = h('form', { class: 'stack', novalidate: true },
    login ? null : [field({ label: 'Business name', name: 'businessName', required: true }), field({ label: 'City', name: 'city' }), field({ label: 'Your name', name: 'name', required: true, autocomplete: 'name' }), field({ label: 'Phone', name: 'phone', type: 'tel' })],
    field({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: login ? 'current-password' : 'new-password', hint: login ? null : 'At least 10 characters, with letters and numbers.' }),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, login ? 'Sign in' : 'Register business'));
  onSubmit(form, async (v) => { await api('POST', `${A}/auth/${login ? 'login' : 'register'}`, v); location.hash = '#/'; location.reload(); });
  mount(root, h('div', { class: 'auth-page', 'data-dots': 'page' }, h('div', { class: 'auth-card stack-lg' },
    h('div', h('span', { class: 'logo' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' }), h('small', 'Partner')), h('h1', { style: { fontSize: '1.75rem', marginTop: '16px' } }, login ? 'Partner sign in' : 'Register your business'),
      !login ? h('p', { class: 'muted small', style: { marginTop: '8px' } }, 'List your services and receive requests from AVENTO customers. New businesses are reviewed before they appear in the marketplace.') : null),
    h('div', { class: 'card' }, form), h('p', { class: 'muted small' }, login ? ['New to AVENTO? ', h('a', { href: '#/register' }, 'Register your business')] : ['Already registered? ', h('a', { href: '#/login' }, 'Sign in')],
      ' · ', h('a', { href: '/' }, 'Back to marketplace')))));
}
function authRoute() {
  const go = () => authScreen(location.hash.startsWith('#/register') ? 'register' : 'login');
  go(); addEventListener('hashchange', () => { if (!state.user) go(); });
}

async function boot() {
  await applyLanguage(); initSettings(); initDots();
  try {
    const [pub, me] = await Promise.all([api('GET', '/api/bootstrap'), api('GET', `${A}/auth/me`)]);
    Object.assign(state, { categories: pub.categories, settings: pub.settings, user: me.user, partner: me.partner });
    setCurrency(pub.settings.currency);
  } catch { mount(root, emptyState('We cannot reach the server', 'Please try again in a moment.')); return; }
  if (state.user) startRouter(); else authRoute();
}
boot();

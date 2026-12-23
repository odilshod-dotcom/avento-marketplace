import {
  h, mount, api, ApiError, qs, createRouter, field, onSubmit, toast, act, confirmDialog, formModal, openModal, emptyState, badge,
  money, priceLabel, discountText, fmtDate, fmtDateTime, setCurrency, table, pager, debounce, copyButton,
} from '/shared/ui.js';
import { initSettings } from '/shared/settings.js?v=2';
import { initDots } from '/shared/dots.js';
import { applyLanguage } from '/shared/i18n.js?v=2';


const root = document.getElementById('root');
const A = '/api/admin';
const state = { user: null, categories: [], settings: {} };
const can = (p) => state.user.permissions.includes('*') || state.user.permissions.includes(p);

// ---------- shell ----------
const NAV = [
  ['/', 'Overview', null, ''],
  ['/applications', 'Applications', 'applications.manage', 'Marketplace'], ['/insurance', 'Insurance requests', 'applications.manage'], ['/partners', 'Partners', 'partners.manage'], ['/customers', 'Customers', 'customers.manage'],
  ['/services', 'Services', 'services.manage'], ['/categories', 'Categories', 'categories.manage'],
  ['/promotions', 'Promotions', 'discounts.manage', 'Rewards'], ['/rules', 'Reward rules', 'discounts.manage'], ['/vouchers', 'Vouchers', 'vouchers.manage'], ['/redemptions', 'Redemptions', 'vouchers.manage'],
  ['/news', 'News', 'content.manage', 'Platform'], ['/content', 'Website content', 'content.manage'], ['/settings', 'Settings', 'settings.manage'],
  ['/team', 'Employees & roles', 'staff.manage'], ['/audit', 'Audit log', 'staff.manage'],
];
let router;
function startApp() {
  const items = [];
  for (const [to, label, perm, group] of NAV) {
    if (perm && !can(perm)) continue;
    if (group) items.push(h('div', { class: 'group' }, group));
    items.push(h('a', { href: `#${to}`, 'data-to': to }, label));
  }
  const sidebar = h('aside', { class: 'sidebar' }, h('a', { class: 'logo', href: '#/', 'aria-label': 'AVENTO Admin' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' }), h('small', 'Admin')), h('nav', { class: 'side-nav', 'aria-label': 'Admin' }, items),
    h('div', { class: 'side-foot stack' }, h('div', h('strong', state.user.name || state.user.email), h('div', { class: 'muted tiny' }, `${state.user.role} · ${state.user.email}`)),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-secondary btn-sm', onclick: () => formModal({ title: 'Change password', submitLabel: 'Update', fields: [
        field({ label: 'Current password', name: 'current', type: 'password', required: true, full: true }), field({ label: 'New password', name: 'next', type: 'password', required: true, full: true, hint: 'At least 10 characters, with letters and numbers.' })],
      onSave: async (v) => { await api('POST', `${A}/auth/password`, v); toast('Password updated'); } }) }, 'Password'),
      h('button', { class: 'btn btn-secondary btn-sm', onclick: async () => { await api('POST', `${A}/auth/logout`); location.hash = '#/'; location.reload(); } }, 'Sign out'))));
  const main = h('main', { class: 'main', tabindex: '-1' });
  mount(root, h('div', { class: 'shell' }, sidebar, h('div', h('div', { class: 'shell-top' }, h('span', { class: 'logo' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' })),
    h('button', { class: 'btn btn-secondary btn-sm', onclick: () => sidebar.classList.toggle('open') }, 'Menu')), main)));
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) sidebar.classList.remove('open'); });
  const guard = (perm, fn) => (c) => (perm && !can(perm) ? emptyState('No access', 'Your role does not include this area.') : fn(c));
  router = createRouter(main, [
    ['/', overview], ['/applications', guard('applications.manage', applications)], ['/insurance', guard('applications.manage', insurance)], ['/partners', guard('partners.manage', partners)], ['/customers', guard('customers.manage', customers)],
    ['/services', guard('services.manage', services)], ['/categories', guard('categories.manage', categories)], ['/promotions', guard('discounts.manage', promotions)], ['/news', guard('content.manage', news)], ['/rules', guard('discounts.manage', rules)],
    ['/vouchers', guard('vouchers.manage', vouchers)], ['/redemptions', guard('vouchers.manage', redemptions)], ['/content', guard('content.manage', content)],
    ['/settings', guard('settings.manage', settings)], ['/team', guard('staff.manage', team)], ['/audit', guard('staff.manage', audit)],
  ], { onRoute: (c) => { for (const a of sidebar.querySelectorAll('.side-nav a')) a.setAttribute('aria-current', (a.dataset.to === '/' ? c.path === '/' : c.path.startsWith(a.dataset.to)) ? 'page' : 'false'); }, fallback: () => emptyState('Page not found') });
  router.render();
}
const head = (title, ...actions) => h('div', { class: 'main-head' }, h('h1', title), h('div', { class: 'row' }, actions));
const reload = () => router.render();
const yn = (v) => badge(v ? 'active' : 'inactive');

/** Generic paged list: search + optional status filter + pager. */
function listView({ url, columns, statuses, searchHint = 'Search', empty }) {
  const box = h('div'); const holder = h('div', { class: 'card flush' });
  let q = ''; let status = ''; let page = 1;
  const load = async () => {
    const r = await api('GET', `${url}${qs({ q, status, page })}`);
    mount(holder, table(columns, r.items, empty), r.total > r.pageSize ? pager(r, (p) => { page = p; load(); }) : null);
  };
  const search = h('input', { class: 'input', type: 'search', placeholder: searchHint, 'aria-label': searchHint, oninput: debounce((e) => { q = e.target.value; page = 1; load(); }) });
  const sel = statuses ? h('select', { class: 'select', 'aria-label': 'Status', onchange: (e) => { status = e.target.value; page = 1; load(); } }, h('option', { value: '' }, 'All statuses'), statuses.map(([v, l]) => h('option', { value: v }, l))) : null;
  mount(box, h('div', { class: 'toolbar' }, search, sel), holder);
  load();
  box.reload = load;
  return box;
}

// ---------- overview ----------
async function overview() {
  const d = await api('GET', `${A}/dashboard`);
  const s = (k, v, to) => h('a', { class: 'stat', href: to ? `#${to}` : null, style: { color: 'inherit', textDecoration: 'none' } }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v));
  return h('div', { class: 'stack-lg' }, head('Overview'),
    d.pending_partners ? h('div', { class: 'notice warn' }, `${d.pending_partners} partner${d.pending_partners > 1 ? 's' : ''} awaiting approval. `, can('partners.manage') ? h('a', { href: '#/partners' }, 'Review →') : null) : null,
    h('div', { class: 'stats' }, s('Customers', d.customers, '/customers'), s('Approved partners', d.partners, '/partners'), s('Active services', d.services, '/services'),
      s('New applications', d.applications.submitted, '/applications'), s('Completed', d.applications.completed), s('Completed value', money(d.gmv_cents))),
    h('div', { class: 'stats' }, s('Active vouchers', d.vouchers_active, '/vouchers'), s('Vouchers redeemed', d.vouchers_redeemed, '/redemptions'), s('Discounts given', money(d.discounts_cents))),
    h('div', { class: 'card' }, h('h3', { style: { marginBottom: '12px' } }, 'Applications by status'),
      h('div', { class: 'row' }, Object.entries(d.applications).map(([k, v]) => h('span', { class: 'row', style: { gap: '8px' } }, badge(k), h('strong', v))))));
}

// ---------- applications ----------
function applications() {
  const box = listView({ url: `${A}/applications`, searchHint: 'Search reference, email, partner', statuses: [['submitted', 'Submitted'], ['accepted', 'Accepted'], ['completed', 'Completed'], ['rejected', 'Declined'], ['cancelled', 'Cancelled']],
    columns: [
      { label: 'Application', render: (r) => [h('strong', r.service_title), h('div', { class: 'mono tiny muted' }, r.ref)] },
      { label: 'Customer', render: (r) => [r.customer_name, h('div', { class: 'tiny muted' }, r.customer_email)] }, { label: 'Partner', key: 'partner_name' },
      { label: 'Total', class: 'num', render: (r) => [money(r.total_cents), r.voucher_code ? h('div', { class: 'tiny muted mono' }, r.voucher_code) : null] },
      { label: 'Status', render: (r) => badge(r.status) }, { label: 'Created', render: (r) => fmtDate(r.created_at) },
      { label: '', class: 'actions', render: (r) => ['submitted', 'accepted'].includes(r.status) ? h('button', { class: 'btn btn-secondary btn-sm', onclick: () => setStatus(r) }, 'Change status') : null }] });
  const setStatus = (r) => formModal({ title: `Change status · ${r.ref}`, submitLabel: 'Apply', intro: 'Use this to resolve stuck requests. Completing an application issues reward vouchers; declining or cancelling returns any applied voucher.',
    fields: [field({ label: 'New status', name: 'status', type: 'select', full: true, options: [['accepted', 'Accepted'], ['completed', 'Completed'], ['rejected', 'Declined'], ['cancelled', 'Cancelled']].filter(([v]) => v !== r.status).map(([value, label]) => ({ value, label })) }),
      field({ label: 'Note', name: 'note', type: 'textarea', rows: 2, full: true })], onSave: async (v) => { await api('POST', `${A}/applications/${r.id}/status`, v); toast('Status updated'); box.reload(); } });
  return h('div', [head('Applications'), box]);
}

// ---------- partners / customers ----------
function partners() {
  const patch = (p, body, msg) => act(async () => { await api('PATCH', `${A}/partners/${p.id}`, body); box.reload(); }, msg);
  const box = listView({ url: `${A}/partners`, searchHint: 'Search business or email', statuses: [['pending', 'Pending'], ['approved', 'Approved'], ['suspended', 'Suspended']],
    columns: [{ label: 'Business', render: (p) => [h('strong', p.business_name), h('div', { class: 'tiny muted' }, `${p.owner_name} · ${p.email}`)] }, { label: 'City', key: 'city' },
      { label: 'Services', class: 'num', key: 'services' }, { label: 'Applications', class: 'num', key: 'applications' },
      { label: 'Rewards', render: (p) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.rewards_participating, onchange: (e) => patch(p, { rewards_participating: e.target.checked }, 'Updated') }), '') },
      { label: 'Status', render: (p) => badge(p.status) }, { label: 'Joined', render: (p) => fmtDate(p.created_at) },
      { label: '', class: 'actions', render: (p) => [
        p.status !== 'approved' ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => patch(p, { status: 'approved' }, 'Partner approved') }, 'Approve') : null,
        p.status !== 'suspended' ? h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (await confirmDialog(`Suspend ${p.business_name}? They will be hidden from customers and signed out.`, { confirmLabel: 'Suspend', danger: true })) patch(p, { status: 'suspended' }, 'Partner suspended'); } }, 'Suspend') : null] }] });
  return h('div', [head('Partners'), box]);
}
function customers() {
  const box = listView({ url: `${A}/customers`, searchHint: 'Search name or email', columns: [
    { label: 'Customer', render: (c) => [h('strong', c.name), h('div', { class: 'tiny muted' }, c.email)] }, { label: 'Phone', render: (c) => c.phone || '—' },
    { label: 'Applications', class: 'num', key: 'applications' }, { label: 'Status', render: (c) => badge(c.status) }, { label: 'Joined', render: (c) => fmtDate(c.created_at) },
    { label: '', class: 'actions', render: (c) => h('button', { class: `btn btn-sm ${c.status === 'active' ? 'btn-danger' : 'btn-secondary'}`, onclick: async () => {
      const to = c.status === 'active' ? 'disabled' : 'active';
      if (to === 'disabled' && !(await confirmDialog(`Disable ${c.email}? They will be signed out and unable to sign in.`, { confirmLabel: 'Disable', danger: true }))) return;
      await act(async () => { await api('PATCH', `${A}/customers/${c.id}`, { status: to }); box.reload(); }, to === 'active' ? 'Customer enabled' : 'Customer disabled');
    } }, c.status === 'active' ? 'Disable' : 'Enable') }] });
  return h('div', [head('Customers'), box]);
}

// ---------- services ----------
async function services() {
  const partnerOpts = (await api('GET', `${A}/partner-options`)).map((p) => ({ value: p.id, label: p.business_name }));
  const catOpts = state.categories.map((c) => ({ value: c.id, label: c.name }));
  const priceStr = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');
  const edit = (s) => formModal({ title: s ? 'Edit service' : 'Add service', submitLabel: s ? 'Save changes' : 'Add service', fields: [
    field({ label: 'Partner', name: 'partner_id', type: 'select', value: s?.partner_id, options: partnerOpts, full: true }), field({ label: 'Title', name: 'title', value: s?.title, required: true, full: true }),
    field({ label: 'Category', name: 'category_id', type: 'select', value: s?.category_id, options: catOpts }), field({ label: 'Duration (minutes)', name: 'duration_min', type: 'number', min: 5, value: s?.duration_min ?? '' }),
    field({ label: `Price (${state.settings.currency})`, name: 'price', type: 'number', step: '0.01', min: 0, required: true, value: s ? priceStr(s.price_cents) : '' }),
    field({ label: 'Price type', name: 'price_type', type: 'select', value: s?.price_type || 'fixed', options: [{ value: 'fixed', label: 'Fixed price' }, { value: 'from', label: 'Starting from' }] }),
    field({ label: 'Description', name: 'description', type: 'textarea', value: s?.description, full: true }), field({ label: 'Visible to customers', name: 'active', type: 'checkbox', value: s ? s.active : true, full: true })],
  onSave: async (v) => { const body = { ...v, duration_min: v.duration_min || null }; if (s) await api('PATCH', `${A}/services/${s.id}`, body); else await api('POST', `${A}/services`, body); toast('Saved'); box.reload(); } });
  const box = listView({ url: `${A}/services`, searchHint: 'Search service or partner', columns: [
    { label: 'Service', render: (s) => [h('strong', s.title), h('div', { class: 'tiny muted' }, `${s.business_name} · ${s.category_name}`)] }, { label: 'Price', class: 'num', render: priceLabel },
    { label: 'Status', render: (s) => yn(s.active) },
    { label: '', class: 'actions', render: (s) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(s) }, 'Edit'),
      h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Remove “${s.title}”? Services with request history are hidden instead of deleted.`, { confirmLabel: 'Remove', danger: true }))) return;
        await act(async () => { const r = await api('DELETE', `${A}/services/${s.id}`); toast(r.archived ? 'Service hidden (has history)' : 'Service deleted'); box.reload(); }); } }, 'Remove')] }] });
  return h('div', [head('Services', h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'Add service')), box]);
}

// ---------- categories ----------
async function categories() {
  const rows = await api('GET', `${A}/categories`); state.categories = rows.filter((c) => c.active);
  const edit = (c) => formModal({ title: c ? 'Edit category' : 'Add category', fields: [field({ label: 'Name', name: 'name', value: c?.name, required: true, full: true }),
    field({ label: 'Description', name: 'description', value: c?.description, full: true }), field({ label: 'Sort order', name: 'sort_order', type: 'number', min: 0, value: c?.sort_order ?? 0 }),
    field({ label: 'Active', name: 'active', type: 'checkbox', value: c ? c.active : true })],
  onSave: async (v) => { if (c) await api('PATCH', `${A}/categories/${c.id}`, v); else await api('POST', `${A}/categories`, v); toast('Saved'); reload(); } });
  return h('div', [head('Categories', can('categories.manage') ? h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'Add category') : null),
    h('div', { class: 'card flush' }, table([{ label: 'Category', render: (c) => [h('strong', c.name), h('div', { class: 'tiny muted' }, c.description)] }, { label: 'Services', class: 'num', key: 'services' }, { label: 'Order', class: 'num', key: 'sort_order' },
      { label: 'Status', render: (c) => yn(c.active) }, { label: '', class: 'actions', render: (c) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(c) }, 'Edit'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Delete “${c.name}”?`, { confirmLabel: 'Delete', danger: true }))) return; await act(async () => { await api('DELETE', `${A}/categories/${c.id}`); reload(); }, 'Category deleted'); } }, 'Delete')] }], rows))]);
}

// ---------- promotions (shown on the public home page) ----------
async function promotions() {
  const [rows, services] = await Promise.all([api('GET', `${A}/promotions`), api('GET', `${A}/services?pageSize=100`).catch(() => ({ items: [] }))]);
  const svcOpts = [{ value: '', label: 'No specific service' }, ...(services.items || []).map((x) => ({ value: x.id, label: `${x.title} · ${x.business_name}` }))];
  const edit = (p) => formModal({ title: p ? 'Edit promotion' : 'Add promotion', fields: [
    field({ label: 'Title', name: 'title', value: p?.title, required: true, full: true }),
    field({ label: 'Text', name: 'body', type: 'textarea', rows: 3, value: p?.body, full: true, hint: 'One or two sentences, shown on the home page.' }),
    field({ label: 'Badge', name: 'badge', value: p?.badge, hint: 'Short label, for example -15%' }),
    field({ label: 'Order', name: 'sort_order', type: 'number', min: 0, value: p?.sort_order ?? 0 }),
    field({ label: 'Category', name: 'category_id', type: 'select', options: [{ value: '', label: 'No category' }, ...state.categories.map((c) => ({ value: c.id, label: c.name }))], value: p?.category_id ?? '' }),
    field({ label: 'Service', name: 'service_id', type: 'select', options: svcOpts, value: p?.service_id ?? '' }),
    field({ label: 'Starts on', name: 'starts_on', type: 'date', value: p?.starts_on || '' }), field({ label: 'Ends on', name: 'ends_on', type: 'date', value: p?.ends_on || '' }),
    field({ label: 'Visible on the site', name: 'active', type: 'checkbox', value: p ? p.active : true })],
  onSave: async (v) => { if (p) await api('PATCH', `${A}/promotions/${p.id}`, v); else await api('POST', `${A}/promotions`, v); toast('Saved'); reload(); } });
  return h('div', [head('Promotions', h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'Add promotion')),
    h('div', { class: 'card flush' }, table([{ label: 'Promotion', render: (p) => [h('strong', p.title), h('div', { class: 'tiny muted' }, p.body)] }, { label: 'Badge', key: 'badge' },
      { label: 'Links to', render: (p) => p.service_title || p.category_name || 'Catalog' }, { label: 'Dates', render: (p) => `${p.starts_on || 'now'} to ${p.ends_on || 'open end'}` },
      { label: 'Status', render: (p) => yn(p.active) }, { label: '', class: 'actions', render: (p) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(p) }, 'Edit'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Delete “${p.title}”?`, { confirmLabel: 'Delete', danger: true }))) return; await act(async () => { await api('DELETE', `${A}/promotions/${p.id}`); reload(); }, 'Promotion deleted'); } }, 'Delete')] }], rows))]);
}

// ---------- news (shown at the end of the public home page) ----------
/** Shrinks a photo in the browser and uploads it as the cover. */
async function uploadCover(newsId, file) {
  const bad = () => { throw new ApiError(422, { error: { code: 'validation_failed', message: 'Use a JPG, PNG or WebP picture', details: { image: 'Use a JPG, PNG or WebP picture' } } }); };
  const bmp = await createImageBitmap(file).catch(bad);
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => { c.toBlob(r, 'image/webp', 0.85); });
  if (!blob) bad();
  let res;
  try { res = await fetch(`${A}/news/${newsId}/image`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': blob.type }, body: blob }); }
  catch { throw new ApiError(0, { error: { message: 'Network error. Check your connection.' } }); }
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
}
async function news() {
  const rows = await api('GET', `${A}/news`);
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const edit = (n) => {
    let savedId = n?.id; // a retry after a failed upload updates the same item instead of adding another one
    const m = formModal({ title: n ? 'Edit news' : 'Add news', fields: [
      field({ label: 'Title', name: 'title', value: n?.title, required: true, full: true, maxlength: 160 }),
      field({ label: 'Text', name: 'body', type: 'textarea', rows: 7, value: n?.body, full: true }),
      field({ label: 'Cover picture', name: 'image', type: 'file', full: true, hint: n?.has_image ? 'Leave empty to keep the current picture.' : 'JPG, PNG or WebP. Landscape works best.' }),
      field({ label: 'Publish date', name: 'published_on', type: 'date', value: n?.published_on || today, required: true, hint: 'A future date keeps the news hidden until then.' }),
      field({ label: 'Visible on the site', name: 'active', type: 'checkbox', value: n ? n.active : true })],
    onSave: async ({ image, ...v }) => {
      const file = m.el.querySelector('input[type="file"]').files[0];
      if (savedId) await api('PATCH', `${A}/news/${savedId}`, v); else savedId = (await api('POST', `${A}/news`, v)).id;
      if (file) await uploadCover(savedId, file);
      toast('Saved'); reload();
    } });
    m.el.querySelector('input[type="file"]').accept = 'image/jpeg,image/png,image/webp';
  };
  return h('div', [head('News', h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'Add news')),
    h('div', { class: 'card flush' }, table([{ label: 'Title', render: (n) => h('strong', n.title) }, { label: 'Publish date', render: (n) => fmtDate(`${n.published_on}T12:00:00`) },
      { label: 'Cover picture', render: (n) => (n.has_image ? '✓' : '—') }, { label: 'Status', render: (n) => yn(n.active) },
      { label: '', class: 'actions', render: (n) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(n) }, 'Edit'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Delete “${n.title}”?`, { confirmLabel: 'Delete', danger: true }))) return; await act(async () => { await api('DELETE', `${A}/news/${n.id}`); reload(); }, 'News deleted'); } }, 'Delete')] }], rows, 'No news yet'))]);
}

// ---------- reward rules ----------
async function rules() {
  const rows = await api('GET', `${A}/reward-rules`);
  const catOpts = (any) => [{ value: '', label: any }, ...state.categories.map((c) => ({ value: c.id, label: c.name }))];
  const edit = (r) => formModal({ title: r ? 'Edit reward rule' : 'New reward rule', submitLabel: 'Save rule',
    intro: 'When a request in the trigger category is completed, the customer automatically receives a single-use voucher.',
    fields: [field({ label: 'Rule name', name: 'name', value: r?.name, required: true, full: true }),
      field({ label: 'Trigger: completed service in', name: 'trigger_category_id', type: 'select', value: r?.trigger_category_id ?? '', options: catOpts('Any category') }),
      field({ label: 'Voucher usable on', name: 'target_category_id', type: 'select', value: r?.target_category_id ?? '', options: catOpts('Any category') }),
      field({ label: 'Discount type', name: 'discount_type', type: 'select', value: r?.discount_type || 'percent', options: [{ value: 'percent', label: 'Percent' }, { value: 'fixed', label: `Fixed amount (${state.settings.currency})` }] }),
      field({ label: 'Value', name: 'discount_value', type: 'number', step: '0.01', min: 0, required: true, value: r ? (r.discount_type === 'percent' ? r.discount_value : r.discount_value / 100) : 10, hint: 'Percent: whole number 1–100.' }),
      field({ label: 'Valid for (days)', name: 'valid_days', type: 'number', required: true, min: 1, max: 730, value: r?.valid_days ?? 90 }), field({ label: 'Active', name: 'active', type: 'checkbox', value: r ? r.active : true })],
  onSave: async (v) => { const body = { ...v, trigger_category_id: v.trigger_category_id || null, target_category_id: v.target_category_id || null };
    if (r) await api('PATCH', `${A}/reward-rules/${r.id}`, body); else await api('POST', `${A}/reward-rules`, body); toast('Rule saved'); reload(); } });
  return h('div', [head('Reward rules', h('button', { class: 'btn btn-primary', onclick: () => edit() }, 'New rule')),
    h('p', { class: 'muted small', style: { marginBottom: '16px', maxWidth: '70ch' } }, 'Reward rules are the platform’s automatic discounts. Vouchers are issued only to customers, only once per completed request, and are validated by the server at redemption.'),
    h('div', { class: 'card flush' }, table([{ label: 'Rule', render: (r) => h('strong', r.name) }, { label: 'Trigger', render: (r) => r.trigger_name || 'Any category' },
      { label: 'Reward', render: (r) => `${discountText(r)}${r.target_name ? ` on ${r.target_name}` : ''}` }, { label: 'Validity', render: (r) => `${r.valid_days} days` },
      { label: 'Issued', class: 'num', key: 'issued' }, { label: 'Status', render: (r) => yn(r.active) },
      { label: '', class: 'actions', render: (r) => [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => edit(r) }, 'Edit'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Delete “${r.name}”? Rules that already issued vouchers are deactivated instead.`, { confirmLabel: 'Delete', danger: true }))) return;
          await act(async () => { await api('DELETE', `${A}/reward-rules/${r.id}`); reload(); }, 'Rule removed'); } }, 'Delete')] }], rows, 'No rules yet'))]);
}

// ---------- vouchers ----------
async function vouchers() {
  const partnerOpts = await api('GET', `${A}/partner-options`);
  const create = () => {

    const m = formModal({ title: 'Create voucher', submitLabel: 'Create voucher', intro: 'Leave the owner empty for a bearer voucher anyone can use. With no partner selected it works at any partner that accepts Rewards.',
      fields: [field({ label: 'Code', name: 'code', hint: 'Leave blank to generate a unique code.', maxlength: 24 }), field({ label: 'Owner (customer email)', name: 'owner_email', type: 'email' }),
        field({ label: 'Discount type', name: 'discount_type', type: 'select', options: [{ value: 'percent', label: 'Percent' }, { value: 'fixed', label: `Fixed amount (${state.settings.currency})` }] }),
        field({ label: 'Value', name: 'discount_value', type: 'number', step: '0.01', min: 0, required: true, value: 10 }),
        field({ label: 'Valid for (days)', name: 'valid_days', type: 'number', required: true, min: 1, max: 730, value: 30 }),
        field({ label: 'Category', name: 'category_id', type: 'select', options: [{ value: '', label: 'Any category' }, ...state.categories.map((c) => ({ value: c.id, label: c.name }))] }),
        h('div', { class: 'field full' }, h('label', { class: 'label' }, 'Restrict to partners ', h('span', { class: 'muted', style: { fontWeight: 400 } }, '(optional, hold Ctrl/Cmd to select several)')),
          h('select', { class: 'select', name: 'partner_ids', multiple: true, size: 5, style: { height: 'auto' } }, partnerOpts.map((p) => h('option', { value: p.id }, p.business_name)))),
        field({ label: 'Internal note', name: 'note', full: true })],
      onSave: async (v) => {
        const sel = [...document.querySelectorAll('select[name=partner_ids] option:checked')].map((o) => Number(o.value));
        const created = await api('POST', `${A}/vouchers`, { ...v, category_id: v.category_id || null, owner_email: v.owner_email || undefined, partner_ids: sel });
        reload();
        openModal({ title: 'Voucher created', body: h('div', { class: 'stack' }, h('p', 'Share this code with the customer:'),
          h('div', { class: 'row' }, h('span', { class: 'mono', style: { fontSize: '1.5rem', fontWeight: 600 } }, created.code), copyButton(created.code))), actions: [{ label: 'Done', kind: 'btn-primary' }] });
      } });
    return m;
  };
  const box = listView({ url: `${A}/vouchers`, searchHint: 'Search code or owner email', statuses: [['active', 'Active'], ['redeemed', 'Used'], ['expired', 'Expired'], ['revoked', 'Revoked']], columns: [
    { label: 'Code', render: (v) => h('span', { class: 'mono' }, v.code) }, { label: 'Discount', render: (v) => [discountText(v), v.category_name ? h('div', { class: 'tiny muted' }, v.category_name) : null] },
    { label: 'Owner', render: (v) => v.owner_email || h('span', { class: 'muted' }, 'Bearer') }, { label: 'Partners', render: (v) => v.partners || h('span', { class: 'muted' }, 'Rewards partners') },
    { label: 'Expires', render: (v) => fmtDate(v.expires_at) }, { label: 'Status', render: (v) => badge(v.status) }, { label: 'Origin', render: (v) => v.note || '—' },
    { label: '', class: 'actions', render: (v) => v.status === 'active' ? h('button', { class: 'btn btn-danger btn-sm', onclick: async () => {
      if (!(await confirmDialog(`Revoke voucher ${v.code}? It can no longer be used.`, { confirmLabel: 'Revoke', danger: true }))) return;
      await act(async () => { await api('POST', `${A}/vouchers/${v.id}/revoke`); box.reload(); }, 'Voucher revoked'); } }, 'Revoke') : null }] });
  return h('div', [head('Vouchers', h('button', { class: 'btn btn-primary', onclick: create }, 'Create voucher')), box]);
}
async function redemptions() {
  const r = await api('GET', `${A}/redemptions?pageSize=50`);
  return h('div', [head('Redemption history'), h('div', { class: 'card flush' }, table([
    { label: 'Voucher', render: (x) => h('span', { class: 'mono' }, x.code) }, { label: 'Application', render: (x) => h('span', { class: 'mono' }, x.ref) }, { label: 'Partner', key: 'partner_name' },
    { label: 'Customer', key: 'customer_email' }, { label: 'Discount', class: 'num', render: (x) => money(x.discount_cents) }, { label: 'Redeemed', render: (x) => fmtDateTime(x.redeemed_at) },
    { label: 'State', render: (x) => x.released_at ? badge('', `Returned ${fmtDate(x.released_at)}`) : badge('redeemed', 'Applied') }], r.items, 'No redemptions yet'))]);
}

// ---------- content & settings ----------
const CONTENT_LABELS = { hero_title: 'Home: headline', hero_subtitle: 'Home: sub-headline', about_title: 'About: title', about_text: 'About: text', about_points: 'About: points (JSON list of {title, text})', how_title: 'How it works: title', how_steps: 'How it works: steps (JSON list of {title, text})',
  rewards_title: 'Rewards: title', rewards_text: 'Rewards: description', disclaimer: 'Marketplace disclaimer', footer_text: 'Footer text' };
async function content() {
  const { values, keys } = await api('GET', `${A}/content`);
  const form = h('form', { class: 'card stack', novalidate: true, style: { maxWidth: '760px' } }, keys.map((k) => field({ label: CONTENT_LABELS[k] || k, name: k, type: k.endsWith('text') || k === 'how_steps' || k === 'about_points' || k === 'hero_subtitle' || k === 'disclaimer' ? 'textarea' : 'text', rows: k === 'how_steps' ? 8 : 3, value: values[k], required: true, maxlength: 4000 })),
    h('div', h('button', { class: 'btn btn-primary', type: 'submit' }, 'Publish changes')));
  onSubmit(form, async (v) => { await api('PUT', `${A}/content`, v); toast('Website content updated'); });
  return h('div', [head('Website content', h('a', { class: 'btn btn-secondary', href: '/', target: '_blank', rel: 'noopener' }, 'View site')), form]);
}
async function settings() {
  const s = await api('GET', `${A}/settings`);
  const form = h('form', { class: 'card stack', novalidate: true, style: { maxWidth: '640px' } },
    field({ label: 'Platform name', name: 'platform_name', value: s.platform_name, required: true }), field({ label: 'Support email', name: 'support_email', type: 'email', value: s.support_email, required: true }),
    field({ label: 'Currency (ISO code)', name: 'currency', value: s.currency, required: true, maxlength: 3, hint: 'Used to display prices. Existing prices are not converted.' }),
    field({ label: 'Minimum lead time for requests (hours)', name: 'min_lead_hours', type: 'number', min: 0, max: 168, value: s.min_lead_hours }),
    field({ label: 'Allow new registrations', name: 'registration_open', type: 'checkbox', value: s.registration_open }),
    field({ label: 'Approve new partners automatically', name: 'partner_auto_approve', type: 'checkbox', value: s.partner_auto_approve, hint: 'Off by default. Recommended to review partners before they go live.' }),
    h('div', h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save settings')));
  onSubmit(form, async (v) => { const r = await api('PUT', `${A}/settings`, { ...v, currency: v.currency.toUpperCase() }); state.settings = { ...state.settings, ...r }; setCurrency(r.currency); toast('Settings saved'); });
  return h('div', [head('Platform settings'), form]);
}

// ---------- team ----------
async function team() {
  const [staff, roles, perms] = await Promise.all([api('GET', `${A}/staff`), api('GET', `${A}/roles`), api('GET', `${A}/permissions`)]);
  const roleOpts = roles.map((r) => ({ value: r.id, label: r.name }));
  const addStaff = () => formModal({ title: 'Add employee', submitLabel: 'Create account', fields: [field({ label: 'Name', name: 'name', required: true, full: true }), field({ label: 'Email', name: 'email', type: 'email', required: true, full: true }),
    field({ label: 'Temporary password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters, with letters and numbers.' }), field({ label: 'Role', name: 'role_id', type: 'select', options: roleOpts })],
  onSave: async (v) => { await api('POST', `${A}/staff`, v); toast('Employee added'); reload(); } });
  const editStaff = (u) => formModal({ title: `Edit ${u.name}`, fields: [field({ label: 'Role', name: 'role_id', type: 'select', value: u.role_id, options: roleOpts, full: true }),
    field({ label: 'Status', name: 'status', type: 'select', value: u.status, options: [{ value: 'active', label: 'Active' }, { value: 'disabled', label: 'Disabled' }], full: true })],
  onSave: async (v) => { await api('PATCH', `${A}/staff/${u.id}`, v); toast('Employee updated'); reload(); } });
  const editRole = (r) => {
    const checks = Object.entries(perms).map(([k, label]) => h('label', { class: 'check', style: { padding: '4px 0' } }, h('input', { type: 'checkbox', value: k, checked: r?.permissions.includes(k) }), label));
    const m = formModal({ title: r ? `Edit role: ${r.name}` : 'New role', fields: [field({ label: 'Role name', name: 'name', value: r?.name, required: true, full: true }),
      h('div', { class: 'field full' }, h('span', { class: 'label' }, 'Permissions'), h('div', { class: 'stack', style: { gap: 0 } }, checks))],
    onSave: async (v) => { const p = checks.map((c) => c.querySelector('input')).filter((i) => i.checked).map((i) => i.value); if (r) await api('PATCH', `${A}/roles/${r.id}`, { name: v.name, permissions: p }); else await api('POST', `${A}/roles`, { name: v.name, permissions: p }); toast('Role saved'); reload(); } });
    return m;
  };
  return h('div', { class: 'stack-lg' }, head('Employees & roles'),
    h('div', [h('div', { class: 'row between', style: { marginBottom: '12px' } }, h('h2', { style: { fontSize: '1.25rem' } }, 'Employees'), h('button', { class: 'btn btn-primary btn-sm', onclick: addStaff }, 'Add employee')),
      h('div', { class: 'card flush' }, table([{ label: 'Name', render: (u) => [h('strong', u.name), h('div', { class: 'tiny muted' }, u.email)] }, { label: 'Role', key: 'role_name' }, { label: 'Status', render: (u) => badge(u.status) },
        { label: '', class: 'actions', render: (u) => u.id === state.user.id ? h('span', { class: 'tiny muted' }, 'You') : h('button', { class: 'btn btn-secondary btn-sm', onclick: () => editStaff(u) }, 'Edit') }], staff))]),
    h('div', [h('div', { class: 'row between', style: { marginBottom: '12px' } }, h('h2', { style: { fontSize: '1.25rem' } }, 'Roles & permissions'), h('button', { class: 'btn btn-primary btn-sm', onclick: () => editRole() }, 'New role')),
      h('div', { class: 'card flush' }, table([{ label: 'Role', render: (r) => [h('strong', r.name), r.is_system ? h('span', { class: 'badge plain', style: { marginLeft: '8px' } }, 'System') : null] },
        { label: 'Permissions', render: (r) => r.permissions.includes('*') ? 'Everything' : r.permissions.map((p) => perms[p]).join(', ') || 'None' }, { label: 'Members', class: 'num', key: 'members' },
        { label: '', class: 'actions', render: (r) => r.is_system ? null : [h('button', { class: 'btn btn-secondary btn-sm', onclick: () => editRole(r) }, 'Edit'),
          h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { if (!(await confirmDialog(`Delete role “${r.name}”?`, { confirmLabel: 'Delete', danger: true }))) return; await act(async () => { await api('DELETE', `${A}/roles/${r.id}`); reload(); }, 'Role deleted'); } }, 'Delete')] }], roles))]));
}
function insurance() {
  const LABELS = { passport: 'Паспорт', birthDate: 'Дата рождения', region: 'Область', district: 'Район', address: 'Адрес', plate: 'Госномер', techSeries: 'Техпаспорт серия', techNumber: 'Техпаспорт номер', term: 'Срок, мес', limited: 'Только указанные водители', drivers: 'Водители', carValue: 'Стоимость авто', cadastre: 'Кадастр' };
  const line = ([k, v]) => h('div', { class: 'tiny' }, `${LABELS[k] || k}: ${Array.isArray(v) ? v.map((d) => `${d.name} (${d.license})`).join('; ') || '—' : v === true ? 'да' : v === false ? 'нет' : v}`);
  const box = listView({ url: `${A}/insurance-requests`, searchHint: '', columns: [{ label: 'When', render: (r) => fmtDateTime(r.created_at) },
    { label: 'Product', render: (r) => h('div', h('strong', r.product), h('div', { class: 'tiny' }, `${r.plan} · ${r.quoted}`)) },
    { label: 'Customer', render: (r) => h('div', h('strong', r.name), h('div', r.phone)) },
    { label: 'Details', render: (r) => h('div', Object.entries(JSON.parse(r.details)).map(line)) }] });
  box.querySelector('.toolbar')?.remove();
  return h('div', [head('Insurance requests'), box]);
}
function audit() {
  const box = listView({ url: `${A}/audit-log`, searchHint: '', columns: [{ label: 'When', render: (l) => fmtDateTime(l.created_at) }, { label: 'Who', key: 'actor' },
    { label: 'Action', render: (l) => h('span', { class: 'mono small' }, l.action) }, { label: 'Target', render: (l) => `${l.entity}${l.entity_id ? ` #${l.entity_id}` : ''}` },
    { label: 'Details', render: (l) => h('span', { class: 'tiny muted mono' }, l.meta ? l.meta.slice(0, 80) : '') }, { label: 'IP', render: (l) => h('span', { class: 'tiny muted' }, l.ip || '') }] });
  box.querySelector('.toolbar')?.remove();
  return h('div', [head('Audit log'), box]);
}

// ---------- login & boot ----------
function loginScreen() {
  const form = h('form', { class: 'stack', novalidate: true }, field({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'username' }),
    field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'current-password' }), h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Sign in'));
  onSubmit(form, async (v) => { await api('POST', `${A}/auth/login`, v); location.reload(); });
  mount(root, h('div', { class: 'auth-page', 'data-dots': 'page' }, h('div', { class: 'auth-card stack-lg' }, h('div', h('span', { class: 'logo' }, h('span', { class: 'logo-crop', role: 'img', 'aria-label': 'AVENTO' }), h('small', 'Admin')), h('h1', { style: { fontSize: '1.75rem', marginTop: '16px' } }, 'Administration'),
    h('p', { class: 'muted small', style: { marginTop: '8px' } }, 'Authorised employees only. Sign-ins are logged.')), h('div', { class: 'card' }, form))));
}
(async function boot() {
  await applyLanguage(); initSettings(); initDots();
  try {
    const [pub, me] = await Promise.all([api('GET', '/api/bootstrap'), api('GET', `${A}/auth/me`)]);
    state.categories = pub.categories; state.settings = pub.settings; state.user = me.user; setCurrency(pub.settings.currency);
  } catch { mount(root, emptyState('We cannot reach the server', 'Please try again in a moment.')); return; }
  if (state.user) {
    // inactive categories are needed in the admin selectors too
    if (can('categories.manage') || state.user.permissions.length) state.categories = (await api('GET', `${A}/categories`)).filter((c) => c.active);
    startApp();
  } else loginScreen();
})();


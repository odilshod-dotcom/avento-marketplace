// AVENTO marketplace, Liquid Glass edition. Same API and business rules as the standard site (/),
// different presentation: WebGL glass surfaces, floating dock with a spring indicator, animated page transitions.
import {
  h, mount, api, qs, createRouter, Redirect, field, onSubmit, toast, act, confirmDialog, emptyState, badge,
  money, priceLabel, discountText, fmtDate, fmtDateTime, fmtSlot, setCurrency, WEEKDAYS, pager,
} from '/shared/ui.js';
import { initGlass } from '/glass/glass.js';

const state = { user: null, settings: {}, content: {}, categories: [] };
const page = document.getElementById('page');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- icons (SVG files in /glass/icons, tinted via CSS mask) ----------
const CAT_ICONS = new Set(['insurance', 'vehicle-check-up', 'car-repair', 'car-wash', 'tire-services', 'road-assistance', 'car-detailing']);
function ic(name, cls = '') {
  const s = h('span', { class: `ic ${cls}`, 'aria-hidden': 'true' });
  s.style.setProperty('--i', `url(/glass/icons/${name}.svg)`);
  return s;
}
const catIcon = (slug, cls) => ic(CAT_ICONS.has(slug) ? `cat-${slug}` : 'cat-default', cls);
const withIcon = (name, text, cls) => [ic(name, cls), text];

// ---------- chrome: brand, top-right actions, dock with spring indicator ----------
const SECTIONS = [['/', 'home', 'Home'], ['/browse', 'services', 'Services'], ['/rewards', 'gift', 'Rewards'], ['/account', 'user', 'Account']];
const sectionOf = (path) => (path === '/' ? 0 : path.startsWith('/browse') || path.startsWith('/service') || path.startsWith('/provider') ? 1
  : path.startsWith('/rewards') ? 2 : 3);
let selected = 0;
const dock = document.getElementById('dock');
const indicator = document.getElementById('indicator');
const dockLinks = SECTIONS.map(([to, icon, label]) => {
  const a = h('a', { href: `#${to === '/account' ? '/account/requests' : to}` }, ic(icon), h('span', label));
  dock.append(a); return a;
});

function renderTop() {
  mount(document.getElementById('brand'), h('a', { href: '#/', 'aria-label': state.settings.platform_name || 'AVENTO' }, h('span', { class: 'brand-logo', role: 'img' })));
  mount(document.getElementById('top-actions'),
    h('a', { href: '/partner/' }, ic('store'), h('span', { class: 't' }, 'For partners')),
    state.user ? h('a', { href: '#/account/requests' }, ic('user'), h('span', { class: 't' }, state.user.name.split(' ')[0]))
      : h('a', { href: '#/login' }, ic('lock'), h('span', { class: 't' }, 'Sign in')));
  dockLinks[3].lastChild.textContent = state.user ? 'Account' : 'Sign in';
  dockLinks[3].setAttribute('href', state.user ? '#/account/requests' : '#/login');
}

// Spring physics for the glass indicator (stiffness/damping as in the reference)
const spring = { x: 0, w: 0, vx: 0, vw: 0 }; const target = { x: 0, w: 0 };
const STIFFNESS = 260; const DAMPING = 24;
function updateTarget() {
  const b = dockLinks[selected];
  target.x = b.getBoundingClientRect().left - dock.getBoundingClientRect().left; target.w = b.offsetWidth;
}
let prev = 0; let primed = false;
function physics(time) {
  requestAnimationFrame(physics);
  if (!primed) { updateTarget(); Object.assign(spring, { x: target.x, w: target.w }); primed = true; }
  const dt = prev ? Math.min((time - prev) / 1000, 0.032) : 0.016; prev = time;
  if (reduced.matches) { spring.x = target.x; spring.w = target.w; spring.vx = spring.vw = 0; }
  else {
    const steps = Math.ceil(dt / 0.008); const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      spring.vx += (STIFFNESS * (target.x - spring.x) - DAMPING * spring.vx) * step;
      spring.vw += (STIFFNESS * (target.w - spring.w) - DAMPING * spring.vw) * step;
      spring.x += spring.vx * step; spring.w += spring.vw * step;
    }
  }
  indicator.style.transform = `translateX(${spring.x}px)`; indicator.style.width = `${spring.w}px`;
}
addEventListener('resize', updateTarget);
document.fonts?.ready.then(updateTarget);

// ---------- page transition (out: slide+blur, in: spring-like ease) ----------
let lastSection = 0;
async function swap(root, node, ctx, isCurrent) {
  const dir = Math.sign(selected - lastSection) || 1; lastSection = selected;
  const out = page.firstElementChild;
  if (out && !reduced.matches) {
    try {
      await page.animate([{ opacity: 1, transform: 'translateX(0) scale(1)', filter: 'blur(0px)' },
        { opacity: 0, transform: `translateX(${-dir * 32}px) scale(.97)`, filter: 'blur(5px)' }],
      { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished;
    } catch { /* cancelled by a newer navigation */ }
  }
  if (!isCurrent()) return;
  page.getAnimations().forEach((a) => a.cancel());
  mount(page, node);
  window.scrollTo(0, 0);
  if (!reduced.matches) {
    page.animate([{ opacity: 0, transform: `translateX(${dir * 40}px) scale(.97)`, filter: 'blur(5px)' },
      { opacity: 1, transform: 'translateX(0) scale(1)', filter: 'blur(0px)' }], { duration: 440, easing: 'cubic-bezier(.18,.8,.24,1)' });
  }
}

const router = createRouter(page, [
  ['/', home], ['/browse', browse], ['/rewards', rewards], ['/service/:id', serviceDetail], ['/provider/:slug', provider],
  ['/login', loginPage], ['/register', registerPage], ['/account', () => new Redirect('/account/requests')], ['/account/:tab', account], ['/request/:id', requestDetail],
], {
  loader: false, swap,
  onRoute: (c) => {
    selected = sectionOf(c.path);
    dockLinks.forEach((a, i) => a.setAttribute('aria-current', i === selected ? 'page' : 'false'));
    updateTarget();
  },
  fallback: () => emptyState('Page not found', 'The page you are looking for does not exist.', h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to home')),
});
const needAuth = (ctx) => { if (!state.user) throw new Redirect(`/login?next=${encodeURIComponent(ctx.path + (Object.keys(ctx.query).length ? qs(ctx.query) : ''))}`); };

// ---------- shared components ----------
function favButton(s) {
  const b = h('button', { class: 'fav', onclick: async (e) => {
    e.preventDefault();
    if (!state.user) { location.hash = `#/login?next=${encodeURIComponent(location.hash.slice(1))}`; return; }
    await act(async () => {
      if (s.is_favorite) await api('DELETE', `/api/me/favorites/${s.id}`); else await api('PUT', `/api/me/favorites/${s.id}`);
      s.is_favorite = !s.is_favorite; paint();
    });
  } });
  const paint = () => { b.setAttribute('aria-pressed', String(!!s.is_favorite)); mount(b, ic(s.is_favorite ? 'heart-filled' : 'heart'), s.is_favorite ? 'Saved' : 'Save'); };
  paint(); return b;
}
function serviceCard(s) {
  return h('article', { class: 'lite svc' },
    h('div', { class: 'row-g' }, h('span', { class: 'row', style: { gap: '8px', opacity: 0.85 } }, catIcon(s.category_slug), h('small', s.category_name)),
      s.rewards_participating ? h('span', { class: 'badge info plain' }, 'Rewards') : null),
    h('h3', h('a', { href: `#/service/${s.id}` }, s.title)), h('p', { class: 'meta' }, s.business_name, s.city ? ` · ${s.city}` : ''),
    h('div', { class: 'foot' }, h('span', { class: 'price' }, priceLabel(s)), favButton(s)));
}
const categorySelect = (value) => h('select', { class: 'select', name: 'category', 'aria-label': 'Category' }, h('option', { value: '' }, 'All categories'),
  state.categories.map((c) => h('option', { value: c.slug, selected: c.slug === value }, c.name)));

// ---------- pages ----------
async function home() {
  const { items } = await api('GET', '/api/services?pageSize=6&sort=newest');
  const c = state.content; let steps = []; try { steps = JSON.parse(c.how_steps); } catch { /* invalid admin content */ }
  const form = h('form', { class: 'lite searchbar', role: 'search', onsubmit: (e) => { e.preventDefault(); const f = new FormData(e.target); location.hash = `#/browse${qs({ q: f.get('q'), category: f.get('category') })}`; } },
    h('input', { class: 'input', name: 'q', type: 'search', placeholder: 'Search services', 'aria-label': 'Search' }), categorySelect(''),
    h('button', { class: 'btn btn-primary', type: 'submit' }, ic('search'), 'Search'));
  const stepIcons = ['search', 'status-submitted', 'gift'];
  return h('div', [
    h('section', { class: 'hero' }, h('div', { class: 'glass panel' }, h('small', 'Service marketplace'), h('h1', c.hero_title), h('p', { class: 'lead' }, c.hero_subtitle), form,
      h('div', { class: 'cats' }, state.categories.map((cat) => h('a', { class: 'lite chip', href: `#/browse?category=${cat.slug}` }, catIcon(cat.slug), cat.name))))),
    h('div', { class: 'section-title' }, h('h2', 'Latest services'), h('a', { href: '#/browse' }, withIcon('arrow-right', 'View all'))),
    items.length ? h('div', { class: 'grid-g' }, items.map(serviceCard)) : emptyState('No services yet', 'Approved partners will appear here soon.'),
    steps.length ? [h('div', { class: 'section-title' }, h('h2', c.how_title)), h('div', { class: 'steps' }, steps.map((s, i) => h('div', { class: 'lite stack-g' }, ic(stepIcons[i % 3], 'lg'), h('h3', s.title), h('p', { class: 'muted' }, s.text))))] : null,
    h('div', { class: 'band' }, h('div', { class: 'glass panel' }, h('small', 'Rewards'), h('h2', { style: { margin: '10px 0' } }, c.rewards_title), h('p', { class: 'lead' }, c.rewards_text),
      h('p', { style: { marginTop: '18px' } }, h('a', { class: 'btn btn-primary', href: '#/rewards' }, 'How rewards work'))),
    h('div', { class: 'glass orb', 'data-shape': 'ellipse' }, ic('gift', 'xl'))),
    h('p', { class: 'foot-note' }, c.disclaimer),
  ]);
}

async function browse(ctx) {
  const q = ctx.query; const pg = Number(q.page || 1);
  const [cities, res] = await Promise.all([api('GET', '/api/cities'), api('GET', `/api/services${qs({ ...q, pageSize: 12, page: pg })}`)]);
  const apply = (o) => { const next = { ...q, ...o }; if (!('page' in o)) delete next.page; location.hash = `#/browse${qs(next)}`; };
  const form = h('form', { class: 'glass panel stack-g sticky', style: { padding: '24px', borderRadius: '32px' }, onsubmit: (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    location.hash = `#/browse${qs({ q: f.get('q'), category: f.get('category'), city: f.get('city'), minPrice: f.get('minPrice'), maxPrice: f.get('maxPrice'), rewards: f.get('rewards') ? '1' : '', sort: q.sort })}`;
  } },
  h('h3', withIcon('filter', 'Filters')),
  h('div', { class: 'field' }, h('label', { class: 'label' }, 'Search'), h('input', { class: 'input', name: 'q', type: 'search', value: q.q || '' })),
  h('div', { class: 'field' }, h('label', { class: 'label' }, 'Category'), categorySelect(q.category)),
  h('div', { class: 'field' }, h('label', { class: 'label' }, 'City'), h('select', { class: 'select', name: 'city' }, h('option', { value: '' }, 'Any city'), cities.map((c) => h('option', { value: c, selected: c === q.city }, c)))),
  h('div', { class: 'form-grid' }, h('div', { class: 'field' }, h('label', { class: 'label' }, 'Min'), h('input', { class: 'input', name: 'minPrice', type: 'number', min: 0, value: q.minPrice || '' })),
    h('div', { class: 'field' }, h('label', { class: 'label' }, 'Max'), h('input', { class: 'input', name: 'maxPrice', type: 'number', min: 0, value: q.maxPrice || '' }))),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'rewards', checked: q.rewards === '1' }), 'Accepts Rewards vouchers'),
  h('div', { class: 'row' }, h('button', { class: 'btn btn-primary grow', type: 'submit' }, 'Apply'), h('a', { class: 'btn btn-ghost', href: '#/browse' }, 'Reset')));
  const sort = h('select', { class: 'select', 'aria-label': 'Sort', style: { width: 'auto', height: '40px' }, onchange: (e) => apply({ sort: e.target.value }) },
    [['relevance', 'Newest first'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']].map(([v, l]) => h('option', { value: v, selected: (q.sort || 'relevance') === v }, l)));
  return h('div', { class: 'browse' }, form, h('div',
    h('div', { class: 'row-g', style: { marginBottom: '16px' } }, h('h1', { style: { fontSize: '1.8rem' } }, q.category ? (state.categories.find((c) => c.slug === q.category)?.name || 'Services') : 'All services'),
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, `${res.total} result${res.total === 1 ? '' : 's'}`), sort)),
    res.items.length ? h('div', { class: 'grid-g' }, res.items.map(serviceCard)) : emptyState('No matching services', 'Try removing a filter.', h('a', { class: 'btn btn-secondary', href: '#/browse' }, 'Clear filters')),
    res.total > res.pageSize ? h('div', { class: 'lite', style: { marginTop: '20px', padding: 0 } }, pager(res, (p) => apply({ page: p }))) : null));
}

async function serviceDetail(ctx) {
  const s = await api('GET', `/api/services/${encodeURIComponent(ctx.params.id)}`).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!s) return emptyState('Service not found', 'It may have been removed.', h('a', { class: 'btn btn-primary', href: '#/browse' }, 'Browse services'));
  const p = s.partner; const hours = new Map();
  for (const w of s.hours) hours.set(w.weekday, [...(hours.get(w.weekday) || []), `${w.opens}–${w.closes}`]);
  return h('div', [h('p', { class: 'crumbs' }, h('a', { href: '#/browse' }, 'Services'), ' / ', h('a', { href: `#/browse?category=${s.category_slug}` }, s.category_name)),
    h('div', { class: 'cols-2' },
      h('div', { class: 'glass panel stack-g' }, h('div', { class: 'row', style: { gap: '8px' } }, catIcon(s.category_slug), h('small', s.category_name.toUpperCase())),
        h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.8rem)' } }, s.title),
        h('p', { class: 'muted' }, 'Provided by ', h('a', { href: `#/provider/${p.slug}` }, p.business_name), p.city ? ` · ${p.city}` : ''),
        s.description ? h('p', { style: { whiteSpace: 'pre-wrap', color: 'var(--ink-2)' } }, s.description) : null,
        h('dl', { class: 'kv' }, h('dt', 'Price'), h('dd', priceLabel(s)), s.duration_min ? [h('dt', 'Duration'), h('dd', `${s.duration_min} minutes`)] : null,
          p.address ? [h('dt', 'Location'), h('dd', withIcon('pin', `${p.address}${p.city ? `, ${p.city}` : ''}`))] : null, p.phone ? [h('dt', 'Phone'), h('dd', withIcon('phone', p.phone))] : null,
          h('dt', 'Rewards'), h('dd', p.rewards_participating ? 'Accepts Rewards vouchers' : 'No Rewards vouchers')),
        hours.size ? h('div', h('h3', { style: { marginBottom: '8px' } }, withIcon('clock', 'Opening hours')), h('table', { class: 'hours' }, h('tbody', [1, 2, 3, 4, 5, 6, 0].map((d) => h('tr', h('td', WEEKDAYS[d]), h('td', hours.has(d) ? hours.get(d).join(', ') : h('span', { class: 'muted' }, 'Closed'))))))) : null),
      requestPanel(s))]);
}

function requestPanel(s) {
  const wrap = h('aside', { class: 'glass panel sticky stack-g', style: { padding: '28px', borderRadius: '34px' } });
  let discount = 0; let applied = null;
  const totals = h('div', { class: 'totals', hidden: true });
  const paint = () => { totals.hidden = !applied; mount(totals, h('div', h('span', 'Service price'), h('span', money(s.price_cents))), h('div', h('span', `Voucher ${applied?.code}`), h('span', `− ${money(discount)}`)),
    h('div', { class: 'total' }, h('span', 'Total'), h('span', money(s.price_cents - discount)))); };
  if (!state.user) {
    mount(wrap, h('small', 'Request this service'), h('div', { class: 'price', style: { fontSize: '1.7rem' } }, priceLabel(s)),
      h('p', { class: 'muted small' }, 'Sign in to send a request. The provider confirms time and final price.'),
      h('a', { class: 'btn btn-primary btn-block', href: `#/login?next=${encodeURIComponent(location.hash.slice(1))}` }, ic('lock'), 'Sign in to request'),
      h('a', { class: 'btn btn-secondary btn-block', href: '#/register' }, 'Create an account'), favButton(s));
    return wrap;
  }
  const vin = h('input', { class: 'input', placeholder: 'AVT-XXXX-XXXX', autocomplete: 'off', style: { textTransform: 'uppercase' }, 'aria-label': 'Voucher code' });
  const vErr = h('span', { class: 'error', hidden: true });
  const apply = h('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    vErr.hidden = true; const code = vin.value.trim();
    if (!code) { applied = null; discount = 0; paint(); return; }
    try { const r = await api('POST', '/api/vouchers/check', { code, serviceId: s.id }); applied = r; discount = r.discount_cents; paint(); }
    catch (e) { if (!e.status) throw e; applied = null; discount = 0; paint(); vErr.textContent = e.message; vErr.hidden = false; }
  } }, 'Apply');
  const minDt = new Date(Date.now() + Number(state.settings.min_lead_hours ?? 2) * 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  const form = h('form', { class: 'stack-g', novalidate: true }, h('small', 'Request this service'), h('div', { class: 'price', style: { fontSize: '1.7rem' } }, priceLabel(s)),
    field({ label: 'Preferred date and time', name: 'preferredAt', type: 'datetime-local', min: minDt }),
    field({ label: 'Phone', name: 'phone', type: 'tel', value: state.user.phone || '', hint: 'Shared with the provider only after they accept.' }),
    field({ label: 'Notes', name: 'note', type: 'textarea', rows: 3, maxlength: 1000, placeholder: 'Vehicle, plate number, anything relevant' }),
    h('div', { class: 'field' }, h('label', { class: 'label' }, 'Voucher code ', h('span', { class: 'muted', style: { fontWeight: 400 } }, '(optional)')), h('div', { class: 'row', style: { gap: '8px', flexWrap: 'nowrap' } }, vin, apply), vErr), totals,
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, ic('status-submitted'), 'Send request'),
    h('p', { class: 'tiny muted' }, 'Sending a request does not charge you. The provider sets the final price.'), favButton(s));
  onSubmit(form, async (v) => {
    const r = await api('POST', '/api/applications', { serviceId: s.id, preferredAt: v.preferredAt || null, phone: v.phone, note: v.note, voucherCode: vin.value.trim() || null });
    toast('Request sent'); location.hash = `#/request/${r.application.id}`;
  });
  mount(wrap, form); return wrap;
}

async function provider(ctx) {
  const p = await api('GET', `/api/partners/${encodeURIComponent(ctx.params.slug)}`).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!p) return emptyState('Provider not found', null, h('a', { class: 'btn btn-primary', href: '#/browse' }, 'Browse services'));
  return h('div', [h('div', { class: 'glass panel stack-g' }, h('small', 'Provider'), h('h1', { style: { fontSize: 'clamp(2rem,5vw,3.2rem)' } }, p.business_name),
    h('p', { class: 'muted' }, [p.address, p.city].filter(Boolean).join(', '), p.phone ? ` · ${p.phone}` : ''),
    p.website ? h('p', h('a', { href: p.website, rel: 'noopener noreferrer nofollow', target: '_blank' }, withIcon('external-link', p.website))) : null,
    p.description ? h('p', { style: { whiteSpace: 'pre-wrap', maxWidth: '64ch' } }, p.description) : null,
    p.rewards_participating ? h('span', { class: 'badge info plain' }, 'Accepts Rewards vouchers') : null),
  h('div', { class: 'section-title' }, h('h2', 'Services')), p.services.length ? h('div', { class: 'grid-g' }, p.services.map(serviceCard)) : emptyState('No services listed')]);
}

function voucherList(vs) {
  if (!vs.length) return emptyState('No vouchers yet', 'Complete a qualifying service to earn your first reward.');
  return h('div', { class: 'stack-g' }, vs.map((v) => h('div', { class: `lite voucher${v.status === 'active' ? '' : ' off'}` },
    h('div', h('div', { class: 'code' }, withIcon('ticket', v.code)), h('p', { class: 'small muted', style: { marginTop: '4px' } },
      `${discountText(v)}${v.category_name ? ` on ${v.category_name}` : ' on participating services'} · ${v.status === 'active' ? 'expires ' : ''}${fmtDate(v.expires_at)}`), v.note ? h('p', { class: 'tiny muted' }, v.note) : null), badge(v.status))));
}
async function rewards() {
  const c = state.content; const vouchers = state.user ? await api('GET', '/api/me/vouchers') : null;
  return h('div', { class: 'stack-g' }, h('div', { class: 'glass panel stack-g' }, h('small', 'Rewards'), h('h1', { style: { fontSize: 'clamp(2rem,5vw,3.4rem)' } }, c.rewards_title), h('p', { class: 'lead' }, c.rewards_text)),
    h('div', { class: 'lite stack-g' }, h('h3', withIcon('info', 'How vouchers work')), h('ul', { class: 'stack-g small', style: { paddingLeft: '20px', margin: 0 } },
      h('li', 'Vouchers are issued automatically when a provider marks a qualifying request as completed.'), h('li', 'Each voucher has a unique code, works once, and expires on the date shown.'),
      h('li', 'Vouchers are valid only with participating providers and are verified by AVENTO’s servers.'), h('li', 'If a request is declined or cancelled, the voucher is returned to you.'))),
    vouchers ? [h('h2', { style: { margin: '28px 0 8px' } }, 'Your vouchers'), voucherList(vouchers)] : h('div', { class: 'lite' }, h('a', { href: '#/login?next=/rewards' }, 'Sign in'), ' to see your vouchers.'));
}

// ---------- auth ----------
const nextUrl = (ctx) => (ctx.query.next && ctx.query.next.startsWith('/') && !ctx.query.next.startsWith('//') ? ctx.query.next : '/account/requests');
async function afterAuth(user, ctx) { state.user = user; renderTop(); location.hash = `#${nextUrl(ctx)}`; }
function loginPage(ctx) {
  if (state.user) return new Redirect(nextUrl(ctx));
  const form = h('form', { class: 'stack-g', novalidate: true }, field({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'current-password' }), h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Sign in'));
  onSubmit(form, async (v) => { const r = await api('POST', '/api/auth/login', v); await afterAuth(r.user, ctx); });
  return h('div', { class: 'auth' }, h('div', { class: 'glass panel stack-g' }, ic('lock', 'xl'), h('h1', { style: { fontSize: '2.2rem' } }, 'Sign in'), form,
    h('p', { class: 'muted small' }, 'New to AVENTO? ', h('a', { href: `#/register${ctx.query.next ? `?next=${encodeURIComponent(ctx.query.next)}` : ''}` }, 'Create an account'))));
}
function registerPage(ctx) {
  if (state.user) return new Redirect(nextUrl(ctx));
  if (state.settings.registration_open === false) return emptyState('Registration is closed', 'New accounts are temporarily unavailable.');
  const form = h('form', { class: 'stack-g', novalidate: true }, field({ label: 'Full name', name: 'name', required: true, autocomplete: 'name' }), field({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email' }),
    field({ label: 'Phone', name: 'phone', type: 'tel' }), field({ label: 'Password', name: 'password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters, with letters and numbers.' }),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Create account'));
  onSubmit(form, async (v) => { const r = await api('POST', '/api/auth/register', v); await afterAuth(r.user, ctx); });
  return h('div', { class: 'auth' }, h('div', { class: 'glass panel stack-g' }, ic('user', 'xl'), h('h1', { style: { fontSize: '2.2rem' } }, 'Create account'), form,
    h('p', { class: 'muted small' }, 'Already registered? ', h('a', { href: '#/login' }, 'Sign in'))));
}

// ---------- account ----------
async function account(ctx) {
  needAuth(ctx);
  const tab = ctx.params.tab; const tabs = [['requests', 'list', 'Requests'], ['vouchers', 'ticket', 'Vouchers'], ['favorites', 'heart', 'Saved'], ['profile', 'user', 'Profile']];
  if (!tabs.some(([t]) => t === tab)) return emptyState('Page not found');
  let body;
  if (tab === 'requests') {
    const apps = await api('GET', '/api/me/applications');
    body = apps.length ? h('div', { class: 'stack-g' }, apps.map((a) => h('a', { class: 'lite row-g', href: `#/request/${a.id}`, style: { textDecoration: 'none' } },
      h('div', h('strong', a.service_title), h('div', { class: 'small muted' }, `${a.partner_name} · ${fmtSlot(a.preferred_at)}`), h('div', { class: 'tiny muted mono' }, a.ref)),
      h('div', { class: 'row' }, h('strong', money(a.total_cents)), badge(a.status)))))
      : emptyState('No requests yet', 'Find a service and send your first request.', h('a', { class: 'btn btn-primary', href: '#/browse' }, 'Browse services'));
  } else if (tab === 'vouchers') body = voucherList(await api('GET', '/api/me/vouchers'));
  else if (tab === 'favorites') {
    const favs = await api('GET', '/api/me/favorites');
    body = favs.length ? h('div', { class: 'grid-g' }, favs.map((f) => h('article', { class: 'lite svc' }, h('small', f.category_name), h('h3', h('a', { href: `#/service/${f.id}` }, f.title)),
      h('p', { class: 'meta' }, f.business_name, f.city ? ` · ${f.city}` : ''), h('div', { class: 'foot' }, h('span', { class: 'price' }, priceLabel(f)), f.available ? null : h('span', { class: 'badge' }, 'Unavailable')))))
      : emptyState('Nothing saved', 'Save services to compare them later.', h('a', { class: 'btn btn-primary', href: '#/browse' }, 'Browse services'));
  } else body = profileForms();
  return h('div', [h('h1', { style: { fontSize: '2.4rem' } }, `Hello, ${state.user.name.split(' ')[0]}`),
    h('nav', { class: 'lite tabs-g', 'aria-label': 'Account' }, tabs.map(([t, icon, l]) => h('a', { href: `#/account/${t}`, 'aria-current': t === tab ? 'page' : null }, ic(icon), l))), body]);
}
function profileForms() {
  const f1 = h('form', { class: 'lite stack-g', novalidate: true }, h('h3', 'Your details'), field({ label: 'Full name', name: 'name', value: state.user.name, required: true }),
    field({ label: 'Email', name: 'email', value: state.user.email, type: 'email' }), field({ label: 'Phone', name: 'phone', type: 'tel', value: state.user.phone || '' }), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes'));
  f1.querySelector('[name=email]').disabled = true;
  onSubmit(f1, async (v) => { const r = await api('PATCH', '/api/me', { name: v.name, phone: v.phone }); state.user = r.user; renderTop(); toast('Profile updated'); });
  const f2 = h('form', { class: 'lite stack-g', novalidate: true }, h('h3', 'Change password'), field({ label: 'Current password', name: 'current', type: 'password', required: true, autocomplete: 'current-password' }),
    field({ label: 'New password', name: 'next', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 10 characters, with letters and numbers.' }), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Update password'));
  onSubmit(f2, async (v, form) => { await api('POST', '/api/me/password', v); form.reset(); toast('Password updated'); });
  const out = h('button', { class: 'btn btn-secondary', onclick: async () => { await api('POST', '/api/auth/logout'); state.user = null; renderTop(); location.hash = '#/'; } }, ic('logout'), 'Sign out');
  return h('div', { class: 'stack-g', style: { maxWidth: '560px' } }, f1, f2, h('div', out));
}

async function requestDetail(ctx) {
  needAuth(ctx);
  const a = await api('GET', `/api/me/applications/${encodeURIComponent(ctx.params.id)}`).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!a) return emptyState('Request not found', null, h('a', { class: 'btn btn-primary', href: '#/account/requests' }, 'My requests'));
  const msg = { submitted: 'Your request has been sent. The provider will review it and confirm.', accepted: 'The provider accepted your request and may contact you.',
    completed: 'This request is complete. Check your vouchers for any reward.', rejected: 'The provider could not take this request. Any voucher you used was returned.', cancelled: 'You cancelled this request.' }[a.status];
  return h('div', { class: 'stack-g' }, h('a', { class: 'crumbs', href: '#/account/requests' }, withIcon('arrow-left', 'My requests')),
    h('div', { class: 'glass panel stack-g' }, h('div', { class: 'row' }, ic(`status-${a.status}`, 'lg'), badge(a.status), h('span', { class: 'mono muted small' }, a.ref)),
      h('h1', { style: { fontSize: 'clamp(1.8rem,4vw,2.6rem)' } }, a.service_title), h('p', { class: 'muted' }, msg)),
    h('div', { class: 'lite' }, h('dl', { class: 'kv' }, h('dt', 'Provider'), h('dd', h('a', { href: `#/provider/${a.partner_slug}` }, a.partner_name)), h('dt', 'Preferred time'), h('dd', fmtSlot(a.preferred_at)),
      h('dt', 'Service price'), h('dd', money(a.price_cents)), a.discount_cents ? [h('dt', `Voucher ${a.voucher_code}`), h('dd', `− ${money(a.discount_cents)}`)] : null,
      h('dt', 'Total'), h('dd', h('strong', money(a.total_cents))), a.note ? [h('dt', 'Your note'), h('dd', a.note)] : null, a.partner_note ? [h('dt', 'Provider note'), h('dd', a.partner_note)] : null,
      h('dt', 'Submitted'), h('dd', fmtDateTime(a.created_at)))),
    h('div', { class: 'lite' }, h('h3', { style: { marginBottom: '12px' } }, 'Progress'), h('ol', { class: 'timeline' }, a.events.map((e) => h('li', h('strong', { style: { textTransform: 'capitalize' } }, e.status), ` · ${fmtDateTime(e.created_at)}`, e.note ? h('div', { class: 'muted' }, e.note) : null)))),
    a.status === 'submitted' || a.status === 'accepted' ? h('div', h('button', { class: 'btn btn-danger', onclick: async () => {
      if (!(await confirmDialog('Cancel this request? Any voucher you applied will be returned.', { confirmLabel: 'Cancel request', danger: true }))) return;
      await act(async () => { await api('POST', `/api/me/applications/${a.id}/cancel`); router.render(); }, 'Request cancelled');
    } }, ic('status-cancelled'), 'Cancel request')) : null);
}

// ---------- boot ----------
(async function boot() {
  initGlass(null);
  try {
    const [b, me] = await Promise.all([api('GET', '/api/bootstrap'), api('GET', '/api/auth/me')]);
    Object.assign(state, { settings: b.settings, content: b.content, categories: b.categories, user: me.user }); setCurrency(b.settings.currency);
  } catch { mount(page, emptyState('We cannot reach the server', 'Please try again in a moment.')); return; }
  renderTop(); requestAnimationFrame(physics); router.render();
})();

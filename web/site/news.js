// News: the small panel in the hero of the home page, the list (#/news) and a single item (#/news/:id).
import { h, mount, api, qs, fmtDate, emptyState, pager } from '/shared/ui.js';

const AUTOPLAY_MS = 5000;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const date = (n) => h('time', { datetime: n.published_on }, fmtDate(`${n.published_on}T12:00:00`));
const icon = (name) => { const s = h('span', { class: 'ic', 'aria-hidden': 'true' }); s.style.setProperty('--i', `url(/icons/${name}.svg)`); return s; };

function cover(n, lazy = true) {
  if (!n.image_url) return h('div', { class: 'news-cover empty', 'aria-hidden': 'true' }, h('span', { class: 'logo-img' }));
  // Square and tall pictures (posters, social posts) are shown whole instead of being cropped.
  const fit = (e) => { if (e.target.naturalWidth < e.target.naturalHeight * 1.15) e.target.classList.add('whole'); };
  return h('div', { class: 'news-cover' }, h('img', { src: n.image_url, alt: '', loading: lazy ? 'lazy' : 'eager', decoding: 'async', onload: fit }));
}
const card = (n) => h('a', { class: 'news-card', href: `#/news/${n.id}` }, cover(n), h('h3', n.title), date(n));

const slide = (n, i) => h('a', { class: 'news-slide', href: `#/news/${n.id}` }, cover(n, i > 0), h('div', h('h3', n.title), date(n)));

/** Latest news for the home page. The panel is optional: a failure here must not break the page. */
export const latestNews = () => api('GET', '/api/news?pageSize=5').then((r) => r.items).catch(() => []);

export function newsPanel(items) {
  if (!items.length) return null;
  const track = h('div', { class: 'news-track', tabindex: '0', role: 'group', 'aria-label': 'News' }, items.map(slide));
  const dots = h('div', { class: 'news-dots' });
  const toggle = h('button', { class: 'news-play', type: 'button', onclick: () => { playing = !playing; paintToggle(); } });
  const controls = h('div', { class: 'news-controls' }, dots, toggle);
  let playing = !reduced.matches; let held = false; let stops = 1;

  const step = () => (track.children[1] ? Math.abs(track.children[1].offsetLeft - track.children[0].offsetLeft) : track.clientWidth);
  const room = () => track.scrollWidth - track.clientWidth;
  const index = () => (Math.abs(track.scrollLeft) >= room() - 4 ? stops - 1 : Math.min(stops - 1, Math.round(Math.abs(track.scrollLeft) / step())));
  const goTo = (i) => track.scrollTo({ left: i * step() * (getComputedStyle(track).direction === 'rtl' ? -1 : 1), behavior: reduced.matches ? 'auto' : 'smooth' });
  const paintToggle = () => { toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play'); mount(toggle, icon(playing ? 'pause' : 'play')); };
  const paintDots = () => { const at = index(); [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === at))); };
  const measure = () => {
    if (!track.clientWidth) return;
    const n = room() > 4 ? Math.ceil((room() - 4) / step()) + 1 : 1;
    if (n !== stops || !dots.children.length) { stops = n; mount(dots, Array.from({ length: n }, (_, i) => h('button', { type: 'button', 'aria-label': `Go to news ${i + 1}`, onclick: () => goTo(i) }))); }
    controls.hidden = n < 2; paintDots();
  };
  track.addEventListener('scroll', paintDots, { passive: true });
  new ResizeObserver(measure).observe(track);
  paintToggle();

  const section = h('section', { class: 'hero-news', id: 'news', 'aria-label': 'News' },
    h('div', { class: 'hero-news-head' }, h('h2', 'News'), h('a', { class: 'news-all', href: '#/news' }, 'All news', icon('arrow-right'))),
    track, controls);
  // Autoplay waits while the reader points at, touches or tabs through the cards.
  track.addEventListener('pointerenter', () => { held = true; }); track.addEventListener('pointerleave', () => { held = false; });
  let shown = false;
  const timer = setInterval(() => {
    if (!section.isConnected) { if (shown) clearInterval(timer); return; }
    shown = true;
    if (!playing || held || document.hidden || stops < 2 || track.contains(document.activeElement)) return;
    const r = track.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return;
    goTo((index() + 1) % stops);
  }, AUTOPLAY_MS);
  return section;
}

export async function newsList(ctx) {
  const res = await api('GET', `/api/news${qs({ page: Number(ctx.query.page) || 1, pageSize: 12 })}`);
  return h('div', h('h1', { class: 'news-h1' }, 'News'),
    res.items.length ? h('div', { class: 'news-grid' }, res.items.map(card)) : emptyState('No news yet'),
    res.total > res.pageSize ? h('div', { class: 'lite', style: { marginTop: '28px', padding: 0 } }, pager(res, (p) => { location.hash = `#/news?page=${p}`; })) : null);
}

export async function newsItem(ctx) {
  const n = await api('GET', `/api/news/${encodeURIComponent(ctx.params.id)}`).catch((e) => { if (e.status === 404 || e.status === 422) return null; throw e; });
  if (!n) return emptyState('News not found', 'It may have been removed.', h('a', { class: 'btn btn-primary', href: '#/news' }, 'All news'));
  return h('article', { class: 'news-article' }, h('p', { class: 'crumbs' }, h('a', { href: '#/news' }, 'All news')),
    h('h1', n.title), date(n), n.image_url ? cover(n, false) : null, n.body ? h('p', { class: 'news-body' }, n.body) : null);
}

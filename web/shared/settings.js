// Floating settings: always bottom-right on the customer site, the partner dashboard and the admin console.
// Opens as a small popover anchored to the button (not a modal). Theme, language, text size and font are saved on this device.
import { h } from '/shared/ui.js';
import { applyLanguage, LANGS } from '/shared/i18n.js?v=2';

const P = window.aventoPrefs;
const NS = 'http://www.w3.org/2000/svg';
function svg(paths, cls) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.75');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
  for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}
const GEAR = ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.2.62.8 1.03 1.56 1.03H21a2 2 0 1 1 0 4h-.09c-.76 0-1.36.41-1.51 1Z'];
const SUN = ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'];
const MOON = ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z'];

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const state = { open: false };

/** Switch the theme with a circle that grows from `origin` (View Transitions API; plain switch where unsupported). */
export function setTheme(next, origin) {
  if (document.documentElement.dataset.theme === next) return;
  const commit = () => { P.set('avento-theme', next); P.apply(); dispatchEvent(new CustomEvent('avento:prefs', { detail: { what: 'theme' } })); };
  if (reduced.matches || !document.startViewTransition || !origin) { commit(); return; }
  const r = origin.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.documentElement.classList.add('theming');
  const t = document.startViewTransition(commit);
  t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
    { duration: 750, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
  t.finished.finally(() => document.documentElement.classList.remove('theming'));
}

export function initSettings() {
  if (document.getElementById('prefs')) return;
  const segs = {};
  const seg = (name, options, current, onPick) => {
    const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': name });
    segs[name] = () => { wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === current()))); };
    for (const [v, label, icon] of options) {
      wrap.append(h('button', { type: 'button', role: 'radio', 'data-v': v, 'aria-checked': 'false', onclick: (e) => { onPick(v, e.currentTarget); refresh(); } }, icon || null, label));
    }
    return wrap;
  };
  const langSel = h('select', { class: 'select', id: 'prefs-lang', 'aria-label': 'Language', onchange: async (e) => {
    P.set('avento-lang', e.target.value); await applyLanguage(); dispatchEvent(new CustomEvent('avento:prefs', { detail: { what: 'lang' } })); rerender();
  } }, h('option', { value: 'auto' }, 'Device language'), LANGS.map(([c, n]) => h('option', { value: c, 'data-notr': '' }, n)));
  const sizeOut = h('output', { class: 'prefs-val' });
  const size = h('input', { type: 'range', min: 85, max: 140, step: 5, 'aria-label': 'Text size', oninput: (e) => {
    P.set('avento-size', e.target.value); P.apply(); refresh();
  } });
  const reset = h('button', { type: 'button', class: 'prefs-reset', onclick: async () => {
    for (const k of ['avento-theme', 'avento-lang', 'avento-size', 'avento-font']) { try { localStorage.removeItem(k); } catch { /* storage blocked */ } }
    await applyLanguage(); dispatchEvent(new CustomEvent('avento:prefs', { detail: { what: 'all' } })); rerender(); refresh();
  } }, 'Reset to defaults');

  const row = (label, ctl, i) => h('div', { class: 'prefs-row', style: { '--i': i } }, h('div', { class: 'prefs-label' }, label), ctl);
  const panel = h('div', { class: 'prefs-panel', id: 'prefs-panel', role: 'dialog', 'aria-label': 'Settings', inert: '' },
    h('div', { class: 'prefs-head' }, h('strong', 'Settings'), h('button', { type: 'button', class: 'prefs-x', 'aria-label': 'Close', onclick: () => toggle(false) }, '×')),
    row('Theme', seg('Theme', [['light', 'Light', svg(SUN)], ['dark', 'Dark', svg(MOON)]], () => document.documentElement.dataset.theme, (v, el) => setTheme(v, el)), 0),
    row('Language', langSel, 1),
    row(h('span', 'Text size'), h('div', { class: 'prefs-size' }, h('span', { class: 'sm', 'aria-hidden': 'true' }, 'A'), size, h('span', { class: 'lg', 'aria-hidden': 'true' }, 'A'), sizeOut), 2),
    row('Font', seg('Font', [['site', 'Site font'], ['device', 'Device font']], () => P.read().font, (v) => { P.set('avento-font', v); P.apply(); }), 3),
    h('div', { class: 'prefs-row', style: { '--i': 4 } }, reset));
  const fab = h('button', { type: 'button', class: 'prefs-fab', 'aria-label': 'Settings', 'aria-expanded': 'false', 'aria-controls': 'prefs-panel', onclick: () => toggle() }, svg(GEAR, 'gear'));
  const root = h('div', { id: 'prefs', class: 'prefs' }, panel, fab);
  document.body.append(root);

  function refresh() {
    const p = P.read();
    Object.values(segs).forEach((f) => f());
    langSel.value = ['auto', ...LANGS.map((l) => l[0])].includes(p.lang) ? p.lang : 'auto';
    size.value = String(p.size); sizeOut.textContent = `${p.size}%`;
  }
  function rerender() { dispatchEvent(new HashChangeEvent('hashchange')); } // routers re-render the current page (dates, numbers, text)
  function toggle(force) {
    state.open = force ?? !state.open;
    root.classList.toggle('open', state.open); fab.setAttribute('aria-expanded', String(state.open));
    if (state.open) { panel.removeAttribute('inert'); refresh(); panel.querySelector('.seg button')?.focus({ preventScroll: true }); } else { panel.setAttribute('inert', ''); fab.focus({ preventScroll: true }); }
  }
  document.addEventListener('pointerdown', (e) => { if (state.open && !root.contains(e.target)) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) toggle(false); });
  addEventListener('avento:prefs', refresh);
  refresh();
}

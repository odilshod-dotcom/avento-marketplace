// Motion layer: scroll reveals, staggered entrances, pointer glow, hero parallax, counters. All of it is skipped for prefers-reduced-motion.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const SEL = '.section, .section-title, .svc, .promo, .cat-card, .about-points > *, .steps > *, .band, .lite.row-g, .foot-note, .hero .wrap > *';

let io;
function observer() {
  if (io) return io;
  io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  return io;
}

/** Call after every page render. */
export function animatePage(root = document) {
  if (reduced.matches) return;
  const o = observer();
  const seen = new Map();
  root.querySelectorAll(SEL).forEach((el) => {
    if (el.classList.contains('rv')) return;
    const p = el.parentElement; const i = seen.get(p) || 0; seen.set(p, i + 1);
    el.classList.add('rv'); el.style.setProperty('--d', `${Math.min(i, 8) * 70}ms`);
    o.observe(el);
  });
  root.querySelectorAll('.stats b').forEach(countUp);
}

function countUp(el) {
  const to = Number(el.textContent); if (!Number.isFinite(to) || to <= 0 || el.dataset.counted) return;
  el.dataset.counted = '1'; const t0 = performance.now(); const dur = 900;
  const tick = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = String(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(tick); };
  el.textContent = '0'; requestAnimationFrame(tick);
}

export function initMotion() {
  if (reduced.matches) return;
  // Pointer glow on cards and buttons
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest?.('.svc, .promo, .cat-card, .lite, .btn');
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${e.clientX - r.left}px`); t.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
  // Topbar shadow once scrolled
  addEventListener('scroll', () => document.getElementById('topbar')?.classList.toggle('scrolled', scrollY > 8), { passive: true });
}

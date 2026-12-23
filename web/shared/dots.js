// Animated dot background. Add data-dots to a section (fills it) or data-dots="page" (fills the screen behind the page).
// Dots drift slowly, link up when close and light up near the pointer. Static when the user prefers reduced motion; paused when off screen.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function attachDots(el) {
  if (el.__dots) return; el.__dots = true;
  const page = el.getAttribute('data-dots') === 'page';
  const cv = document.createElement('canvas'); cv.className = page ? 'dots-cv page' : 'dots-cv'; cv.setAttribute('aria-hidden', 'true');
  (page ? document.body : el).prepend(cv);
  const ctx = cv.getContext('2d'); const dpr = Math.min(devicePixelRatio || 1, 2);
  let w = 0; let h = 0; let pts = []; let visible = true; const mouse = { x: -999, y: -999 };
  const LINK = 130; const NEAR = 170;
  function size() {
    w = page ? innerWidth : el.clientWidth; h = page ? innerHeight : el.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.max(18, Math.min(90, Math.round((w * h) / 11000)));
    pts = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35, r: 1 + Math.random() * 1.4 }));
  }
  function frame() {
    if (!el.isConnected) { cv.remove(); return; }
    if (visible && !document.hidden) draw();
    if (!reduced.matches) requestAnimationFrame(frame);
  }
  function draw() {
    const rgb = document.documentElement.dataset.theme === 'light' ? '0,90,156' : '96,193,229';
    ctx.clearRect(0, 0, w, h);
    for (const p of pts) {
      if (!reduced.matches) { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > w) p.vx *= -1; if (p.y < 0 || p.y > h) p.vy *= -1; }
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]; const dm = Math.hypot(a.x - mouse.x, a.y - mouse.y); const glow = dm < NEAR ? 1 - dm / NEAR : 0;
      for (let j = i + 1; j < pts.length; j++) {
        const b = pts[j]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < LINK) { ctx.strokeStyle = `rgba(${rgb},${(1 - d / LINK) * (.38 + glow * .4)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
      if (glow) { ctx.strokeStyle = `rgba(${rgb},${glow * .5})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke(); }
      ctx.fillStyle = `rgba(${rgb},${.6 + glow * .4})`; ctx.beginPath(); ctx.arc(a.x, a.y, a.r + 0.4 + glow * 1.4, 0, 6.2832); ctx.fill();
    }
  }
  size();
  new ResizeObserver(() => { size(); if (reduced.matches) draw(); }).observe(page ? document.documentElement : el);
  addEventListener('pointermove', (e) => { const r = page ? { left: 0, top: 0 } : el.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; }, { passive: true });
  if (!page) new IntersectionObserver((es) => { visible = es[0].isIntersecting; }, { threshold: 0 }).observe(el);
  draw(); requestAnimationFrame(frame);
}

/** Attach to every [data-dots] element now and whenever one is added to the page. */
export function initDots() {
  const scan = (root) => { if (root.nodeType !== 1) return; if (root.hasAttribute('data-dots')) attachDots(root); root.querySelectorAll?.('[data-dots]').forEach(attachDots); };
  scan(document.body);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });
}

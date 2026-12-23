// Runtime translation. The interface is written in English; this layer translates rendered text (text nodes and a few attributes) through
// a per-language dictionary keyed by the English string. Strings with dynamic parts use {0}, {1} placeholders. Unknown text stays English.
const P = window.aventoPrefs;
export const LANGS = P.LANGS;
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE']);
let lang = 'en'; let exact = new Map(); let patterns = [];
export const missing = new Set();
const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

function compile(dict) {
  exact = new Map(); patterns = [];
  for (const [k, v] of Object.entries(dict)) {
    if (!/\{\d\}/.test(k)) { exact.set(k, v); continue; }
    const order = [];
    const src = esc(k).replace(/\{(\d)\}/g, (_m, n) => { order.push(Number(n)); return '(.+?)'; });
    patterns.push({ re: new RegExp(`^${src}$`, 's'), v, order });
  }
}
function translateTrim(t) {
  const hit = exact.get(t); if (hit !== undefined) return hit;
  for (const p of patterns) {
    const m = p.re.exec(t); if (!m) continue;
    const args = []; p.order.forEach((n, i) => { args[n] = exact.get(m[i + 1]) ?? m[i + 1]; });
    return p.v.replace(/\{(\d)\}/g, (_x, n) => args[Number(n)] ?? '');
  }
  return null;
}
/** Translate a string, keeping its surrounding whitespace. Returns the input when there is no translation. */
export function tr(s) {
  if (lang === 'en' || !s) return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); if (!m[2]) return s;
  const out = translateTrim(m[2]);
  if (out === null) { if (/[A-Za-z]{3}/.test(m[2])) missing.add(m[2]); return s; }
  return m[1] + out + m[3];
}

function doText(n) {
  if (n.__tr === undefined || n.nodeValue !== n.__tr) n.__en = n.nodeValue; // new node, or the app changed its text
  const out = tr(n.__en); n.__tr = out;
  if (out !== n.nodeValue) n.nodeValue = out;
}
function doAttrs(el) {
  if (!el.getAttributeNames) return;
  el.__enA = el.__enA || {}; el.__trA = el.__trA || {};
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    if (el.__trA[a] === undefined || cur !== el.__trA[a]) el.__enA[a] = cur;
    const out = tr(el.__enA[a]); el.__trA[a] = out; if (out !== cur) el.setAttribute(a, out);
  }
}
function walk(root) {
  if (root.nodeType === 3) { if (!SKIP.has(root.parentNode?.nodeName) && !root.parentElement?.closest('[data-notr]')) doText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (SKIP.has(root.nodeName) || root.hasAttribute('data-notr')) return; doAttrs(root); }
  for (let c = root.firstChild; c; c = c.nextSibling) walk(c);
}

let observer;
function observe() {
  if (observer) return;
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') { if (m.target.nodeValue !== m.target.__tr) walk(m.target); }
      else if (m.type === 'attributes') { const el = m.target; if (el.getAttribute(m.attributeName) !== el.__trA?.[m.attributeName]) doAttrs(el); }
    }
  });
  observer.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

/** Load the dictionary for the saved preference and translate the page. Call once at start and again whenever the preference changes. */
export async function applyLanguage() {
  const { lang: next } = P.apply();
  if (next !== 'en') {
    try { compile((await import(`/shared/i18n/${next}.js?v=2`)).default); }
    catch { compile({}); }
  } else compile({});
  lang = next; missing.clear();
  walk(document);
  observe();
  return lang;
}
export const currentLang = () => lang;
window.__aventoMissing = missing;

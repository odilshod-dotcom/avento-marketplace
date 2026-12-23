// Runs before first paint (classic script, no inline code because of the CSP). Applies the saved preferences and exposes the same logic to /shared/settings.js.
(function () {
  var LANGS = [['en', 'English'], ['ru', 'Русский'], ['uz', 'Oʻzbekcha'], ['es', 'Español'], ['de', 'Deutsch'], ['fr', 'Français'], ['tr', 'Türkçe'], ['ar', 'العربية'], ['zh', '中文']];
  var NON_LATIN = { ru: 1, ar: 1, zh: 1 };
  function get(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  function resolveLang(pref) {
    if (pref && pref !== 'auto' && LANGS.some(function (l) { return l[0] === pref; })) return pref;
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (var i = 0; i < list.length; i++) { var c = String(list[i]).slice(0, 2).toLowerCase(); if (LANGS.some(function (l) { return l[0] === c; })) return c; }
    return 'en';
  }
  function read() { return { theme: get('avento-theme', 'dark'), lang: get('avento-lang', 'auto'), size: Number(get('avento-size', '100')), font: get('avento-font', 'site') }; }
  function apply() {
    var p = read(); var r = document.documentElement; var lang = resolveLang(p.lang);
    r.dataset.theme = p.theme === 'light' ? 'light' : 'dark';
    r.lang = lang; r.dir = lang === 'ar' ? 'rtl' : 'ltr';
    r.style.fontSize = (p.size >= 80 && p.size <= 150 ? p.size : 100) + '%';
    r.dataset.font = p.font === 'device' ? 'device' : 'site';
    r.dataset.display = (p.font === 'device' || NON_LATIN[lang]) ? 'system' : 'site';
    return { theme: r.dataset.theme, lang: lang, pref: p };
  }
  window.aventoPrefs = { LANGS: LANGS, get: get, set: set, read: read, apply: apply, resolveLang: resolveLang };
  apply();
})();

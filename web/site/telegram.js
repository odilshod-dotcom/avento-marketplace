// Telegram Mini App bridge. Does nothing in a normal browser. Classic script: it must see the URL hash before the router does,
// because Telegram delivers its launch data there (#tgWebAppData=...). app.js waits for window.aventoTelegram before the first route.
(function () {
  function launchedBefore() { try { return /tgWebAppVersion/.test(sessionStorage.getItem('__telegram__initParams') || ''); } catch (e) { return false; } }
  var fresh = /[#&?]tgWebApp[A-Z]\w*=/.test(location.hash);
  if (!fresh && !launchedBefore()) return;

  window.aventoTelegram = new Promise(function (resolve) {
    var finished = false;
    function done() {
      if (finished) return; finished = true;
      if (fresh) { // the SDK has read the launch data: give the hash back to the router
        var go = new URLSearchParams(location.search).get('go') || '/';
        history.replaceState(null, '', '/#' + (go.charAt(0) === '/' ? go : '/'));
      }
      try { setup(window.Telegram && window.Telegram.WebApp); } catch (e) { console.warn('Telegram setup failed', e); }
      resolve();
    }
    var s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onload = done; s.onerror = done;
    setTimeout(done, 5000); // still show the site when telegram.org is slow or blocked
    document.head.append(s);
  });

  function setup(tg) {
    if (!tg) return;
    tg.ready(); tg.expand();
    if (tg.isVersionAtLeast('7.7')) tg.disableVerticalSwipes(); // scrolling the page must not close the app

    function colors() {
      if (!tg.isVersionAtLeast('6.9')) return;
      var c = document.documentElement.dataset.theme === 'light' ? '#beeaf6' : '#0a1428';
      tg.setHeaderColor(c); tg.setBackgroundColor(c);
    }
    colors(); addEventListener('avento:prefs', colors);

    // Telegram's own Back button. Sign-in pages, and the private pages that redirect to them, are skipped so Back never loops.
    var AUTH = /^\/(login|register)/; var PRIVATE = /^\/(account|request\/)/;
    var route = function () { return location.hash.slice(1) || '/'; };
    var stack = [route()];
    var top = function () { return stack[stack.length - 1]; };
    function paint() { if (!tg.isVersionAtLeast('6.1')) return; if (route() === '/') tg.BackButton.hide(); else tg.BackButton.show(); }
    addEventListener('hashchange', function () {
      var r = route();
      if (!AUTH.test(r)) while (stack.length && AUTH.test(top())) stack.pop();
      if (r === '/') stack = ['/']; else if (top() !== r) stack.push(r);
      paint();
    });
    if (tg.isVersionAtLeast('6.1')) tg.BackButton.onClick(function () {
      var wasAuth = AUTH.test(route()); stack.pop();
      while (wasAuth && stack.length && (AUTH.test(top()) || PRIVATE.test(top()))) stack.pop();
      if (!stack.length) stack = ['/'];
      location.hash = '#' + top();
    });
    paint();

    // Pages outside the customer site open outside the Mini App.
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
      if (a.target !== '_blank' && !/^\/partner\//.test(a.getAttribute('href'))) return;
      e.preventDefault();
      if (a.hostname === 't.me' && tg.isVersionAtLeast('6.1')) tg.openTelegramLink(a.href); else tg.openLink(a.href);
    });
  }
})();

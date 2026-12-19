/* ================================================================
   mobile/src/app-shell.js — loaded FIRST on every page, but only in
   the Android app (prepare-www.mjs injects it into the app's copy of
   the pages; the website never loads it).

   What it does:
     1. Server address: the app's pages live inside the phone, so API
        calls need the server's full address. It is asked once on the
        login page ("Connect to server"), checked, and saved.
     2. Android back button: closes menu → popup → side panel → sidebar,
        then goes to the home screen of the app, then leaves the app.
     3. Files: PDFs, receipts, agreements and Excel/CSV exports open the
        phone's share sheet (save to Files/Drive, WhatsApp, open in a
        PDF viewer) instead of a browser download, which an app can't do.
     4. Status bar icons follow the app's light / dark theme.
     5. Phone notifications (Firebase push): after sign-in the phone is
        registered with the server; a tapped notification opens the
        right screen. Only in builds made with google-services.json
        (prepare-www.mjs sets PUSH_BUILD) — without it, asking Firebase
        for a token would crash the app.
     6. New version notice: when the server says a newer APK is published
        (GET /api/app/latest, from GitHub Releases), a banner offers
        "Update"; it opens the APK in the phone's browser to install.
        "Later" hides it for 3 days for that version.
   ================================================================ */
(function () {
  'use strict';
  var SERVER_KEY = 'tms_server_url';
  var DEFAULT_SERVER = '__TMS_DEFAULT_SERVER__';   // filled in by prepare-www.mjs (may be empty)
  var APP_VERSION = '__TMS_APP_VERSION__';
  var PUSH_BUILD = '__TMS_PUSH_BUILD__' === 'yes';   // filled in by prepare-www.mjs
  if (DEFAULT_SERVER.indexOf('__TMS_') === 0) DEFAULT_SERVER = '';
  if (APP_VERSION.indexOf('__TMS_') === 0) APP_VERSION = 'dev';

  var CAP = window.Capacitor;
  var isNative = !!(CAP && typeof CAP.isNativePlatform === 'function' && CAP.isNativePlatform());
  function plugin(name){ return (CAP && CAP.Plugins && CAP.Plugins[name]) || null; }

  function cleanUrl(u){ return String(u || '').trim().replace(/\/+$/, ''); }
  function getServer(){
    var s = '';
    try { s = localStorage.getItem(SERVER_KEY) || ''; } catch (e) {}
    return cleanUrl(s || DEFAULT_SERVER);
  }
  function setServer(u){ try { localStorage.setItem(SERVER_KEY, cleanUrl(u)); } catch (e) {} }

  // Read by API_BASE_URL in index.html, ADMIN/js/core.js and USER/js/core.js.
  window.TMS_API_BASE = getServer();
  window.TMS_APP = { isNative: isNative, version: APP_VERSION, getServer: getServer, setServer: setServer,
                     pushToken: null, takePushOpen: takePushOpen };
  document.documentElement.classList.add('in-app');

  var path = location.pathname;
  var inSubApp = /\/(ADMIN|USER)\//.test(path);
  var onLogin = !inSubApp;

  // Inside Admin/Tenant without a server (e.g. data cleared) → back to login to connect.
  if (inSubApp && !window.TMS_API_BASE){ location.replace('../index.html'); return; }

  /* ---------------- 1. Connect to server ---------------- */
  var CONNECT_CSS = '' +
    '#tmsConnect{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;' +
      'padding-top:max(24px,env(safe-area-inset-top));background:#F8FAFC;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0F172A}' +
    '#tmsConnect .box{width:100%;max-width:400px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;box-shadow:0 16px 40px rgba(15,23,42,.12);padding:28px 24px}' +
    '#tmsConnect .mark{width:44px;height:44px;border-radius:12px;background:#4F46E5;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:20px;margin-bottom:16px}' +
    '#tmsConnect h1{font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-weight:700;font-size:21px;margin:0 0 6px;letter-spacing:-.01em}' +
    '#tmsConnect p{margin:0 0 18px;color:#64748B;font-size:14px;line-height:1.5}' +
    '#tmsConnect label{display:block;font-size:13px;font-weight:600;color:#334155;margin-bottom:6px}' +
    '#tmsConnect input{width:100%;box-sizing:border-box;height:46px;padding:0 14px;border:1px solid #E2E8F0;border-radius:10px;font-size:16px;color:#0F172A;background:#fff}' +
    '#tmsConnect input:focus{outline:none;border-color:#4F46E5;box-shadow:0 0 0 3px rgba(79,70,229,.18)}' +
    '#tmsConnect .hint{font-size:12.5px;color:#64748B;margin-top:6px}' +
    '#tmsConnect .err{display:none;background:#FEF2F2;color:#B91C1C;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-top:12px}' +
    '#tmsConnect .ok{display:none;background:#ECFDF5;color:#047857;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-top:12px}' +
    '#tmsConnect button{width:100%;height:46px;margin-top:16px;border:none;border-radius:10px;background:#4F46E5;color:#fff;font-size:15px;font-weight:600}' +
    '#tmsConnect button:disabled{opacity:.6}' +
    '#tmsConnect .cancel{background:transparent;color:#475569;margin-top:6px}' +
    '#tmsConnect .ver{text-align:center;font-size:11.5px;color:#94A3B8;margin-top:14px}' +
    '@media (prefers-color-scheme:dark){#tmsConnect{background:#0B1120;color:#E5E7EB}#tmsConnect .box{background:#111827;border-color:#253045}' +
      '#tmsConnect input{background:#0F172A;border-color:#253045;color:#E5E7EB}#tmsConnect label{color:#CBD5E1}#tmsConnect p,#tmsConnect .hint{color:#94A3B8}' +
      '#tmsConnect .err{background:#2B0C0C;color:#F87171}#tmsConnect .ok{background:#052E22;color:#34D399}#tmsConnect .cancel{color:#CBD5E1}}' +
    '.tms-server-line{text-align:center;font-size:12.5px;color:#64748B;margin:14px 0 calc(10px + env(safe-area-inset-bottom))}' +
    '.tms-server-line button{background:none;border:none;color:#4F46E5;font-weight:600;font-size:12.5px;padding:4px}';

  function esc(s){ return String(s).replace(/[&<>"']/g, function (c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }

  function tryServer(base){
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function(){ if (ctrl) ctrl.abort(); }, 10000);
    return fetch(base + '/api/settings/public', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r){ clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j){ if (!j || typeof j !== 'object' || !('app_name' in j)) throw new Error('not this app'); return j; })
      .catch(function (e){ clearTimeout(timer); throw e; });
  }

  function showConnect(canCancel){
    if (document.getElementById('tmsConnect')) return;
    if (!document.getElementById('tmsConnectCss')){
      var st = document.createElement('style'); st.id = 'tmsConnectCss'; st.textContent = CONNECT_CSS; document.head.appendChild(st);
    }
    var cur = getServer();
    var wrap = document.createElement('div');
    wrap.id = 'tmsConnect';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-labelledby', 'tmsConnectTitle');
    wrap.innerHTML =
      '<form class="box" novalidate>' +
        '<div class="mark" aria-hidden="true">S</div>' +
        '<h1 id="tmsConnectTitle">Connect to your server</h1>' +
        '<p>Enter the address you open the shop management website with. You only do this once. · सर्व्हरचा पत्ता एकदाच टाका.</p>' +
        '<label for="tmsServerInput">Server address</label>' +
        '<input id="tmsServerInput" type="url" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" placeholder="https://your-domain.com" value="' + esc(cur) + '">' +
        '<div class="hint">Example: https://rent.mybusiness.in or http://192.168.1.20:8000</div>' +
        '<div class="err" id="tmsConnectErr" role="alert"></div>' +
        '<div class="ok" id="tmsConnectOk" role="status"></div>' +
        '<button type="submit" id="tmsConnectBtn">Connect</button>' +
        (canCancel ? '<button type="button" class="cancel" id="tmsConnectCancel">Cancel</button>' : '') +
        '<div class="ver">App version ' + esc(APP_VERSION) + '</div>' +
      '</form>';
    document.body.appendChild(wrap);
    var input = wrap.querySelector('#tmsServerInput'), btn = wrap.querySelector('#tmsConnectBtn');
    var err = wrap.querySelector('#tmsConnectErr'), ok = wrap.querySelector('#tmsConnectOk');
    if (canCancel) wrap.querySelector('#tmsConnectCancel').addEventListener('click', function(){ wrap.remove(); });
    setTimeout(function(){ try { input.focus(); } catch (e) {} }, 50);

    wrap.querySelector('form').addEventListener('submit', function (e){
      e.preventDefault();
      err.style.display = 'none'; ok.style.display = 'none';
      var raw = cleanUrl(input.value);
      if (!raw){ err.textContent = 'Enter the server address.'; err.style.display = 'block'; return; }
      var hasScheme = /^https?:\/\//i.test(raw);
      var candidates = hasScheme ? [raw] : ['https://' + raw, 'http://' + raw];
      btn.disabled = true; btn.textContent = 'Checking…';
      (function next(i){
        if (i >= candidates.length){
          btn.disabled = false; btn.textContent = 'Connect';
          err.textContent = 'Could not reach the app at this address. Check the address and that the phone has internet (or is on the same Wi-Fi for a local address).';
          err.style.display = 'block';
          return;
        }
        tryServer(candidates[i]).then(function (info){
          setServer(candidates[i]);
          ok.textContent = 'Connected to ' + (info.app_name || 'the server') + '.';
          ok.style.display = 'block';
          btn.textContent = 'Opening…';
          setTimeout(function(){ location.reload(); }, 500);
        }).catch(function(){ next(i + 1); });
      })(0);
    });
  }

  function addServerLine(){
    if (!onLogin || document.querySelector('.tms-server-line')) return;
    if (!document.getElementById('tmsConnectCss')){
      var st = document.createElement('style'); st.id = 'tmsConnectCss'; st.textContent = CONNECT_CSS; document.head.appendChild(st);
    }
    var host = getServer().replace(/^https?:\/\//, '');
    var line = document.createElement('div');
    line.className = 'tms-server-line';
    line.innerHTML = 'Server: ' + esc(host) + ' · <button type="button">Change</button>';
    line.querySelector('button').addEventListener('click', function(){ showConnect(true); });
    (document.querySelector('.login-card') || document.body).appendChild(line);
  }

  /* ---------------- 2. Android back button ---------------- */
  function handleBack(canGoBack){
    var menu = document.getElementById('shopMenu');
    if (menu){ menu.remove(); return; }
    var connect = document.getElementById('tmsConnect');
    if (connect && document.getElementById('tmsConnectCancel')){ connect.remove(); return; }
    var modal = document.getElementById('modalOverlay');
    if (modal && modal.classList.contains('show')){
      if (typeof window.closeModal === 'function') window.closeModal(); else modal.classList.remove('show');
      return;
    }
    var drawer = document.getElementById('shopDrawerOverlay');
    if (drawer && drawer.classList.contains('show') && typeof window.closeShopDrawer === 'function'){ window.closeShopDrawer(); return; }
    var sidebar = document.getElementById('sidebar');
    if (sidebar && sidebar.classList.contains('open')){
      var scrim = document.getElementById('sidebarScrim'); if (scrim) scrim.click(); else sidebar.classList.remove('open');
      return;
    }
    // Admin: go to Dashboard first; Tenant: go to Home first.
    try {
      // state / tp are top-level consts of the page scripts: visible by name, not on window.
      var adminState = (typeof state !== 'undefined') ? state : null;
      var tenantState = (typeof tp !== 'undefined') ? tp : null;
      if (typeof window.navigateTo === 'function' && adminState && adminState.view && adminState.view !== 'dashboard'){ window.navigateTo('dashboard'); return; }
      if (typeof window.switchTab === 'function' && tenantState && tenantState.tab && tenantState.tab !== 'home'){ window.switchTab('home'); return; }
    } catch (e) {}
    var App = plugin('App');
    if (App && App.minimizeApp) App.minimizeApp(); else if (canGoBack) history.back();
  }

  /* ---------------- 3. Files → share sheet ---------------- */
  var EXT = { 'application/pdf':'pdf', 'text/csv':'csv', 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx', 'application/vnd.ms-excel':'xls', 'text/plain':'txt' };
  function safeName(name, type){
    var n = String(name || '').replace(/[\\/:*?"<>|]+/g, '_').trim();
    var base = (type || '').split(';')[0];
    if (!n) n = 'file-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (!/\.[a-z0-9]{2,5}$/i.test(n) && EXT[base]) n += '.' + EXT[base];
    return n;
  }
  function blobToBase64(blob){
    return new Promise(function (res, rej){
      var r = new FileReader();
      r.onload = function(){ var s = String(r.result); res(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function(){ rej(r.error); };
      r.readAsDataURL(blob);
    });
  }
  function notify(msg, type){
    if (typeof window.showToast === 'function'){ try { window.showToast(msg, type); return; } catch (e) {} }
    try { console.log(msg); } catch (e) {}
  }
  function shareBlob(blob, name){
    var FS = plugin('Filesystem'), Share = plugin('Share');
    if (!FS || !Share){ notify('This file can\u2019t be opened on this phone.', 'error'); return Promise.resolve(); }
    var fileName = safeName(name, blob.type);
    return blobToBase64(blob)
      .then(function (data){ return FS.writeFile({ path: fileName, data: data, directory: 'CACHE' }); })
      .then(function (w){ return Share.share({ title: fileName, dialogTitle: 'Save or share ' + fileName, files: [w.uri] }); })
      .catch(function (e){
        var m = String((e && (e.message || e.errorMessage)) || e || '');
        if (/cancel/i.test(m)) return;   // user closed the share sheet
        notify('Could not open the file: ' + m, 'error');
      });
  }
  function shareUrl(url, name){
    return fetch(url).then(function (r){ return r.blob(); }).then(function (b){ return shareBlob(b, name); })
      .catch(function (e){ notify('Could not open the file: ' + (e && e.message || e), 'error'); });
  }
  window.TMS_APP.shareBlob = shareBlob;

  function installFileHooks(){
    // <a download href="blob:..."> clicked from code: a.click()
    var origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(){
      var href = this.getAttribute('href') || '';
      if (/^(blob|data):/i.test(href)){ shareUrl(href, this.getAttribute('download') || ''); return; }
      return origClick.apply(this, arguments);
    };
    // ...or a.dispatchEvent(new MouseEvent('click')) (FileSaver style)
    var origDispatch = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function(ev){
      if (ev && ev.type === 'click' && this instanceof HTMLAnchorElement){
        var href = this.getAttribute('href') || '';
        if (/^(blob|data):/i.test(href)){ shareUrl(href, this.getAttribute('download') || ''); return false; }
      }
      return origDispatch.apply(this, arguments);
    };
    // ...or a real tap on such a link
    document.addEventListener('click', function (e){
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (/^(blob|data):/i.test(href)){ e.preventDefault(); shareUrl(href, a.getAttribute('download') || ''); }
    }, true);
    // window.open('') then tab.location.href = blobUrl (agreement / photo "View"),
    // window.open(blobUrl), or window.open('https://…') for an outside page.
    var origOpen = window.open;
    window.open = function(url){
      url = url ? String(url) : '';
      if (!url || /^(blob|data):/i.test(url)){
        if (url) shareUrl(url, '');
        var fake = { closed: false, close: function(){ this.closed = true; }, focus: function(){}, document: { write: function(){}, close: function(){} } };
        fake.location = {};
        Object.defineProperty(fake.location, 'href', { set: function(u){ if (u && !fake.closed) shareUrl(String(u), ''); }, get: function(){ return ''; } });
        return fake;
      }
      if (/^https?:\/\//i.test(url) || /^(mailto|tel|upi|whatsapp|intent):/i.test(url)){
        // The app hands outside addresses to the phone (browser, WhatsApp, UPI app).
        location.href = url;
        return null;
      }
      return origOpen.apply(window, arguments);
    };
    // jsPDF's doc.save()
    function patchJsPdf(){
      var J = window.jspdf && window.jspdf.jsPDF;
      if (!J || !J.API || J.API.__tmsPatched) return;
      J.API.save = function(name){ try { shareBlob(this.output('blob'), name || 'document.pdf'); } catch (e) { notify('Could not create the PDF', 'error'); } return this; };
      J.API.__tmsPatched = true;
    }
    window.addEventListener('load', patchJsPdf);
    document.addEventListener('click', patchJsPdf, true);
  }

  /* ---------------- 4. Status bar follows the theme ---------------- */
  function syncBars(){
    var SB = plugin('SystemBars');
    if (!SB || !SB.setStyle) return;
    var t = document.documentElement.getAttribute('data-theme');
    var dark = t ? t === 'dark' : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    try { SB.setStyle({ style: dark ? 'DARK' : 'LIGHT' }); } catch (e) {}
  }

  /* ---------------- 5. Phone notifications ---------------- */
  var PUSH_OPEN_KEY = 'tms_push_open';
  // What a tapped notification asked to open; read once by the Admin / Tenant page.
  function takePushOpen(){
    var v = null;
    try { v = JSON.parse(localStorage.getItem(PUSH_OPEN_KEY) || 'null'); localStorage.removeItem(PUSH_OPEN_KEY); } catch (e) {}
    if (v && v.at && Date.now() - v.at > 10 * 60 * 1000) v = null;     // stale
    return v;
  }
  function sendTokenToServer(token){
    var auth = null;
    try { auth = localStorage.getItem('tms_token'); } catch (e) {}
    if (!auth || !getServer()) return;
    var lang = 'mr';
    try { lang = localStorage.getItem('tms_lang') || (/\/ADMIN\//.test(path) ? 'en' : 'mr'); } catch (e) {}
    fetch(getServer() + '/api/me/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + auth },
      body: JSON.stringify({ token: token, platform: 'android', app_version: String(APP_VERSION).slice(0, 20),
                             language: lang === 'en' ? 'en' : 'mr' }),
    }).catch(function(){});
  }
  function setupPush(){
    var P = plugin('PushNotifications');
    if (!P || !PUSH_BUILD) return;
    try { window.TMS_APP.pushToken = localStorage.getItem('tms_push_token') || null; } catch (e) {}
    P.addListener('registration', function (t){
      window.TMS_APP.pushToken = t.value;
      try { localStorage.setItem('tms_push_token', t.value); } catch (e) {}
      sendTokenToServer(t.value);
    });
    P.addListener('registrationError', function (e){ console.warn('Push registration failed', e); });
    // Arrived while the app is open: refresh the 🔔 and show a short message.
    P.addListener('pushNotificationReceived', function (n){
      window.dispatchEvent(new CustomEvent('tms:push', { detail: n }));
      if (n && n.title && typeof window.showToast === 'function'){
        try { window.showToast(n.title + (n.body ? ' — ' + n.body : ''), 'default'); } catch (e) {}
      }
    });
    // Tapped in the phone's notification list.
    P.addListener('pushNotificationActionPerformed', function (a){
      var d = (a && a.notification && a.notification.data) || {};
      var open = { link: d.link || '', id: d.notification_id || '', at: Date.now() };
      try { localStorage.setItem(PUSH_OPEN_KEY, JSON.stringify(open)); } catch (e) {}
      window.dispatchEvent(new CustomEvent('tms:push-open', { detail: open }));
    });
    if (!inSubApp) return;              // only ask after sign-in, on the Admin / Tenant pages
    try {
      if (P.createChannel) P.createChannel({ id: 'general', name: 'Notifications', description: 'Bills, payments and reminders',
                                             importance: 4, visibility: 1, vibration: true }).catch(function(){});
    } catch (e) {}
    P.checkPermissions().then(function (p){
      return p.receive === 'prompt' || p.receive === 'prompt-with-rationale' ? P.requestPermissions() : p;
    }).then(function (p){
      if (p.receive === 'granted') return P.register();
    }).catch(function (e){ console.warn('Push permission', e); });
  }

  /* ---------------- 6. New version notice ---------------- */
  var SKIP_KEY = 'tms_update_skip';
  function newer(a, b){
    var pa = String(a || '').split('.'), pb = String(b || '').split('.');
    for (var i = 0; i < Math.max(pa.length, pb.length); i++){
      var x = parseInt(pa[i], 10) || 0, y = parseInt(pb[i], 10) || 0;
      if (x !== y) return x > y;
    }
    return false;
  }
  function checkForUpdate(){
    if (!inSubApp || APP_VERSION === 'dev' || !getServer()) return;
    fetch(getServer() + '/api/app/latest', { cache: 'no-store' })
      .then(function (r){ return r.ok ? r.json() : null; })
      .then(function (a){
        if (!a || !a.available || !a.url || !newer(a.version, APP_VERSION)) return;
        var skip = null;
        try { skip = JSON.parse(localStorage.getItem(SKIP_KEY) || 'null'); } catch (e) {}
        if (skip && skip.v === a.version && skip.until > Date.now()) return;
        showUpdateBanner(a);
      }).catch(function(){});
  }
  function showUpdateBanner(a){
    if (document.getElementById('tmsUpdate')) return;
    var lang = 'mr';
    try { lang = localStorage.getItem('tms_lang') || (/\/ADMIN\//.test(path) ? 'en' : 'mr'); } catch (e) {}
    var en = lang === 'en';
    var css = document.createElement('style');
    css.textContent = '#tmsUpdate{position:fixed;left:10px;right:10px;top:calc(8px + env(safe-area-inset-top));z-index:9990;' +
      'display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#1E1B4B;color:#fff;' +
      'box-shadow:0 10px 30px rgba(15,23,42,.35);font:14px/1.35 Inter,system-ui,sans-serif}' +
      '#tmsUpdate .t{flex:1;min-width:0}#tmsUpdate .t b{display:block;font-size:14px}#tmsUpdate .t span{font-size:12px;opacity:.8}' +
      '#tmsUpdate button{border:0;border-radius:8px;padding:8px 12px;font-weight:600;font-size:13px}' +
      '#tmsUpdate .go{background:#fff;color:#1E1B4B}#tmsUpdate .no{background:transparent;color:#fff;opacity:.8}';
    document.head.appendChild(css);
    var el = document.createElement('div');
    el.id = 'tmsUpdate';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="t"><b>' + (en ? 'New app version ' : 'नवीन app version ') + esc(a.version) + '</b>' +
      '<span>' + (en ? 'You have ' : 'तुमच्याकडे ') + esc(APP_VERSION) + (en ? ' · your data stays' : ' · तुमची माहिती तशीच राहील') + '</span></div>' +
      '<button type="button" class="go">' + (en ? 'Update' : 'Update करा') + '</button>' +
      '<button type="button" class="no" aria-label="Later">' + (en ? 'Later' : 'नंतर') + '</button>';
    document.body.appendChild(el);
    el.querySelector('.go').addEventListener('click', function (){
      location.href = a.url;          // outside address → the phone's browser downloads the APK
      el.remove();
    });
    el.querySelector('.no').addEventListener('click', function (){
      try { localStorage.setItem(SKIP_KEY, JSON.stringify({ v: a.version, until: Date.now() + 3 * 86400000 })); } catch (e) {}
      el.remove();
    });
  }

  /* ---------------- start ---------------- */
  if (isNative) installFileHooks();
  function onReady(){
    if (onLogin){
      if (!getServer()) showConnect(false); else addServerLine();
    }
    if (isNative){
      syncBars();
      try { new MutationObserver(syncBars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); } catch (e) {}
      var App = plugin('App');
      if (App && App.addListener) App.addListener('backButton', function (ev){ handleBack(ev && ev.canGoBack); });
      try { setupPush(); } catch (e) { console.warn('Push setup failed', e); }
      setTimeout(checkForUpdate, 2500);
      var Splash = plugin('SplashScreen');
      if (Splash && Splash.hide) setTimeout(function(){ try { Splash.hide(); } catch (e) {} }, 150);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady); else onReady();
})();

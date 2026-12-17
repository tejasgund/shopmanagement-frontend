/* ================================================================
   ADMIN/js/theme.js — light / dark mode switch + Ctrl+K search.
   The saved theme is applied before paint by a small script in
   index.html <head>; this file only wires the toggle button.
   ================================================================ */
(function () {
  var KEY = 'tms_admin_theme';
  var root = document.documentElement;
  var btn = document.getElementById('themeToggleBtn');

  function current() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function syncLabel() {
    if (!btn) return;
    var next = current() === 'dark' ? 'light' : 'dark';
    btn.setAttribute('aria-label', 'Switch to ' + next + ' mode');
    btn.title = 'Switch to ' + next + ' mode';
  }
  function setTheme(t) {
    root.setAttribute('data-theme', t);
    try { localStorage.setItem(KEY, t); } catch (e) { /* private mode: still switches for this visit */ }
    syncLabel();
  }

  if (btn) btn.addEventListener('click', function () { setTheme(current() === 'dark' ? 'light' : 'dark'); });
  syncLabel();

  // Follow the computer's setting only while the user has not picked one.
  try {
    var mq = window.matchMedia && matchMedia('(prefers-color-scheme: dark)');
    if (mq && mq.addEventListener) mq.addEventListener('change', function (e) {
      var saved = null; try { saved = localStorage.getItem(KEY); } catch (err) {}
      if (!saved) { root.setAttribute('data-theme', e.matches ? 'dark' : 'light'); syncLabel(); }
    });
  } catch (e) {}

  // Ctrl+K / Cmd+K focuses the global search box.
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      var input = document.getElementById('globalSearch');
      if (input && input.offsetParent !== null) { e.preventDefault(); input.focus(); input.select(); }
    }
  });
})();

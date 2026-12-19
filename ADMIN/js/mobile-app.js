/* ================================================================
   ADMIN/js/mobile-app.js — Settings → "Android app" card.

   Latest version published by the GitHub build (GET /api/app/latest),
   its download link to copy and send to tenants, and on the website a
   Download button. The repository is the Branding setting
   "Android app: GitHub repository".
   ================================================================ */

async function renderMobileAppCard(){
  const box = document.getElementById('mobileAppCard');
  if (!box) return;
  let a = null;
  try { a = await api('/api/app/latest', { auth: false }); } catch (e) { a = { available: false, reason: e.message }; }
  const inApp = !!(window.TMS_APP && window.TMS_APP.isNative);
  const when = a.published_at ? new Date(a.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  box.innerHTML = `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-pad" style="padding-bottom:6px; display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; align-items:center;">
      <h3 style="font-size:15.5px; margin:0;">Android app · मोबाईल app</h3>
      ${a.available ? `<span class="pill fin-pill st-paid"><span class="pill-dot"></span>Latest v${escapeHtml(a.version)}</span>` : ''}
    </div>
    <div class="card-pad" style="padding-top:8px;">
      ${a.available ? `
        <div class="fin-muted" style="font-size:13px; margin-bottom:10px;">Published ${escapeHtml(when)}${a.size_mb ? ` · ${a.size_mb} MB` : ''}${inApp && window.TMS_APP.version ? ` · this phone has v${escapeHtml(window.TMS_APP.version)}` : ''}.
          Tenants see a <strong>Download app</strong> button on the sign-in page and in their ⋮ menu; people using the app get a “new version” notice.</div>
        <div class="wa-copy" style="margin-bottom:10px;"><code id="appLink">${escapeHtml(a.url)}</code>
          <button type="button" class="btn btn-ghost btn-sm" id="appCopy">Copy link</button></div>
        <div class="wa-actions" style="margin:0;">
          ${!inApp ? `<a class="btn btn-primary" href="${escapeHtml(a.url)}" rel="noopener">Download APK</a>` : `<button type="button" class="btn btn-primary" id="appOpen">Download APK</button>`}
          <a class="btn btn-ghost" href="${escapeHtml(a.page_url)}" target="_blank" rel="noopener">Release page</a>
        </div>`
      : `<div class="fin-muted" style="font-size:13px;">No app to download yet (${escapeHtml(a.reason || 'not published')}).
          A signed build of the frontend on GitHub publishes it automatically; the repository is set under Branding → “Android app: GitHub repository”.</div>`}
    </div>
  </div>`;
  document.getElementById('appCopy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(a.url); showToast('Link copied', 'success'); }
    catch (e) { showToast('Copy failed — select the link and copy it', 'error'); }
  });
  document.getElementById('appOpen')?.addEventListener('click', () => window.open(a.url, '_blank'));
}

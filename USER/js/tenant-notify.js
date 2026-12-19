/* ================================================================
   USER/js/tenant-notify.js — the tenant's 🔔

   • Bell in the header with the unread count (checked every minute,
     when the screen comes back into view, and when the Android app
     receives a push while open).
   • Tapping it opens a sheet with the notifications, newest first,
     in the tenant's language; tapping one opens the right tab.
   • Latest unread announcement from the office shows as a card on Home.
   • "Notifications" choices in the ⋮ sheet: reminder pop-ups on the
     phone and WhatsApp reminders (bills and receipts always come).

   Backend: routers/inbox.py (/api/me/...).
   ================================================================ */

const tpn = { unread: 0, latestId: 0, items: [], hasMore: false, prefs: null, announcement: null };
const TPN_TAB = { bills: 'bills', payments: 'payments', meter: 'meter', home: 'home', documents: 'home' };

function tpnTitle(n){ return getLang() === 'en' ? n.title_en : n.title_mr; }
function tpnBody(n){ return getLang() === 'en' ? n.body_en : n.body_mr; }

function tpnAgo(iso){
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const en = getLang() === 'en';
  if (s < 60) return en ? 'just now' : 'आत्ताच';
  if (s < 3600) return en ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 60)} मिनिटांपूर्वी`;
  if (s < 86400) return en ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 3600)} तासांपूर्वी`;
  if (s < 7 * 86400) return en ? `${Math.floor(s / 86400)} d ago` : `${Math.floor(s / 86400)} दिवसांपूर्वी`;
  return dateFmt(iso);
}

function tpnBadge(){
  const b = document.getElementById('tenantBellCount');
  if (!b) return;
  b.textContent = tpn.unread > 99 ? '99+' : String(tpn.unread);
  b.style.display = tpn.unread > 0 ? 'flex' : 'none';
}

async function tpnPoll(){
  if (document.hidden || !state.token) return;
  try {
    const r = await api('/api/me/notifications/unread-count');
    const fresh = tpn.latestId && r.latest_id > tpn.latestId;
    tpn.unread = r.unread; tpn.latestId = r.latest_id;
    tpnBadge();
    if (fresh){
      document.getElementById('tenantBellBtn')?.classList.add('tp-bell-ring');
      setTimeout(() => document.getElementById('tenantBellBtn')?.classList.remove('tp-bell-ring'), 1200);
      await tpnLoadAnnouncement();
      if (tp.tab === 'home' && !document.getElementById('modalOverlay')?.classList.contains('show')) switchTab('home');
    }
  } catch (e) { /* offline: next minute */ }
}

/* The newest unread announcement, shown on Home until read. */
async function tpnLoadAnnouncement(){
  try {
    const r = await api('/api/me/notifications?unread_only=true&limit=20');
    tpn.unread = r.unread; tpnBadge();
    tpn.announcement = (r.items || []).find(n => n.event_key === 'announcement') || null;
    if (r.items && r.items[0]) tpn.latestId = Math.max(tpn.latestId, r.items[0].id);
  } catch (e) { tpn.announcement = null; }
}

function homeAnnouncementHtml(){
  const a = tpn.announcement;
  if (!a) return '';
  return `
  <div class="tp-ann" id="tpAnn">
    <div class="tp-ann-icon" aria-hidden="true">📢</div>
    <div class="tp-ann-text">
      <div class="tp-ann-label">${t('nt.fromOffice')} · ${escapeHtml(tpnAgo(a.created_at))}</div>
      <div class="tp-ann-title">${escapeHtml(tpnTitle(a))}</div>
      <div class="tp-ann-body">${escapeHtml(tpnBody(a))}</div>
    </div>
    <button type="button" class="tp-ann-close" id="tpAnnDone" aria-label="${t('nt.gotIt')}">${t('nt.gotIt')}</button>
  </div>`;
}

function attachAnnouncementHandlers(){
  document.getElementById('tpAnnDone')?.addEventListener('click', async () => {
    const a = tpn.announcement;
    if (!a) return;
    tpn.announcement = null;
    document.getElementById('tpAnn')?.remove();
    try {
      const r = await api(`/api/me/notifications/${a.id}/read`, { method: 'POST' });
      tpn.unread = r.unread; tpnBadge();
      await tpnLoadAnnouncement();
      if (tpn.announcement && tp.tab === 'home') switchTab('home');
    } catch (e) { /* ignore */ }
  });
}

/* ---------------- the sheet ---------------- */
function tpnItemHtml(n){
  const ann = n.event_key === 'announcement';
  return `<button type="button" class="tp-nt-item ${n.read ? '' : 'unread'} ${ann ? 'ann' : ''}" data-nt-id="${n.id}">
    <span class="tp-nt-dot"></span>
    <span class="tp-nt-text">
      <span class="tp-nt-title">${ann ? '📢 ' : ''}${escapeHtml(tpnTitle(n))}</span>
      <span class="tp-nt-body ${ann ? 'full' : ''}">${escapeHtml(tpnBody(n))}</span>
      <span class="tp-nt-time">${escapeHtml(tpnAgo(n.created_at))}</span>
    </span>
  </button>`;
}

function tpnListHtml(){
  if (!tpn.items.length){
    return `<div class="tp-nt-empty"><div class="tp-nt-empty-icon">🔔</div><div>${t('nt.empty')}</div><div class="tp-sheet-hint">${t('nt.emptySub')}</div></div>`;
  }
  return tpn.items.map(tpnItemHtml).join('') +
    (tpn.hasMore ? `<button type="button" class="tp-btn tp-btn-ghost tp-btn-block" id="tpNtMore">${t('nt.older')}</button>` : '');
}

async function openNotificationsSheet(){
  openModal(t('nt.title'), `<div class="tp-nt-list" id="tpNtList">${tpLoadingHtml ? tpLoadingHtml() : ''}</div>`,
    `<button class="tp-btn tp-btn-ghost" id="tpNtReadAll">${t('nt.readAll')}</button>
     <button class="tp-btn tp-btn-primary" id="tpNtClose">${t('common.close')}</button>`);
  document.getElementById('tpNtClose').addEventListener('click', closeModal);
  document.getElementById('tpNtReadAll').addEventListener('click', async () => {
    try {
      await api('/api/me/notifications/read-all', { method: 'POST' });
      tpn.items.forEach(i => { i.read = true; }); tpn.unread = 0; tpn.announcement = null; tpnBadge();
      tpnDrawList();
      if (tp.tab === 'home') switchTab('home');
    } catch (err) { showToast(err.message, 'error'); }
  });
  await tpnLoadPage(false);
}

async function tpnLoadPage(more){
  try {
    const qs = new URLSearchParams({ limit: 25 });
    if (more && tpn.items.length) qs.set('before_id', tpn.items[tpn.items.length - 1].id);
    const r = await api(`/api/me/notifications?${qs}`);
    tpn.items = more ? tpn.items.concat(r.items) : r.items;
    tpn.hasMore = r.has_more; tpn.unread = r.unread; tpnBadge();
    tpnDrawList();
  } catch (err) {
    const list = document.getElementById('tpNtList');
    if (list) list.innerHTML = `<div class="tp-error-msg">${escapeHtml(err.message)}</div>`;
  }
}

function tpnDrawList(){
  const list = document.getElementById('tpNtList');
  if (!list) return;
  list.innerHTML = tpnListHtml();
  list.querySelectorAll('[data-nt-id]').forEach(b => b.addEventListener('click', () => tpnOpen(+b.dataset.ntId)));
  document.getElementById('tpNtMore')?.addEventListener('click', () => tpnLoadPage(true));
}

async function tpnOpen(id){
  const n = tpn.items.find(i => i.id === id);
  if (!n) return;
  if (!n.read){
    n.read = true; tpn.unread = Math.max(0, tpn.unread - 1); tpnBadge();
    if (tpn.announcement && tpn.announcement.id === id) tpn.announcement = null;
    api(`/api/me/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
  }
  if (n.event_key === 'announcement'){ tpnDrawList(); return; }   // the full text is already in the list
  closeModal();
  const tab = TPN_TAB[n.link] || 'home';
  if (tab === 'meter' && !tp.meters.length) switchTab('home');
  else switchTab(tab);
}

/* A push tapped in the Android app opens the portal with ?nt=<id>&link=<tab>. */
function tpnHandleLaunchLink(){
  const p = new URLSearchParams(location.search);
  const fromApp = window.TMS_APP?.takePushOpen?.();
  const link = p.get('link') || fromApp?.link, id = p.get('nt') || fromApp?.id;
  if (!link && !id) return;
  if (id) api(`/api/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }).then(r => { tpn.unread = r.unread; tpnBadge(); }).catch(() => {});
  history.replaceState(null, '', location.pathname);
  if (link === 'inbox') openNotificationsSheet();
  else if (TPN_TAB[link]) switchTab(TPN_TAB[link]);
}

/* ---------------- choices in the ⋮ sheet ---------------- */
async function tpnLoadPrefs(){
  try { tpn.prefs = await api('/api/me/notification-prefs'); } catch (e) { tpn.prefs = null; }
  return tpn.prefs;
}

function tpnPrefsHtml(){
  const p = tpn.prefs;
  if (!p || (!p.push_available && !p.whatsapp_available)) return '';
  return `
    <div class="tp-sheet-sub">${t('nt.prefs')}</div>
    ${p.push_available ? `
    <label class="tp-toggle"><span><strong>${t('nt.prefPush')}</strong><span class="tp-sheet-hint">${t('nt.prefPushSub')}</span></span>
      <input type="checkbox" data-nt-pref="reminder_push" ${p.reminder_push ? 'checked' : ''}></label>` : ''}
    ${p.whatsapp_available ? `
    <label class="tp-toggle"><span><strong>${t('nt.prefWa')}</strong><span class="tp-sheet-hint">${t('nt.prefWaSub')}</span></span>
      <input type="checkbox" data-nt-pref="reminder_whatsapp" ${p.reminder_whatsapp ? 'checked' : ''}></label>` : ''}
    <div class="tp-sheet-hint">${t('nt.prefAlways')}</div>`;
}

function attachPrefsHandlers(){
  document.querySelectorAll('[data-nt-pref]').forEach(cb => cb.addEventListener('change', async () => {
    cb.disabled = true;
    try {
      tpn.prefs = await api('/api/me/notification-prefs', { method: 'PUT', body: { [cb.dataset.ntPref]: cb.checked } });
      showToast(t('nt.saved'), 'success');
    } catch (err) { cb.checked = !cb.checked; showToast(err.message, 'error'); }
    finally { cb.disabled = false; }
  }));
}

/* Language picked in the portal = language of the phone notifications. */
function tpnSaveLanguage(lang){
  api('/api/me/notification-prefs', { method: 'PUT', body: { language: lang } }).catch(() => {});
}

function initTenantNotifications(){
  document.getElementById('tenantBellBtn')?.addEventListener('click', openNotificationsSheet);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tpnPoll(); });
  window.addEventListener('tms:push', () => tpnPoll());
  window.addEventListener('tms:push-open', () => { closeModal(); tpnHandleLaunchLink(); });
  setInterval(tpnPoll, 60000);
  tpnPoll();
  tpnLoadPrefs();
}

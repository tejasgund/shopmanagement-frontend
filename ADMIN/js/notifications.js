/* ================================================================
   ADMIN/js/notifications.js — the 🔔 bell in the top bar and the
   "Notifications" screen.

   Bell: unread count (checked every minute and when the tab comes
   back into view), a drop-down list, mark one / all read, and a click
   opens the screen the notification is about.

   Screen, four tabs:
     Rules          every event × channel: 🔔 in-app, 📱 phone, WhatsApp
     Announcements  write a message to all / some tenants, and history
     Phone setup    Firebase key, on/off, test to your own phone, guide
     History        every phone notification sent, with Resend

   Backend: routers/inbox.py (/api/me/...) and routers/notifications.py.
   WhatsApp templates themselves stay on the WhatsApp screen.
   ================================================================ */

const NT_GROUPS = [
  ['instant',      'Sent when it happens',  'घटना झाल्यावर लगेच'],
  ['reminder',     'Reminders',             'ठरलेल्या वेळी आठवण'],
  ['announcement', 'Announcements',         'घोषणा'],
  ['admin',        'Alerts to admins',      'Admin साठी सूचना'],
];
const NT_ADMIN_VIEW = { billing: 'billing', meters: 'meters', whatsapp: 'whatsapp', dashboard: 'dashboard',
                        shops: 'shops', bills: 'billing', payments: 'billing' };
const NT_ICONS = {
  bell: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>',
  phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>',
  wa: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.4 8.4 0 01-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1121 11.5z"/></svg>',
};

function ntAgo(iso){
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ================================================================
   BELL
   ================================================================ */
const ntBell = { open: false, items: [], unread: 0, latestId: 0, hasMore: false, loading: false };

function ntBellBadge(){
  const el = document.getElementById('bellCount');
  const btn = document.getElementById('bellBtn');
  if (!el || !btn) return;
  el.textContent = ntBell.unread > 99 ? '99+' : String(ntBell.unread);
  el.style.display = ntBell.unread > 0 ? 'flex' : 'none';
  btn.setAttribute('aria-label', ntBell.unread ? `Notifications, ${ntBell.unread} unread` : 'Notifications');
  const navBadge = document.getElementById('ntNavBadge');
  if (navBadge){ navBadge.textContent = el.textContent; navBadge.style.display = el.style.display; }
}

async function ntBellPoll(){
  if (document.hidden) return;
  try {
    const r = await api('/api/me/notifications/unread-count');
    const fresh = ntBell.latestId && r.latest_id > ntBell.latestId;
    ntBell.unread = r.unread; ntBell.latestId = r.latest_id;
    ntBellBadge();
    if (fresh){
      document.getElementById('bellBtn')?.classList.add('bell-ring');
      setTimeout(() => document.getElementById('bellBtn')?.classList.remove('bell-ring'), 1200);
      if (ntBell.open) ntBellLoad(false);
    }
  } catch (e) { /* offline: try again next minute */ }
}

async function ntBellLoad(more){
  if (ntBell.loading) return;
  ntBell.loading = true;
  try {
    const qs = new URLSearchParams({ limit: 20 });
    if (more && ntBell.items.length) qs.set('before_id', ntBell.items[ntBell.items.length - 1].id);
    const r = await api(`/api/me/notifications?${qs}`);
    ntBell.items = more ? ntBell.items.concat(r.items) : r.items;
    ntBell.hasMore = r.has_more; ntBell.unread = r.unread;
    if (!more && r.items[0]) ntBell.latestId = Math.max(ntBell.latestId, r.items[0].id);
    ntBellBadge();
    ntBellRender();
  } catch (err) {
    const list = document.getElementById('bellList');
    if (list) list.innerHTML = `<div class="bell-empty">${escapeHtml(err.message)}</div>`;
  } finally { ntBell.loading = false; }
}

function ntBellItemHtml(n){
  return `<button type="button" class="bell-item ${n.read ? '' : 'unread'}" data-bell-id="${n.id}">
    <span class="bell-dot"></span>
    <span class="bell-item-text">
      <span class="bell-item-title">${escapeHtml(n.title_en)}</span>
      <span class="bell-item-body">${escapeHtml(n.body_en)}</span>
      <span class="bell-item-time">${ntAgo(n.created_at)}</span>
    </span>
  </button>`;
}

function ntBellRender(){
  const panel = document.getElementById('bellPanel');
  if (!panel) return;
  panel.innerHTML = `
    <div class="bell-head">
      <strong>Notifications</strong>
      <button type="button" class="btn-link" id="bellReadAll" ${ntBell.unread ? '' : 'disabled'}>Mark all read</button>
    </div>
    <div class="bell-list" id="bellList">
      ${ntBell.items.length ? ntBell.items.map(ntBellItemHtml).join('')
        : `<div class="bell-empty">${NT_ICONS.bell}<div>You're all caught up</div><div class="fin-muted">Payments, readings to review and alerts appear here.</div></div>`}
      ${ntBell.hasMore ? `<button type="button" class="bell-more" id="bellMore">Show older</button>` : ''}
    </div>
    <div class="bell-foot"><button type="button" class="btn-link" id="bellSettings">Notification settings</button></div>`;
  panel.querySelectorAll('[data-bell-id]').forEach(b => b.addEventListener('click', () => ntBellOpenItem(+b.dataset.bellId)));
  document.getElementById('bellReadAll')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await api('/api/me/notifications/read-all', { method: 'POST' });
      ntBell.items.forEach(i => { i.read = true; }); ntBell.unread = 0; ntBellBadge(); ntBellRender();
    } catch (err) { showToast(err.message, 'error'); }
  });
  document.getElementById('bellMore')?.addEventListener('click', (e) => { e.stopPropagation(); ntBellLoad(true); });
  document.getElementById('bellSettings')?.addEventListener('click', () => { ntBellClose(); navigateTo('notifications'); });
}

async function ntBellOpenItem(id){
  const n = ntBell.items.find(i => i.id === id);
  if (!n) return;
  if (!n.read){
    n.read = true; ntBell.unread = Math.max(0, ntBell.unread - 1); ntBellBadge();
    api(`/api/me/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
  }
  ntBellClose();
  const view = NT_ADMIN_VIEW[n.link];
  if (view) navigateTo(view);
}

function ntBellToggle(){
  ntBell.open ? ntBellClose() : ntBellOpen();
}
function ntBellOpen(){
  const panel = document.getElementById('bellPanel');
  if (!panel) return;
  ntBell.open = true;
  panel.classList.add('show');
  document.getElementById('bellBtn')?.setAttribute('aria-expanded', 'true');
  if (!ntBell.items.length) panel.innerHTML = `<div class="bell-head"><strong>Notifications</strong></div><div class="bell-list" id="bellList">${finLoadingHtml()}</div>`;
  else ntBellRender();
  ntBellLoad(false);
}
function ntBellClose(){
  ntBell.open = false;
  document.getElementById('bellPanel')?.classList.remove('show');
  document.getElementById('bellBtn')?.setAttribute('aria-expanded', 'false');
}

(function initBell(){
  const btn = document.getElementById('bellBtn');
  if (!btn) return;
  btn.addEventListener('click', (e) => { e.stopPropagation(); ntBellToggle(); });
  document.getElementById('bellPanel')?.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => { if (ntBell.open) ntBellClose(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ntBell.open) ntBellClose(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ntBellPoll(); });
  window.addEventListener('tms:push', () => ntBellPoll());     // the Android app got a push while open
  // A notification tapped on the phone: open its screen (now, or once this page has loaded).
  const openFromPush = (o) => {
    if (!o) return;
    if (o.id) api(`/api/me/notifications/${encodeURIComponent(o.id)}/read`, { method: 'POST' }).then(() => ntBellPoll()).catch(() => {});
    const view = NT_ADMIN_VIEW[o.link];
    if (view) setTimeout(() => navigateTo(view), 300); else ntBellOpen();
  };
  window.addEventListener('tms:push-open', () => openFromPush(window.TMS_APP?.takePushOpen?.()));
  openFromPush(window.TMS_APP?.takePushOpen?.());
  ntBellPoll();
  setInterval(ntBellPoll, 60000);
})();

/* ================================================================
   SCREEN
   ================================================================ */
function ntState(){
  if (!state.nt) state.nt = { tab: 'rules', events: null, push: null, settings: null, ann: null,
                              hist: null, histPage: 1, histStatus: '',
                              form: { title: '', body: '', audience: 'all', complex_ids: [], user_ids: [], push: true, whatsapp: false } };
  return state.nt;
}

async function notificationsView(){
  const s = ntState();
  return `
  <div class="fin-head">
    <div class="fin-tabs" role="tablist">
      ${[['rules','Rules · नियम'],['announce','Announcements · घोषणा'],['phone','Phone setup · मोबाईल'],['history','History · इतिहास']].map(([k, l]) =>
        `<button type="button" class="fin-tab ${s.tab===k?'active':''}" data-nt-tab="${k}">${l}</button>`).join('')}
    </div>
    <div id="ntStatusChip"></div>
  </div>
  <div id="ntBody"></div>`;
}

function attachNotificationsHandlers(){
  const s = ntState();
  document.querySelectorAll('[data-nt-tab]').forEach(b => b.addEventListener('click', () => {
    s.tab = b.dataset.ntTab;
    document.querySelectorAll('[data-nt-tab]').forEach(x => x.classList.toggle('active', x === b));
    renderNtBody(true);
  }));
  s.events = null; s.push = null; s.ann = null; s.hist = null; s.settings = null;
  renderNtBody(true);
}

function renderNtBody(refetch){
  const s = ntState();
  if (s.tab === 'announce') return renderNtAnnounce(refetch);
  if (s.tab === 'phone') return renderNtPhone(refetch);
  if (s.tab === 'history') return renderNtHistory(refetch);
  return renderNtRules(refetch);
}

async function ntLoadBasics(){
  const s = ntState();
  const [ev, push, settings] = await Promise.all([
    api('/api/notifications/events'), api('/api/notifications/push/status'), api('/api/notifications/settings'),
  ]);
  s.events = ev.events; s.push = push; s.settings = settings;
  const chip = document.getElementById('ntStatusChip');
  if (chip){
    chip.innerHTML = `<span class="pill fin-pill ${push.ready ? 'st-paid' : 'st-nobill'}"><span class="pill-dot"></span>${push.ready ? 'Phone notifications on' : 'Phone notifications off'}</span>`;
  }
}

function ntSettingValue(key){
  const it = (ntState().settings?.settings || []).find(i => i.key === key);
  return it ? it.value : undefined;
}

/* ---------------- 1. RULES ---------------- */
async function renderNtRules(refetch){
  const s = ntState();
  const body = document.getElementById('ntBody');
  if (!body) return;
  if (refetch || !s.events){
    body.innerHTML = finLoadingHtml();
    try { await ntLoadBasics(); } catch (err) { body.innerHTML = finErrorHtml(err); return; }
  }
  const waOn = !!ntSettingValue('notify.enabled');
  const pushReady = s.push.ready;
  const sw = (key, field, on, disabled, title) =>
    `<label class="wa-switch nt-switch" title="${escapeHtml(title || '')}"><input type="checkbox" data-nt-toggle="${key}" data-field="${field}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}></label>`;
  body.innerHTML = `
    <div class="card wa-steps nt-intro">
      <div class="nt-channels">
        <div><span class="nt-ch-icon nt-ch-bell">${NT_ICONS.bell}</span><strong>In-app 🔔</strong><div class="fin-muted">Free · shows in the bell on the website and app</div></div>
        <div><span class="nt-ch-icon nt-ch-phone">${NT_ICONS.phone}</span><strong>Phone (push)</strong><div class="fin-muted">Free · pops up on phones with the Android app ${pushReady ? '<span class="fin-tag fin-tag-green">ready</span>' : '<button type="button" class="btn-link" data-nt-goto="phone">Set up →</button>'}</div></div>
        <div><span class="nt-ch-icon nt-ch-wa">${NT_ICONS.wa}</span><strong>WhatsApp</strong><div class="fin-muted">Paid per message · needs an approved template ${waOn ? '<span class="fin-tag fin-tag-green">on</span>' : '<button type="button" class="btn-link" data-nt-wa>Set up →</button>'}</div></div>
      </div>
      <div class="fin-muted" style="margin-top:8px;">Tip: keep WhatsApp for what really matters (bills, receipts) and let the free channels carry reminders and alerts. Tenants can turn off reminder pop-ups and WhatsApp reminders for themselves; bills and receipts always reach them.</div>
    </div>
    ${NT_GROUPS.map(([g, en, mr]) => {
      const list = s.events.filter(e => e.group === g);
      if (!list.length) return '';
      return `
      <div class="fin-section-title" style="margin-top:16px;">${en} · <span class="fin-muted">${mr}</span></div>
      <div class="table-wrap fin-inner-table nt-rules"><table>
        <thead><tr><th>Event</th><th class="nt-col">🔔 In-app</th><th class="nt-col">📱 Phone</th><th class="nt-col">WhatsApp</th></tr></thead>
        <tbody>${list.map(e => `
          <tr>
            <td><strong>${escapeHtml(e.label_mr)}</strong> <span class="fin-muted">· ${escapeHtml(e.label_en.replace(/^Admin: /, ''))}</span>
              ${e.text_mr && e.event_key !== 'announcement' ? `<div class="nt-sample">“${escapeHtml(e.text_mr)}”</div>` : ''}
              ${e.description ? `<div class="fin-muted nt-desc">${escapeHtml(e.description)}</div>` : ''}</td>
            <td class="nt-col">${e.event_key === 'announcement' ? '<span class="fin-muted">always</span>' : sw(e.event_key, 'inapp_enabled', e.inapp_enabled, false, 'Show in the 🔔 bell')}</td>
            <td class="nt-col">${e.event_key === 'announcement' ? '<span class="fin-muted">you choose</span>' : sw(e.event_key, 'push_enabled', e.push_enabled, false, pushReady ? 'Phone notification' : 'Saved now; works once Phone setup is done')}</td>
            <td class="nt-col">${e.event_key === 'announcement' ? (e.wa_template_name ? '<span class="fin-muted">you choose</span>' : '<button type="button" class="btn-link" data-nt-wa title="Choose an approved WhatsApp template">Set up →</button>')
              : (e.wa_template_name ? sw(e.event_key, 'enabled', e.enabled, false, 'WhatsApp message') : '<button type="button" class="btn-link" data-nt-wa title="Choose an approved WhatsApp template">Set up →</button>')}</td>
          </tr>`).join('')}
        </tbody></table></div>`;
    }).join('')}`;
  body.querySelectorAll('[data-nt-goto]').forEach(b => b.addEventListener('click', () => {
    s.tab = b.dataset.ntGoto;
    document.querySelectorAll('[data-nt-tab]').forEach(x => x.classList.toggle('active', x.dataset.ntTab === s.tab));
    renderNtBody(true);
  }));
  body.querySelectorAll('[data-nt-wa]').forEach(b => b.addEventListener('click', () => {
    waState().tab = 'messages'; navigateTo('whatsapp');
  }));
  body.querySelectorAll('[data-nt-toggle]').forEach(inp => inp.addEventListener('change', async () => {
    const key = inp.dataset.ntToggle, field = inp.dataset.field;
    inp.disabled = true;
    try {
      const updated = await api(`/api/notifications/events/${key}`, { method: 'PUT', body: { [field]: inp.checked } });
      const i = s.events.findIndex(e => e.event_key === key);
      if (i >= 0) s.events[i] = updated;
      if (field === 'push_enabled' && inp.checked && !pushReady) showToast('Saved. Phone notifications start once Phone setup is done.', 'default');
      else showToast('Saved', 'success');
    } catch (err) { inp.checked = !inp.checked; showToast(err.message, 'error'); }
    finally { inp.disabled = false; }
  }));
}

/* ---------------- 2. ANNOUNCEMENTS ---------------- */
async function renderNtAnnounce(refetch){
  const s = ntState();
  const body = document.getElementById('ntBody');
  if (!body) return;
  if (refetch || !s.ann){
    body.innerHTML = finLoadingHtml();
    try {
      if (!s.events) await ntLoadBasics();
      const [ann, complexes, users] = await Promise.all([
        api('/api/notifications/announcements?limit=30'),
        ensureLoaded('complexes', '/api/complex'), ensureLoaded('users', '/api/user'),
      ]);
      s.ann = ann; s.complexes = complexes; s.tenants = users.filter(u => u.role === 'tenant' && u.is_active);
    } catch (err) { body.innerHTML = finErrorHtml(err); return; }
  }
  const f = s.form;
  const annEvent = s.events.find(e => e.event_key === 'announcement') || {};
  const waPossible = !!ntSettingValue('notify.enabled') && !!annEvent.wa_template_name;
  const pushReady = s.push.ready;
  body.innerHTML = `
  <div class="nt-ann-grid">
    <div class="card wa-section nt-compose">
      <div class="wa-section-title">New announcement · नवीन घोषणा</div>
      <div class="field"><label for="ntTitle">Title</label>
        <input id="ntTitle" maxlength="150" placeholder="e.g. Water supply off tomorrow" value="${escapeHtml(f.title)}"></div>
      <div class="field"><label for="ntText">Message</label>
        <textarea id="ntText" rows="5" maxlength="2000" placeholder="e.g. Water will be off on Sunday from 10 am to 2 pm for tank cleaning.">${escapeHtml(f.body)}</textarea>
        <div class="hint"><span id="ntCount">${f.body.length}</span>/2000 · Sent exactly as you type it — write in Marathi or English.</div></div>
      <div class="field"><label>Send to</label>
        <div class="nt-aud">
          ${[['all','All tenants'],['complexes', `By ${L('complex').toLowerCase()}`],['tenants', `Pick ${LP('tenant').toLowerCase()}`]].map(([k, l]) =>
            `<label class="nt-radio"><input type="radio" name="ntAud" value="${k}" ${f.audience===k?'checked':''}> ${escapeHtml(l)}</label>`).join('')}
        </div></div>
      <div id="ntAudPick"></div>
      <div class="field"><label>Also send as</label>
        <label class="wa-switch"><input type="checkbox" id="ntPush" ${f.push && pushReady ? 'checked' : ''} ${pushReady ? '' : 'disabled'}><span>📱 Phone notification ${pushReady ? '' : '<span class="fin-muted">(set up Phone first)</span>'}</span></label>
        <label class="wa-switch" style="margin-top:6px;"><input type="checkbox" id="ntWa" ${f.whatsapp && waPossible ? 'checked' : ''} ${waPossible ? '' : 'disabled'}><span>WhatsApp <span class="fin-muted">${waPossible ? '(paid per message)' : '(needs an approved "Announcement" template)'}</span></span></label>
        <div class="hint">It always appears in the tenants' 🔔 bell.</div></div>
      <div class="nt-preview-card">
        <div class="fin-muted" style="font-size:11.5px; margin-bottom:4px;">Preview</div>
        <div class="nt-preview-title" id="ntPrevTitle">${escapeHtml(f.title || 'Title')}</div>
        <div class="nt-preview-body" id="ntPrevBody">${escapeHtml(f.body || 'Your message…')}</div>
      </div>
      <div class="wa-actions"><button type="button" class="btn btn-primary" id="ntSendBtn">Review &amp; send</button></div>
    </div>
    <div>
      <div class="fin-section-title">Sent · पाठवलेल्या घोषणा</div>
      ${!s.ann.data.length ? emptyStateHtml('No announcements yet', 'What you send appears here, with how many tenants have read it.', finEmptyIcon()) :
        s.ann.data.map(a => `
        <div class="card nt-ann">
          <div class="nt-ann-top"><strong>${escapeHtml(a.title)}</strong><span class="fin-muted">${ntAgo(a.created_at + 'Z')}</span></div>
          <div class="nt-ann-body">${escapeHtml(a.body)}</div>
          <div class="nt-ann-meta">
            <span>${a.audience === 'all' ? 'All tenants' : a.audience === 'complexes' ? `Selected ${LP('complex').toLowerCase()}` : 'Selected tenants'} · ${a.recipients}</span>
            <span>Read ${a.read}/${a.recipients}</span>
            ${a.push ? '<span>📱 phone</span>' : ''}${a.whatsapp ? '<span>WhatsApp</span>' : ''}
            ${a.created_by ? `<span>by ${escapeHtml(a.created_by)}</span>` : ''}
          </div>
          <div class="nt-readbar"><span style="width:${a.recipients ? Math.round(a.read * 100 / a.recipients) : 0}%"></span></div>
        </div>`).join('')}
    </div>
  </div>`;
  ntRenderAudPick();
  const title = document.getElementById('ntTitle'), text = document.getElementById('ntText');
  title.addEventListener('input', () => { f.title = title.value; document.getElementById('ntPrevTitle').textContent = f.title || 'Title'; });
  text.addEventListener('input', () => { f.body = text.value; document.getElementById('ntCount').textContent = f.body.length;
    document.getElementById('ntPrevBody').textContent = f.body || 'Your message…'; });
  body.querySelectorAll('input[name="ntAud"]').forEach(r => r.addEventListener('change', () => { f.audience = r.value; ntRenderAudPick(); }));
  document.getElementById('ntPush').addEventListener('change', (e) => { f.push = e.target.checked; });
  document.getElementById('ntWa').addEventListener('change', (e) => { f.whatsapp = e.target.checked; });
  document.getElementById('ntSendBtn').addEventListener('click', ntReviewAnnouncement);
}

function ntRenderAudPick(){
  const s = ntState(), f = s.form;
  const box = document.getElementById('ntAudPick');
  if (!box) return;
  if (f.audience === 'complexes'){
    box.innerHTML = `<div class="nt-pick">${(s.complexes || []).map(c =>
      `<label class="nt-chip"><input type="checkbox" data-nt-cx="${c.id}" ${f.complex_ids.includes(c.id) ? 'checked' : ''}> ${escapeHtml(c.name)}</label>`).join('')
      || '<span class="fin-muted">No complexes yet</span>'}</div>`;
    box.querySelectorAll('[data-nt-cx]').forEach(cb => cb.addEventListener('change', () => {
      const id = +cb.dataset.ntCx;
      f.complex_ids = cb.checked ? [...new Set(f.complex_ids.concat(id))] : f.complex_ids.filter(x => x !== id);
    }));
  } else if (f.audience === 'tenants'){
    box.innerHTML = `<input type="search" class="search-input" id="ntTenantQ" placeholder="Search tenants…" style="width:100%; margin-bottom:6px;">
      <div class="nt-pick nt-pick-list" id="ntTenantList"></div>`;
    const draw = (q) => {
      const ql = (q || '').toLowerCase();
      const list = (s.tenants || []).filter(u => !ql || u.name.toLowerCase().includes(ql) || String(u.mobile).includes(ql));
      document.getElementById('ntTenantList').innerHTML = list.map(u =>
        `<label class="nt-chip"><input type="checkbox" data-nt-u="${u.id}" ${f.user_ids.includes(u.id) ? 'checked' : ''}> ${escapeHtml(u.name)} <span class="fin-muted">${escapeHtml(u.mobile)}</span></label>`).join('')
        || '<span class="fin-muted">No match</span>';
      document.querySelectorAll('[data-nt-u]').forEach(cb => cb.addEventListener('change', () => {
        const id = +cb.dataset.ntU;
        f.user_ids = cb.checked ? [...new Set(f.user_ids.concat(id))] : f.user_ids.filter(x => x !== id);
      }));
    };
    draw('');
    document.getElementById('ntTenantQ').addEventListener('input', (e) => draw(e.target.value));
  } else {
    box.innerHTML = '';
  }
}

async function ntReviewAnnouncement(){
  const s = ntState(), f = s.form;
  if (!f.title.trim() || !f.body.trim()){ showToast('Write a title and a message first', 'error'); return; }
  if (f.audience === 'complexes' && !f.complex_ids.length){ showToast(`Choose at least one ${L('complex').toLowerCase()}`, 'error'); return; }
  if (f.audience === 'tenants' && !f.user_ids.length){ showToast('Choose at least one tenant', 'error'); return; }
  const payload = { title: f.title.trim(), body: f.body.trim(), audience: f.audience, complex_ids: f.complex_ids,
                    user_ids: f.user_ids, push: !!f.push && s.push.ready, whatsapp: !!f.whatsapp };
  let pre;
  await withSavingState('ntSendBtn', async () => {
    pre = await api('/api/notifications/announcements', { method: 'POST', body: { ...payload, confirm: false } });
  }, 'Checking…');
  const btn = document.getElementById('ntSendBtn');
  if (btn){ btn.disabled = false; btn.innerHTML = 'Review &amp; send'; }
  if (!pre) return;
  openModal('Send this announcement?', `
    <div class="nt-preview-card" style="margin-bottom:12px;">
      <div class="nt-preview-title">${escapeHtml(payload.title)}</div>
      <div class="nt-preview-body">${escapeHtml(payload.body)}</div>
    </div>
    <ul class="nt-review">
      <li><strong>${pre.recipients}</strong> tenant(s) get it in their 🔔 bell</li>
      ${payload.push ? `<li><strong>${pre.with_app}</strong> of them have the app and get a phone notification</li>` : ''}
      ${payload.whatsapp ? `<li><strong>${pre.whatsapp_count}</strong> WhatsApp message(s), about ₹${pre.estimated_cost}</li>` : ''}
    </ul>
    <div class="fin-muted" style="font-size:12.5px;">${pre.names.slice(0, 12).map(escapeHtml).join(', ')}${pre.recipients > 12 ? ` and ${pre.recipients - 12} more` : ''}</div>`,
    `<button class="btn btn-ghost" id="ntCancel">Cancel</button><button class="btn btn-primary" id="ntConfirm">Send to ${pre.recipients}</button>`);
  document.getElementById('ntCancel').addEventListener('click', closeModal);
  document.getElementById('ntConfirm').addEventListener('click', () => withSavingState('ntConfirm', async () => {
    const r = await api('/api/notifications/announcements', { method: 'POST', body: { ...payload, confirm: true } });
    closeModal();
    showToast(r.message, 'success');
    s.form = { title: '', body: '', audience: 'all', complex_ids: [], user_ids: [], push: true, whatsapp: false };
    renderNtAnnounce(true);
  }, 'Sending…'));
}

/* ---------------- 3. PHONE SETUP ---------------- */
async function renderNtPhone(refetch){
  const s = ntState();
  const body = document.getElementById('ntBody');
  if (!body) return;
  if (refetch || !s.push || !s.settings){
    body.innerHTML = finLoadingHtml();
    try { await ntLoadBasics(); } catch (err) { body.innerHTML = finErrorHtml(err); return; }
  }
  const p = s.push;
  const keyItem = (s.settings.settings || []).find(i => i.key === 'notify.push_service_account') || {};
  const c = p.last_30_days || {};
  body.innerHTML = `
  <div class="stat-row fin-stats">
    <div class="card stat-card ${p.ready ? 'accent-green' : ''}"><div class="label">Status</div><div class="value" style="font-size:18px;">${p.ready ? 'On' : (p.key_saved ? 'Off · key saved' : 'Not set up')}</div><div class="sub">${p.project_id ? 'Firebase project ' + escapeHtml(p.project_id) : 'Needs a Firebase key'}</div></div>
    <div class="card stat-card"><div class="label">Phones with the app</div><div class="value mono">${p.phones.tenant + p.phones.admin}</div><div class="sub">${p.phones.tenant} tenant · ${p.phones.admin} admin</div></div>
    <div class="card stat-card accent-green"><div class="label">Sent · last 30 days</div><div class="value mono">${c.sent || 0}</div><div class="sub">${c.failed || 0} failed · ${c.skipped || 0} no phone</div></div>
    <div class="card stat-card"><div class="label">Your phones</div><div class="value mono">${p.my_phones}</div><div class="sub">Where you are signed in to the app</div></div>
  </div>
  <div class="nt-ann-grid">
    <div class="card wa-section">
      <div class="wa-section-title">Settings</div>
      <div class="field wa-toggle-field"><label class="wa-switch"><input type="checkbox" id="ntPushOn" ${ntSettingValue('notify.push_enabled') ? 'checked' : ''}><span>Phone notifications (push) on</span></label>
        <div class="hint">Phones with the Android app get a pop-up for every event switched on in Rules.</div></div>
      <div class="field"><label for="ntKey">Firebase service account key (JSON) ${keyItem.is_set ? '<span class="fin-tag fin-tag-green">saved</span>' : ''}</label>
        <textarea id="ntKey" rows="5" class="mono nt-key" spellcheck="false" autocomplete="off" placeholder="${keyItem.is_set ? '•••••••• saved — paste only to replace it' : 'Paste the whole .json file here ({ \"type\": \"service_account\", … })'}"></textarea>
        <div class="hint">Never shown again once saved. Treat it like a password.</div></div>
      <div class="field"><label for="ntKeep">Keep 🔔 notifications for (days)</label>
        <input id="ntKeep" type="number" min="30" max="730" value="${escapeHtml(String(ntSettingValue('notify.inbox_keep_days') ?? 180))}"></div>
      <div class="wa-actions">
        <button type="button" class="btn btn-primary" id="ntPhoneSave">Save</button>
        <button type="button" class="btn btn-ghost" id="ntPhoneTest" ${p.key_saved ? '' : 'disabled'}>Send a test to my phone</button>
      </div>
    </div>
    <div class="card wa-steps">
      <div class="wa-section-title">How to set up (one time, free) · सेटअप कसा करायचा</div>
      <ol>
        <li>Open <strong>console.firebase.google.com</strong> → <em>Add project</em> (any name, Analytics not needed).</li>
        <li>In the project: <em>Add app → Android</em>. Package name: <code>com.tejasgund.shopmanagement</code>. Download <code>google-services.json</code>.</li>
        <li>GitHub → frontend repo → Settings → Secrets → Actions → new secret <code>GOOGLE_SERVICES_JSON</code>, paste the whole file. Run the Android build again and install the new APK.</li>
        <li>Firebase → ⚙ Project settings → <em>Service accounts</em> → <em>Generate new private key</em>. Paste that file in the box here and switch on.</li>
        <li>Open the new app on your phone, sign in, allow notifications, then press <em>Send a test to my phone</em>.</li>
      </ol>
      <div class="fin-muted">The two files are different: <code>google-services.json</code> goes into the app (GitHub secret); the <em>private key</em> file stays on this server.</div>
    </div>
  </div>`;
  document.getElementById('ntPhoneSave').addEventListener('click', () => withSavingState('ntPhoneSave', async () => {
    const values = { 'notify.push_enabled': document.getElementById('ntPushOn').checked,
                     'notify.inbox_keep_days': parseInt(document.getElementById('ntKeep').value || '180', 10) };
    const key = document.getElementById('ntKey').value.trim();
    if (key) values['notify.push_service_account'] = key;
    if (values['notify.push_enabled'] && !key && !keyItem.is_set) throw new Error('Paste the Firebase key first.');
    const r = await api('/api/notifications/settings', { method: 'PUT', body: { values } });
    showToast(r.message, 'success');
    await renderNtPhone(true);
  }));
  document.getElementById('ntPhoneTest').addEventListener('click', () => withSavingState('ntPhoneTest', async () => {
    const r = await api('/api/notifications/push/test', { method: 'POST' });
    showToast(r.message, 'success');
    const b = document.getElementById('ntPhoneTest'); if (b){ b.disabled = false; b.innerHTML = 'Send a test to my phone'; }
  }, 'Sending…'));
}

/* ---------------- 4. HISTORY ---------------- */
async function renderNtHistory(refetch){
  const s = ntState();
  const body = document.getElementById('ntBody');
  if (!body) return;
  const toolbar = `
    <div class="fin-toolbar">
      <select id="ntHistStatus" class="fin-select">
        <option value="">All statuses</option>
        ${Object.entries(WA_STATUS).filter(([k]) => !['delivered','read'].includes(k)).map(([k, [l]]) => `<option value="${k}" ${s.histStatus===k?'selected':''}>${l}</option>`).join('')}
        <option value="failed,skipped" ${s.histStatus==='failed,skipped'?'selected':''}>Problems only</option>
      </select>
      <span class="fin-muted">Phone notifications. WhatsApp messages are on the WhatsApp screen.</span>
    </div>`;
  if (refetch || !s.hist){
    body.innerHTML = toolbar + finLoadingHtml();
    try {
      const qs = new URLSearchParams({ page: s.histPage, limit: 50, channel: 'push' });
      if (s.histStatus) qs.set('status', s.histStatus);
      s.hist = await api(`/api/notifications/log?${qs}`);
    } catch (err) { body.innerHTML = toolbar + finErrorHtml(err); return; }
  }
  const d = s.hist;
  const pages = Math.max(1, Math.ceil(d.total / d.limit));
  body.innerHTML = toolbar + (!d.data.length ? emptyStateHtml('No phone notifications yet', 'They appear here once Phone setup is done and something happens.', finEmptyIcon()) : `
  <div class="table-wrap fin-inner-table"><table>
    <thead><tr><th>When</th><th>Notification</th><th>To</th><th>Status</th><th>Details</th><th></th></tr></thead>
    <tbody>${d.data.map(r => `
      <tr>
        <td>${dateTimeFmt(r.created_at + 'Z')}</td>
        <td><strong>${escapeHtml((r.variables || [])[0] || r.event_label_en)}</strong><div class="fin-muted">${escapeHtml((r.variables || [])[1] || '')}</div></td>
        <td>${escapeHtml(r.tenant_name || (r.user_id ? '#' + r.user_id : '—'))}<div class="fin-muted">${escapeHtml(r.to_number || '')}</div></td>
        <td>${waPill(r.status)}</td>
        <td class="fin-split">${r.error ? `<span class="${r.status === 'failed' ? 'fin-red' : 'fin-muted'}">${escapeHtml(r.error)}</span>` : ''}${r.status === 'queued' && r.send_after ? `<div class="fin-muted">sends after ${dateTimeFmt(r.send_after + 'Z')} (quiet hours)</div>` : ''}</td>
        <td class="fin-actions">${['failed','skipped','sent'].includes(r.status) ? `<button type="button" class="btn btn-ghost btn-sm" data-nt-resend="${r.id}">${r.status === 'sent' ? 'Send again' : 'Resend'}</button>` : ''}</td>
      </tr>`).join('')}
    </tbody></table></div>
  ${pages > 1 ? `<div class="fin-pager"><button type="button" class="btn btn-ghost btn-sm" id="ntPrev" ${s.histPage<=1?'disabled':''}>◀ Newer</button><span class="fin-muted">Page ${s.histPage} of ${pages}</span><button type="button" class="btn btn-ghost btn-sm" id="ntNext" ${s.histPage>=pages?'disabled':''}>Older ▶</button></div>` : ''}`);
  document.getElementById('ntHistStatus')?.addEventListener('change', (e) => { s.histStatus = e.target.value; s.histPage = 1; renderNtHistory(true); });
  document.getElementById('ntPrev')?.addEventListener('click', () => { s.histPage--; renderNtHistory(true); });
  document.getElementById('ntNext')?.addEventListener('click', () => { s.histPage++; renderNtHistory(true); });
  body.querySelectorAll('[data-nt-resend]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await api(`/api/notifications/log/${b.dataset.ntResend}/resend`, { method: 'POST' }); showToast('Sent', 'success'); renderNtHistory(true); }
    catch (err) { showToast(err.message, 'error'); b.disabled = false; }
  }));
}

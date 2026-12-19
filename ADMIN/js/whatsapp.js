/* ================================================================
   ADMIN/js/whatsapp.js — the "WhatsApp" screen (Fast2SMS)

   Three tabs:
     Setup     — API key, numbers, test mode, quiet hours, SMS (DLT);
                 connection test; webhook URL and cron command to copy.
     Messages  — every message type: on/off, which approved template,
                 what fills {{1}}, {{2}}…, timing, live preview, test send.
     Log       — every message sent / skipped / failed, with Resend.

   Backend: routers/notifications.py. Rules: services/notifications.py.
   Also used by Finance (finance-hub.js) for "WhatsApp reminder" buttons:
   waOpenSendModal().
   ================================================================ */

const WA_GROUPS = [
  ['instant',  'Sent when it happens',  'घटना झाल्यावर लगेच'],
  ['reminder', 'Reminders (cron)',      'ठरलेल्या वेळी आठवण'],
  ['announcement', 'Announcements',     'घोषणा'],
  ['admin',    'Alerts to admin',       'Admin साठी सूचना'],
];
const WA_STATUS = {
  queued:    ['Waiting', 'st-partial'],
  sending:   ['Sending', 'st-partial'],
  sent:      ['Sent', 'st-paid'],
  delivered: ['Delivered', 'st-paid'],
  read:      ['Read', 'st-paid'],
  failed:    ['Failed', 'st-unpaid'],
  skipped:   ['Skipped', 'st-nobill'],
};

function waState(){
  if (!state.wa) state.wa = { tab: 'setup', settings: null, events: null, templates: null, templatesError: null,
                              log: null, logPage: 1, logStatus: '', logEvent: '', logQ: '', open: {} };
  return state.wa;
}
function waPill(status){
  const [label, cls] = WA_STATUS[status] || [status, ''];
  return `<span class="pill fin-pill ${cls}"><span class="pill-dot"></span>${label}</span>`;
}

/* ================================================================
   SHELL
   ================================================================ */
async function whatsappView(){
  const w = waState();
  return `
  <div class="fin-head">
    <div class="fin-tabs" role="tablist">
      ${[['setup','Setup · सेटअप'],['messages','Messages · संदेश'],['log','Log · इतिहास']].map(([k, l]) =>
        `<button type="button" class="fin-tab ${w.tab===k?'active':''}" data-wa-tab="${k}">${l}</button>`).join('')}
    </div>
    <div id="waStatusChip"></div>
  </div>
  <div id="waBody"></div>`;
}

function attachWhatsappHandlers(){
  const w = waState();
  document.querySelectorAll('[data-wa-tab]').forEach(b => b.addEventListener('click', () => {
    w.tab = b.dataset.waTab;
    document.querySelectorAll('[data-wa-tab]').forEach(x => x.classList.toggle('active', x === b));
    renderWaBody(true);
  }));
  w.settings = null; w.events = null; w.log = null;
  renderWaBody(true);
}

function renderWaBody(refetch){
  const w = waState();
  if (w.tab === 'messages') return renderWaMessages(refetch);
  if (w.tab === 'log') return renderWaLog(refetch);
  return renderWaSetup(refetch);
}

async function waLoadSettings(){
  const w = waState();
  w.settings = await api('/api/notifications/settings');
  const v = waValues();
  const chip = document.getElementById('waStatusChip');
  if (chip){
    chip.innerHTML = !v['notify.enabled']
      ? `<span class="fin-tag">WhatsApp OFF</span>`
      : v['notify.test_mode']
        ? `<span class="fin-tag fin-tag-amber" title="All messages go to the test number">TEST MODE</span>`
        : `<span class="fin-tag fin-tag-green">LIVE</span>`;
  }
  return w.settings;
}
function waValues(){
  const out = {};
  (waState().settings?.settings || []).forEach(s => { out[s.key] = s.value; });
  return out;
}

/* ================================================================
   1. SETUP
   ================================================================ */
const WA_SETUP_SECTIONS = [
  ['Switch on · चालू/बंद', ['notify.enabled', 'notify.test_mode', 'notify.test_number']],
  ['Fast2SMS connection · जोडणी', ['notify.fast2sms_api_key', 'notify.wa_phone_number_id', 'notify.wa_waba_id',
                                     'notify.wa_default_language', 'notify.wa_api_version']],
  ['Who and when · कोणाला आणि कधी', ['notify.admin_numbers', 'notify.quiet_start_hour', 'notify.quiet_end_hour',
                                      'notify.daily_reminder_limit']],
  ['Links and wallet · लिंक आणि wallet', ['notify.public_base_url', 'notify.low_balance_alert']],
  ['SMS (DLT) — for later · नंतरसाठी', ['notify.sms_enabled', 'notify.sms_sender_id', 'notify.sms_fallback']],
];

async function renderWaSetup(refetch){
  const body = document.getElementById('waBody');
  if (!body) return;
  if (refetch || !waState().settings){
    body.innerHTML = finLoadingHtml();
    try { await waLoadSettings(); } catch (err) { body.innerHTML = finErrorHtml(err); return; }
  }
  const s = waState().settings;
  const byKey = {};
  s.settings.forEach(i => { byKey[i.key] = i; });
  const field = (k) => {
    const i = byKey[k];
    if (!i) return '';
    if (i.type === 'bool'){
      return `<div class="field wa-toggle-field">
        <label class="wa-switch"><input type="checkbox" data-wa-setting="${k}" ${i.value ? 'checked' : ''}>
          <span>${escapeHtml(i.label)}</span></label>
        <div class="hint">${escapeHtml(i.help)}</div></div>`;
    }
    const type = i.type === 'int' || i.type === 'float' ? 'number' : (i.type === 'secret' ? 'password' : 'text');
    const ph = i.type === 'secret' ? (i.is_set ? '•••••••• saved — type only to change' : 'Paste your Fast2SMS API key') : '';
    return `<div class="field">
      <label for="wa_${k}">${escapeHtml(i.label)}${i.type === 'secret' && i.is_set ? ' <span class="fin-tag fin-tag-green">saved</span>' : ''}</label>
      <input id="wa_${k}" type="${type}" data-wa-setting="${k}" value="${i.type === 'secret' ? '' : escapeHtml(String(i.value ?? ''))}" placeholder="${ph}" ${type === 'number' ? 'step="any"' : ''} autocomplete="off">
      <div class="hint">${escapeHtml(i.help)}</div></div>`;
  };
  const wallet = s.wallet;
  body.innerHTML = `
  <div class="stat-row fin-stats">
    <div class="card stat-card ${waValues()['notify.enabled'] ? 'accent-green' : ''}"><div class="label">Status</div>
      <div class="value" style="font-size:18px;">${waValues()['notify.enabled'] ? (waValues()['notify.test_mode'] ? 'On · test mode' : 'On · live') : 'Off'}</div>
      <div class="sub">${waValues()['notify.test_mode'] ? 'Messages go only to the test number' : 'Messages go to tenants'}</div></div>
    <div class="card stat-card ${s.low_balance ? 'accent-rust' : ''}"><div class="label">Fast2SMS wallet</div>
      <div class="value mono" style="font-size:20px;">${wallet ? finMoney(wallet.amount) : '—'}</div>
      <div class="sub">${wallet ? 'Checked ' + dateTimeFmt(wallet.at + 'Z') : 'Press “Test connection”'}${s.low_balance ? ' · <strong>low balance</strong>' : ''}</div></div>
  </div>
  <div class="card wa-steps">
    <strong>First time? · पहिल्यांदा?</strong>
    <ol>
      <li>Create and get the templates approved in the Fast2SMS panel (text is in <code>docs/WHATSAPP_TEMPLATES.md</code>).</li>
      <li>Paste the API key, Phone Number ID and WABA ID below → <strong>Save</strong> → <strong>Test connection</strong>.</li>
      <li>Keep <strong>Test mode</strong> on, set your own number as the test number, switch WhatsApp on.</li>
      <li>In <strong>Messages</strong>, choose a template for each message and press <strong>Send test</strong>.</li>
      <li>When everything looks right, turn Test mode off.</li>
    </ol>
  </div>
  <form id="waSetupForm" onsubmit="return false;">
    ${WA_SETUP_SECTIONS.map(([title, keys]) => `
      <div class="card wa-section">
        <div class="wa-section-title">${title}</div>
        <div class="form-grid">${keys.map(field).join('')}</div>
      </div>`).join('')}
  </form>
  <div class="wa-actions">
    <button type="button" class="btn btn-primary" id="waSaveBtn">Save</button>
    <button type="button" class="btn btn-ghost" id="waTestConnBtn">Test connection</button>
  </div>
  <div class="card wa-section">
    <div class="wa-section-title">For your server admin · server साठी</div>
    <div class="field"><label>Delivery status webhook (paste in Fast2SMS → Webhooks → Standard, POST)</label>
      <div class="wa-copy"><code id="waWebhook">${escapeHtml(s.webhook_url)}</code><button type="button" class="btn btn-ghost btn-sm" data-wa-copy="waWebhook">Copy</button></div></div>
    <div class="field"><label>Reminders cron — run at 10:00 and 18:00</label>
      <div class="wa-copy"><code id="waCron">0 10,18 * * * docker exec &lt;container&gt; ${escapeHtml(s.cron_command)}</code><button type="button" class="btn btn-ghost btn-sm" data-wa-copy="waCron">Copy</button></div></div>
  </div>`;

  document.querySelectorAll('[data-wa-copy]').forEach(b => b.addEventListener('click', () => {
    const text = document.getElementById(b.dataset.waCopy).textContent;
    navigator.clipboard?.writeText(text).then(() => showToast('Copied', 'success'), () => showToast('Copy failed', 'error'));
  }));
  document.getElementById('waSaveBtn').addEventListener('click', waSaveSettings);
  document.getElementById('waTestConnBtn').addEventListener('click', async () => {
    const btn = document.getElementById('waTestConnBtn');
    btn.disabled = true;
    try {
      const r = await api('/api/notifications/test-connection', { method: 'POST' });
      showToast(`Connected · wallet ${finMoney(r.wallet)}`, 'success');
      await renderWaSetup(true);
    } catch (err) { showToast(err.message, 'error'); }
    finally { btn.disabled = false; }
  });
}

async function waSaveSettings(){
  const values = {};
  const byKey = {};
  waState().settings.settings.forEach(i => { byKey[i.key] = i; });
  document.querySelectorAll('[data-wa-setting]').forEach(el => {
    const k = el.dataset.waSetting;
    const spec = byKey[k];
    if (!spec) return;
    if (spec.type === 'bool') values[k] = el.checked;
    else if (spec.type === 'secret'){ if (el.value.trim()) values[k] = el.value.trim(); }
    else if (spec.type === 'int') values[k] = el.value === '' ? spec.default : parseInt(el.value, 10);
    else if (spec.type === 'float') values[k] = el.value === '' ? spec.default : parseFloat(el.value);
    else values[k] = el.value.trim();
  });
  if (values['notify.enabled'] && !values['notify.test_mode'] && !byKey['notify.enabled'].value){
    if (!confirm('WhatsApp will go LIVE: tenants will start receiving messages. Continue?')) return;
  }
  await withSavingState('waSaveBtn', async () => {
    const r = await api('/api/notifications/settings', { method: 'PUT', body: { values } });
    showToast(r.message, 'success');
    await renderWaSetup(true);
  }, 'Saving…');
}

/* ================================================================
   2. MESSAGES
   ================================================================ */
async function renderWaMessages(refetch){
  const w = waState();
  const body = document.getElementById('waBody');
  if (!body) return;
  if (refetch || !w.events){
    body.innerHTML = finLoadingHtml();
    try {
      if (!w.settings) await waLoadSettings();
      w.events = (await api('/api/notifications/events')).events;
    } catch (err) { body.innerHTML = finErrorHtml(err); return; }
    if (!w.templates){
      try { w.templates = (await api('/api/notifications/provider-templates')).templates; w.templatesError = null; }
      catch (err) { w.templates = null; w.templatesError = err.message; }
    }
  }
  const v = waValues();
  body.innerHTML = `
    ${!v['notify.enabled'] ? `<div class="fin-warn">WhatsApp is switched off (Setup). You can still prepare and test messages here.</div>` : ''}
    ${w.templatesError ? `<div class="fin-warn">Could not load your approved templates from Fast2SMS: ${escapeHtml(w.templatesError)}. You can still type the template name by hand.
      <button type="button" class="btn btn-ghost btn-sm" id="waReloadTpl">Try again</button></div>` : ''}
    ${w.templates ? `<div class="fin-count">${w.templates.filter(t => t.status === 'APPROVED').length} approved template(s) loaded from Fast2SMS · <button type="button" class="btn-link" id="waReloadTpl">Reload</button></div>` : ''}
    ${WA_GROUPS.map(([g, en, mr]) => `
      <div class="fin-section-title" style="margin-top:14px;">${en} · <span class="fin-muted">${mr}</span></div>
      ${w.events.filter(e => e.group === g).map(waEventCardHtml).join('')}
    `).join('')}`;
  document.getElementById('waReloadTpl')?.addEventListener('click', async () => { w.templates = null; await renderWaMessages(true); });
  w.events.forEach(e => waWireEventCard(e));
}

function waTemplateByName(name){
  return (waState().templates || []).find(t => t.name === name) || null;
}

function waEventCardHtml(e){
  const open = !!waState().open[e.event_key];
  const tpl = waTemplateByName(e.wa_template_name);
  return `
  <div class="card wa-event ${e.enabled ? 'on' : ''}" id="wae_${e.event_key}">
    <div class="wa-event-head" data-wa-toggle-open="${e.event_key}">
      <label class="wa-switch" onclick="event.stopPropagation()">
        <input type="checkbox" data-wa-enable="${e.event_key}" ${e.enabled ? 'checked' : ''}>
      </label>
      <div class="wa-event-title">
        <strong>${escapeHtml(e.label_mr)}</strong> <span class="fin-muted">· ${escapeHtml(e.label_en)}</span>
        <div class="fin-muted">${e.wa_template_name ? `Template: <span class="mono">${escapeHtml(e.wa_template_name)}</span>` : '<span class="fin-red">No template chosen</span>'}${e.description ? ' · ' + escapeHtml(e.description) : ''}</div>
      </div>
      <span class="fin-muted">${open ? '▾' : '▸'}</span>
    </div>
    ${open ? waEventBodyHtml(e, tpl) : ''}
  </div>`;
}

function waEventBodyHtml(e, tpl){
  const w = waState();
  const approved = (w.templates || []).filter(t => t.status === 'APPROVED' || t.name === e.wa_template_name);
  const count = tpl ? tpl.variable_count : Math.max(e.wa_variables.length, 1);
  const vars = [...e.wa_variables];
  while (vars.length < count) vars.push(e.fields[0]?.key || 'tenant_name');
  vars.length = count;
  const fieldOpts = (sel) => e.fields.map(f => `<option value="${f.key}" ${f.key===sel?'selected':''}>${escapeHtml(f.label_en)} · ${escapeHtml(f.label_mr)}</option>`).join('');
  const optLabels = { days_before: 'Days before', start_after_days: 'Start after (days past due)',
    repeat_every_days: 'Repeat every (days)', max_times: 'At most (times)', days_before_close: 'Days before the window closes',
    hour: 'Send after (hour, 0-23)' };
  return `
  <div class="wa-event-body">
    <div class="form-grid">
      <div class="field">
        <label>WhatsApp template</label>
        ${w.templates ? `<select data-wa-tpl="${e.event_key}">
            <option value="">— choose an approved template —</option>
            ${approved.map(t => `<option value="${escapeHtml(t.name)}" data-lang="${escapeHtml(t.language || '')}" ${t.name===e.wa_template_name?'selected':''}>${escapeHtml(t.name)} (${escapeHtml(t.language || '')}${t.status !== 'APPROVED' ? ', ' + t.status : ''})</option>`).join('')}
          </select>`
        : `<input data-wa-tpl="${e.event_key}" value="${escapeHtml(e.wa_template_name)}" placeholder="template_name_v1">`}
      </div>
      <div class="field">
        <label>Language code</label>
        <input data-wa-lang="${e.event_key}" value="${escapeHtml(e.wa_language || tpl?.language || '')}" placeholder="${escapeHtml(waValues()['notify.wa_default_language'] || 'en')}">
      </div>
    </div>
    ${tpl ? `<div class="wa-tpl-text"><div class="fin-muted">Approved text</div>${escapeHtml(tpl.body)}${tpl.header === 'DOCUMENT' ? '<div class="fin-tag" style="margin-top:6px;">Has a PDF header</div>' : ''}</div>` : ''}
    <div class="wa-vars">
      <div class="fin-muted" style="margin-bottom:6px;">What goes into each {{n}} · कोणत्या जागी काय</div>
      ${vars.map((k, i) => `<div class="wa-var"><span class="mono">{{${i+1}}}</span><select data-wa-var="${e.event_key}" data-idx="${i}">${fieldOpts(k)}</select></div>`).join('')}
      ${!tpl ? `<div class="wa-var-tools"><button type="button" class="btn btn-ghost btn-sm" data-wa-addvar="${e.event_key}">+ variable</button>${vars.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm" data-wa-delvar="${e.event_key}">− last</button>` : ''}</div>` : ''}
    </div>
    <div class="wa-preview"><div class="fin-muted">Preview with sample values · नमुना</div><div id="wap_${e.event_key}"></div></div>
    ${Object.keys(e.option_defaults || {}).length ? `<div class="form-grid">${Object.keys(e.option_defaults).map(k => `
      <div class="field"><label>${optLabels[k] || k}</label><input type="number" data-wa-opt="${e.event_key}" data-key="${k}" value="${e.options[k]}"></div>`).join('')}</div>` : ''}
    ${e.supports_pdf ? `<label class="fin-check" style="margin:8px 0;"><input type="checkbox" data-wa-pdf="${e.event_key}" ${e.attach_pdf ? 'checked' : ''}> Attach receipt PDF (only if this template has a PDF/document header)</label>` : ''}
    <details class="wa-sms"><summary>SMS (DLT) for this message — later</summary>
      <div class="form-grid"><div class="field"><label>DLT Message ID</label><input data-wa-sms="${e.event_key}" value="${escapeHtml(e.sms_message_id)}" placeholder="e.g. 171234"></div></div>
      <div class="hint">SMS uses the same variables, in the same order, for its {#var#} places.</div>
    </details>
    <div class="wa-actions">
      <button type="button" class="btn btn-primary btn-sm" id="was_${e.event_key}">Save</button>
      <button type="button" class="btn btn-ghost btn-sm" data-wa-test="${e.event_key}">Send test</button>
    </div>
  </div>`;
}

function waCollect(key){
  const e = waState().events.find(x => x.event_key === key);
  const card = document.getElementById('wae_' + key);
  const tplEl = card.querySelector(`[data-wa-tpl="${key}"]`);
  const out = { enabled: card.querySelector(`[data-wa-enable="${key}"]`).checked };
  if (tplEl){
    out.wa_template_name = tplEl.value.trim();
    out.wa_language = card.querySelector(`[data-wa-lang="${key}"]`).value.trim();
    out.wa_variables = [...card.querySelectorAll(`[data-wa-var="${key}"]`)].map(s => s.value);
    out.sms_variables = out.wa_variables;
    const opts = {};
    card.querySelectorAll(`[data-wa-opt="${key}"]`).forEach(i => { opts[i.dataset.key] = parseInt(i.value, 10); });
    if (Object.keys(opts).length) out.options = opts;
    const pdf = card.querySelector(`[data-wa-pdf="${key}"]`);
    if (pdf) out.attach_pdf = pdf.checked;
    out.sms_message_id = card.querySelector(`[data-wa-sms="${key}"]`).value.trim();
    const tpl = waTemplateByName(out.wa_template_name);
    if (tpl) out.wa_template_text = tpl.body;
  }
  return { e, out };
}

function waRenderPreview(key){
  const box = document.getElementById('wap_' + key);
  if (!box) return;
  const { e, out } = waCollect(key);
  const sample = {};
  e.fields.forEach(f => { sample[f.key] = f.sample; });
  const tpl = waTemplateByName(out.wa_template_name);
  let text;
  if (tpl){
    text = escapeHtml(tpl.body).replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n) => `<strong>${escapeHtml(sample[out.wa_variables[Number(n)-1]] ?? '—')}</strong>`);
  } else {
    text = out.wa_variables.map((k, i) => `{{${i+1}}} = <strong>${escapeHtml(sample[k] ?? '—')}</strong>`).join('<br>');
  }
  box.innerHTML = text;
}

function waWireEventCard(e){
  const key = e.event_key;
  const card = document.getElementById('wae_' + key);
  if (!card) return;
  const w = waState();
  card.querySelector(`[data-wa-toggle-open="${key}"]`).addEventListener('click', () => {
    w.open[key] = !w.open[key];
    card.outerHTML = waEventCardHtml(w.events.find(x => x.event_key === key));
    waWireEventCard(w.events.find(x => x.event_key === key));
  });
  card.querySelector(`[data-wa-enable="${key}"]`).addEventListener('change', async (ev) => {
    const target = ev.target;
    try {
      const res = await api(`/api/notifications/events/${key}`, { method: 'PUT', body: { enabled: target.checked } });
      Object.assign(w.events.find(x => x.event_key === key), res);
      card.classList.toggle('on', res.enabled);
      showToast(`${e.label_en}: ${res.enabled ? 'ON' : 'OFF'}`, 'success');
    } catch (err) {
      target.checked = !target.checked;
      showToast(err.message, 'error');
      if (!w.open[key]){ w.open[key] = true; card.outerHTML = waEventCardHtml(w.events.find(x => x.event_key === key)); waWireEventCard(w.events.find(x => x.event_key === key)); }
    }
  });
  if (!w.open[key]) return;
  waRenderPreview(key);
  card.querySelectorAll(`[data-wa-var="${key}"], [data-wa-lang="${key}"]`).forEach(el => el.addEventListener('change', () => waRenderPreview(key)));
  const tplEl = card.querySelector(`[data-wa-tpl="${key}"]`);
  tplEl.addEventListener('change', () => {
    const t = waTemplateByName(tplEl.value);
    const cur = w.events.find(x => x.event_key === key);
    cur.wa_template_name = tplEl.value;
    if (t && t.language) cur.wa_language = t.language;
    cur.wa_variables = [...card.querySelectorAll(`[data-wa-var="${key}"]`)].map(s => s.value);
    card.outerHTML = waEventCardHtml(cur);
    waWireEventCard(cur);
  });
  card.querySelector(`[data-wa-addvar="${key}"]`)?.addEventListener('click', () => {
    const cur = w.events.find(x => x.event_key === key);
    cur.wa_variables = [...card.querySelectorAll(`[data-wa-var="${key}"]`)].map(s => s.value).concat([cur.fields[0].key]);
    card.outerHTML = waEventCardHtml(cur); waWireEventCard(cur);
  });
  card.querySelector(`[data-wa-delvar="${key}"]`)?.addEventListener('click', () => {
    const cur = w.events.find(x => x.event_key === key);
    cur.wa_variables = [...card.querySelectorAll(`[data-wa-var="${key}"]`)].map(s => s.value).slice(0, -1);
    card.outerHTML = waEventCardHtml(cur); waWireEventCard(cur);
  });
  document.getElementById('was_' + key).addEventListener('click', async () => {
    const { out } = waCollect(key);
    await withSavingState('was_' + key, async () => {
      const res = await api(`/api/notifications/events/${key}`, { method: 'PUT', body: out });
      const idx = w.events.findIndex(x => x.event_key === key);
      w.events[idx] = res;
      showToast(`${res.label_en} saved`, 'success');
      const c = document.getElementById('wae_' + key);
      c.outerHTML = waEventCardHtml(res);
      waWireEventCard(res);
    }, 'Saving…');
  });
  card.querySelector(`[data-wa-test="${key}"]`).addEventListener('click', () => waOpenTestModal(key));
}

function waOpenTestModal(key){
  const e = waState().events.find(x => x.event_key === key);
  const def = waValues()['notify.test_number'] || '';
  openModal(`Send test — ${e.label_en}`, `
    <div class="fin-note" style="margin-top:0;">Sends this message once, right now, with sample values. <strong>Save first</strong> if you changed the template or variables.</div>
    <div class="field"><label for="waTestNo">Mobile number</label><input id="waTestNo" inputmode="numeric" maxlength="15" value="${escapeHtml(def)}" placeholder="10-digit number"></div>`,
    `<button class="btn btn-ghost" id="cancelBtn">Cancel</button><button class="btn btn-primary" id="waTestSend">Send</button>`);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('waTestSend').addEventListener('click', async () => {
    await withSavingState('waTestSend', async () => {
      const r = await api(`/api/notifications/events/${key}/test`, { method: 'POST', body: { number: document.getElementById('waTestNo').value.trim() } });
      closeModal();
      showToast(r.message, 'success');
    }, 'Sending…');
  });
}

/* ================================================================
   3. LOG
   ================================================================ */
async function renderWaLog(refetch){
  const w = waState();
  const body = document.getElementById('waBody');
  if (!body) return;
  if (!w.events){ try { w.events = (await api('/api/notifications/events')).events; } catch (e) { w.events = []; } }
  const toolbar = `
    <div class="fin-toolbar">
      <select id="waLogStatus" class="fin-select">
        <option value="">All statuses</option>
        ${Object.entries(WA_STATUS).map(([k, [l]]) => `<option value="${k}" ${w.logStatus===k?'selected':''}>${l}</option>`).join('')}
        <option value="failed,skipped" ${w.logStatus==='failed,skipped'?'selected':''}>Problems only</option>
      </select>
      <select id="waLogEvent" class="fin-select"><option value="">All messages</option>
        ${w.events.map(e => `<option value="${e.event_key}" ${w.logEvent===e.event_key?'selected':''}>${escapeHtml(e.label_en)}</option>`).join('')}</select>
      <input type="search" id="waLogQ" class="search-input fin-search" placeholder="Tenant name or number…" value="${escapeHtml(w.logQ)}">
      <div class="fin-export"><button type="button" class="btn btn-ghost btn-sm" id="waRunNow" title="Send reminders and anything waiting, now">Run reminders now</button></div>
    </div>`;
  if (refetch || !w.log){
    body.innerHTML = toolbar + finLoadingHtml();
    waWireLogToolbar();
    try {
      const qs = new URLSearchParams({ page: w.logPage, limit: 50, channel: 'whatsapp,sms' });
      if (w.logStatus) qs.set('status', w.logStatus);
      if (w.logEvent) qs.set('event_key', w.logEvent);
      if (w.logQ.trim()) qs.set('search', w.logQ.trim());
      const [log, sum] = await Promise.all([api(`/api/notifications/log?${qs}`), api('/api/notifications/summary')]);
      w.log = log; w.summary = sum;
    } catch (err) { body.innerHTML = toolbar + finErrorHtml(err); waWireLogToolbar(); return; }
  }
  const d = w.log, c = (w.summary && w.summary.last_30_days) || {};
  const ok = (c.sent || 0) + (c.delivered || 0) + (c.read || 0);
  const pages = Math.max(1, Math.ceil(d.total / d.limit));
  body.innerHTML = toolbar + `
  <div class="stat-row fin-stats">
    <div class="card stat-card accent-green"><div class="label">Sent · last 30 days</div><div class="value mono">${ok}</div><div class="sub">${c.delivered || 0} delivered · ${c.read || 0} read</div></div>
    <div class="card stat-card ${(c.failed||0) ? 'accent-rust' : ''}"><div class="label">Failed</div><div class="value mono">${c.failed || 0}</div></div>
    <div class="card stat-card"><div class="label">Skipped</div><div class="value mono">${c.skipped || 0}</div><div class="sub">Tenant switched off, no number…</div></div>
    <div class="card stat-card"><div class="label">Waiting</div><div class="value mono">${(c.queued || 0) + (c.sending || 0)}</div><div class="sub">Quiet hours / daily limit</div></div>
  </div>
  ${!d.data.length ? emptyStateHtml('No messages yet', 'Messages appear here as soon as WhatsApp is switched on and something happens.', finEmptyIcon()) : `
  <div class="table-wrap fin-inner-table"><table>
    <thead><tr><th>When</th><th>Message</th><th>To</th><th>Status</th><th>Details</th><th></th></tr></thead>
    <tbody>${d.data.map(r => `
      <tr>
        <td>${dateTimeFmt(r.created_at + 'Z')}${r.sent_at ? `<div class="fin-muted">sent ${dateTimeFmt(r.sent_at + 'Z')}</div>` : ''}</td>
        <td><strong>${escapeHtml(r.event_label_mr)}</strong><div class="fin-muted">${escapeHtml(r.event_label_en)}${r.channel === 'sms' ? ' · SMS' : ''}${r.manual ? ' · by hand' : ''}</div></td>
        <td>${escapeHtml(r.tenant_name || (r.user_id ? '#' + r.user_id : 'Admin'))}<div class="fin-muted mono">${escapeHtml(r.to_number || '—')}${r.test_mode && r.intended_number ? ` <span class="fin-tag fin-tag-amber" title="Test mode: real number ${escapeHtml(r.intended_number)}">test</span>` : ''}</div></td>
        <td>${waPill(r.status)}${r.attempts > 1 ? `<div class="fin-muted">${r.attempts} tries</div>` : ''}</td>
        <td class="fin-split">${r.error ? `<span class="${r.status === 'failed' ? 'fin-red' : 'fin-muted'}">${escapeHtml(r.error)}</span>` : `<span class="fin-muted">${escapeHtml((r.variables || []).join(' · '))}</span>`}${r.status === 'queued' && r.send_after ? `<div class="fin-muted">sends after ${dateTimeFmt(r.send_after + 'Z')}</div>` : ''}</td>
        <td class="fin-actions">${['failed','skipped','sent','delivered','read'].includes(r.status) ? `<button type="button" class="btn btn-ghost btn-sm" data-wa-resend="${r.id}">${r.status === 'failed' || r.status === 'skipped' ? 'Resend' : 'Send again'}</button>` : ''}</td>
      </tr>`).join('')}
    </tbody></table></div>`}
  ${pages > 1 ? `<div class="fin-pager"><button type="button" class="btn btn-ghost btn-sm" id="waPrev" ${w.logPage<=1?'disabled':''}>◀ Newer</button><span class="fin-muted">Page ${w.logPage} of ${pages}</span><button type="button" class="btn btn-ghost btn-sm" id="waNext" ${w.logPage>=pages?'disabled':''}>Older ▶</button></div>` : ''}`;
  waWireLogToolbar();
  document.getElementById('waPrev')?.addEventListener('click', () => { w.logPage--; renderWaLog(true); });
  document.getElementById('waNext')?.addEventListener('click', () => { w.logPage++; renderWaLog(true); });
  document.querySelectorAll('[data-wa-resend]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await api(`/api/notifications/log/${b.dataset.waResend}/resend`, { method: 'POST' });
      showToast('Sent', 'success');
      renderWaLog(true);
    } catch (err) { showToast(err.message, 'error'); b.disabled = false; }
  }));
}

function waWireLogToolbar(){
  const w = waState();
  const go = () => { w.logPage = 1; w.log = null; renderWaLog(true); };
  document.getElementById('waLogStatus')?.addEventListener('change', (e) => { w.logStatus = e.target.value; go(); });
  document.getElementById('waLogEvent')?.addEventListener('change', (e) => { w.logEvent = e.target.value; go(); });
  let t = null;
  const q = document.getElementById('waLogQ');
  q?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { w.logQ = q.value; go(); }, 350); });
  document.getElementById('waRunNow')?.addEventListener('click', async () => {
    const b = document.getElementById('waRunNow');
    b.disabled = true;
    try {
      const r = await api('/api/notifications/run', { method: 'POST' });
      showToast(r.enabled === false ? 'WhatsApp is switched off' : `Done · ${r.sent || 0} sent`, r.enabled === false ? 'error' : 'success');
      go();
    } catch (err) { showToast(err.message, 'error'); b.disabled = false; }
  });
}

/* ================================================================
   SEND BY HAND — used from Finance (register, defaulters, receipts)
   ================================================================ */
async function waOpenSendModal(eventKey, userIds, receiptId){
  const labels = { overdue_reminder: 'Overdue reminder · थकबाकी आठवण', due_reminder: 'Payment reminder · आठवण',
                   payment_received: 'Receipt · पावती', online_payment: 'Receipt · पावती' };
  openModal(`WhatsApp — ${labels[eventKey] || eventKey}`, finLoadingHtml(),
    `<button class="btn btn-ghost" id="cancelBtn">Cancel</button><button class="btn btn-primary" id="waSendGo" disabled>Send</button>`);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  const req = { event_key: eventKey, user_ids: userIds || [], receipt_id: receiptId || null };
  let prev;
  try { prev = await api('/api/notifications/send', { method: 'POST', body: { ...req, confirm: false } }); }
  catch (err) {
    document.getElementById('modalBody').innerHTML = `${finErrorHtml(err)}<div class="fin-note">Set it up in <strong>WhatsApp</strong> (left menu).</div>`;
    return;
  }
  document.getElementById('modalBody').innerHTML = `
    ${prev.test_mode ? `<div class="fin-warn">Test mode is on: messages go to the test number, not the tenants.</div>` : ''}
    <div style="font-size:15px; margin-bottom:8px;"><strong>${prev.will_send}</strong> message(s) will be sent · approx. cost <strong>${finMoney(prev.estimated_cost)}</strong></div>
    ${prev.recipients.length ? `<div class="fin-muted" style="margin-bottom:8px;">${prev.recipients.slice(0, 12).map(escapeHtml).join(', ')}${prev.recipients.length > 12 ? ` and ${prev.recipients.length - 12} more` : ''}</div>` : ''}
    ${prev.skipped.length ? `<div class="fin-note"><strong>Skipped:</strong><br>${prev.skipped.map(s => `${escapeHtml(s.name || '')} — ${escapeHtml(s.reason)}`).join('<br>')}</div>` : ''}`;
  const go = document.getElementById('waSendGo');
  go.disabled = prev.will_send === 0;
  go.addEventListener('click', async () => {
    await withSavingState('waSendGo', async () => {
      const r = await api('/api/notifications/send', { method: 'POST', body: { ...req, confirm: true } });
      closeModal();
      showToast(r.message, 'success');
    }, 'Sending…');
  });
}

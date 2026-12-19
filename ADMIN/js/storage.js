/* ================================================================
   ADMIN/js/storage.js — Settings → "File storage" card.

   Where NEW meter photos and agreement files are saved: this server's
   disk (default) or an S3 bucket (AWS S3, Cloudflare R2, MinIO).
   Every file remembers where it is, so switching never hides older
   files; "Move files" copies them across in batches.

   Backend: routers/storage.py. Saved separately from the main
   Settings form (its own Save button) because switching to S3 runs a
   connection test first.
   ================================================================ */

const ST_AREA = { meter_photos: 'Meter photos', agreements: 'Agreement files' };

async function renderStorageCard(){
  const box = document.getElementById('storageCard');
  if (!box) return;
  box.innerHTML = `<div class="card card-pad">${finLoadingHtml()}</div>`;
  let v;
  try { v = await api('/api/storage'); }
  catch (err) { box.innerHTML = `<div class="card card-pad">${finErrorHtml(err)}</div>`; return; }
  state.storage = v;
  const by = {}; v.settings.forEach(s => { by[s.key] = s; });
  const val = (k) => by[k] ? by[k].value : '';
  const s3 = v.backend === 's3';
  const field = (k, ph, type) => {
    const s = by[k];
    const secret = s.type === 'secret';
    return `<div class="field">
      <label for="st_${k}">${escapeHtml(s.label)}${secret && s.is_set ? ' <span class="fin-tag fin-tag-green">saved</span>' : ''}</label>
      <input id="st_${k}" data-st-key="${k}" type="${secret ? 'password' : (type || 'text')}" autocomplete="off"
        value="${secret ? '' : escapeHtml(String(s.value ?? ''))}" placeholder="${escapeHtml(secret && s.is_set ? '•••••••• saved — type only to change' : (ph || ''))}">
      <div class="hint">${escapeHtml(s.help)}</div></div>`;
  };
  const tot = v.totals;
  box.innerHTML = `
  <div class="card" style="margin-bottom:16px;">
    <div class="card-pad" style="padding-bottom:6px; display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; align-items:center;">
      <h3 style="font-size:15.5px; margin:0;">File storage · फाइल कुठे ठेवायच्या</h3>
      <span class="pill fin-pill ${s3 ? 'st-paid' : 'st-nobill'}"><span class="pill-dot"></span>New uploads → ${s3 ? 'S3 bucket' : 'this server'}</span>
    </div>
    <div class="card-pad" style="padding-top:8px;">
      ${v.warning ? `<div class="fin-warn">${escapeHtml(v.warning)}</div>` : ''}
      <div class="st-counts">
        ${Object.entries(v.files).map(([a, c]) => `
          <div class="st-count"><div class="fin-muted">${ST_AREA[a] || a}</div>
            <div><strong class="mono">${c.local}</strong> on this server · <strong class="mono">${c.s3}</strong> in S3</div></div>`).join('')}
      </div>
      <div class="field"><label>Save new photos and agreement files on</label>
        <div class="nt-aud">
          <label class="nt-radio"><input type="radio" name="stBackend" value="local" ${!s3 ? 'checked' : ''} ${v.local_disabled ? 'disabled' : ''}> This server's disk <span class="fin-muted">(free, one server)</span></label>
          <label class="nt-radio"><input type="radio" name="stBackend" value="s3" ${s3 ? 'checked' : ''}> S3 bucket <span class="fin-muted">(AWS S3 / Cloudflare R2 / MinIO — needed for several servers or Kubernetes)</span></label>
        </div>
        <div class="hint">Files already saved keep opening wherever they are. To bring them over, use “Move files” below.</div></div>
      <div id="stS3" style="${s3 ? '' : 'display:none;'}">
        <div class="settings-grid">
          ${field('storage.s3_bucket', 'e.g. sahyadri-files')}
          ${field('storage.s3_region', 'ap-south-1')}
          ${field('storage.s3_access_key', 'AKIA…')}
          ${field('storage.s3_secret_key')}
          ${field('storage.s3_endpoint', 'blank for AWS')}
          ${field('storage.s3_prefix', 'optional, e.g. sahyadri/')}
          <div class="field wa-toggle-field"><label class="wa-switch"><input type="checkbox" data-st-key="storage.s3_path_style" ${val('storage.s3_path_style') ? 'checked' : ''}><span>${escapeHtml(by['storage.s3_path_style'].label)}</span></label>
            <div class="hint">${escapeHtml(by['storage.s3_path_style'].help)}</div></div>
        </div>
        <div class="wa-actions"><button type="button" class="btn btn-ghost" id="stTestBtn">Test connection</button></div>
      </div>
      <div class="settings-actions" style="margin-top:4px;"><button type="button" class="btn btn-primary" id="stSaveBtn">Save storage</button></div>

      <div class="st-move">
        <div class="wa-section-title" style="margin-bottom:6px;">Move files</div>
        <div class="fin-muted" style="font-size:13px; margin-bottom:10px;">
          Copies each file, checks the copy, then switches that file over. Safe to stop and run again.
          The old copy is kept unless you tick the box.</div>
        <div class="st-move-row">
          <button type="button" class="btn btn-ghost" id="stToS3" ${tot.local ? '' : 'disabled'}>Move ${tot.local} file(s) → S3</button>
          <button type="button" class="btn btn-ghost" id="stToLocal" ${tot.s3 && !v.local_disabled ? '' : 'disabled'}>Move ${tot.s3} file(s) → this server</button>
          <label class="nt-radio"><input type="checkbox" id="stDelSrc"> Delete the old copy after a checked copy</label>
        </div>
        <div id="stProgress"></div>
      </div>
    </div>
  </div>`;
  box.querySelectorAll('input[name="stBackend"]').forEach(r => r.addEventListener('change', () => {
    const on = document.querySelector('input[name="stBackend"]:checked')?.value === 's3';
    document.getElementById('stS3').style.display = on ? '' : 'none';
  }));
  document.getElementById('stTestBtn')?.addEventListener('click', () => withSavingState('stTestBtn', async () => {
    const r = await api('/api/storage/test', { method: 'POST', body: { values: stValues() } });
    showToast(r.message, 'success');
    const b = document.getElementById('stTestBtn'); if (b){ b.disabled = false; b.innerHTML = 'Test connection'; }
  }, 'Testing…'));
  document.getElementById('stSaveBtn').addEventListener('click', () => withSavingState('stSaveBtn', async () => {
    const values = stValues();
    if (values['storage.backend'] === 's3' && !values['storage.s3_bucket']) throw new Error('Enter the S3 bucket name.');
    const r = await api('/api/storage', { method: 'PUT', body: { values } });
    showToast(r.message, 'success');
    await renderStorageCard();
  }, 'Testing & saving…'));
  document.getElementById('stToS3')?.addEventListener('click', () => stMigrate('s3'));
  document.getElementById('stToLocal')?.addEventListener('click', () => stMigrate('local'));
}

function stValues(){
  const values = { 'storage.backend': document.querySelector('input[name="stBackend"]:checked')?.value || 'local' };
  document.querySelectorAll('[data-st-key]').forEach(el => {
    const k = el.dataset.stKey;
    if (el.type === 'checkbox') values[k] = el.checked;
    else if (el.type === 'password'){ if (el.value.trim()) values[k] = el.value.trim(); }
    else values[k] = el.value.trim();
  });
  return values;
}

async function stMigrate(to){
  const total = (state.storage?.totals || {})[to === 's3' ? 'local' : 's3'] || 0;
  const del = document.getElementById('stDelSrc')?.checked;
  if (del && !confirm(`After each file is copied and checked, its old copy will be DELETED from ${to === 's3' ? 'this server' : 'S3'}. Continue?`)) return;
  const out = document.getElementById('stProgress');
  ['stToS3', 'stToLocal', 'stSaveBtn'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = true; });
  const sum = { moved: 0, already_there: 0, missing: 0, failed: 0, deleted_source: 0, problems: [] };
  let remaining = total, rounds = 0;
  const draw = (done) => {
    const pct = total ? Math.min(100, Math.round((total - remaining) * 100 / total)) : 100;
    out.innerHTML = `<div class="st-bar"><span style="width:${pct}%"></span></div>
      <div class="fin-muted" style="font-size:13px;">${done ? 'Done' : 'Moving…'} ${sum.moved + sum.already_there} of ${total}
        ${sum.missing ? ` · <span class="fin-red">${sum.missing} missing</span>` : ''}${sum.failed ? ` · <span class="fin-red">${sum.failed} failed</span>` : ''}
        ${sum.deleted_source ? ` · ${sum.deleted_source} old copies deleted` : ''}</div>
      ${done && sum.problems.length ? `<ul class="st-problems">${sum.problems.slice(0, 10).map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>` : ''}`;
  };
  draw(false);
  try {
    while (rounds++ < 500){
      const r = await api('/api/storage/migrate', { method: 'POST', body: { to, delete_source: !!del, batch: 50 } });
      ['moved', 'already_there', 'missing', 'failed', 'deleted_source'].forEach(k => { sum[k] += r[k] || 0; });
      sum.problems = sum.problems.concat(r.problems || []);
      remaining = r.remaining;
      draw(false);
      if (!r.remaining || (r.moved + r.already_there) === 0) break;      // finished, or only problem files left
    }
    draw(true);
    showToast(sum.failed || sum.missing ? 'Finished with some problems — see the list' : 'All files moved', sum.failed || sum.missing ? 'error' : 'success');
  } catch (err) {
    showToast(err.message, 'error');
    draw(true);
  }
  const keep = out.innerHTML;
  await renderStorageCard();
  const again = document.getElementById('stProgress'); if (again) again.innerHTML = keep;
}

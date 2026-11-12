/* ================================================================
   ADMIN/js/agreement-docs.js — agreement documents for one
   tenant + shop, shown inside the "Edit agreement" modal
   (openEditAgreementModal in finance.js).

   Upload / view / download / delete. Files never have a public URL:
   every fetch carries the auth header and the result is turned into
   an object URL, the same pattern as meter photos.
   ================================================================ */

const AGREEMENT_DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

function agreementDocsSectionHtml(){
  return `
    <div class="agreement-docs" style="margin-top:18px; border-top:1px solid var(--line); padding-top:14px;">
      <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
        <strong style="font-size:14px;">Agreement documents</strong>
        <span style="font-size:11.5px; color:var(--muted);">The tenant can view &amp; download these</span>
      </div>
      <div id="agreementDocsList"><div style="padding:10px 0; color:var(--muted); font-size:13px;"><span class="spinner dark"></span> Loading…</div></div>

      <div style="display:grid; grid-template-columns:1fr; gap:8px; margin-top:12px;">
        <div class="form-field">
          <label for="agreementDocTitle">Title <span style="color:var(--muted); font-weight:400;">(optional)</span></label>
          <input type="text" id="agreementDocTitle" maxlength="150" placeholder="e.g. Signed agreement 2026–27">
        </div>
        <div class="form-field">
          <label for="agreementDocFile">File</label>
          <input type="file" id="agreementDocFile" accept="${AGREEMENT_DOC_ACCEPT}">
          <div style="font-size:11.5px; color:var(--muted); margin-top:5px;">PDF, JPG or PNG. Uploads immediately — no need to press Save.</div>
        </div>
        <div>
          <button type="button" class="btn btn-ghost btn-sm" id="agreementDocUploadBtn">Upload document</button>
        </div>
      </div>
    </div>`;
}

function fileSizeFmt(bytes){
  const n = Number(bytes || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function renderAgreementDocsList(docs){
  const el = document.getElementById('agreementDocsList');
  if (!el) return;
  if (!docs.length){
    el.innerHTML = `<div style="padding:8px 0; color:var(--muted); font-size:13px;">No documents uploaded yet.</div>`;
    return;
  }
  el.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>Document</th><th>Uploaded</th><th class="num">Size</th><th></th></tr></thead>
      <tbody>${docs.map(d => `
        <tr>
          <td>
            <div>${escapeHtml(d.title || d.original_name || `Document #${d.id}`)}</div>
            ${d.title && d.original_name ? `<div style="font-size:11.5px; color:var(--muted);">${escapeHtml(d.original_name)}</div>` : ''}
          </td>
          <td>${dateFmt(d.uploaded_at)}${d.uploaded_by_name ? `<div style="font-size:11.5px; color:var(--muted);">${escapeHtml(d.uploaded_by_name)}</div>` : ''}</td>
          <td class="num">${fileSizeFmt(d.size_bytes)}</td>
          <td style="white-space:nowrap; text-align:right;">
            <button type="button" class="btn btn-ghost btn-sm" data-doc-view="${d.id}">View</button>
            <button type="button" class="btn btn-ghost btn-sm" data-doc-download="${d.id}">Download</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-doc-delete="${d.id}">Delete</button>
          </td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;

  el.querySelectorAll('[data-doc-view]').forEach(b =>
    b.addEventListener('click', () => openAgreementDocument(Number(b.dataset.docView), true)));
  el.querySelectorAll('[data-doc-download]').forEach(b =>
    b.addEventListener('click', () => openAgreementDocument(Number(b.dataset.docDownload), false)));
  // Two-step delete: first click arms the button, second click deletes.
  el.querySelectorAll('[data-doc-delete]').forEach(b =>
    b.addEventListener('click', async () => {
      if (!b.dataset.armed){
        b.dataset.armed = '1';
        b.textContent = 'Confirm delete';
        setTimeout(() => { if (b.isConnected){ delete b.dataset.armed; b.textContent = 'Delete'; } }, 4000);
        return;
      }
      b.disabled = true;
      try {
        await api(`/api/agreement-documents/${b.dataset.docDelete}`, { method: 'DELETE' });
        showToast('Document deleted', 'success');
        await loadAgreementDocs(state._agreementDocsCtx.userId, state._agreementDocsCtx.shopId);
      } catch (err) {
        showToast(err.message || 'Could not delete', 'error');
        b.disabled = false;
      }
    }));
}

async function loadAgreementDocs(userId, shopId){
  state._agreementDocsCtx = { userId, shopId };
  try {
    const d = await api(`/api/user/${userId}/shop/${shopId}/agreement-documents`);
    renderAgreementDocsList(d.documents || []);
  } catch (err) {
    const el = document.getElementById('agreementDocsList');
    if (el) el.innerHTML = `<div class="error-banner"><span>${escapeHtml(err.message)}</span></div>`;
  }
}

/* Fetch with the auth header, then open in a new tab (view) or save (download). */
async function openAgreementDocument(docId, inline){
  // Open the tab synchronously, inside the click, so pop-up blockers allow it.
  const tab = inline ? window.open('', '_blank') : null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/agreement-documents/${docId}/download${inline ? '?inline=true' : ''}`, {
      headers: { 'Authorization': `Bearer ${state.token}` },
    });
    if (!res.ok){
      const data = await res.json().catch(() => null);
      if (res.status === 401) handleAuthExpired();
      throw new Error(data?.detail || `Could not load the document (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (inline){
      if (tab) tab.location.href = url; else window.open(url, '_blank');
    } else {
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="([^"]+)"/);
      const a = document.createElement('a');
      a.href = url;
      a.download = m ? m[1] : `agreement-${docId}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    if (tab) tab.close();
    showToast(err.message || 'Could not load the document', 'error');
  }
}

function wireAgreementDocUpload(userId, shopId){
  document.getElementById('agreementDocUploadBtn')?.addEventListener('click', async () => {
    const input = document.getElementById('agreementDocFile');
    const file = input?.files[0];
    if (!file){ showToast('Choose a file to upload', 'error'); return; }

    const btn = document.getElementById('agreementDocUploadBtn');
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner dark"></span> Uploading…`;
    try {
      const body = new FormData();
      body.append('file', file);
      const title = document.getElementById('agreementDocTitle').value.trim();
      if (title) body.append('title', title);
      // FormData must not go through api() — the browser sets the multipart boundary.
      const res = await fetch(`${API_BASE_URL}/api/user/${userId}/shop/${shopId}/agreement-documents`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${state.token}` },
        body,
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) handleAuthExpired();
      if (!res.ok) throw new Error(data?.detail || `Upload failed (${res.status})`);

      showToast('Agreement uploaded', 'success');
      input.value = '';
      document.getElementById('agreementDocTitle').value = '';
      await loadAgreementDocs(userId, shopId);
    } catch (err) {
      showToast(err.message || 'Upload failed', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  });
}

/* ================================================================
   AGREEMENT HISTORY — every agreement ever uploaded for a shop,
   past tenants included. Opened from the 📄 button on the Shops
   list. Once a tenant leaves, this is the only screen that still
   reaches their signed agreement (the Edit-agreement modal above is
   tied to the tenant assigned right now). Read-only on purpose:
   uploading belongs to the current assignment.
   ================================================================ */
function docIcon(){ return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`; }

async function openShopAgreementHistory(shopId, shopNumber){
  openModal(`Agreement history — ${shopNumber || ''}`,
    `<div style="text-align:center; padding:24px 0;"><div class="spinner dark" style="margin:0 auto;"></div></div>`,
    `<button class="btn btn-ghost" id="agrHistCloseBtn">Close</button>`);
  document.getElementById('agrHistCloseBtn').addEventListener('click', closeModal);
  const body = document.getElementById('modalBody');
  try {
    const d = await api(`/api/shops/${shopId}/agreement-documents`);
    const docs = d.documents || [];
    if (!docs.length){
      body.innerHTML = `<div style="padding:16px 0; color:var(--muted); font-size:13.5px;">No agreement documents have been uploaded for this shop yet.<br>Upload one from the ✎ <strong>Edit agreement</strong> button of the assigned tenant.</div>`;
      return;
    }
    body.innerHTML = `
      <div style="font-size:12px; color:var(--muted); margin-bottom:8px;">All tenants, newest first. Tenants only ever see their own agreements.</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Tenant</th><th>Document</th><th>Uploaded</th><th class="num">Size</th><th></th></tr></thead>
        <tbody>${docs.map(doc => `
          <tr>
            <td>
              <div>${escapeHtml(doc.tenant_name || `User #${doc.user_id}`)}</div>
              <div style="font-size:11.5px; color:${doc.is_current_tenant ? 'var(--green)' : 'var(--muted)'};">
                ${doc.is_current_tenant ? 'Current tenant' : 'Past tenant'}${doc.tenant_mobile ? ` · ${escapeHtml(doc.tenant_mobile)}` : ''}
              </div>
            </td>
            <td>
              <div>${escapeHtml(doc.title || doc.original_name || `Document #${doc.id}`)}</div>
              ${doc.title && doc.original_name ? `<div style="font-size:11.5px; color:var(--muted);">${escapeHtml(doc.original_name)}</div>` : ''}
            </td>
            <td>${dateFmt(doc.uploaded_at)}${doc.uploaded_by_name ? `<div style="font-size:11.5px; color:var(--muted);">${escapeHtml(doc.uploaded_by_name)}</div>` : ''}</td>
            <td class="num">${fileSizeFmt(doc.size_bytes)}</td>
            <td style="white-space:nowrap; text-align:right;">
              <button type="button" class="btn btn-ghost btn-sm" data-hist-view="${doc.id}">View</button>
              <button type="button" class="btn btn-ghost btn-sm" data-hist-download="${doc.id}">Download</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table></div>`;
    body.querySelectorAll('[data-hist-view]').forEach(b =>
      b.addEventListener('click', () => openAgreementDocument(Number(b.dataset.histView), true)));
    body.querySelectorAll('[data-hist-download]').forEach(b =>
      b.addEventListener('click', () => openAgreementDocument(Number(b.dataset.histDownload), false)));
  } catch (err) {
    body.innerHTML = `<div class="error-banner"><span>${escapeHtml(err.message)}</span></div>`;
  }
}


/* ================================================================
   ADMIN/js/finance-hub.js — the Finance section (rebuilt 2026-11)

   Replaces the old Add / Edit & delete / View tabs with four views
   built around the questions an admin actually asks:

     1. MONTH REGISTER  — for one month: every tenant + shop, what was
                          billed, what is paid, what is still owed.
     2. TENANT LEDGER   — one tenant, 12 months, running balance, every
                          bill and payment with edit/delete.
     3. DEFAULTERS      — everyone who owes money, biggest first.
     4. DEPOSITS        — jumps to the existing Deposits screen.

   Data:  GET /api/finance/register | /tenant/{id}/ledger | /defaulters
          (routers/finance.py). Read-only.
   Writes: reuse the existing modals — openBillModal (bill-modal.js),
          renderPaymentForm / openRecordPaymentModal (payment-modal.js),
          openEditBillModal / confirmDeleteBill / openEditPaymentModal /
          confirmDeletePayment (billing.js). They all finish with
          renderView('billing'), which lands back here with state kept.
   ================================================================ */

const FIN_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const FIN_MONTHS_SHORT = FIN_MONTHS.map(m => m.slice(0,3));

const FIN_STATUS = {
  paid:    { label:'Paid',    cls:'st-paid' },
  partial: { label:'Partial', cls:'st-partial' },
  unpaid:  { label:'Unpaid',  cls:'st-unpaid' },
  no_bill: { label:'No bill', cls:'st-nobill' },
  pending: { label:'Unpaid',  cls:'st-unpaid' },   // bill-level status
};

function finState(){
  if (!state.fin){
    const now = new Date();
    state.fin = {
      tab: 'register',
      year: now.getFullYear(), month: now.getMonth() + 1,
      complexId: '', status: 'all', q: '', expanded: {},
      reg: null,
      ledgerUser: '', ledgerYear: now.getFullYear(), ledgerShop: '', ledgerMonth: null, ledger: null,
      defMin: 1, defOverdue: false, defComplex: '', defQ: '', def: null,
    };
  }
  return state.fin;
}

const finMoney = (n) => currency(n);
const finNum = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
function finPill(status, overdue){
  const s = FIN_STATUS[status] || { label: status, cls: '' };
  return `<span class="pill fin-pill ${s.cls}"><span class="pill-dot"></span>${s.label}</span>${overdue ? ' <span class="fin-tag fin-tag-red" title="Past due date">Overdue</span>' : ''}`;
}
function finZero(n, html){ return Number(n || 0) === 0 ? '<span class="fin-zero">—</span>' : (html ?? finMoney(n)); }
function finEmptyIcon(){ return typeof emptyIcon === 'function' ? emptyIcon() : ''; }

/* ================================================================
   SHELL
   ================================================================ */
async function financeHubView(){
  await Promise.all([
    ensureLoaded('complexes','/api/complex'),
    ensureLoaded('users','/api/user'),
  ]);
  const f = finState();
  const tabs = [
    ['register',   'Month register'],
    ['ledger',     'Tenant ledger'],
    ['defaulters', 'Defaulters'],
    ['deposits',   'Deposits ↗'],
  ];
  return `
  <div class="fin-head">
    <div class="fin-tabs" role="tablist">
      ${tabs.map(([k, label]) => `<button type="button" class="fin-tab ${f.tab===k?'active':''}" data-fin-tab="${k}">${label}</button>`).join('')}
    </div>
    <div class="fin-head-actions">
      <button type="button" class="btn btn-ghost" id="finNewBillBtn">+ New bill</button>
      <button type="button" class="btn btn-primary" id="finRecordPayBtn">Record payment</button>
    </div>
  </div>
  <div id="finBody"></div>`;
}

function attachFinanceHubHandlers(){
  const f = finState();

  // Drill-ins from the dashboard / reports still land somewhere sensible.
  if (pendingBillsViewFilter){
    const g = pendingBillsViewFilter;
    pendingBillsViewFilter = null;
    const now = new Date();
    if (g === 'overdue' || g === 'outstanding'){
      f.tab = 'defaulters'; f.defOverdue = (g === 'overdue');
    } else {
      f.tab = 'register'; f.year = now.getFullYear(); f.month = now.getMonth() + 1;
      f.status = g === 'paid' ? 'paid' : g === 'partial' ? 'partial' : 'owing';
    }
    document.querySelectorAll('[data-fin-tab]').forEach(b => b.classList.toggle('active', b.dataset.finTab === f.tab));
  }

  document.querySelectorAll('[data-fin-tab]').forEach(btn => btn.addEventListener('click', () => {
    const t = btn.dataset.finTab;
    if (t === 'deposits'){ navigateTo('deposits'); return; }
    f.tab = t;
    document.querySelectorAll('[data-fin-tab]').forEach(b => b.classList.toggle('active', b.dataset.finTab === t));
    renderFinBody(true);
  }));
  document.getElementById('finNewBillBtn').addEventListener('click', () =>
    openBillModal(f.tab === 'ledger' && f.ledgerUser ? Number(f.ledgerUser) : undefined));
  document.getElementById('finRecordPayBtn').addEventListener('click', () => {
    if (f.tab === 'ledger' && f.ledgerUser) finPayForTenant(Number(f.ledgerUser));
    else { state.loaded.bills = false; openPaymentModal(); }
  });

  // Every arrival here (including the renderView('billing') that each
  // add/edit/delete modal ends with) may follow a change: always refetch.
  f.reg = null; f.ledger = null; f.def = null;
  renderFinBody(true);
}

function renderFinBody(refetch){
  const f = finState();
  if (f.tab === 'ledger') return renderFinLedger(refetch);
  if (f.tab === 'defaulters') return renderFinDefaulters(refetch);
  return renderFinRegister(refetch);
}

function finLoadingHtml(){
  return `<div style="text-align:center; padding:40px 0;"><div class="spinner dark" style="margin:0 auto;"></div><div style="margin-top:10px; color:var(--muted); font-size:13px;">Loading…</div></div>`;
}
function finErrorHtml(err){
  return `<div class="error-banner"><span>${escapeHtml(err.message || String(err))}</span></div>`;
}

/* ---- shared actions (reuse the existing modals) ---- */
async function finPayForTenant(userId, shopId){
  state.loaded.bills = false;
  await ensureLoaded('shops','/api/shop');
  const shop = (shopId && state.cache.shops.find(s => s.id === shopId))
    || state.cache.shops.find(s => s.assigned_to && s.assigned_to.id === userId);
  await renderPaymentForm({ preselectedUserId: userId, preselectedComplexId: shop?.complex_id || '' });
}
async function finPayBill(billId){
  state.loaded.bills = false;
  await openRecordPaymentModal(billId);
}
async function finEditBill(billId){
  state.loaded.bills = false;
  await ensureLoaded('bills','/api/bill');
  openEditBillModal(billId);
}
async function finEditPayment(paymentId){
  state.loaded.payments = false;
  await ensureLoaded('payments','/api/payment');
  openEditPaymentModal(paymentId);
}
function finOpenLedger(userId, shopId, year){
  const f = finState();
  f.tab = 'ledger';
  f.ledgerUser = String(userId);
  f.ledgerShop = shopId ? String(shopId) : '';
  if (year) f.ledgerYear = year;
  f.ledgerMonth = null;
  f.ledger = null;
  document.querySelectorAll('[data-fin-tab]').forEach(b => b.classList.toggle('active', b.dataset.finTab === 'ledger'));
  renderFinBody(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* Wires every [data-fin-act] button inside `root`. Bill/payment objects
   come from the last fetched data via the lookup functions. */
function finWireActions(root, lookup){
  root.querySelectorAll('[data-fin-act]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const act = btn.dataset.finAct;
    const id = Number(btn.dataset.id);
    if (act === 'pay-bill') return finPayBill(id);
    if (act === 'edit-bill') return finEditBill(id);
    if (act === 'del-bill') return confirmDeleteBill(lookup.bill(id));
    if (act === 'edit-pay') return finEditPayment(id);
    if (act === 'del-pay') return confirmDeletePayment(lookup.payment(id));
    if (act === 'pay-tenant') return finPayForTenant(id, Number(btn.dataset.shop) || null);
    if (act === 'ledger') return finOpenLedger(id, Number(btn.dataset.shop) || null, Number(btn.dataset.year) || null);
    if (act === 'new-bill') return openBillModal(id);
  }));
}

function finBillsTableHtml(bills, opts = {}){
  if (!bills.length) return `<div class="empty-compact">No bills.</div>`;
  return `
  <div class="table-wrap fin-inner-table"><table>
    <thead><tr>
      <th>Bill</th>${opts.showMonth ? '<th>Month</th>' : ''}<th>Bill date</th><th>Due date</th>
      <th class="num">Amount</th><th class="num">Paid</th><th class="num">Still due</th><th>Status</th><th></th>
    </tr></thead>
    <tbody>${bills.map(b => `
      <tr>
        <td><strong>${escapeHtml(b.bill_type)}</strong> <span class="fin-muted">#${b.id}</span>${b.description ? `<div class="fin-muted">${escapeHtml(b.description)}</div>` : ''}</td>
        ${opts.showMonth ? `<td>${b.bill_date ? FIN_MONTHS_SHORT[new Date(b.bill_date).getMonth()] : '—'}</td>` : ''}
        <td>${dateFmt(b.bill_date)}</td>
        <td>${b.due_date ? dateFmt(b.due_date) : '—'}</td>
        <td class="num">${finMoney(b.payable)}</td>
        <td class="num">${finZero(b.paid)}</td>
        <td class="num ${b.pending > 0 ? 'fin-red' : ''}">${finZero(b.pending)}</td>
        <td>${finPill(b.status, b.overdue)}</td>
        <td class="fin-actions">
          ${b.pending > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-fin-act="pay-bill" data-id="${b.id}">Pay</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="edit-bill" data-id="${b.id}">Edit</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-fin-act="del-bill" data-id="${b.id}">Delete</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

function finPaymentsTableHtml(payments){
  if (!payments.length) return `<div class="empty-compact">No payments.</div>`;
  return `
  <div class="table-wrap fin-inner-table"><table>
    <thead><tr><th>Date</th><th class="num">Amount</th><th>Method</th><th>For bill</th><th>Remarks</th><th></th></tr></thead>
    <tbody>${payments.map(p => `
      <tr>
        <td>${dateFmt(p.payment_date)}</td>
        <td class="num"><strong>${finMoney(p.amount)}</strong></td>
        <td>${escapeHtml(p.payment_method || '—')}${p.online ? ' <span class="fin-tag">Online</span>' : ''}</td>
        <td>${escapeHtml(p.bill_type || '')} <span class="fin-muted">#${p.bill_id}${p.bill_date ? ' · ' + FIN_MONTHS_SHORT[new Date(p.bill_date).getMonth()] + ' ' + new Date(p.bill_date).getFullYear() : ''}</span></td>
        <td class="fin-muted">${escapeHtml(p.remarks || '')}</td>
        <td class="fin-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="edit-pay" data-id="${p.id}">Edit</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-fin-act="del-pay" data-id="${p.id}">Delete</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

function finComplexOptions(selected){
  return `<option value="">All ${escapeHtml(typeof LP === 'function' ? LP('complex') : 'complexes')}</option>` +
    (state.cache.complexes || []).map(c => `<option value="${c.id}" ${String(selected)===String(c.id)?'selected':''}>${escapeHtml(c.name)}</option>`).join('');
}

/* ================================================================
   1. MONTH REGISTER
   ================================================================ */
async function renderFinRegister(refetch){
  const f = finState();
  const body = document.getElementById('finBody');
  if (!body) return;
  if (refetch || !f.reg){
    body.innerHTML = finRegisterToolbarHtml() + finLoadingHtml();
    wireFinRegisterToolbar();
    try {
      const qs = new URLSearchParams({ year: f.year, month: f.month });
      if (f.complexId) qs.set('complex_id', f.complexId);
      f.reg = await api(`/api/finance/register?${qs}`);
    } catch (err) {
      body.innerHTML = finRegisterToolbarHtml() + finErrorHtml(err);
      wireFinRegisterToolbar();
      return;
    }
  }
  body.innerHTML = finRegisterToolbarHtml() + finRegisterSummaryHtml() + `<div id="finRegTable"></div>`;
  wireFinRegisterToolbar();
  document.getElementById('finShowMissing')?.addEventListener('click', () => {
    f.status = 'missing';
    document.querySelectorAll('[data-fin-status]').forEach(x => x.classList.toggle('active', x.dataset.finStatus === 'missing'));
    renderFinRegisterTable();
  });
  renderFinRegisterTable();
}

function finRegisterToolbarHtml(){
  const f = finState();
  const now = new Date();
  const isThisMonth = f.year === now.getFullYear() && f.month === now.getMonth() + 1;
  const years = [];
  for (let y = now.getFullYear() + 1; y >= now.getFullYear() - 6; y--) years.push(y);
  if (!years.includes(f.year)) years.push(f.year);
  const chips = [
    ['all','All'], ['owing','Owes money'], ['unpaid','Unpaid'], ['partial','Partial'],
    ['paid','Paid'], ['no_bill','No bill'], ['missing','Rent bill missing'],
  ];
  return `
  <div class="fin-toolbar">
    <div class="fin-month-nav">
      <button type="button" class="btn-icon" id="finPrevMonth" title="Previous month" aria-label="Previous month">◀</button>
      <select id="finMonthSel" aria-label="Month">${FIN_MONTHS.map((m,i)=>`<option value="${i+1}" ${f.month===i+1?'selected':''}>${m}</option>`).join('')}</select>
      <select id="finYearSel" aria-label="Year">${years.map(y=>`<option ${f.year===y?'selected':''}>${y}</option>`).join('')}</select>
      <button type="button" class="btn-icon" id="finNextMonth" title="Next month" aria-label="Next month">▶</button>
      ${isThisMonth ? '' : `<button type="button" class="btn btn-ghost btn-sm" id="finThisMonth">This month</button>`}
    </div>
    <select id="finComplexSel" class="fin-select">${finComplexOptions(f.complexId)}</select>
    <input type="search" id="finSearch" class="search-input fin-search" placeholder="Search tenant, mobile or shop…" value="${escapeHtml(f.q)}">
    <div class="fin-export">
      <button type="button" class="btn btn-ghost btn-sm" id="finRegExcel" title="Download for Excel">Excel</button>
      <button type="button" class="btn btn-ghost btn-sm" id="finRegPdf">PDF</button>
    </div>
  </div>
  <div class="filter-chips fin-chips">
    ${chips.map(([k,l]) => `<button type="button" class="chip ${f.status===k?'active':''}" data-fin-status="${k}">${l}</button>`).join('')}
  </div>`;
}

function wireFinRegisterToolbar(){
  const f = finState();
  const go = () => { f.reg = null; f.expanded = {}; renderFinRegister(true); };
  const shift = (d) => {
    let m = f.month + d, y = f.year;
    if (m < 1){ m = 12; y--; }
    if (m > 12){ m = 1; y++; }
    f.month = m; f.year = y; go();
  };
  document.getElementById('finPrevMonth')?.addEventListener('click', () => shift(-1));
  document.getElementById('finNextMonth')?.addEventListener('click', () => shift(1));
  document.getElementById('finThisMonth')?.addEventListener('click', () => {
    const n = new Date(); f.year = n.getFullYear(); f.month = n.getMonth() + 1; go();
  });
  document.getElementById('finMonthSel')?.addEventListener('change', (e) => { f.month = Number(e.target.value); go(); });
  document.getElementById('finYearSel')?.addEventListener('change', (e) => { f.year = Number(e.target.value); go(); });
  document.getElementById('finComplexSel')?.addEventListener('change', (e) => { f.complexId = e.target.value; go(); });
  const search = document.getElementById('finSearch');
  search?.addEventListener('input', () => { f.q = search.value; renderFinRegisterTable(); });
  document.querySelectorAll('[data-fin-status]').forEach(c => c.addEventListener('click', () => {
    f.status = c.dataset.finStatus;
    document.querySelectorAll('[data-fin-status]').forEach(x => x.classList.toggle('active', x === c));
    renderFinRegisterTable();
  }));
  document.getElementById('finRegExcel')?.addEventListener('click', exportFinRegisterCsv);
  document.getElementById('finRegPdf')?.addEventListener('click', exportFinRegisterPdf);
}

function finRegisterSummaryHtml(){
  const f = finState();
  const s = f.reg.summary;
  const monthName = `${FIN_MONTHS[f.month-1]} ${f.year}`;
  return `
  <div class="stat-row fin-stats">
    <div class="card stat-card"><div class="label">Billed · ${monthName}</div><div class="value mono">${finMoney(s.billed)}</div>
      <div class="sub">Rent ${finMoney(s.rent)} · Elec ${finMoney(s.electricity)}${s.late_fee ? ` · Late fee ${finMoney(s.late_fee)}` : ''}${s.other ? ` · Other ${finMoney(s.other)}` : ''}</div></div>
    <div class="card stat-card accent-green"><div class="label">Paid for this month</div><div class="value mono">${finMoney(s.paid)}</div>
      <div class="sub">${s.collection_percent}% of billed collected</div></div>
    <div class="card stat-card ${s.due > 0 ? 'accent-rust' : 'accent-green'}"><div class="label">Still due · this month</div><div class="value mono">${finMoney(s.due)}</div>
      <div class="sub">${s.unpaid_count} unpaid · ${s.partial_count} partial · ${s.paid_count} paid</div></div>
    <div class="card stat-card"><div class="label">Cash received in month</div><div class="value mono">${finMoney(s.received_in_month)}</div>
      <div class="sub">All payments dated this month, for any bill</div></div>
    <div class="card stat-card ${s.older_due > 0 ? 'accent-rust' : ''}"><div class="label">Older dues</div><div class="value mono">${finMoney(s.older_due)}</div>
      <div class="sub">Unpaid from earlier months · total owed ${finMoney(s.total_owed)}</div></div>
  </div>
  ${s.rent_bill_missing_count ? `<div class="fin-warn">⚠ ${s.rent_bill_missing_count} assigned ${s.rent_bill_missing_count === 1 ? 'shop has' : 'shops have'} no rent bill for ${monthName}. <button type="button" class="btn btn-ghost btn-sm" id="finShowMissing">Show them</button></div>` : ''}`;
}

function finRegisterFilteredRows(){
  const f = finState();
  const q = f.q.trim().toLowerCase();
  return f.reg.rows.filter(r => {
    if (f.status === 'owing' && !(r.total_owed > 0)) return false;
    if (f.status === 'missing' && !r.rent_bill_missing) return false;
    if (['paid','partial','unpaid','no_bill'].includes(f.status) && r.status !== f.status) return false;
    if (q && ![r.tenant_name, r.mobile, r.shop_number, r.complex_name].some(v => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

function renderFinRegisterTable(){
  const f = finState();
  const el = document.getElementById('finRegTable');
  if (!el || !f.reg) return;
  const rows = finRegisterFilteredRows();
  if (!f.reg.rows.length){
    el.innerHTML = emptyStateHtml('Nothing for this month', 'No tenants are assigned and no bills or payments exist for this month.', finEmptyIcon());
    return;
  }
  if (!rows.length){
    el.innerHTML = `<div class="empty-compact">No tenants match these filters.</div>`;
    return;
  }
  const t = (k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0);
  el.innerHTML = `
  <div class="fin-count">${rows.length} of ${f.reg.rows.length} ${f.reg.rows.length === 1 ? 'row' : 'rows'} · click a row to see its bills and payments</div>
  <div class="table-wrap"><table class="fin-register">
    <thead><tr>
      <th>Tenant</th><th>Shop</th>
      <th class="num">Rent</th><th class="num">Electricity</th><th class="num">Late fee</th><th class="num">Other</th>
      <th class="num fin-strong">Billed</th><th class="num">Paid</th><th class="num">Due</th>
      <th class="num">Older due</th><th class="num fin-strong">Total owed</th><th>Status</th><th></th>
    </tr></thead>
    <tbody>${rows.map(r => finRegisterRowHtml(r)).join('')}</tbody>
    <tfoot><tr>
      <td colspan="2"><strong>Total (${rows.length})</strong></td>
      <td class="num">${finMoney(t('rent'))}</td><td class="num">${finMoney(t('electricity'))}</td>
      <td class="num">${finMoney(t('late_fee'))}</td><td class="num">${finMoney(t('other'))}</td>
      <td class="num fin-strong">${finMoney(t('billed'))}</td><td class="num">${finMoney(t('paid'))}</td>
      <td class="num">${finMoney(t('due'))}</td><td class="num">${finMoney(t('older_due'))}</td>
      <td class="num fin-strong">${finMoney(t('total_owed'))}</td><td colspan="2"></td>
    </tr></tfoot>
  </table></div>`;

  el.querySelectorAll('tr[data-fin-row]').forEach(tr => tr.addEventListener('click', () => {
    const k = tr.dataset.finRow;
    f.expanded[k] = !f.expanded[k];
    renderFinRegisterTable();
  }));
  finWireActions(el, {
    bill: (id) => f.reg.rows.flatMap(r => r.bills).find(b => b.id === id),
    payment: (id) => f.reg.rows.flatMap(r => r.payments).find(p => p.id === id),
  });
}

function finRegisterRowHtml(r){
  const f = finState();
  const key = `${r.user_id}-${r.shop_id}`;
  const open = !!f.expanded[key];
  const monthName = `${FIN_MONTHS[f.month-1]} ${f.year}`;
  return `
  <tr data-fin-row="${key}" class="fin-row ${open ? 'open' : ''}">
    <td>
      <div class="fin-name">${open ? '▾' : '▸'} ${escapeHtml(r.tenant_name)}</div>
      <div class="fin-muted">${escapeHtml(r.mobile || '')}${r.is_current ? '' : ' · <span class="fin-tag">Past tenant</span>'}</div>
    </td>
    <td><span class="mono">${escapeHtml(r.shop_number || '—')}</span><div class="fin-muted">${escapeHtml(r.complex_name || '')}</div></td>
    <td class="num">${r.rent_bill_missing ? '<span class="fin-tag fin-tag-amber" title="No rent bill this month">Missing</span>' : finZero(r.rent)}</td>
    <td class="num">${finZero(r.electricity)}</td>
    <td class="num">${finZero(r.late_fee)}</td>
    <td class="num">${finZero(r.other)}</td>
    <td class="num fin-strong">${finZero(r.billed)}</td>
    <td class="num fin-green">${finZero(r.paid)}</td>
    <td class="num ${r.due > 0 ? 'fin-red' : ''}">${finZero(r.due)}</td>
    <td class="num ${r.older_due > 0 ? 'fin-red' : ''}" title="${r.older_unpaid_bills} unpaid bill(s) from earlier months">${finZero(r.older_due)}</td>
    <td class="num fin-strong ${r.total_owed > 0 ? 'fin-red' : ''}">${finZero(r.total_owed)}</td>
    <td>${finPill(r.status, r.overdue)}</td>
    <td class="fin-actions">
      ${r.total_owed > 0 ? `<button type="button" class="btn btn-primary btn-sm" data-fin-act="pay-tenant" data-id="${r.user_id}" data-shop="${r.shop_id}" title="Record a payment — applied to the oldest bills first">+ Pay</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-fin-act="ledger" data-id="${r.user_id}" data-year="${f.year}" title="Open this tenant's ledger">Ledger</button>
    </td>
  </tr>
  ${open ? `
  <tr class="fin-detail"><td colspan="13">
    <div class="fin-detail-grid">
      <div>
        <div class="fin-detail-head">
          <strong>Bills for ${monthName}</strong>
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="new-bill" data-id="${r.user_id}">+ Add bill</button>
        </div>
        ${r.rent_bill_missing ? `<div class="fin-warn" style="margin:0 0 8px;">No rent bill for this month (rent ${finMoney(r.monthly_rent)}). Use <strong>+ Add bill</strong> → Rent.</div>` : ''}
        ${finBillsTableHtml(r.bills)}
        ${r.older_due > 0 ? `<div class="fin-note">Also owes <strong class="fin-red">${finMoney(r.older_due)}</strong> on ${r.older_unpaid_bills} older bill${r.older_unpaid_bills === 1 ? '' : 's'} — open the <button type="button" class="btn-link" data-fin-act="ledger" data-id="${r.user_id}" data-year="${f.year}">Ledger</button> to see them.</div>` : ''}
      </div>
      <div>
        <div class="fin-detail-head"><strong>Payments received in ${monthName}</strong><span class="fin-muted">${finMoney(r.received_in_month)}</span></div>
        ${finPaymentsTableHtml(r.payments)}
      </div>
    </div>
  </td></tr>` : ''}`;
}

/* ================================================================
   2. TENANT LEDGER
   ================================================================ */
function finTenantOptions(selected){
  const tenants = (state.cache.users || []).filter(u => u.role === 'tenant')
    .sort((a, b) => a.name.localeCompare(b.name));
  return `<option value="">— choose a tenant —</option>` + tenants.map(u =>
    `<option value="${u.id}" ${String(selected)===String(u.id)?'selected':''}>${escapeHtml(u.name)} · ${escapeHtml(u.mobile || '')}${u.is_active === false ? ' (inactive)' : ''}</option>`).join('');
}

async function renderFinLedger(refetch){
  const f = finState();
  const body = document.getElementById('finBody');
  if (!body) return;
  const toolbar = () => {
    const d = f.ledger;
    const years = d ? d.years.slice().reverse() : [f.ledgerYear];
    if (!years.includes(f.ledgerYear)) years.unshift(f.ledgerYear);
    return `
    <div class="fin-toolbar">
      <select id="finLedgerUser" class="fin-select fin-select-wide">${finTenantOptions(f.ledgerUser)}</select>
      <select id="finLedgerYear" class="fin-select">${years.map(y => `<option ${y===f.ledgerYear?'selected':''}>${y}</option>`).join('')}</select>
      ${d && d.shops.length > 1 ? `<select id="finLedgerShop" class="fin-select"><option value="">All shops</option>${d.shops.map(s => `<option value="${s.id}" ${String(f.ledgerShop)===String(s.id)?'selected':''}>${escapeHtml(s.shop_number || '#'+s.id)}${s.is_current ? '' : ' (past)'}</option>`).join('')}</select>` : ''}
      ${d ? `<div class="fin-export">
        <button type="button" class="btn btn-ghost btn-sm" id="finLedgerExcel">Excel</button>
        <button type="button" class="btn btn-ghost btn-sm" id="finLedgerPdf">PDF statement</button>
      </div>` : ''}
    </div>`;
  };
  const wire = () => {
    document.getElementById('finLedgerUser')?.addEventListener('change', (e) => {
      f.ledgerUser = e.target.value; f.ledgerShop = ''; f.ledgerMonth = null; f.ledger = null; renderFinLedger(true);
    });
    document.getElementById('finLedgerYear')?.addEventListener('change', (e) => {
      f.ledgerYear = Number(e.target.value); f.ledgerMonth = null; f.ledger = null; renderFinLedger(true);
    });
    document.getElementById('finLedgerShop')?.addEventListener('change', (e) => {
      f.ledgerShop = e.target.value; f.ledgerMonth = null; f.ledger = null; renderFinLedger(true);
    });
    document.getElementById('finLedgerExcel')?.addEventListener('click', exportFinLedgerCsv);
    document.getElementById('finLedgerPdf')?.addEventListener('click', exportFinLedgerPdf);
  };

  if (!f.ledgerUser){
    body.innerHTML = toolbar() + emptyStateHtml('Choose a tenant', 'Pick a tenant above to see every month — billed, paid, still due — with a running balance. Or click "Ledger" on any row of the Month register.', finEmptyIcon());
    wire();
    return;
  }
  if (refetch || !f.ledger){
    body.innerHTML = toolbar() + finLoadingHtml();
    wire();
    try {
      const qs = new URLSearchParams({ year: f.ledgerYear });
      if (f.ledgerShop) qs.set('shop_id', f.ledgerShop);
      f.ledger = await api(`/api/finance/tenant/${f.ledgerUser}/ledger?${qs}`);
    } catch (err) {
      body.innerHTML = toolbar() + finErrorHtml(err);
      wire();
      return;
    }
  }
  const d = f.ledger;
  const sel = f.ledgerMonth;
  const inMonth = (iso) => !sel || (iso && new Date(iso).getMonth() + 1 === sel);
  const bills = d.bills.filter(b => inMonth(b.bill_date));
  const payments = d.payments.filter(p => inMonth(p.payment_date));

  body.innerHTML = toolbar() + `
  <div class="fin-ledger-head card">
    <div>
      <div class="fin-ledger-name">${escapeHtml(d.tenant.name)}</div>
      <div class="fin-muted">${escapeHtml(d.tenant.mobile || '')}${d.tenant.email ? ' · ' + escapeHtml(d.tenant.email) : ''}</div>
      <div class="fin-ledger-shops">${d.shops.map(s => `<span class="fin-tag">${escapeHtml(s.shop_number || '#'+s.id)}${s.complex_name ? ' · ' + escapeHtml(s.complex_name) : ''} · ${finMoney(s.monthly_rent)}/mo${s.is_current ? '' : ' · past'}</span>`).join(' ')}</div>
    </div>
    <div class="fin-ledger-actions">
      ${d.outstanding_now > 0 ? `<button type="button" class="btn btn-primary btn-sm" data-fin-act="pay-tenant" data-id="${d.tenant.id}" data-shop="${f.ledgerShop || ''}">+ Record payment</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-fin-act="new-bill" data-id="${d.tenant.id}">+ New bill</button>
    </div>
  </div>

  <div class="stat-row fin-stats">
    <div class="card stat-card"><div class="label">Owed at start of ${d.year}</div><div class="value mono">${finMoney(d.opening_balance)}</div></div>
    <div class="card stat-card"><div class="label">Billed in ${d.year}</div><div class="value mono">${finMoney(d.totals.billed)}</div></div>
    <div class="card stat-card accent-green"><div class="label">Received in ${d.year}</div><div class="value mono">${finMoney(d.totals.received)}</div></div>
    <div class="card stat-card ${d.outstanding_now > 0 ? 'accent-rust' : 'accent-green'}"><div class="label">Owes right now</div><div class="value mono">${finMoney(d.outstanding_now)}</div>
      <div class="sub">All unpaid bills, every year</div></div>
  </div>

  <div class="fin-section-title">Month by month — ${d.year} <span class="fin-muted">· click a month to filter the lists below</span></div>
  <div class="table-wrap"><table class="fin-ledger-months">
    <thead><tr><th>Month</th><th class="num">Billed</th><th class="num">Paid (for that month)</th><th class="num">Still due</th><th class="num">Cash received</th><th class="num">Balance owed at month end</th><th>Status</th></tr></thead>
    <tbody>${d.months.map(m => `
      <tr data-fin-month="${m.month}" class="fin-row ${sel === m.month ? 'open' : ''} ${m.is_future ? 'fin-future' : ''}">
        <td><strong>${FIN_MONTHS[m.month-1]}</strong></td>
        <td class="num">${finZero(m.billed)}</td>
        <td class="num fin-green">${finZero(m.paid)}</td>
        <td class="num ${m.due > 0 ? 'fin-red' : ''}">${finZero(m.due)}</td>
        <td class="num">${finZero(m.received)}</td>
        <td class="num fin-strong ${m.balance_end > 0 ? 'fin-red' : ''}">${m.is_future ? '<span class="fin-zero">—</span>' : finMoney(m.balance_end)}</td>
        <td>${m.is_future && !m.billed ? '' : finPill(m.status)}</td>
      </tr>`).join('')}
    </tbody>
    <tfoot><tr>
      <td><strong>${d.year}</strong></td>
      <td class="num fin-strong">${finMoney(d.totals.billed)}</td><td class="num">${finMoney(d.totals.paid)}</td>
      <td class="num">${finMoney(d.totals.due)}</td><td class="num">${finMoney(d.totals.received)}</td>
      <td class="num fin-strong">${finMoney(d.closing_balance)}</td><td></td>
    </tr></tfoot>
  </table></div>

  <div class="fin-detail-grid" style="margin-top:18px;">
    <div>
      <div class="fin-detail-head"><strong>Bills${sel ? ' · ' + FIN_MONTHS[sel-1] : ' · ' + d.year}</strong>${sel ? `<button type="button" class="btn btn-ghost btn-sm" id="finLedgerAllMonths">Show whole year</button>` : ''}</div>
      ${finBillsTableHtml(bills, { showMonth: !sel })}
    </div>
    <div>
      <div class="fin-detail-head"><strong>Payments${sel ? ' · ' + FIN_MONTHS[sel-1] : ' · ' + d.year}</strong></div>
      ${finPaymentsTableHtml(payments)}
    </div>
  </div>`;
  wire();
  body.querySelectorAll('tr[data-fin-month]').forEach(tr => tr.addEventListener('click', () => {
    const m = Number(tr.dataset.finMonth);
    f.ledgerMonth = f.ledgerMonth === m ? null : m;
    renderFinLedger(false);
  }));
  document.getElementById('finLedgerAllMonths')?.addEventListener('click', () => { f.ledgerMonth = null; renderFinLedger(false); });
  finWireActions(body, {
    bill: (id) => d.bills.find(b => b.id === id),
    payment: (id) => d.payments.find(p => p.id === id),
  });
}

/* ================================================================
   3. DEFAULTERS
   ================================================================ */
async function renderFinDefaulters(refetch){
  const f = finState();
  const body = document.getElementById('finBody');
  if (!body) return;
  const toolbar = () => `
    <div class="fin-toolbar">
      <select id="finDefComplex" class="fin-select">${finComplexOptions(f.defComplex)}</select>
      <select id="finDefMin" class="fin-select" title="Minimum number of months with something unpaid">
        ${[1,2,3,6,12].map(n => `<option value="${n}" ${f.defMin===n?'selected':''}>Unpaid ${n}+ month${n===1?'':'s'}</option>`).join('')}
      </select>
      <label class="fin-check"><input type="checkbox" id="finDefOverdue" ${f.defOverdue?'checked':''}> Only past due date</label>
      <input type="search" id="finDefSearch" class="search-input fin-search" placeholder="Search tenant, mobile or shop…" value="${escapeHtml(f.defQ)}">
      <div class="fin-export"><button type="button" class="btn btn-ghost btn-sm" id="finDefExcel">Excel</button></div>
    </div>`;
  const wire = () => {
    const go = () => { f.def = null; renderFinDefaulters(true); };
    document.getElementById('finDefComplex')?.addEventListener('change', (e) => { f.defComplex = e.target.value; go(); });
    document.getElementById('finDefMin')?.addEventListener('change', (e) => { f.defMin = Number(e.target.value); go(); });
    document.getElementById('finDefOverdue')?.addEventListener('change', (e) => { f.defOverdue = e.target.checked; go(); });
    const s = document.getElementById('finDefSearch');
    s?.addEventListener('input', () => { f.defQ = s.value; renderFinDefaultersTable(); });
    document.getElementById('finDefExcel')?.addEventListener('click', exportFinDefaultersCsv);
  };
  if (refetch || !f.def){
    body.innerHTML = toolbar() + finLoadingHtml();
    wire();
    try {
      const qs = new URLSearchParams({ min_months: f.defMin, overdue_only: f.defOverdue });
      if (f.defComplex) qs.set('complex_id', f.defComplex);
      f.def = await api(`/api/finance/defaulters?${qs}`);
    } catch (err) {
      body.innerHTML = toolbar() + finErrorHtml(err);
      wire();
      return;
    }
  }
  const s = f.def.summary;
  body.innerHTML = toolbar() + `
  <div class="stat-row fin-stats">
    <div class="card stat-card ${s.tenants ? 'accent-rust' : 'accent-green'}"><div class="label">Tenants who owe</div><div class="value mono">${s.tenants}</div></div>
    <div class="card stat-card accent-rust"><div class="label">Total owed</div><div class="value mono">${finMoney(s.total_owed)}</div></div>
    <div class="card stat-card"><div class="label">Past due date</div><div class="value mono">${finMoney(s.overdue_amount)}</div></div>
  </div>
  <div id="finDefTable"></div>`;
  wire();
  renderFinDefaultersTable();
}

function finDefaultersFilteredRows(){
  const f = finState();
  const q = f.defQ.trim().toLowerCase();
  return f.def.rows.filter(r => !q || [r.tenant_name, r.mobile, ...r.shops.map(s => s.shop_number), ...r.shops.map(s => s.complex_name)]
    .some(v => String(v || '').toLowerCase().includes(q)));
}

function renderFinDefaultersTable(){
  const f = finState();
  const el = document.getElementById('finDefTable');
  if (!el || !f.def) return;
  const rows = finDefaultersFilteredRows();
  if (!f.def.rows.length){
    el.innerHTML = emptyStateHtml('Nobody owes money', 'Every bill matching these filters is fully paid.', finEmptyIcon());
    return;
  }
  if (!rows.length){ el.innerHTML = `<div class="empty-compact">No tenants match this search.</div>`; return; }
  const ago = (days) => days >= 60 ? `${Math.floor(days/30)} months ago` : `${days} day${days===1?'':'s'} ago`;
  el.innerHTML = `
  <div class="table-wrap"><table>
    <thead><tr><th>Tenant</th><th>Shop(s)</th><th class="num">Total owed</th><th class="num">Past due</th><th class="num">Unpaid months</th><th>Oldest unpaid bill</th><th>Last payment</th><th></th></tr></thead>
    <tbody>${rows.map(r => `
      <tr>
        <td>
          <div class="fin-name">${escapeHtml(r.tenant_name)}</div>
          <div class="fin-muted">${r.mobile ? `<a href="tel:${escapeHtml(r.mobile)}">${escapeHtml(r.mobile)}</a>` : ''}${r.is_current_tenant ? '' : ' · <span class="fin-tag">Past tenant</span>'}</div>
        </td>
        <td>${r.shops.map(s => `<div><span class="mono">${escapeHtml(s.shop_number || '#'+s.id)}</span> <span class="fin-muted">${escapeHtml(s.complex_name || '')}</span></div>`).join('')}</td>
        <td class="num fin-strong fin-red">${finMoney(r.total_owed)}</td>
        <td class="num ${r.overdue_amount > 0 ? 'fin-red' : ''}">${finZero(r.overdue_amount)}</td>
        <td class="num">${r.months_unpaid} <span class="fin-muted">(${r.unpaid_bills} bill${r.unpaid_bills===1?'':'s'})</span></td>
        <td>${dateFmt(r.oldest_unpaid_date)}<div class="fin-muted">${ago(r.oldest_unpaid_days)}</div></td>
        <td>${r.last_payment_date ? `${dateFmt(r.last_payment_date)}<div class="fin-muted">${finMoney(r.last_payment_amount)}</div>` : '<span class="fin-red">Never paid</span>'}</td>
        <td class="fin-actions">
          <button type="button" class="btn btn-primary btn-sm" data-fin-act="pay-tenant" data-id="${r.user_id}" data-shop="${r.shops.length === 1 ? r.shops[0].id : ''}">+ Pay</button>
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="ledger" data-id="${r.user_id}">Ledger</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
  finWireActions(el, { bill: () => null, payment: () => null });
}

/* ================================================================
   EXPORTS — CSV opens directly in Excel (UTF-8 BOM so ₹ and Marathi
   names survive); PDF via the jsPDF + autotable already on the page.
   ================================================================ */
function finDownloadCsv(filename, header, rows){
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const finStatusLabel = (s) => (FIN_STATUS[s] || { label: s }).label;
// jsPDF's built-in fonts have no ₹ glyph, so PDFs say "Rs".
const finPdfMoney = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function exportFinRegisterCsv(){
  const f = finState();
  if (!f.reg) return;
  const rows = finRegisterFilteredRows();
  finDownloadCsv(`finance-${f.year}-${String(f.month).padStart(2,'0')}.csv`,
    ['Tenant','Mobile','Shop','Complex','Current tenant','Rent','Electricity','Late fee','Other','Billed','Paid','Due','Older due','Total owed','Cash received in month','Status','Rent bill missing'],
    rows.map(r => [r.tenant_name, r.mobile, r.shop_number, r.complex_name, r.is_current ? 'Yes' : 'No',
      r.rent, r.electricity, r.late_fee, r.other, r.billed, r.paid, r.due, r.older_due, r.total_owed,
      r.received_in_month, finStatusLabel(r.status), r.rent_bill_missing ? 'Yes' : '']));
}

function exportFinRegisterPdf(){
  const f = finState();
  if (!f.reg) return;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const s = f.reg.summary;
  doc.setFontSize(15); doc.text(`Finance register — ${FIN_MONTHS[f.month-1]} ${f.year}`, 40, 40);
  doc.setFontSize(9);
  doc.text(`Billed ${finPdfMoney(s.billed)}   Paid ${finPdfMoney(s.paid)}   Due ${finPdfMoney(s.due)}   Cash received ${finPdfMoney(s.received_in_month)}   Older dues ${finPdfMoney(s.older_due)}   Total owed ${finPdfMoney(s.total_owed)}`, 40, 58);
  const rows = finRegisterFilteredRows();
  doc.autoTable({
    startY: 70,
    head: [['Tenant','Shop','Rent','Elec','Late fee','Other','Billed','Paid','Due','Older due','Total owed','Status']],
    body: rows.map(r => [r.tenant_name + (r.is_current ? '' : ' (past)'), `${r.shop_number || ''}${r.complex_name ? ' · ' + r.complex_name : ''}`,
      finNum(r.rent), finNum(r.electricity), finNum(r.late_fee), finNum(r.other), finNum(r.billed), finNum(r.paid),
      finNum(r.due), finNum(r.older_due), finNum(r.total_owed), finStatusLabel(r.status)]),
    styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
    columnStyles: Object.fromEntries([2,3,4,5,6,7,8,9,10].map(i => [i, { halign: 'right' }])),
    margin: { left: 40, right: 40 },
  });
  doc.save(`finance-${f.year}-${String(f.month).padStart(2,'0')}.pdf`);
}

function exportFinLedgerCsv(){
  const d = finState().ledger;
  if (!d) return;
  finDownloadCsv(`ledger-${d.tenant.name.replace(/\s+/g,'_')}-${d.year}.csv`,
    ['Month','Billed','Paid (for that month)','Still due','Cash received','Balance owed at month end','Status'],
    d.months.map(m => [`${FIN_MONTHS[m.month-1]} ${d.year}`, m.billed, m.paid, m.due, m.received,
      m.is_future ? '' : m.balance_end, m.is_future && !m.billed ? '' : finStatusLabel(m.status)]));
}

function exportFinLedgerPdf(){
  const d = finState().ledger;
  if (!d) return;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFontSize(15); doc.text(`Statement — ${d.tenant.name}`, 40, 42);
  doc.setFontSize(9);
  doc.text(`${d.tenant.mobile || ''}   Shops: ${d.shops.map(s => s.shop_number).filter(Boolean).join(', ')}   Year ${d.year}`, 40, 58);
  doc.text(`Owed at start of year ${finPdfMoney(d.opening_balance)}   Billed ${finPdfMoney(d.totals.billed)}   Received ${finPdfMoney(d.totals.received)}   Owes now ${finPdfMoney(d.outstanding_now)}`, 40, 72);
  doc.autoTable({
    startY: 84,
    head: [['Month','Billed','Paid','Still due','Received','Balance at month end']],
    body: d.months.filter(m => !m.is_future || m.billed).map(m => [FIN_MONTHS[m.month-1], finNum(m.billed), finNum(m.paid), finNum(m.due), finNum(m.received), finNum(m.balance_end)]),
    styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
    columnStyles: Object.fromEntries([1,2,3,4,5].map(i => [i, { halign: 'right' }])),
    margin: { left: 40, right: 40 },
  });
  if (d.bills.length){
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 18,
      head: [['Bill','Bill date','Due date','Amount','Paid','Still due','Status']],
      body: d.bills.map(b => [`${b.bill_type} #${b.id}`, dateFmt(b.bill_date), b.due_date ? dateFmt(b.due_date) : '', finNum(b.payable), finNum(b.paid), finNum(b.pending), finStatusLabel(b.status)]),
      styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
      columnStyles: Object.fromEntries([3,4,5].map(i => [i, { halign: 'right' }])),
      margin: { left: 40, right: 40 },
    });
  }
  if (d.payments.length){
    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 18,
      head: [['Payment date','Amount','Method','For bill','Remarks']],
      body: d.payments.map(p => [dateFmt(p.payment_date), finNum(p.amount), p.payment_method || '', `${p.bill_type || ''} #${p.bill_id}`, p.remarks || '']),
      styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
      columnStyles: { 1: { halign: 'right' } },
      margin: { left: 40, right: 40 },
    });
  }
  doc.save(`statement-${d.tenant.name.replace(/\s+/g,'_')}-${d.year}.pdf`);
}

function exportFinDefaultersCsv(){
  const f = finState();
  if (!f.def) return;
  finDownloadCsv(`defaulters-${toDateInputValue(new Date())}.csv`,
    ['Tenant','Mobile','Shops','Current tenant','Total owed','Past due','Unpaid months','Unpaid bills','Oldest unpaid bill','Last payment date','Last payment amount'],
    finDefaultersFilteredRows().map(r => [r.tenant_name, r.mobile, r.shops.map(s => s.shop_number).join(' / '),
      r.is_current_tenant ? 'Yes' : 'No', r.total_owed, r.overdue_amount, r.months_unpaid, r.unpaid_bills,
      (r.oldest_unpaid_date || '').slice(0,10), (r.last_payment_date || '').slice(0,10), r.last_payment_amount ?? '']));
}

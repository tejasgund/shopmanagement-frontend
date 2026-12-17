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
      rcUser: '', rcQ: '', rcFrom: '', rcTo: '', rcKind: '', rcPage: 1, rc: null,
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
    ['receipts',   'Receipts'],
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
  f.reg = null; f.ledger = null; f.def = null; f.rc = null;
  renderFinBody(true);
}

function renderFinBody(refetch){
  const f = finState();
  if (f.tab === 'ledger') return renderFinLedger(refetch);
  if (f.tab === 'defaulters') return renderFinDefaulters(refetch);
  if (f.tab === 'receipts') return renderFinReceipts(refetch);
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
    if (act === 'receipt') return openReceiptModal(id);
    if (act === 'edit-receipt') return finWithReceipt(id, openEditReceiptModal);
    if (act === 'del-receipt') return finWithReceipt(id, confirmDeleteReceipt);
    if (act === 'refund') return openRefundModal(id || null);
    if (act === 'wa-remind') return waOpenSendModal('overdue_reminder', [id]);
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
        <td class="num">${finMoney(b.payable)}${b.discount > 0 ? `<div class="fin-disc" title="Online payment discount — not money received">−${finMoney(b.discount)} online discount</div>` : ''}</td>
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
    <thead><tr><th>Date</th><th>Receipt</th><th class="num">Amount</th><th>Method</th><th>For bill</th><th>Remarks</th><th></th></tr></thead>
    <tbody>${payments.map(p => `
      <tr>
        <td>${dateFmt(p.payment_date)}</td>
        <td>${p.receipt_id ? `<button type="button" class="btn-link" data-fin-act="receipt" data-id="${p.receipt_id}">${escapeHtml(p.receipt_no)}</button>` : '<span class="fin-muted">—</span>'}</td>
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
      <div class="sub">${s.receipts_in_month || 0} receipt(s), any bill or advance${s.refunded_in_month ? ` · refunded ${finMoney(s.refunded_in_month)}` : ''}</div></div>
    <div class="card stat-card ${s.advance_held > 0 ? 'accent-green' : ''}"><div class="label">Advance held</div><div class="value mono">${finMoney(s.advance_held || 0)}</div>
      <div class="sub">Paid ahead by tenants · used on their next bills automatically</div></div>
    <div class="card stat-card ${s.older_due > 0 ? 'accent-rust' : ''}"><div class="label">Older dues</div><div class="value mono">${finMoney(s.older_due)}</div>
      <div class="sub">Unpaid from earlier months · total owed ${finMoney(s.total_owed)}</div></div>
    ${s.discount > 0 ? `<div class="card stat-card"><div class="label">Online discounts given</div><div class="value mono" style="color:var(--primary-ink);">${finMoney(s.discount)}</div>
      <div class="sub">Rent paid online on time · not counted as money received</div></div>` : ''}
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
      <div class="fin-muted">${escapeHtml(r.mobile || '')}${r.is_current ? '' : ' · <span class="fin-tag">Past tenant</span>'}${r.tenant_advance > 0 ? ` · <span class="fin-tag fin-tag-green" title="Paid ahead; used on the next bills automatically">Advance ${finMoney(r.tenant_advance)}</span>` : ''}</div>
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
      ${r.total_owed > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-fin-act="wa-remind" data-id="${r.user_id}" title="Send a WhatsApp payment reminder">WhatsApp</button>` : ''}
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
      <button type="button" class="btn btn-primary btn-sm" data-fin-act="pay-tenant" data-id="${d.tenant.id}" data-shop="${f.ledgerShop || ''}">+ Record payment</button>
      <button type="button" class="btn btn-ghost btn-sm" data-fin-act="new-bill" data-id="${d.tenant.id}">+ New bill</button>
      ${d.advance_now > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-fin-act="refund" data-id="${d.tenant.id}">Refund advance</button>` : ''}
    </div>
  </div>

  <div class="stat-row fin-stats">
    <div class="card stat-card"><div class="label">Owed at start of ${d.year}</div><div class="value mono">${finMoney(d.opening_balance)}</div></div>
    <div class="card stat-card"><div class="label">Billed in ${d.year}</div><div class="value mono">${finMoney(d.totals.billed)}</div></div>
    <div class="card stat-card accent-green"><div class="label">Received in ${d.year}</div><div class="value mono">${finMoney(d.totals.received)}</div></div>
    <div class="card stat-card ${d.outstanding_now > 0 ? 'accent-rust' : 'accent-green'}"><div class="label">Owes right now</div><div class="value mono">${finMoney(d.outstanding_now)}</div>
      <div class="sub">All unpaid bills, every year</div></div>
    <div class="card stat-card ${d.advance_now > 0 ? 'accent-green' : ''}"><div class="label">Advance now</div><div class="value mono">${finMoney(d.advance_now || 0)}</div>
      <div class="sub">Paid ahead · used on the next bills automatically</div></div>
  </div>

  <div class="fin-section-title">Month by month — ${d.year} <span class="fin-muted">· click a month to filter the lists below</span></div>
  <div class="table-wrap"><table class="fin-ledger-months">
    <thead><tr><th>Month</th><th class="num">Billed</th><th class="num">Paid (for that month)</th><th class="num">Still due</th><th class="num">Cash received</th><th class="num">Balance at month end</th><th>Status</th></tr></thead>
    <tbody>${d.months.map(m => `
      <tr data-fin-month="${m.month}" class="fin-row ${sel === m.month ? 'open' : ''} ${m.is_future ? 'fin-future' : ''}">
        <td><strong>${FIN_MONTHS[m.month-1]}</strong></td>
        <td class="num">${finZero(m.billed)}</td>
        <td class="num fin-green">${finZero(m.paid)}</td>
        <td class="num ${m.due > 0 ? 'fin-red' : ''}">${finZero(m.due)}</td>
        <td class="num">${finZero(m.received)}</td>
        <td class="num fin-strong ${m.balance_end > 0 ? 'fin-red' : m.balance_end < 0 ? 'fin-green' : ''}">${m.is_future ? '<span class="fin-zero">—</span>' : finBalanceHtml(m.balance_end)}</td>
        <td>${m.is_future && !m.billed ? '' : finPill(m.status)}</td>
      </tr>`).join('')}
    </tbody>
    <tfoot><tr>
      <td><strong>${d.year}</strong></td>
      <td class="num fin-strong">${finMoney(d.totals.billed)}</td><td class="num">${finMoney(d.totals.paid)}</td>
      <td class="num">${finMoney(d.totals.due)}</td><td class="num">${finMoney(d.totals.received)}</td>
      <td class="num fin-strong">${finBalanceHtml(d.closing_balance)}</td><td></td>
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
  </div>

  <div class="fin-section-title" style="margin-top:18px;">Receipts · ${d.year} <span class="fin-muted">· each amount the tenant handed over, and where it went</span></div>
  ${finReceiptsTableHtml((d.receipts || []).filter(r => inMonth(r.received_date)), { hideTenant: true })}`;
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
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="wa-remind" data-id="${r.user_id}" title="Send a WhatsApp payment reminder">WhatsApp</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>
  <div class="wa-actions"><button type="button" class="btn btn-ghost" id="finDefWaAll">WhatsApp reminder to all ${rows.length} shown</button></div>`;
  finWireActions(el, { bill: () => null, payment: () => null });
  document.getElementById('finDefWaAll')?.addEventListener('click', () => waOpenSendModal('overdue_reminder', rows.map(r => r.user_id)));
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
    ['Tenant','Mobile','Shop','Complex','Current tenant','Rent','Electricity','Late fee','Other','Billed','Paid','Due','Older due','Total owed','Paid on this shop in month','Tenant advance','Status','Rent bill missing'],
    rows.map(r => [r.tenant_name, r.mobile, r.shop_number, r.complex_name, r.is_current ? 'Yes' : 'No',
      r.rent, r.electricity, r.late_fee, r.other, r.billed, r.paid, r.due, r.older_due, r.total_owed,
      r.received_in_month, r.tenant_advance || 0, finStatusLabel(r.status), r.rent_bill_missing ? 'Yes' : '']));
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

/* ================================================================
   RECEIPTS — one per amount of money a tenant handed over (or, as a
   refund, got back). Backed by /api/receipts (routers/receipts.py);
   every rule lives in services/receipts.py on the server.
   ================================================================ */
function finBalanceHtml(n){
  const v = Number(n || 0);
  if (v < 0) return `<span class="fin-green" title="Paid ahead">Advance ${finMoney(-v)}</span>`;
  return finMoney(v);
}
function finPeriodLabel(p){
  if (!p) return '';
  const [y, m] = p.split('-').map(Number);
  return `${FIN_MONTHS_SHORT[m-1]} ${y}`;
}
function finSplitSummary(r){
  if (r.kind === 'refund') return '<span class="fin-muted">Advance given back</span>';
  const parts = (r.lines || []).map(l => `${finPeriodLabel(l.period)} ${escapeHtml(l.bill_type)} ${finMoney(l.amount)}`);
  if (r.advance_left > 0) parts.push(`<span class="fin-green">Advance ${finMoney(r.advance_left)}</span>`);
  if (!parts.length) return '<span class="fin-muted">—</span>';
  return parts.slice(0, 4).join(' · ') + (parts.length > 4 ? ` · +${parts.length - 4} more` : '');
}

function finReceiptsTableHtml(list, opts = {}){
  if (!list.length) return `<div class="empty-compact">No receipts.</div>`;
  return `
  <div class="table-wrap fin-inner-table"><table>
    <thead><tr>
      <th>Receipt</th><th>Date</th>${opts.hideTenant ? '' : '<th>Tenant</th>'}<th>Method</th>
      <th class="num">Amount</th><th class="num">Paid to bills</th><th class="num">Advance left</th><th>Where it went</th><th></th>
    </tr></thead>
    <tbody>${list.map(r => `
      <tr class="${r.kind === 'refund' ? 'fin-refund-row' : ''}">
        <td><button type="button" class="btn-link" data-fin-act="receipt" data-id="${r.id}">${escapeHtml(r.receipt_no)}</button>${r.kind === 'refund' ? ' <span class="fin-tag fin-tag-red">Refund</span>' : ''}${r.source === 'online' ? ' <span class="fin-tag">Online</span>' : ''}</td>
        <td>${dateFmt(r.received_date)}</td>
        ${opts.hideTenant ? '' : `<td><div class="fin-name">${escapeHtml(r.tenant_name || '')}</div><div class="fin-muted">${escapeHtml((r.shops || []).join(', '))}</div></td>`}
        <td>${escapeHtml(r.payment_method || '')}</td>
        <td class="num"><strong class="${r.kind === 'refund' ? 'fin-red' : ''}">${r.kind === 'refund' ? '−' : ''}${finMoney(r.amount)}</strong></td>
        <td class="num">${r.kind === 'refund' ? '' : finZero(r.applied)}</td>
        <td class="num ${r.advance_left > 0 ? 'fin-green' : ''}">${r.kind === 'refund' ? '' : finZero(r.advance_left)}</td>
        <td class="fin-split">${finSplitSummary(r)}</td>
        <td class="fin-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="receipt" data-id="${r.id}">View</button>
          <button type="button" class="btn btn-ghost btn-sm" data-fin-act="edit-receipt" data-id="${r.id}">Edit</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-fin-act="del-receipt" data-id="${r.id}">Delete</button>
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

async function finWithReceipt(id, fn){
  try { fn(await api(`/api/receipts/${id}`)); }
  catch (err) { showToast(err.message || 'Could not load the receipt', 'error'); }
}

/* ---- Receipts tab ---- */
async function renderFinReceipts(refetch){
  const f = finState();
  const body = document.getElementById('finBody');
  if (!body) return;
  const toolbar = () => `
    <div class="fin-toolbar">
      <select id="finRcUser" class="fin-select fin-select-wide">${finTenantOptions(f.rcUser).replace('— choose a tenant —', 'All tenants')}</select>
      <select id="finRcKind" class="fin-select">
        <option value="" ${!f.rcKind?'selected':''}>Receipts &amp; refunds</option>
        <option value="receipt" ${f.rcKind==='receipt'?'selected':''}>Receipts only</option>
        <option value="refund" ${f.rcKind==='refund'?'selected':''}>Refunds only</option>
      </select>
      <label class="fin-check">From <input type="date" id="finRcFrom" class="fin-select" value="${f.rcFrom}"></label>
      <label class="fin-check">To <input type="date" id="finRcTo" class="fin-select" value="${f.rcTo}"></label>
      <input type="search" id="finRcSearch" class="search-input fin-search" placeholder="Receipt no., tenant, mobile, method…" value="${escapeHtml(f.rcQ)}">
      <div class="fin-export">
        <button type="button" class="btn btn-ghost btn-sm" id="finRcRefund">Refund advance</button>
        <button type="button" class="btn btn-ghost btn-sm" id="finRcExcel">Excel</button>
      </div>
    </div>`;
  const wire = () => {
    const go = () => { f.rc = null; f.rcPage = 1; renderFinReceipts(true); };
    document.getElementById('finRcUser')?.addEventListener('change', (e) => { f.rcUser = e.target.value; go(); });
    document.getElementById('finRcKind')?.addEventListener('change', (e) => { f.rcKind = e.target.value; go(); });
    document.getElementById('finRcFrom')?.addEventListener('change', (e) => { f.rcFrom = e.target.value; go(); });
    document.getElementById('finRcTo')?.addEventListener('change', (e) => { f.rcTo = e.target.value; go(); });
    let t = null;
    const s = document.getElementById('finRcSearch');
    s?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.rcQ = s.value; go(); }, 350); });
    document.getElementById('finRcRefund')?.addEventListener('click', () => openRefundModal(f.rcUser ? Number(f.rcUser) : null));
    document.getElementById('finRcExcel')?.addEventListener('click', exportFinReceiptsCsv);
  };
  if (refetch || !f.rc){
    body.innerHTML = toolbar() + finLoadingHtml();
    wire();
    try {
      const qs = new URLSearchParams({ page: f.rcPage, limit: 100 });
      if (f.rcUser) qs.set('user_id', f.rcUser);
      if (f.rcKind) qs.set('kind', f.rcKind);
      if (f.rcFrom) qs.set('start_date', `${f.rcFrom}T00:00:00`);
      if (f.rcTo) qs.set('end_date', `${f.rcTo}T23:59:59`);
      if (f.rcQ.trim()) qs.set('search', f.rcQ.trim());
      f.rc = await api(`/api/receipts?${qs}`);
    } catch (err) {
      body.innerHTML = toolbar() + finErrorHtml(err);
      wire();
      return;
    }
  }
  const d = f.rc;
  const recs = d.data.filter(r => r.kind === 'receipt');
  const refs = d.data.filter(r => r.kind === 'refund');
  const pages = Math.max(1, Math.ceil(d.total / d.limit));
  body.innerHTML = toolbar() + `
  <div class="stat-row fin-stats">
    <div class="card stat-card"><div class="label">Receipts shown</div><div class="value mono">${recs.length}</div><div class="sub">${d.total} in total for these filters</div></div>
    <div class="card stat-card accent-green"><div class="label">Money received</div><div class="value mono">${finMoney(recs.reduce((s, r) => s + r.amount, 0))}</div></div>
    <div class="card stat-card"><div class="label">Kept as advance (unused)</div><div class="value mono">${finMoney(recs.reduce((s, r) => s + r.advance_left, 0))}</div></div>
    ${refs.length ? `<div class="card stat-card accent-rust"><div class="label">Refunded</div><div class="value mono">${finMoney(refs.reduce((s, r) => s + r.amount, 0))}</div></div>` : ''}
  </div>
  ${finReceiptsTableHtml(d.data)}
  ${pages > 1 ? `<div class="fin-pager">
      <button type="button" class="btn btn-ghost btn-sm" id="finRcPrev" ${f.rcPage <= 1 ? 'disabled' : ''}>◀ Newer</button>
      <span class="fin-muted">Page ${f.rcPage} of ${pages}</span>
      <button type="button" class="btn btn-ghost btn-sm" id="finRcNext" ${f.rcPage >= pages ? 'disabled' : ''}>Older ▶</button>
    </div>` : ''}`;
  wire();
  document.getElementById('finRcPrev')?.addEventListener('click', () => { f.rcPage--; f.rc = null; renderFinReceipts(true); });
  document.getElementById('finRcNext')?.addEventListener('click', () => { f.rcPage++; f.rc = null; renderFinReceipts(true); });
  finWireActions(body, { bill: () => null, payment: () => null });
}

function exportFinReceiptsCsv(){
  const f = finState();
  if (!f.rc) return;
  finDownloadCsv(`receipts-${toDateInputValue(new Date())}.csv`,
    ['Receipt','Type','Date','Tenant','Mobile','Shops','Method','Amount','Paid to bills','Advance left','Split','Remarks'],
    f.rc.data.map(r => [r.receipt_no, r.kind === 'refund' ? 'Refund' : 'Receipt', (r.received_date || '').slice(0, 10),
      r.tenant_name, r.mobile, (r.shops || []).join(' / '), r.payment_method,
      r.kind === 'refund' ? -r.amount : r.amount, r.applied, r.advance_left,
      (r.lines || []).map(l => `${finPeriodLabel(l.period)} ${l.bill_type} ${l.amount}`).join(' | '), r.remarks || '']));
}

/* ---- One receipt ---- */
async function openReceiptModal(id){
  openModal('Receipt', finLoadingHtml(), `<button class="btn btn-ghost" id="rcCloseBtn">Close</button>`);
  document.getElementById('rcCloseBtn').addEventListener('click', closeModal);
  let r;
  try { r = await api(`/api/receipts/${id}`); }
  catch (err) { document.getElementById('modalBody').innerHTML = finErrorHtml(err); return; }
  const refund = r.kind === 'refund';
  document.getElementById('modalBody').innerHTML = `
    <div class="fin-receipt-head">
      <div>
        <div class="fin-receipt-no">${escapeHtml(r.receipt_no)} ${refund ? '<span class="fin-tag fin-tag-red">Refund</span>' : ''}</div>
        <div class="fin-muted">${dateFmt(r.received_date)} · ${escapeHtml(r.payment_method || '')}${r.source === 'online' ? ' · Online' : ''}${r.source === 'migrated' ? ' · from older records' : ''}</div>
        <div style="margin-top:6px;"><strong>${escapeHtml(r.tenant_name || '')}</strong> <span class="fin-muted">${escapeHtml(r.mobile || '')} · ${escapeHtml((r.shops || []).join(', '))}</span></div>
      </div>
      <div class="fin-receipt-amt ${refund ? 'fin-red' : ''}">${refund ? '−' : ''}${finMoney(r.amount)}</div>
    </div>
    ${refund ? `<div class="fin-note">Advance given back to the tenant.</div>` : `
    <div class="table-wrap fin-inner-table" style="margin-top:12px;"><table>
      <thead><tr><th>Month</th><th>Bill</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${(r.lines || []).map(l => `<tr><td>${finPeriodLabel(l.period)}</td><td>${escapeHtml(l.bill_type)} <span class="fin-muted">#${l.bill_id}</span></td><td class="num">${finMoney(l.amount)}</td></tr>`).join('')}
        ${r.advance_left > 0 ? `<tr><td colspan="2" class="fin-green">Kept as advance (unused)</td><td class="num fin-green">${finMoney(r.advance_left)}</td></tr>` : ''}
        ${(r.amount - r.applied - r.advance_left) > 0.005 ? `<tr><td colspan="2" class="fin-muted">Advance already refunded</td><td class="num fin-muted">${finMoney(r.amount - r.applied - r.advance_left)}</td></tr>` : ''}
      </tbody>
      <tfoot><tr><td colspan="2"><strong>Total received</strong></td><td class="num"><strong>${finMoney(r.amount)}</strong></td></tr></tfoot>
    </table></div>`}
    ${r.remarks ? `<div class="fin-note">${escapeHtml(r.remarks)}</div>` : ''}
    <div class="fin-note">Tenant's advance balance now: <strong>${finMoney(r.tenant_advance || 0)}</strong></div>`;
  document.getElementById('modalFoot').innerHTML = `
    <button class="btn btn-danger-ghost" id="rcDelBtn">Delete</button>
    <button class="btn btn-ghost" id="rcEditBtn">Edit</button>
    <button class="btn btn-ghost" id="rcPdfBtn">Print / PDF</button>
    ${refund ? '' : `<button class="btn btn-ghost" id="rcWaBtn">WhatsApp</button>`}
    <button class="btn btn-primary" id="rcCloseBtn2">Close</button>`;
  document.getElementById('rcCloseBtn2').addEventListener('click', closeModal);
  document.getElementById('rcPdfBtn').addEventListener('click', () => downloadReceiptPdf(r));
  document.getElementById('rcWaBtn')?.addEventListener('click', () => waOpenSendModal(r.source === 'online' ? 'online_payment' : 'payment_received', [], r.id));
  document.getElementById('rcEditBtn').addEventListener('click', () => openEditReceiptModal(r));
  document.getElementById('rcDelBtn').addEventListener('click', () => confirmDeleteReceipt(r));
}

async function downloadReceiptPdf(r){
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a5' });
  let appName = 'Payment receipt';
  try { if (typeof getSetting === 'function') appName = (await getSetting('app.name')) || appName; } catch (e) { /* keep default */ }
  const refund = r.kind === 'refund';
  doc.setFontSize(14); doc.text(String(appName), 32, 40);
  doc.setFontSize(11); doc.text(refund ? 'REFUND' : 'PAYMENT RECEIPT', 32, 58);
  doc.setFontSize(9);
  doc.text(`Receipt no: ${r.receipt_no}`, 32, 78);
  doc.text(`Date: ${dateFmt(r.received_date)}`, 32, 92);
  doc.text(`Tenant: ${r.tenant_name || ''}   ${r.mobile || ''}`, 32, 106);
  doc.text(`Shop(s): ${(r.shops || []).join(', ')}`, 32, 120);
  doc.text(`Method: ${r.payment_method || ''}`, 32, 134);
  doc.setFontSize(13);
  doc.text(`${refund ? 'Amount refunded' : 'Amount received'}: ${finPdfMoney(r.amount)}`, 32, 156);
  if (!refund){
    const body = (r.lines || []).map(l => [finPeriodLabel(l.period), `${l.bill_type} #${l.bill_id}`, finNum(l.amount)]);
    if (r.advance_left > 0) body.push(['', 'Kept as advance', finNum(r.advance_left)]);
    doc.autoTable({
      startY: 168, head: [['Month', 'Bill', 'Amount']], body,
      foot: [['', 'Total', finNum(r.amount)]],
      styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
      footStyles: { fillColor: [240, 238, 232], textColor: 20 },
      columnStyles: { 2: { halign: 'right' } }, margin: { left: 32, right: 32 },
    });
  }
  const y = refund ? 180 : doc.lastAutoTable.finalY + 18;
  doc.setFontSize(8.5);
  if (r.remarks) doc.text(`Remarks: ${r.remarks}`, 32, y);
  doc.text('This is a computer-generated receipt.', 32, y + 16);
  doc.save(`${r.receipt_no}.pdf`);
}

function openEditReceiptModal(r){
  const refund = r.kind === 'refund';
  const dateVal = r.received_date ? r.received_date.slice(0, 10) : '';
  openModal(`Edit ${refund ? 'refund' : 'receipt'} ${r.receipt_no}`, `
    <div class="fin-note" style="margin-top:0;">
      ${refund ? 'Changing a refund changes the tenant’s advance balance.' :
        'Use this when the amount or date was entered wrongly. <strong>Lowering</strong> the amount takes money back from the newest bills first (they become unpaid again). <strong>Raising</strong> it pays more unpaid bills, oldest first; anything left is kept as advance.'}
    </div>
    <div class="form-grid">
      <div class="field"><label for="erAmount">Amount (₹)</label><input id="erAmount" type="number" step="0.01" min="0.01" value="${Number(r.amount).toFixed(2)}"></div>
      <div class="field"><label for="erDate">Date</label><input id="erDate" type="date" value="${dateVal}"></div>
      <div class="field"><label for="erMethod">Method</label><input id="erMethod" value="${escapeHtml(r.payment_method || '')}"></div>
      <div class="field"><label for="erRemarks">Remarks</label><input id="erRemarks" value="${escapeHtml(r.remarks || '')}" placeholder="Optional"></div>
    </div>`, `
    <button class="btn btn-ghost" id="cancelBtn">Cancel</button>
    <button class="btn btn-primary" id="erSaveBtn">Save</button>`);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('erSaveBtn').addEventListener('click', async () => {
    const amount = parseFloat(document.getElementById('erAmount').value);
    if (isNaN(amount) || amount <= 0){ showToast('Enter a valid amount', 'error'); return; }
    const d = document.getElementById('erDate').value;
    const body = {
      amount,
      payment_method: document.getElementById('erMethod').value.trim() || undefined,
      remarks: document.getElementById('erRemarks').value.trim(),
    };
    if (d && d !== dateVal) body.received_date = `${d}T${(r.received_date || 'T12:00:00').slice(11, 19) || '12:00:00'}`;
    await withSavingState('erSaveBtn', async () => {
      const res = await api(`/api/receipts/${r.id}`, { method: 'PUT', body });
      state.loaded.bills = false; state.loaded.payments = false;
      closeModal();
      showToast(`${r.receipt_no} updated · advance now ${finMoney(res.tenant_advance)}`, 'success');
      await renderView('billing');
    });
  });
}

function confirmDeleteReceipt(r){
  const refund = r.kind === 'refund';
  openModal(`Delete ${refund ? 'refund' : 'receipt'} ${r.receipt_no}`, `
    <div class="confirm-body">
      ${refund
        ? `Delete this refund of <strong>${finMoney(r.amount)}</strong>? The money goes back into ${escapeHtml(r.tenant_name || 'the tenant')}'s advance and is used on their unpaid bills.`
        : `Delete receipt <strong>${escapeHtml(r.receipt_no)}</strong> of <strong>${finMoney(r.amount)}</strong> from ${escapeHtml(r.tenant_name || 'this tenant')}? Use this only if the money was <strong>never received</strong>.
           ${(r.lines || []).length ? `The ${r.lines.length} bill(s) it paid become unpaid again (any other advance the tenant has is used on them).` : ''}
           This can't be undone.`}
    </div>`, `
    <button class="btn btn-ghost" id="cancelBtn">Cancel</button>
    <button class="btn btn-danger-ghost" id="drcBtn">Delete</button>`);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('drcBtn').addEventListener('click', async () => {
    await withSavingState('drcBtn', async () => {
      await api(`/api/receipts/${r.id}`, { method: 'DELETE' });
      state.loaded.bills = false; state.loaded.payments = false;
      closeModal();
      showToast(`${r.receipt_no} deleted`, 'success');
      await renderView('billing');
    }, 'Deleting…');
  });
}

async function openRefundModal(userId){
  await ensureLoaded('users', '/api/user');
  const today = toDateInputValue(new Date());
  openModal('Refund advance', `
    <div class="fin-note" style="margin-top:0;">Give back money a tenant paid in advance (e.g. when they leave). Only their unused advance can be refunded.</div>
    <div class="field"><label for="rfUser">Tenant</label><select id="rfUser">${finTenantOptions(userId || '')}</select></div>
    <div class="fin-note" id="rfAdvance">${userId ? 'Checking advance…' : 'Choose a tenant to see their advance.'}</div>
    <div class="form-grid">
      <div class="field"><label for="rfAmount">Amount to refund (₹)</label><input id="rfAmount" type="number" step="0.01" min="0.01"></div>
      <div class="field"><label for="rfDate">Date</label><input id="rfDate" type="date" value="${today}"></div>
      <div class="field"><label for="rfMethod">Method</label><input id="rfMethod" value="Cash"></div>
      <div class="field"><label for="rfRemarks">Remarks</label><input id="rfRemarks" placeholder="e.g. Tenant vacated"></div>
    </div>`, `
    <button class="btn btn-ghost" id="cancelBtn">Cancel</button>
    <button class="btn btn-primary" id="rfSaveBtn" disabled>Refund</button>`);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  let available = 0;
  const load = async () => {
    const uid = document.getElementById('rfUser').value;
    const note = document.getElementById('rfAdvance');
    const btn = document.getElementById('rfSaveBtn');
    if (!uid){ note.textContent = 'Choose a tenant to see their advance.'; btn.disabled = true; return; }
    try {
      const a = await api(`/api/tenants/${uid}/advance`);
      available = a.advance;
      note.innerHTML = available > 0
        ? `Advance available: <strong>${finMoney(available)}</strong>`
        : `This tenant has <strong>no advance</strong> to refund.`;
      document.getElementById('rfAmount').value = available > 0 ? available.toFixed(2) : '';
      btn.disabled = !(available > 0);
    } catch (err) { note.textContent = err.message; btn.disabled = true; }
  };
  document.getElementById('rfUser').addEventListener('change', load);
  if (userId) load();
  document.getElementById('rfSaveBtn').addEventListener('click', async () => {
    const amount = parseFloat(document.getElementById('rfAmount').value);
    if (isNaN(amount) || amount <= 0){ showToast('Enter a valid amount', 'error'); return; }
    if (amount > available + 0.001){ showToast(`Only ${finMoney(available)} can be refunded`, 'error'); return; }
    const d = document.getElementById('rfDate').value;
    await withSavingState('rfSaveBtn', async () => {
      const res = await api('/api/receipts/refund', { method: 'POST', body: {
        user_id: Number(document.getElementById('rfUser').value), amount,
        payment_method: document.getElementById('rfMethod').value.trim() || 'Cash',
        received_date: d ? `${d}T12:00:00` : null,
        remarks: document.getElementById('rfRemarks').value.trim() || null,
      }});
      closeModal();
      showToast(`Refund ${res.receipt_no} saved · advance now ${finMoney(res.tenant_advance)}`, 'success');
      await renderView('billing');
    }, 'Saving…');
  });
}

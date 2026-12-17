/* ================================================================
   ADMIN/js/dashboard.js — split from the old ADMIN/script.js
   Contains: DASHBOARD VIEW. Also carries stampHtml/emptyIcon/warnIcon,
   which lived at the tail of this section in the original file.
   ================================================================ */
/* ================================================================
   DASHBOARD VIEW
   ================================================================ */
async function dashboardView(){
  const [complexes, shops, users, bills] = await Promise.all([
    ensureLoaded('complexes','/api/complex'),
    ensureLoaded('shops','/api/shop'),
    ensureLoaded('users','/api/user'),
    ensureLoaded('bills','/api/bill'),
  ]);

  const occupied = shops.filter(s => s.status === 'occupied').length;
  const pendingBills = bills.filter(b => b.status !== 'paid');
  const pendingTotal = pendingBills.reduce((sum,b) => sum + Number(b.pending_amount||0), 0);
  const collectedTotal = bills.reduce((sum,b) => sum + Number(b.paid_amount||0), 0);
  const totalMonthlyRent = shops.filter(s=>s.status==='occupied').reduce((sum,s)=>sum+Number(s.shop_rent||0),0);
  const expiringSoon = shops.filter(s => s.assigned_to && s.assigned_to.agreement_end_date && (new Date(s.assigned_to.agreement_end_date) - new Date()) / 86400000 <= 30 && (new Date(s.assigned_to.agreement_end_date) - new Date()) / 86400000 >= 0).length;

  updatePendingBadge(pendingBills.length);

  const recentBills = [...bills].sort((a,b) => new Date(b.bill_date) - new Date(a.bill_date)).slice(0,6);

  // Billing-at-a-glance breakdown (computed client-side from already-loaded bills — no extra API calls)
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth()+1, 0, 23, 59, 59);
  const overdueBills = bills.filter(b => b.status !== 'paid' && b.due_date && new Date(b.due_date) < now);
  const dueThisMonthBills = bills.filter(b => b.status !== 'paid' && b.due_date && new Date(b.due_date) >= monthStart && new Date(b.due_date) <= monthEnd);
  const paidBills = bills.filter(b => b.status === 'paid');
  const partialBills = bills.filter(b => b.status === 'partial');
  const usersWithPending = new Set(pendingBills.map(b=>b.user_id)).size;

  // Per-complex stats
  const complexStats = complexes.map(c => {
    const cShops = shops.filter(s => s.complex_id === c.id);
    const cOccupied = cShops.filter(s => s.status === 'occupied');
    const cAvailable = cShops.filter(s => s.status === 'available');
    const cMonthlyRent = cOccupied.reduce((sum,s)=>sum+Number(s.shop_rent||0),0);
    // pending rent = sum of pending_amount on bills for shops in this complex
    const cShopIds = new Set(cShops.map(s=>s.id));
    const cPending = bills.filter(b => cShopIds.has(b.shop_id) && b.status !== 'paid')
                          .reduce((sum,b)=>sum+Number(b.pending_amount||0),0);
    return { ...c, totalShops: cShops.length, occupiedShops: cOccupied.length, availableShops: cAvailable.length, monthlyRent: cMonthlyRent, pendingRent: cPending };
  });

  const tenantsCount = users.filter(u=>u.role==='tenant').length;
  // Big KPI numbers read better without paise when the amount is whole.
  const money = (n) => { const v = Number(n||0); return Number.isInteger(Math.round(v*100)/100) ? (window.__currencySymbol || '₹') + v.toLocaleString('en-IN') : currency(v); };
  const billedTotal = collectedTotal + pendingTotal;
  const collectedPct = billedTotal > 0 ? Math.round(collectedTotal * 100 / billedTotal) : 0;
  const overdueAmt = overdueBills.reduce((s,b)=>s+Number(b.pending_amount||0),0);
  const dueMonthAmt = dueThisMonthBills.reduce((s,b)=>s+Number(b.pending_amount||0),0);
  const partialAmt = partialBills.reduce((s,b)=>s+Number(b.pending_amount||0),0);
  const occupancyPct = shops.length ? Math.round(occupied * 100 / shops.length) : 0;
  const hour = now.getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const adminName = (document.getElementById('sidebarUserName')?.textContent || 'Admin').trim();
  const monthLabel = now.toLocaleDateString('en-IN', { month:'long', year:'numeric' });
  const meterBadge = document.getElementById('meterBadge');
  const pendingReadings = meterBadge && meterBadge.style.display !== 'none' ? Number(meterBadge.textContent) || 0 : 0;
  const ico = {
    rent:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
    ok:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    due:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    shop:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18"/></svg>',
    doc:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/></svg>',
    bolt:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
    alert:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
    check:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    go:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
    bldg:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14"/></svg>',
  };
  const attention = [];
  if (overdueBills.length) attention.push(`<button type="button" class="attn-row glance-card" data-glance="overdue"><span class="a-icon bad">${ico.alert}</span><span class="a-text">${overdueBills.length} overdue bill${overdueBills.length>1?'s':''} · ${currency(overdueAmt)}</span><span class="a-go">${ico.go}</span></button>`);
  if (pendingReadings) attention.push(`<button type="button" class="attn-row" data-dash-go="meters"><span class="a-icon">${ico.bolt}</span><span class="a-text">${pendingReadings} meter reading${pendingReadings>1?'s':''} waiting for approval</span><span class="a-go">${ico.go}</span></button>`);
  attention.push(`<button type="button" id="expiringAgreementsCard" class="attn-row"><span class="a-icon ${expiringSoon>0?'':'ok'}">${expiringSoon>0?ico.doc:ico.check}</span><span class="a-text">${expiringSoon>0 ? `${expiringSoon} agreement${expiringSoon>1?'s':''} ending in the next 30 days` : 'No agreements ending in the next 30 days'}</span><span class="a-go">${ico.go}</span></button>`);

  return `
  <div class="dash-hello">
    <div><h2>${greet}, ${escapeHtml(adminName)}</h2><p>${monthLabel} · ${complexes.length} complex${complexes.length===1?'':'es'} · ${tenantsCount} tenant${tenantsCount===1?'':'s'}</p></div>
  </div>

  <div class="kpi-grid">
    <div class="card kpi">
      <div class="kpi-top"><span class="kpi-label">Monthly rent</span><span class="kpi-icon">${ico.rent}</span></div>
      <div class="kpi-value">${money(totalMonthlyRent)}</div>
      <div class="kpi-sub">from ${occupied} occupied shop${occupied===1?'':'s'}</div>
    </div>
    <div class="card kpi">
      <div class="kpi-top"><span class="kpi-label">Collected</span><span class="kpi-icon ok">${ico.ok}</span></div>
      <div class="kpi-value" style="color:var(--success);">${money(collectedTotal)}</div>
      <div class="meter ok" role="img" aria-label="${collectedPct}% of billed amount collected"><span style="width:${collectedPct}%"></span></div>
      <div class="kpi-sub">${collectedPct}% of all billed</div>
    </div>
    <button type="button" class="card kpi glance-card" data-glance="outstanding">
      <div class="kpi-top"><span class="kpi-label">Pending dues</span><span class="kpi-icon bad">${ico.due}</span></div>
      <div class="kpi-value" style="color:${pendingTotal>0?'var(--danger)':'var(--success)'};">${money(pendingTotal)}</div>
      <div class="kpi-sub">${pendingBills.length} bill${pendingBills.length===1?'':'s'} · ${usersWithPending} of ${tenantsCount} tenants</div>
    </button>
    <div class="card kpi">
      <div class="kpi-top"><span class="kpi-label">Shops occupied</span><span class="kpi-icon warn">${ico.shop}</span></div>
      <div class="kpi-value">${occupied} <small>/ ${shops.length}</small></div>
      <div class="meter" role="img" aria-label="${occupancyPct}% occupied"><span style="width:${occupancyPct}%"></span></div>
      <div class="kpi-sub">${shops.length-occupied} available</div>
    </div>
  </div>

  <div class="dash-cols">
    <section class="card dash-main">
      <div class="card-head"><h3>Recent bills</h3><button type="button" class="btn-link" data-dash-go="billing">Open finance →</button></div>
      ${recentBills.length === 0 ? emptyStateHtml('No bills yet', 'Bills you raise will show up here.', emptyIcon()) : `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Bill</th><th>Tenant</th><th>Type</th><th class="num">Amount</th><th>Status</th><th>Due</th></tr></thead>
          <tbody>
            ${recentBills.map(b => {
              const tenant = state.cache.users.find(u=>u.id===b.user_id);
              return `<tr>
                <td style="color:var(--muted);">#${b.id}</td>
                <td>${tenant ? tenantLinkHtml(b.user_id, tenant.name) : ('User #'+b.user_id)}</td>
                <td style="text-transform:capitalize;">${escapeHtml(b.bill_type)}</td>
                <td class="num" style="font-weight:600;">${currency(b.amount)}</td>
                <td>${stampHtml(b.status)}</td>
                <td style="white-space:nowrap;">${dateFmt(b.due_date)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`}
    </section>

    <div class="dash-side">
      <section class="card">
        <div class="card-head" style="padding-bottom:8px;"><h3>Billing at a glance</h3></div>
        <div class="glance-list">
          <button type="button" class="glance-row glance-card" data-glance="paid"><span class="dot" style="background:var(--success-dot);"></span><span class="g-label">Paid</span><span class="g-count">${paidBills.length}</span></button>
          <button type="button" class="glance-row glance-card" data-glance="partial"><span class="dot" style="background:var(--warning-dot);"></span><span class="g-label">Partially paid <span class="g-amt">· ${currency(partialAmt)} left</span></span><span class="g-count">${partialBills.length}</span></button>
          <button type="button" class="glance-row glance-card" data-glance="due-this-month"><span class="dot" style="background:var(--primary);"></span><span class="g-label">Due this month <span class="g-amt">· ${currency(dueMonthAmt)}</span></span><span class="g-count">${dueThisMonthBills.length}</span></button>
          <button type="button" class="glance-row glance-card" data-glance="overdue"><span class="dot" style="background:var(--danger-dot);"></span><span class="g-label">Overdue <span class="g-amt">· ${currency(overdueAmt)}</span></span><span class="g-count">${overdueBills.length}</span></button>
          <button type="button" class="glance-row glance-card" data-glance="outstanding"><span class="dot" style="background:var(--muted);"></span><span class="g-label">Tenants with dues</span><span class="g-count">${usersWithPending}</span></button>
        </div>
      </section>
      <section class="card">
        <div class="card-head" style="padding-bottom:8px;"><h3>Needs attention</h3></div>
        <div class="attn-list">${attention.join('')}</div>
      </section>
    </div>
  </div>

  ${complexStats.length > 0 ? `
  <section class="card">
    <div class="card-head"><h3>Complex overview</h3><button type="button" class="btn-link" data-dash-go="complexes">All complexes →</button></div>
    <div class="complex-grid">
    ${complexStats.map(c=>{
      const occPct = c.totalShops ? Math.round(c.occupiedShops*100/c.totalShops) : 0;
      return `
      <button type="button" class="complex-stat-card" data-open-complex-shops="${c.id}" style="text-align:left; width:100%; cursor:pointer; font-family:inherit; color:inherit;" title="View ${escapeHtml(c.name)}'s shops">
        <div class="c-name"><span class="kpi-icon" style="width:28px; height:28px; border-radius:8px;">${ico.bldg}</span>${escapeHtml(c.name)}</div>
        <div style="display:flex; justify-content:space-between; font-size:13px; color:var(--muted); margin-bottom:6px;"><span>${c.occupiedShops} of ${c.totalShops} occupied</span><span>${occPct}%</span></div>
        <div class="meter"><span style="width:${occPct}%"></span></div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:12px;">
          <div><div style="font-size:12px; color:var(--muted);">Monthly rent</div><div style="font-weight:700; font-size:14.5px;">${money(c.monthlyRent)}</div></div>
          <div><div style="font-size:12px; color:var(--muted);">Pending</div><div style="font-weight:700; color:${c.pendingRent>0?'var(--danger)':'var(--success)'}; font-size:14.5px;">${money(c.pendingRent)}</div></div>
        </div>
      </button>`;}).join('')}
    </div>
  </section>` : ''}`;
}

function attachDashboardHandlers(){
  document.querySelectorAll('.glance-card[data-glance]').forEach(card => {
    card.addEventListener('click', () => {
      pendingBillsViewFilter = card.dataset.glance;
      navigateTo('billing');
    });
  });
  document.getElementById('expiringAgreementsCard')?.addEventListener('click', openExpiringAgreementsModal);
  document.querySelectorAll('[data-dash-go]').forEach(btn => btn.addEventListener('click', () => navigateTo(btn.dataset.dashGo)));
  document.querySelectorAll('[data-open-complex-shops]').forEach(btn => btn.addEventListener('click', () => goToShopsForComplex(Number(btn.dataset.openComplexShops))));
}

/* ---- Expiring agreements drill-down (opened from the dashboard card) ---- */
function openExpiringAgreementsModal(){
  const shops = state.cache.shops || [];
  const complexes = state.cache.complexes || [];
  const complexName = (id) => complexes.find(c => c.id === id)?.name || '—';

  const rows = shops
    .filter(s => s.assigned_to && s.assigned_to.agreement_end_date)
    .map(s => {
      const days = Math.round((new Date(s.assigned_to.agreement_end_date) - new Date()) / 86400000);
      return { shop: s, days };
    })
    .filter(r => r.days >= 0 && r.days <= 30)
    .sort((a,b) => a.days - b.days);

  const bodyHtml = rows.length === 0
    ? emptyStateHtml('No agreements expiring soon', 'Nothing due for renewal in the next 30 days.', emptyIcon())
    : `<div class="table-wrap" style="border:none; box-shadow:none;">
        <table>
          <thead><tr><th>Shop</th><th>Complex</th><th>Tenant</th><th>Mobile</th><th>Agreement ends</th><th>Days left</th><th></th></tr></thead>
          <tbody>
            ${rows.map(({shop:s}) => `<tr>
              <td class="mono">${escapeHtml(s.shop_number)}</td>
              <td>${escapeHtml(complexName(s.complex_id))}</td>
              <td><a href="#" data-open-tenant="${s.assigned_to.id}" data-tenant-name="${escapeHtml(s.assigned_to.name)}" style="color:var(--primary-ink); font-weight:600; text-decoration:none;">${escapeHtml(s.assigned_to.name)}</a></td>
              <td>${escapeHtml(s.assigned_to.mobile || '—')}</td>
              <td>${dateFmt(s.assigned_to.agreement_end_date)}</td>
              <td>${daysLeftHtml(s.assigned_to.agreement_end_date)}</td>
              <td><button class="btn-icon" data-edit-expiring="${s.id}" data-tenant-id="${s.assigned_to.id}" data-tenant-name="${escapeHtml(s.assigned_to.name)}" data-shop-number="${escapeHtml(s.shop_number)}" data-start="${s.assigned_to.agreement_start_date||''}" data-end="${s.assigned_to.agreement_end_date||''}" title="Edit agreement dates">✎</button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

  openModal('Agreements expiring in 30 days', bodyHtml, `<button class="btn btn-ghost" id="cancelExpiringBtn">Close</button>`);
  document.getElementById('modalEl')?.classList.add('modal-wide');
  document.getElementById('cancelExpiringBtn').addEventListener('click', closeModal);

  document.querySelectorAll('[data-open-tenant]').forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openTenantFullStatementModal(Number(a.dataset.openTenant), a.dataset.tenantName);
    });
  });
  document.querySelectorAll('[data-edit-expiring]').forEach(btn => {
    btn.addEventListener('click', () => openEditAgreementModal(
      Number(btn.dataset.tenantId), btn.dataset.tenantName, Number(btn.dataset.editExpiring),
      btn.dataset.shopNumber, btn.dataset.start || null, btn.dataset.end || null,
      () => openExpiringAgreementsModal()
    ));
  });
}

function updatePendingBadge(count){
  const badge = document.getElementById('pendingBadge');
  if (count > 0){ badge.style.display='inline-block'; badge.textContent = count; }
  else badge.style.display = 'none';
}

function stampHtml(status){
  const cls = status === 'paid' ? 'paid' : status === 'partial' ? 'partial' : 'pending';
  return `<span class="stamp ${cls}">${escapeHtml(status)}</span>`;
}
function emptyIcon(){
  return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>`;
}
function warnIcon(){
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
}

/* ================================================================
   ADMIN/js/shops.js — SHOPS module (rebuilt 2026-12)

   One page for every shop:
     • summary cards (total / occupied / vacant / ending soon / dues)
     • complex tabs (All, each complex, "No complex")
     • search, status filters, sort, Cards | Table switch (remembered)
     • click a shop → side panel (overview, bills, documents)
     • vacant shop → "Assign tenant" popup (existing or new tenant)

   Every action the old screen had is still here (edit shop, edit
   agreement, remove tenant, agreement history, delete, add / open
   meter) — now in the ⋯ menu and the side panel. No backend changes:
   it uses the same APIs as before.
   ================================================================ */
let _shopsSelectedComplex = null;   // null = all complexes; number = complex id; 'unassigned' = shops with no complex
let _shopMeters = [];               // meters assigned to a shop (Meter column / panel)
const shopsUi = {
  filter: 'all',                    // all | occupied | vacant | maintenance | ending | dues
  search: '',
  sort: 'number',                   // number | dues | rent | ending
  drawerId: null,                   // shop id open in the side panel
  drawerTab: 'overview',
};
const SHOPS_VIEW_KEY = 'tms_shops_view';
const SHOP_ENDING_DAYS = 30;

/* Shared drill-in helper — other screens (Complexes, Dashboard, Deposits)
   call this to open Shops already filtered to one complex. */
function goToShopsForComplex(complexId){
  _shopsSelectedComplex = complexId;
  navigateTo('shops');
}

function shopsViewMode(){
  try { return localStorage.getItem(SHOPS_VIEW_KEY) === 'table' ? 'table' : 'cards'; } catch (e) { return 'cards'; }
}
function setShopsViewMode(mode){
  try { localStorage.setItem(SHOPS_VIEW_KEY, mode); } catch (e) { /* still switches for this visit */ }
}

/* ---------------- data helpers ---------------- */
function shopDaysLeft(endIso){
  if (!endIso) return null;
  const end = new Date(endIso); if (isNaN(end)) return null;
  const today = new Date(); today.setHours(0,0,0,0); end.setHours(0,0,0,0);
  return Math.round((end - today) / 86400000);
}
function shopAgreementPct(startIso, endIso){
  if (!startIso || !endIso) return null;
  const s = new Date(startIso), e = new Date(endIso), n = new Date();
  if (isNaN(s) || isNaN(e) || e <= s) return null;
  return Math.max(0, Math.min(100, Math.round((n - s) * 100 / (e - s))));
}
function shopStatusKey(s){
  if (s.status === 'occupied' || s.assigned_to) return 'occupied';
  if (s.status === 'maintenance') return 'maintenance';
  return 'vacant';
}
function shopStatusBadge(key){
  const map = { occupied:['occupied','Occupied'], vacant:['available','Vacant'], maintenance:['maintenance-pill','Maintenance'] };
  const [cls, label] = map[key];
  return `<span class="pill ${cls}"><span class="pill-dot"></span>${label}</span>`;
}
function shopMoney(n){
  const v = Number(n || 0);
  const sym = window.__currencySymbol || '₹';
  return Number.isInteger(Math.round(v * 100) / 100) ? sym + v.toLocaleString('en-IN') : currency(v);
}
/* Build one enriched row per shop: complex name, dues, meters, agreement. */
function shopRows(shops, complexes, bills){
  const cName = new Map(complexes.map(c => [c.id, c.name]));
  const dues = new Map(), unpaid = new Map();
  (bills || []).forEach(b => {
    if (b.status === 'paid') return;
    dues.set(b.shop_id, (dues.get(b.shop_id) || 0) + Number(b.pending_amount || 0));
    unpaid.set(b.shop_id, (unpaid.get(b.shop_id) || 0) + 1);
  });
  return shops.map(s => {
    const t = s.assigned_to || null;
    const end = t?.agreement_end_date || null;
    return {
      shop: s,
      key: shopStatusKey(s),
      complexName: cName.get(s.complex_id) || null,
      tenant: t,
      dues: dues.get(s.id) || 0,
      unpaidCount: unpaid.get(s.id) || 0,
      meters: (_shopMeters || []).filter(m => m.shop_id === s.id),
      daysLeft: t ? shopDaysLeft(end) : null,
      pct: t ? shopAgreementPct(t.agreement_start_date, end) : null,
    };
  });
}
function shopIsEnding(r){ return r.daysLeft !== null && r.daysLeft <= SHOP_ENDING_DAYS; }
function shopNumberCompare(a, b){
  return String(a).localeCompare(String(b), undefined, { numeric:true, sensitivity:'base' });
}

/* ---------------- icons ---------------- */
const shopIco = {
  dots:'<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  bolt:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
  close:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  search:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  cards:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  table:'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
};

/* ================================================================
   VIEW
   ================================================================ */
async function shopsView(){
  const [shops, complexes, bills] = await Promise.all([
    ensureLoaded('shops','/api/shop'),
    ensureLoaded('complexes','/api/complex'),
    ensureLoaded('bills','/api/bill').catch(() => []),
  ]);
  // Non-fatal: the shop list still works if the meters call fails.
  try { _shopMeters = await ensureLoaded('metersAssigned', '/api/meters?assigned=true'); }
  catch (e) { _shopMeters = []; }

  if (shops.length === 0 && complexes.length === 0){
    return emptyStateHtml('No shops yet', 'Add a complex first, then add shops to it with the + Shop button.', emptyIcon());
  }
  // A complex that was deleted since it was selected → fall back to all.
  if (typeof _shopsSelectedComplex === 'number' && !complexes.some(c => c.id === _shopsSelectedComplex)) _shopsSelectedComplex = null;

  const rows = shopRows(shops, complexes, bills);
  const complexIds = new Set(complexes.map(c => c.id));
  const orphanCount = shops.filter(s => !complexIds.has(s.complex_id)).length;

  return `
  <div id="shopsModule">
    <div id="shopsKpis">${shopsKpisHtml(shopsInComplex(rows))}</div>
    <div class="shops-tabs" role="tablist" aria-label="Complex">
      ${shopsTabHtml(null, 'All complexes', rows.length)}
      ${complexes.map(c => shopsTabHtml(c.id, c.name, rows.filter(r => r.shop.complex_id === c.id).length)).join('')}
      ${orphanCount ? shopsTabHtml('unassigned', 'No complex', orphanCount) : ''}
    </div>
    <div class="shops-toolbar">
      <label class="shops-search">${shopIco.search}<input id="shopSearch" type="search" placeholder="Shop number, tenant or mobile…" aria-label="Search shops" value="${escapeHtml(shopsUi.search)}" autocomplete="off"></label>
      <div class="filter-chips" id="shopFilterChips"></div>
      <span style="flex:1;"></span>
      <label class="visually-hidden" for="shopSort">Sort shops</label>
      <select id="shopSort" class="sort-select">
        <option value="number">Sort: Shop number</option>
        <option value="dues">Sort: Highest dues</option>
        <option value="ending">Sort: Agreement ending first</option>
        <option value="rent">Sort: Highest rent</option>
      </select>
      <div class="seg" role="group" aria-label="Layout">
        <button type="button" data-shops-mode="cards" aria-pressed="${shopsViewMode()==='cards'}">${shopIco.cards}<span>Cards</span></button>
        <button type="button" data-shops-mode="table" aria-pressed="${shopsViewMode()==='table'}">${shopIco.table}<span>Table</span></button>
      </div>
    </div>
    <div id="shopsResults"></div>
  </div>`;
}

function shopsTabHtml(key, label, count){
  const active = _shopsSelectedComplex === key;
  return `<button type="button" role="tab" class="shops-tab${active ? ' active' : ''}" aria-selected="${active}" data-shops-complex="${key === null ? 'all' : key}">${escapeHtml(label)} <span class="cnt">${count}</span></button>`;
}

function shopsInComplex(rows){
  if (_shopsSelectedComplex === null) return rows;
  if (_shopsSelectedComplex === 'unassigned') return rows.filter(r => !r.complexName);
  return rows.filter(r => r.shop.complex_id === _shopsSelectedComplex);
}

function shopsKpisHtml(rows){
  const total = rows.length;
  const occ = rows.filter(r => r.key === 'occupied').length;
  const vacantRows = rows.filter(r => r.key === 'vacant');
  const maint = rows.filter(r => r.key === 'maintenance').length;
  const lostRent = vacantRows.reduce((s, r) => s + Number(r.shop.shop_rent || 0), 0);
  const ending = rows.filter(shopIsEnding).sort((a, b) => a.daysLeft - b.daysLeft);
  const dueRows = rows.filter(r => r.dues > 0);
  const dues = dueRows.reduce((s, r) => s + r.dues, 0);
  const pct = total ? Math.round(occ * 100 / total) : 0;
  const endingNames = ending.slice(0, 3).map(r => r.shop.shop_number).join(', ') + (ending.length > 3 ? '…' : '');
  return `
  <div class="shops-kpis">
    <div class="card kpi"><span class="kpi-label">Total shops</span><span class="kpi-value">${total}</span><span class="kpi-sub">${maint ? `${maint} under maintenance` : 'all rentable'}</span></div>
    <div class="card kpi"><span class="kpi-label">Occupied</span><span class="kpi-value">${occ} <small>· ${pct}%</small></span><div class="meter" role="img" aria-label="${pct}% occupied"><span style="width:${pct}%"></span></div></div>
    <button type="button" class="card kpi kpi-btn" data-shops-filter="vacant"><span class="kpi-label">Vacant</span><span class="kpi-value" style="color:${vacantRows.length ? 'var(--warning)' : 'inherit'};">${vacantRows.length}</span><span class="kpi-sub">${vacantRows.length ? `${shopMoney(lostRent)} / month not coming in` : 'every shop is let'}</span></button>
    <button type="button" class="card kpi kpi-btn" data-shops-filter="ending"><span class="kpi-label">Ending in ${SHOP_ENDING_DAYS} days</span><span class="kpi-value" style="color:${ending.length ? 'var(--danger)' : 'inherit'};">${ending.length}</span><span class="kpi-sub">${ending.length ? escapeHtml(endingNames) : 'nothing to renew'}</span></button>
    <button type="button" class="card kpi kpi-btn" data-shops-filter="dues"><span class="kpi-label">Dues on shops</span><span class="kpi-value" style="color:${dues > 0 ? 'var(--danger)' : 'var(--success)'};">${shopMoney(dues)}</span><span class="kpi-sub">${dueRows.length} shop${dueRows.length === 1 ? '' : 's'} owe money</span></button>
  </div>`;
}

/* Filter + sort + draw the cards or the table. Called on every filter
   change without re-fetching anything. */
function renderShopsResults(){
  const host = document.getElementById('shopsResults');
  if (!host) return;
  const all = shopsInComplex(shopRows(state.cache.shops || [], state.cache.complexes || [], state.cache.bills || []));

  const counts = {
    all: all.length,
    occupied: all.filter(r => r.key === 'occupied').length,
    vacant: all.filter(r => r.key === 'vacant').length,
    maintenance: all.filter(r => r.key === 'maintenance').length,
    ending: all.filter(shopIsEnding).length,
    dues: all.filter(r => r.dues > 0).length,
  };
  const chipDefs = [['all','All'],['occupied','Occupied'],['vacant','Vacant'],['maintenance','Maintenance'],['ending','Ending soon'],['dues','With dues']];
  const chipsEl = document.getElementById('shopFilterChips');
  if (chipsEl) chipsEl.innerHTML = chipDefs
    .filter(([k]) => k === 'all' || counts[k] > 0 || shopsUi.filter === k)
    .map(([k, label]) => `<button type="button" class="chip${shopsUi.filter === k ? ' active' : ''}" data-shops-filter="${k}" aria-pressed="${shopsUi.filter === k}">${label} <span class="chip-n">${counts[k]}</span></button>`).join('');
  const kpis = document.getElementById('shopsKpis');
  if (kpis) kpis.innerHTML = shopsKpisHtml(all);

  const q = shopsUi.search.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  let list = all.filter(r => {
    if (shopsUi.filter === 'occupied' && r.key !== 'occupied') return false;
    if (shopsUi.filter === 'vacant' && r.key !== 'vacant') return false;
    if (shopsUi.filter === 'maintenance' && r.key !== 'maintenance') return false;
    if (shopsUi.filter === 'ending' && !shopIsEnding(r)) return false;
    if (shopsUi.filter === 'dues' && !(r.dues > 0)) return false;
    if (q){
      const hay = `${r.shop.shop_number} ${r.complexName || ''} ${r.tenant?.name || ''}`.toLowerCase();
      const mob = String(r.tenant?.mobile || '');
      if (!hay.includes(q) && !(qDigits.length >= 3 && mob.includes(qDigits))) return false;
    }
    return true;
  });
  const byNum = (a, b) => shopNumberCompare(a.shop.shop_number, b.shop.shop_number);
  if (shopsUi.sort === 'dues') list.sort((a, b) => (b.dues - a.dues) || byNum(a, b));
  else if (shopsUi.sort === 'rent') list.sort((a, b) => (Number(b.shop.shop_rent||0) - Number(a.shop.shop_rent||0)) || byNum(a, b));
  else if (shopsUi.sort === 'ending') list.sort((a, b) => ((a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9)) || byNum(a, b));
  else list.sort(byNum);

  if (list.length === 0){
    host.innerHTML = all.length === 0
      ? emptyStateHtml('No shops here yet', 'Add a shop with the + Shop button and choose this complex.', emptyIcon())
      : `<div class="card">${emptyStateHtml('No shops match', 'Try another filter or clear the search.', emptyIcon())}<div style="text-align:center; padding:0 0 24px;"><button type="button" class="btn btn-ghost btn-sm" data-shops-clear>Clear filters</button></div></div>`;
    return;
  }
  host.innerHTML = (shopsViewMode() === 'table' ? shopsTableHtml(list) : shopsCardsHtml(list))
    + `<div class="shops-count">${list.length} of ${all.length} shop${all.length === 1 ? '' : 's'}</div>`;
}

function shopTenantHtml(r){
  const t = r.tenant;
  return `<div class="shop-tenant"><span class="avatar-sm" aria-hidden="true">${escapeHtml((t.name || '?').trim().charAt(0).toUpperCase())}</span><span style="min-width:0;"><span class="shop-tenant-name">${tenantLinkHtml(t.id, t.name)}</span><span class="shop-sub">${escapeHtml(t.mobile || '')}</span></span></div>`;
}
function shopAgreementLine(r){
  if (r.daysLeft === null) return `<span class="shop-sub">No agreement dates</span>`;
  if (r.daysLeft < 0) return `<span class="txt-bad">Expired ${Math.abs(r.daysLeft)}d ago</span>`;
  if (shopIsEnding(r)) return `<span class="txt-bad">${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left</span>`;
  return `<span>${r.daysLeft} days left</span>`;
}
function shopMeterChip(r){
  if (r.meters.length){
    const m = r.meters[0];
    return `<button type="button" class="shop-meter" data-shop-act="open-meter" data-meter="${m.id}" title="Open meter ${escapeHtml(m.meter_number)}">${shopIco.bolt}${escapeHtml(m.meter_number)}${r.meters.length > 1 ? ` +${r.meters.length - 1}` : ''}${m.has_pending_reading ? '<span class="dot-new" title="New reading waiting"></span>' : ''}</button>`;
  }
  return r.key === 'occupied'
    ? `<button type="button" class="shop-meter none" data-shop-act="add-meter" data-id="${r.shop.id}">${shopIco.bolt}Add meter</button>`
    : '';
}

function shopsCardsHtml(list){
  return `<div class="shop-grid">${list.map(r => {
    const s = r.shop;
    let middle, foot;
    if (r.key === 'occupied' && r.tenant){
      const ending = shopIsEnding(r);
      middle = `${shopTenantHtml(r)}
        <div class="shop-agr"><div class="shop-agr-top"><span>Agreement</span>${shopAgreementLine(r)}</div>
        ${r.pct !== null ? `<div class="meter${ending ? ' bad' : ''}"><span style="width:${r.pct}%"></span></div>` : ''}</div>`;
      foot = `${r.dues > 0 ? `<span class="txt-bad" style="font-weight:700;">${shopMoney(r.dues)} due</span>` : '<span class="txt-ok" style="font-weight:700;">No dues</span>'}${shopMeterChip(r)}`;
    } else if (r.key === 'vacant'){
      middle = `<div class="shop-vacant"><span class="shop-sub">Ready to rent</span><button type="button" class="btn btn-primary btn-sm" data-shop-act="assign" data-id="${s.id}">+ Assign tenant</button></div>`;
      foot = `<span class="shop-sub">${r.dues > 0 ? `<span class="txt-bad">${shopMoney(r.dues)} old dues on this shop</span>` : 'No tenant'}</span>`;
    } else {
      middle = `<div class="shop-maint">Not available to rent right now. Mark it vacant when the work is done.</div>`;
      foot = `<button type="button" class="btn-link" data-shop-act="set-available" data-id="${s.id}">Mark as vacant</button>`;
    }
    return `
    <article class="shop-card" data-shop-open="${s.id}" tabindex="0" aria-label="Shop ${escapeHtml(s.shop_number)}">
      <div class="shop-card-head">
        <div style="min-width:0;"><div class="shop-no">${escapeHtml(s.shop_number)}</div><div class="shop-sub">${escapeHtml(r.complexName || 'No complex')}${s.area_sqft ? ` · ${Number(s.area_sqft).toLocaleString('en-IN')} sq ft` : ''}</div></div>
        <div class="shop-card-tools">${shopStatusBadge(r.key)}<button type="button" class="icon-ghost" data-shop-menu="${s.id}" aria-label="More actions for shop ${escapeHtml(s.shop_number)}" aria-haspopup="menu">${shopIco.dots}</button></div>
      </div>
      <div class="shop-money"><div><span class="shop-sub">Rent / month</span><strong>${shopMoney(s.shop_rent)}</strong></div><div><span class="shop-sub">Deposit</span><strong>${shopMoney(s.shop_deposit)}</strong></div></div>
      ${middle}
      <div class="shop-card-foot">${foot}</div>
    </article>`;
  }).join('')}</div>`;
}

function shopsTableHtml(list){
  return `
  <div class="table-wrap shops-table">
    <table>
      <thead><tr><th>Shop</th><th>Tenant</th><th class="num">Rent</th><th class="num">Dues</th><th>Agreement ends</th><th>Meter</th><th>Status</th><th class="num">Actions</th></tr></thead>
      <tbody>${list.map(r => {
        const s = r.shop;
        const end = r.tenant?.agreement_end_date;
        const agr = !r.tenant ? '<span class="shop-sub">—</span>'
          : (r.daysLeft !== null && (r.daysLeft < 0 || shopIsEnding(r)))
            ? `<span class="pill st-unpaid">${r.daysLeft < 0 ? 'Expired' : `${r.daysLeft} days left`}</span>`
            : (end ? dateFmt(end) : '<span class="shop-sub">Not set</span>');
        const tenantCell = r.tenant ? shopTenantHtml(r)
          : r.key === 'vacant' ? `<button type="button" class="btn btn-ghost btn-sm" data-shop-act="assign" data-id="${s.id}">+ Assign tenant</button>` : '<span class="shop-sub">—</span>';
        return `<tr data-shop-open="${s.id}" class="shop-row${shopsUi.drawerId === s.id ? ' is-open' : ''}">
          <td><div class="shop-no" style="font-size:14.5px;">${escapeHtml(s.shop_number)}</div><div class="shop-sub">${escapeHtml(r.complexName || 'No complex')}${s.area_sqft ? ` · ${Number(s.area_sqft).toLocaleString('en-IN')} sq ft` : ''}</div></td>
          <td>${tenantCell}</td>
          <td class="num">${shopMoney(s.shop_rent)}</td>
          <td class="num">${r.dues > 0 ? `<span class="txt-bad" style="font-weight:600;">${shopMoney(r.dues)}</span>` : (r.tenant ? `<span class="txt-ok" style="font-weight:600;">${shopMoney(0)}</span>` : '<span class="shop-sub">—</span>')}</td>
          <td>${agr}</td>
          <td>${shopMeterChip(r) || '<span class="shop-sub">—</span>'}</td>
          <td>${shopStatusBadge(r.key)}</td>
          <td class="num" style="white-space:nowrap;"><button type="button" class="btn btn-ghost btn-sm" data-shop-act="view" data-id="${s.id}">View</button> <button type="button" class="icon-ghost bordered" data-shop-menu="${s.id}" aria-label="More actions for shop ${escapeHtml(s.shop_number)}" aria-haspopup="menu">${shopIco.dots}</button></td>
        </tr>`;
      }).join('')}</tbody>
    </table>
  </div>`;
}

/* ================================================================
   HANDLERS (event delegation — one listener for the whole module)
   ================================================================ */
function attachShopHandlers(){
  const mod = document.getElementById('shopsModule');
  if (mod){
    const sort = document.getElementById('shopSort');
    if (sort){ sort.value = shopsUi.sort; sort.addEventListener('change', () => { shopsUi.sort = sort.value; renderShopsResults(); }); }
    const search = document.getElementById('shopSearch');
    search?.addEventListener('input', () => { shopsUi.search = search.value; renderShopsResults(); });

    mod.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-shops-complex]');
      if (tab){
        const k = tab.dataset.shopsComplex;
        _shopsSelectedComplex = k === 'all' ? null : k === 'unassigned' ? 'unassigned' : Number(k);
        mod.querySelectorAll('.shops-tab').forEach(t => { const on = t === tab; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
        renderShopsResults();
        return;
      }
      const f = e.target.closest('[data-shops-filter]');
      if (f){ shopsUi.filter = (shopsUi.filter === f.dataset.shopsFilter && f.classList.contains('kpi-btn')) ? 'all' : f.dataset.shopsFilter; renderShopsResults(); return; }
      const mode = e.target.closest('[data-shops-mode]');
      if (mode){
        setShopsViewMode(mode.dataset.shopsMode);
        mod.querySelectorAll('[data-shops-mode]').forEach(b => b.setAttribute('aria-pressed', b === mode));
        renderShopsResults(); return;
      }
      if (e.target.closest('[data-shops-clear]')){
        shopsUi.filter = 'all'; shopsUi.search = '';
        const si = document.getElementById('shopSearch'); if (si) si.value = '';
        renderShopsResults(); return;
      }
      if (e.target.closest('[data-tenant-link]')) return;   // core.js opens the statement
      const menuBtn = e.target.closest('[data-shop-menu]');
      if (menuBtn){ e.stopPropagation(); openShopMenu(menuBtn, Number(menuBtn.dataset.shopMenu)); return; }
      const act = e.target.closest('[data-shop-act]');
      if (act){ e.stopPropagation(); runShopAction(act.dataset.shopAct, act.dataset); return; }
      const open = e.target.closest('[data-shop-open]');
      if (open) openShopDrawer(Number(open.dataset.shopOpen));
    });
    mod.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.shop-card[data-shop-open]')){
        e.preventDefault(); openShopDrawer(Number(e.target.dataset.shopOpen));
      }
    });
    renderShopsResults();
  }
  // Data changed under an open panel (after edit / assign / payment) → refresh it.
  if (shopsUi.drawerId !== null && document.getElementById('shopDrawerOverlay')?.classList.contains('show')){
    if ((state.cache.shops || []).some(s => s.id === shopsUi.drawerId)) renderShopDrawer();
    else closeShopDrawer();
  }
}

function shopById(id){ return (state.cache.shops || []).find(s => s.id === id); }

async function runShopAction(act, d){
  const id = Number(d.id);
  const s = id ? shopById(id) : null;
  const t = s?.assigned_to;
  closeShopMenu();
  switch (act){
    case 'view': return openShopDrawer(id);
    case 'assign': return s && openAssignTenantModal(s);
    case 'edit-shop': return openEditShopModal(id);
    case 'edit-agreement':
      if (!s || !t) return;
      return openEditAgreementModal(t.id, t.name, s.id, s.shop_number, t.agreement_start_date || null, t.agreement_end_date || null, () => closeModal());
    case 'remove-tenant': return s && t && confirmDeassignShop(s.id, s.shop_number, t.name, t.id);
    case 'history': return s && openShopAgreementHistory(s.id, s.shop_number);
    case 'delete': return s && confirmDelete('shop', s.id, s.shop_number);
    case 'add-meter': return openSubmeterModal(null, id);
    case 'open-meter':
      closeShopDrawer();
      submeterState.view = 'detail';
      submeterState.detailId = Number(d.meter);
      return navigateTo('submeters');
    case 'pay': return s && t && finPayForTenant(t.id, s.id);
    case 'statement': return t && openTenantFullStatementModal(t.id, t.name);
    case 'new-bill': return t && openBillModal(t.id);
    case 'set-maintenance': return setShopStatus(id, 'maintenance');
    case 'set-available': return setShopStatus(id, 'available');
  }
}

async function setShopStatus(id, status){
  const s = shopById(id);
  try {
    await api(`/api/shop/${id}`, { method:'PUT', body:{ status } });
    state.loaded.shops = false;
    showToast(`${s ? s.shop_number : 'Shop'} marked ${status === 'available' ? 'vacant' : 'under maintenance'}`, 'success');
    await renderView('shops');
  } catch (err) { showToast(err.message || 'Could not change the status', 'error'); }
}

/* ---------------- ⋯ menu ---------------- */
function shopMenuItems(s){
  const t = s.assigned_to;
  const items = [['view', 'Open details']];
  if (t){
    items.push(['pay', 'Record payment'], ['edit-agreement', 'Edit agreement & documents'], ['statement', 'Tenant statement']);
  } else if (s.status === 'maintenance'){
    items.push(['set-available', 'Mark as vacant']);
  } else {
    items.push(['assign', 'Assign tenant'], ['set-maintenance', 'Mark under maintenance']);
  }
  items.push(['edit-shop', 'Edit shop details'], ['add-meter', 'Add meter'], ['history', 'Agreement history'], ['-']);
  if (t) items.push(['remove-tenant', 'Remove tenant', true]);
  items.push(['delete', 'Delete shop', true]);
  return items;
}
function openShopMenu(anchor, id){
  const s = shopById(id); if (!s) return;
  const existing = document.getElementById('shopMenu');
  if (existing && existing.dataset.for === String(id)){ closeShopMenu(); return; }
  closeShopMenu();
  const menu = document.createElement('div');
  menu.id = 'shopMenu'; menu.className = 'pop-menu'; menu.setAttribute('role', 'menu'); menu.dataset.for = String(id);
  menu.innerHTML = shopMenuItems(s).map(([act, label, danger]) => act === '-'
    ? '<div class="pop-sep" role="separator"></div>'
    : `<button type="button" role="menuitem" class="pop-item${danger ? ' danger' : ''}" data-menu-act="${act}">${escapeHtml(label)}</button>`).join('');
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = Math.min(window.innerWidth - mw - 8, r.right - mw);
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = Math.max(8, left) + 'px'; menu.style.top = top + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  menu._anchor = anchor;
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu-act]'); if (!b) return;
    runShopAction(b.dataset.menuAct, { id: String(id) });
  });
  menu.querySelector('.pop-item')?.focus({ preventScroll:true });
}
function closeShopMenu(){
  const m = document.getElementById('shopMenu');
  if (m){ m._anchor?.setAttribute('aria-expanded', 'false'); m.remove(); }
}
document.addEventListener('click', (e) => { if (!e.target.closest('#shopMenu') && !e.target.closest('[data-shop-menu]')) closeShopMenu(); });
window.addEventListener('scroll', closeShopMenu, true);
window.addEventListener('resize', closeShopMenu);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('shopMenu')){ closeShopMenu(); return; }
  if (document.getElementById('modalOverlay')?.classList.contains('show')) return;   // modal closes first
  if (document.getElementById('shopDrawerOverlay')?.classList.contains('show')) closeShopDrawer();
});

/* ================================================================
   SIDE PANEL
   ================================================================ */
function ensureShopDrawer(){
  let ov = document.getElementById('shopDrawerOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'shopDrawerOverlay'; ov.className = 'drawer-overlay';
  ov.innerHTML = `<aside class="drawer" id="shopDrawer" role="dialog" aria-modal="true" aria-labelledby="shopDrawerTitle" tabindex="-1"></aside>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', (e) => {
    if (e.target === ov){ closeShopDrawer(); return; }
    if (e.target.closest('[data-drawer-close]')){ closeShopDrawer(); return; }
    const tab = e.target.closest('[data-drawer-tab]');
    if (tab){ shopsUi.drawerTab = tab.dataset.drawerTab; renderShopDrawer(); return; }
    if (e.target.closest('[data-tenant-link]')) return;
    const menuBtn = e.target.closest('[data-shop-menu]');
    if (menuBtn){ e.stopPropagation(); openShopMenu(menuBtn, Number(menuBtn.dataset.shopMenu)); return; }
    const act = e.target.closest('[data-shop-act]');
    if (act) runShopAction(act.dataset.shopAct, act.dataset);
  });
  return ov;
}
function openShopDrawer(id){
  if (!shopById(id)) return;
  const ov = ensureShopDrawer();
  if (shopsUi.drawerId !== id) shopsUi.drawerTab = 'overview';
  shopsUi.drawerId = id;
  ov._returnFocus = document.activeElement;
  ov.classList.add('show');
  document.body.classList.add('drawer-open');
  renderShopDrawer();
  document.getElementById('shopDrawer')?.focus();
  document.querySelectorAll('.shop-row').forEach(tr => tr.classList.toggle('is-open', Number(tr.dataset.shopOpen) === id));
}
function closeShopDrawer(){
  const ov = document.getElementById('shopDrawerOverlay');
  shopsUi.drawerId = null;
  document.body.classList.remove('drawer-open');
  document.querySelectorAll('.shop-row.is-open').forEach(tr => tr.classList.remove('is-open'));
  if (!ov || !ov.classList.contains('show')) return;
  ov.classList.remove('show');
  try { ov._returnFocus?.focus?.(); } catch (e) {}
}

function renderShopDrawer(){
  const el = document.getElementById('shopDrawer');
  const s = shopById(shopsUi.drawerId);
  if (!el || !s) return;
  const [r] = shopRows([s], state.cache.complexes || [], state.cache.bills || []);
  const t = r.tenant;
  const tabs = [['overview','Overview'],['bills','Bills'],['documents','Documents']];
  const primary = t
    ? `<button type="button" class="btn btn-primary btn-sm" data-shop-act="pay" data-id="${s.id}">Record payment</button>
       <button type="button" class="btn btn-ghost btn-sm" data-shop-act="edit-agreement" data-id="${s.id}">Edit agreement</button>`
    : r.key === 'vacant'
      ? `<button type="button" class="btn btn-primary btn-sm" data-shop-act="assign" data-id="${s.id}">+ Assign tenant</button>`
      : `<button type="button" class="btn btn-primary btn-sm" data-shop-act="set-available" data-id="${s.id}">Mark as vacant</button>`;
  el.innerHTML = `
    <div class="drawer-head">
      <div class="drawer-title-row">
        <div style="min-width:0;"><div class="shop-sub">${escapeHtml(r.complexName || 'No complex')}${s.area_sqft ? ` · ${Number(s.area_sqft).toLocaleString('en-IN')} sq ft` : ''}</div><h2 id="shopDrawerTitle">Shop ${escapeHtml(s.shop_number)}</h2></div>
        <div style="display:flex; align-items:center; gap:8px;">${shopStatusBadge(r.key)}<button type="button" class="icon-ghost bordered" data-drawer-close aria-label="Close panel">${shopIco.close}</button></div>
      </div>
      <div class="drawer-actions">${primary}<button type="button" class="btn btn-ghost btn-sm" data-shop-act="edit-shop" data-id="${s.id}">Edit shop</button><button type="button" class="icon-ghost bordered" data-shop-menu="${s.id}" aria-label="More actions" aria-haspopup="menu">${shopIco.dots}</button></div>
      <div class="drawer-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${shopsUi.drawerTab === k}" class="${shopsUi.drawerTab === k ? 'active' : ''}" data-drawer-tab="${k}">${l}${k === 'bills' && r.unpaidCount ? ` <span class="nav-badge" style="margin-left:4px;">${r.unpaidCount}</span>` : ''}</button>`).join('')}</div>
    </div>
    <div class="drawer-body" id="shopDrawerBody">${
      shopsUi.drawerTab === 'bills' ? shopDrawerBillsHtml(s)
      : shopsUi.drawerTab === 'documents' ? shopDrawerDocsHtml(s)
      : shopDrawerOverviewHtml(r)
    }</div>`;
  if (shopsUi.drawerTab === 'overview' && t) loadShopDrawerExtras(s);
  if (shopsUi.drawerTab === 'documents' && t){ loadAgreementDocs(t.id, s.id); wireAgreementDocUpload(t.id, s.id); }
}

function shopDrawerOverviewHtml(r){
  const s = r.shop, t = r.tenant;
  const bills = (state.cache.bills || []).filter(b => b.shop_id === s.id && b.status !== 'paid')
    .sort((a, b) => new Date(b.bill_date) - new Date(a.bill_date));
  let html = '';
  if (t){
    const ending = shopIsEnding(r);
    html += `
      <section class="drawer-sec"><h3>Tenant</h3>
        <div class="shop-tenant" style="gap:12px;"><span class="avatar-sm lg" aria-hidden="true">${escapeHtml((t.name||'?').trim().charAt(0).toUpperCase())}</span><span style="min-width:0; flex:1;"><span class="shop-tenant-name" style="font-size:15px;">${escapeHtml(t.name)}</span><span class="shop-sub">${escapeHtml(t.mobile || '')}</span></span><button type="button" class="btn btn-ghost btn-sm" data-shop-act="statement" data-id="${s.id}">Statement</button></div>
      </section>
      <section class="agr-box${ending ? ' bad' : ''}">
        <div class="agr-row"><strong>${t.agreement_end_date ? `Agreement ends ${dateFmt(t.agreement_end_date)}` : 'Agreement end date not set'}</strong>${r.daysLeft !== null ? `<span class="pill ${ending ? 'st-unpaid' : 'st-nobill'}">${r.daysLeft < 0 ? `Expired ${Math.abs(r.daysLeft)}d ago` : `${r.daysLeft} days left`}</span>` : ''}</div>
        ${r.pct !== null ? `<div class="meter${ending ? ' bad' : ''}"><span style="width:${r.pct}%"></span></div>` : ''}
        <div class="shop-sub">${t.agreement_start_date ? `Started ${dateFmt(t.agreement_start_date)}` : 'Start date not set'} · <button type="button" class="btn-link" data-shop-act="edit-agreement" data-id="${s.id}">${t.agreement_end_date ? 'Renew / change dates' : 'Set dates'}</button></div>
      </section>`;
  } else if (r.key === 'vacant'){
    html += `<section class="drawer-empty"><strong>This shop is vacant</strong><span class="shop-sub">${shopMoney(s.shop_rent)} rent per month is not coming in.</span><button type="button" class="btn btn-primary btn-sm" data-shop-act="assign" data-id="${s.id}">+ Assign tenant</button></section>`;
  } else {
    html += `<section class="drawer-empty"><strong>Under maintenance</strong><span class="shop-sub">Not offered for rent. Mark it vacant when the work is done.</span></section>`;
  }
  html += `
    <section class="tile-grid">
      <div class="tile"><span class="shop-sub">Rent / month</span><strong>${shopMoney(s.shop_rent)}</strong></div>
      <div class="tile"><span class="shop-sub">Dues now</span><strong class="${r.dues > 0 ? 'txt-bad' : 'txt-ok'}">${shopMoney(r.dues)}</strong></div>
      <div class="tile"><span class="shop-sub">Deposit${t ? ' paid' : ''}</span><strong id="drawerDeposit">${t ? `<span class="shop-sub">…</span>` : shopMoney(s.shop_deposit)}</strong></div>
      <div class="tile"><span class="shop-sub">Last payment</span><strong id="drawerLastPay">${t ? '<span class="shop-sub">…</span>' : '—'}</strong><span class="shop-sub" id="drawerLastPayMeta"></span></div>
    </section>
    <section class="drawer-sec"><h3>Unpaid bills</h3>
      ${bills.length ? bills.slice(0, 4).map(b => `<div class="drawer-line"><span>${escapeHtml(shopBillLabel(b))}</span><strong>${shopMoney(b.pending_amount)}</strong></div>`).join('')
        + (bills.length > 4 ? `<button type="button" class="btn-link" data-drawer-tab="bills">+ ${bills.length - 4} more · see all bills →</button>` : '')
        : '<div class="shop-sub">Nothing unpaid on this shop.</div>'}
    </section>
    <section class="drawer-sec"><h3>Electricity meter</h3>
      ${r.meters.length ? r.meters.map(m => `<div class="drawer-line"><button type="button" class="shop-meter" data-shop-act="open-meter" data-meter="${m.id}">${shopIco.bolt}${escapeHtml(m.meter_number)}</button><span>Reading <strong>${Number(m.current_reading).toLocaleString('en-IN')}</strong>${m.has_pending_reading ? ' · <span class="txt-warn">new reading waiting</span>' : ''}${!m.is_active ? ' · <span class="shop-sub">inactive</span>' : ''}</span></div>`).join('')
        : `<div class="drawer-dashed"><span class="shop-sub">No submeter on this shop yet</span><button type="button" class="btn btn-ghost btn-sm" data-shop-act="add-meter" data-id="${s.id}">+ Add meter</button></div>`}
    </section>
    <section class="drawer-sec"><h3>Danger zone</h3><div style="display:flex; gap:8px; flex-wrap:wrap;">
      ${t ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-shop-act="remove-tenant" data-id="${s.id}">Remove tenant</button>` : ''}
      <button type="button" class="btn btn-danger-ghost btn-sm" data-shop-act="delete" data-id="${s.id}">Delete shop</button></div>
    </section>`;
  return html;
}
function shopBillLabel(b){
  const d = b.bill_date ? new Date(b.bill_date) : null;
  const m = d && !isNaN(d) ? d.toLocaleDateString('en-IN', { month:'short', year:'numeric' }) : '';
  const type = String(b.bill_type || 'Bill');
  return `${type.charAt(0).toUpperCase() + type.slice(1)}${m ? ' · ' + m : ''}`;
}

/* Deposit paid + last payment come from two small calls, filled in after
   the panel is shown so it opens instantly. */
async function loadShopDrawerExtras(s){
  const t = s.assigned_to; if (!t) return;
  const forId = s.id;
  const [deps, rec] = await Promise.all([
    api(`/api/deposit-payment?shop_id=${s.id}&user_id=${t.id}`).catch(() => null),
    api(`/api/receipts?user_id=${t.id}&kind=receipt&limit=1`).catch(() => null),
  ]);
  if (shopsUi.drawerId !== forId) return;   // panel moved on meanwhile
  const depEl = document.getElementById('drawerDeposit');
  if (depEl){
    if (Array.isArray(deps)){
      const paid = deps.reduce((sum, d) => sum + Number(d.amount || 0), 0);
      depEl.innerHTML = `<span class="${paid >= Number(s.shop_deposit || 0) ? 'txt-ok' : ''}">${shopMoney(paid)}</span> <small class="of">/ ${shopMoney(s.shop_deposit)}</small>`;
    } else depEl.innerHTML = shopMoney(s.shop_deposit);
  }
  const lp = document.getElementById('drawerLastPay'), lpm = document.getElementById('drawerLastPayMeta');
  const last = rec?.data?.[0];
  if (lp) lp.innerHTML = last ? shopMoney(last.amount) : '<small class="of">None yet</small>';
  if (lpm && last) lpm.textContent = `${dateFmt(last.received_date)}${last.payment_method ? ' · ' + String(last.payment_method).toUpperCase() : ''}`;
}

function shopDrawerBillsHtml(s){
  const bills = (state.cache.bills || []).filter(b => b.shop_id === s.id)
    .sort((a, b) => new Date(b.bill_date) - new Date(a.bill_date));
  if (!bills.length) return `<div class="drawer-empty"><strong>No bills yet</strong><span class="shop-sub">Bills raised for this shop will show here.</span>${s.assigned_to ? `<button type="button" class="btn btn-ghost btn-sm" data-shop-act="new-bill" data-id="${s.id}">+ New bill</button>` : ''}</div>`;
  const owed = bills.filter(b => b.status !== 'paid').reduce((x, b) => x + Number(b.pending_amount || 0), 0);
  return `
    <div class="drawer-line" style="border:none; padding-top:0;"><span class="shop-sub">${bills.length} bill${bills.length === 1 ? '' : 's'} · ${shopMoney(owed)} unpaid</span>${s.assigned_to ? `<button type="button" class="btn btn-ghost btn-sm" data-shop-act="new-bill" data-id="${s.id}">+ New bill</button>` : ''}</div>
    <div class="table-wrap" style="box-shadow:none;"><table style="min-width:0;">
      <thead><tr><th>Bill</th><th class="num">Amount</th><th class="num">Unpaid</th><th>Status</th></tr></thead>
      <tbody>${bills.slice(0, 60).map(b => `<tr>
        <td><div style="font-weight:600;">${escapeHtml(shopBillLabel(b))}</div><div class="shop-sub">#${b.id}${b.due_date ? ' · due ' + dateFmt(b.due_date) : ''}</div></td>
        <td class="num">${shopMoney(b.amount)}</td>
        <td class="num">${Number(b.pending_amount) > 0 ? `<span class="txt-bad">${shopMoney(b.pending_amount)}</span>` : '<span class="shop-sub">—</span>'}</td>
        <td>${stampHtml(b.status)}</td></tr>`).join('')}</tbody>
    </table></div>
    ${bills.length > 60 ? `<div class="shop-sub" style="margin-top:8px;">Showing the latest 60 bills.</div>` : ''}
    ${s.assigned_to ? `<button type="button" class="btn-link" style="margin-top:12px;" data-shop-act="statement" data-id="${s.id}">Open full tenant statement →</button>` : ''}`;
}

function shopDrawerDocsHtml(s){
  const past = `<div class="drawer-line" style="border:none;"><span class="shop-sub">Agreements of earlier tenants of this shop</span><button type="button" class="btn btn-ghost btn-sm" data-shop-act="history" data-id="${s.id}">Agreement history</button></div>`;
  if (!s.assigned_to) return `<div class="drawer-empty"><strong>No current tenant</strong><span class="shop-sub">Documents are kept per tenant. Assign a tenant to upload their agreement.</span></div>${past}`;
  return agreementDocsSectionHtml().replace('margin-top:18px; border-top:1px solid var(--line); padding-top:14px;', '') + past;
}

/* ================================================================
   ASSIGN TENANT (from a vacant shop)
   ================================================================ */
function shopIsoDate(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function shopAddMonths(iso, months){
  const d = new Date(iso + 'T00:00:00'); if (isNaN(d)) return '';
  const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  d.setDate(d.getDate() - 1);   // 1 Jan + 12 months → 31 Dec
  return shopIsoDate(d);
}

async function openAssignTenantModal(shop){
  let users = [];
  try { users = await ensureLoaded('users','/api/user'); } catch (e) { users = []; }
  const tenants = users.filter(u => u.role === 'tenant' && u.is_active !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const complexName = (state.cache.complexes || []).find(c => c.id === shop.complex_id)?.name;
  const start = shopIsoDate(new Date());
  const shopsOf = (uid) => (state.cache.shops || []).filter(x => x.assigned_to?.id === uid).map(x => x.shop_number);

  openModal(`Assign tenant to ${shop.shop_number}`, `
    <div class="shop-sub" style="margin:-6px 0 14px;">${escapeHtml(complexName || 'No complex')} · ${shopMoney(shop.shop_rent)} rent · ${shopMoney(shop.shop_deposit)} deposit</div>
    <div class="path-toggle" role="tablist" aria-label="Tenant type">
      <button type="button" class="path-btn ${tenants.length ? 'active' : ''}" data-assign-mode="existing" ${tenants.length ? '' : 'disabled'}>Existing tenant</button>
      <button type="button" class="path-btn ${tenants.length ? '' : 'active'}" data-assign-mode="new">New tenant</button>
    </div>
    <div id="assignExisting" style="${tenants.length ? '' : 'display:none;'}">
      <div class="field"><label for="assignTenantSel">Tenant</label>
        <select id="assignTenantSel"><option value="">— choose a tenant —</option>
          ${tenants.map(u => { const has = shopsOf(u.id); return `<option value="${u.id}">${escapeHtml(u.name)} · ${escapeHtml(u.mobile || '')}${has.length ? ` (has ${escapeHtml(has.join(', '))})` : ''}</option>`; }).join('')}
        </select>${fieldErrorHtml('errAssignTenant')}</div>
    </div>
    <div id="assignNew" style="${tenants.length ? 'display:none;' : ''}">
      <div class="form-grid">
        <div class="field full"><label for="assignNewName">Full name</label><input id="assignNewName" maxlength="120" placeholder="e.g. Rahul Sharma">${fieldErrorHtml('errAssignName')}</div>
        <div class="field"><label for="assignNewMobile">Mobile</label><input id="assignNewMobile" inputmode="numeric" maxlength="15" placeholder="10-digit mobile">${fieldErrorHtml('errAssignMobile')}</div>
        <div class="field"><label for="assignNewPw">Login password</label><input id="assignNewPw" type="text" minlength="6" placeholder="At least 6 characters" autocomplete="new-password">${fieldErrorHtml('errAssignPw')}</div>
      </div>
      <div class="shop-sub" style="margin:-6px 0 12px;">The tenant signs in to the tenant portal with this mobile number and password.</div>
    </div>
    <div class="form-grid">
      <div class="field"><label for="assignStart">Agreement start</label><input type="date" id="assignStart" value="${start}"></div>
      <div class="field"><label for="assignEnd">Agreement end</label><input type="date" id="assignEnd" value="${shopAddMonths(start, 11)}">${fieldErrorHtml('errAssignEnd')}</div>
    </div>
    <div class="filter-chips" style="margin:-4px 0 14px;" id="assignPresets">
      <button type="button" class="chip active" data-months="11">11 months</button>
      <button type="button" class="chip" data-months="12">1 year</button>
      <button type="button" class="chip" data-months="36">3 years</button>
    </div>
    <div class="info-card" style="color:var(--ink-2);">
      <div class="info-row"><span>✓ Shop ${escapeHtml(shop.shop_number)} becomes <strong>Occupied</strong></span></div>
      <div class="info-row"><span>✓ Deposit of ${shopMoney(shop.shop_deposit)} shows under Deposits to collect</span></div>
      <div class="info-row"><span>✓ Welcome WhatsApp goes out if WhatsApp is switched on</span></div>
    </div>
  `, `
    <button class="btn btn-ghost" id="cancelBtn">Cancel</button>
    <button class="btn btn-primary" id="assignTenantBtn">Assign tenant</button>
  `);

  let mode = tenants.length ? 'existing' : 'new';
  const body = document.getElementById('modalBody');
  body.querySelectorAll('[data-assign-mode]').forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.assignMode;
    body.querySelectorAll('[data-assign-mode]').forEach(x => x.classList.toggle('active', x === b));
    document.getElementById('assignExisting').style.display = mode === 'existing' ? '' : 'none';
    document.getElementById('assignNew').style.display = mode === 'new' ? '' : 'none';
  }));
  const startEl = document.getElementById('assignStart'), endEl = document.getElementById('assignEnd');
  let months = 11;
  const applyPreset = () => { if (startEl.value) endEl.value = shopAddMonths(startEl.value, months); };
  body.querySelectorAll('#assignPresets [data-months]').forEach(b => b.addEventListener('click', () => {
    months = Number(b.dataset.months);
    body.querySelectorAll('#assignPresets .chip').forEach(x => x.classList.toggle('active', x === b));
    applyPreset();
  }));
  startEl.addEventListener('change', () => { if (months) applyPreset(); });
  endEl.addEventListener('input', () => { months = 0; body.querySelectorAll('#assignPresets .chip').forEach(x => x.classList.remove('active')); });
  document.getElementById('cancelBtn').addEventListener('click', closeModal);

  document.getElementById('assignTenantBtn').addEventListener('click', async () => {
    clearFieldErrors(body);
    const s0 = startEl.value || null, e0 = endEl.value || null;
    if (s0 && e0 && e0 < s0){ showFieldError('errAssignEnd', 'End date is before the start date.'); return; }
    let userId = null, userName = '';
    if (mode === 'existing'){
      userId = Number(document.getElementById('assignTenantSel').value) || null;
      if (!userId){ showFieldError('errAssignTenant', 'Choose a tenant, or switch to New tenant.'); return; }
      userName = tenants.find(u => u.id === userId)?.name || '';
    } else {
      const name = document.getElementById('assignNewName').value.trim();
      const mobile = document.getElementById('assignNewMobile').value.replace(/\D/g, '');
      const password = document.getElementById('assignNewPw').value;
      let bad = false;
      if (!name){ showFieldError('errAssignName', 'Enter the tenant\'s name.'); bad = true; }
      if (mobile.length < 10){ showFieldError('errAssignMobile', 'Enter a 10-digit mobile number.'); bad = true; }
      if (password.length < 6){ showFieldError('errAssignPw', 'At least 6 characters.'); bad = true; }
      if (bad) return;
      userName = name;
      await withSavingState('assignTenantBtn', async () => {
        const u = await api('/api/user', { method:'POST', body:{ name, mobile, password, role:'tenant' } });
        userId = u.id;
        state.loaded.users = false;
      }, 'Creating tenant…');
      if (!userId) return;   // creation failed — withSavingState showed why
      const btn = document.getElementById('assignTenantBtn');
      if (btn){ btn.disabled = false; btn.textContent = 'Assign tenant'; }
    }
    await withSavingState('assignTenantBtn', async () => {
      try {
        await api(`/api/user/${userId}/assign-shops`, { method:'POST', body:{ shop_ids:[shop.id], agreement_start_date: s0, agreement_end_date: e0 } });
      } catch (err) {
        if (err.status === 409) throw new Error(`Shop ${shop.shop_number} was just given to someone else. Refresh and check.`);
        if (mode === 'new') throw new Error(`Tenant ${userName} was created, but the shop could not be assigned: ${err.message}. Try again with "Existing tenant".`);
        throw err;
      }
      state.loaded.shops = false; state.loaded.users = false;
      closeModal();
      showToast(`${userName} assigned to shop ${shop.shop_number}`, 'success');
      await renderView('shops');
    }, 'Assigning…');
  });
}

/* ---------------- kept from the old screen ---------------- */
function unlinkIcon(){ return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.84 12.25l1.72-1.71a5 5 0 00-7.07-7.07l-1.05 1.05M5.17 11.75l-1.71 1.71a5 5 0 007.07 7.07l1.05-1.05M8 12h8"/></svg>`; }

/* Submeter cell (still used by other screens). */
function shopMeterCellHtml(shopId){
  const meters = (_shopMeters || []).filter(m => m.shop_id === shopId);
  if (!meters.length){
    return `<button type="button" class="shop-add-meter" data-add-meter-for="${shopId}">+ Add meter</button>`;
  }
  return meters.map(m => `
    <div class="shop-meter-cell">
      <button type="button" class="submeter-link mono" data-open-submeter-from-shop="${m.id}">${escapeHtml(m.meter_number)}</button>
      <span class="shop-meter-reading mono">${Number(m.current_reading).toLocaleString('en-IN')}</span>
      ${m.has_pending_reading ? '<span class="shop-meter-flag">new reading</span>' : ''}
      ${!m.is_active ? '<span class="shop-meter-flag" style="color:var(--muted);">inactive</span>' : ''}
    </div>`).join('')
    + `<button type="button" class="shop-add-meter" data-add-meter-for="${shopId}">+ Add another</button>`;
}

function confirmDeassignShop(shopId, shopNum, tenantName, userId){
  openModal('Remove tenant', `
    <div class="confirm-body">Remove <strong>${escapeHtml(tenantName)}</strong> from shop <strong>${escapeHtml(shopNum)}</strong>? The shop becomes vacant and can be given to a new tenant. Their bills, payments and documents are kept.</div>
  `, `
    <button class="btn btn-ghost" id="cancelBtn">Cancel</button>
    <button class="btn btn-danger-ghost" id="confirmBtn">Remove tenant</button>
  `);
  document.getElementById('cancelBtn').addEventListener('click', closeModal);
  document.getElementById('confirmBtn').addEventListener('click', async () => {
    await withSavingState('confirmBtn', async () => {
      await api(`/api/user/${userId}/detach-shops`, { method:'POST', body:{ shop_ids:[shopId] } });
      state.loaded.shops = false;
      closeModal();
      showToast(`${tenantName} removed from shop ${shopNum}`, 'success');
      await renderView('shops');
    }, 'Removing…');
  });
}

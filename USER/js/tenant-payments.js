/* ================================================================
   USER/js/tenant-payments.js — "I paid"

   THE COMPLAINT THIS SCREEN EXISTS TO FIX:

   A tenant hands over ₹6,000. The office runs auto-allocate, which
   splits it across three bills, creating three payment rows:
       ₹4,000 -> June rent
       ₹1,500 -> Electricity
       ₹500   -> Maintenance
   The old portal listed those three rows separately, so the tenant
   scrolled looking for "6,000", never found it, and rang up saying
   "I paid 6,000 and it isn't showing."

   They paid ONCE. So we show it once:

       You paid ₹6,000        5 Aug · UPI
         June rent            ₹4,000
         Electricity          ₹1,500
         Maintenance          ₹500

   Grouping rule, best available first:
     1. `payment_group` — an explicit id the backend puts on every row
        created by one collection. Exact.
     2. `created_at` to the minute + method — rows written by one
        auto-allocate share a transaction, so they land in the same
        minute. Two separate cash payments taken hours apart stay
        separate, which date-only grouping got wrong.
     3. payment_date + method — last resort for old rows that predate
        created_at being returned.
   ================================================================ */

/* With receipts (backend >= 2026-11) every amount the tenant handed over is
   ONE receipt, already split month by month, including any part kept as
   advance - so the screen is built straight from them. Payment rows that
   predate receipts (receipt_id empty) still go through the old grouping. */
function groupedPayments(){
  if (!Array.isArray(tp.receipts)) return groupedPaymentsLegacy(tp.payments);
  const groups = tp.receipts.map(r => ({
    key: `r${r.id}`,
    receipt: r,
    receiptNo: r.receipt_no,
    refund: r.kind === 'refund',
    date: r.received_date,
    method: r.payment_method || '',
    total: Number(r.amount || 0),
    advance: Number(r.advance_left || 0),
    parts: (r.lines || []).map(l => ({ bill_id: l.bill_id, amount: l.amount, period: l.period,
                                      bill_type: l.bill_type, shop_number: l.shop_number })),
    remarks: r.remarks,
    exact: true,
  }));
  const legacy = groupedPaymentsLegacy(tp.payments.filter(p => !p.receipt_id));
  return groups.concat(legacy).sort((a, b) => new Date(b.date) - new Date(a.date));
}

function groupedPaymentsLegacy(paymentRows){
  const rows = [...paymentRows];
  const groups = [];
  const byKey = {};

  const keyFor = (p) => {
    if (p.payment_group || p.receipt_no) return p.payment_group || p.receipt_no;
    const method = (p.payment_method || '').toLowerCase();
    if (p.created_at){
      // Trim to the minute: one allocation writes all its rows together.
      return `c:${String(p.created_at).slice(0, 16)}|${method}`;
    }
    return `d:${String(p.payment_date || '').slice(0, 10)}|${method}`;
  };

  rows.forEach(p => {
    const key = keyFor(p);

    if (!byKey[key]){
      byKey[key] = {
        key,
        date: p.payment_date,
        method: p.payment_method || '',
        total: 0,
        parts: [],
        exact: Boolean(p.payment_group || p.receipt_no),
      };
      groups.push(byKey[key]);
    }
    byKey[key].total += Number(p.amount || 0);
    byKey[key].parts.push(p);
    // Keep the earliest timestamp of the group as its date.
    if (new Date(p.payment_date) < new Date(byKey[key].date)) byKey[key].date = p.payment_date;
  });

  groups.forEach(g => g.parts.sort((a, b) => Number(b.amount) - Number(a.amount)));
  return groups.sort((a, b) => new Date(b.date) - new Date(a.date));
}

function renderPaymentsScreen(){
  const groups = groupedPayments();

  if (!groups.length){
    return `
    <div class="tp-empty">
      <div class="tp-empty-title">${t('pay.none')}</div>
      <div class="tp-empty-sub">${t('pay.noneSub')}</div>
    </div>`;
  }

  // "This year" total is the number tenants most often want to check.
  const thisYear = new Date().getFullYear();
  const yearTotal = groups
    .filter(g => !g.refund && new Date(g.date).getFullYear() === thisYear)
    .reduce((s, g) => s + g.total, 0);

  return `
  <div class="tp-strip tp-strip-ok">
    <span>${t('pay.youPaidIn')} ${thisYear}</span>
    <strong>${currency(yearTotal)}</strong>
  </div>

  <div class="tp-hint-line">${t('pay.hint')}</div>

  ${groupsByMonthHtml(groups)}
  `;
}

function groupsByMonthHtml(groups){
  const months = [];
  const byKey = {};
  groups.forEach(g => {
    const d = new Date(g.date);
    const key = isNaN(d) ? 'other' : `${d.getFullYear()}-${d.getMonth()}`;
    const label = isNaN(d) ? '—' : monthYearFmt(d);
    if (!byKey[key]){ byKey[key] = { label, total: 0, groups: [] }; months.push(byKey[key]); }
    byKey[key].groups.push(g);
    byKey[key].total += g.refund ? 0 : g.total;
  });

  return months.map(m => `
    <div class="tp-month-head tp-month-head-total">
      <span>${escapeHtml(m.label)}</span>
      <span class="tp-month-total">${currency(m.total)}</span>
    </div>
    ${m.groups.map(paymentGroupCardHtml).join('')}
  `).join('');
}

function paymentGroupCardHtml(g){
  const splitAcross = g.parts.length > 1;

  return `
  <button type="button" class="tp-payment ${g.refund ? 'tp-payment-refund' : ''}" data-payment-key="${escapeHtml(g.key)}">
    <div class="tp-payment-top">
      <div>
        <div class="tp-payment-label">${g.refund ? t('pay.refunded') : t('pay.youPaid')}</div>
        <div class="tp-payment-value">${currency(g.total)}</div>
        ${g.receiptNo ? `<div class="tp-receipt-no">${t('pay.receiptNo')} ${escapeHtml(g.receiptNo)}</div>` : ''}
      </div>
      <span class="tp-tick-big">${g.refund ? '↩' : '✓'}</span>
    </div>
    <div class="tp-payment-meta">
      ${dateFmt(g.date)}${g.method ? ' · ' + escapeHtml(g.method) : ''}
    </div>
    ${splitAcross ? `
      <div class="tp-payment-split">
        ${g.parts.length} ${t('pay.splitAcross')}
      </div>` : ''}
    ${g.advance > 0.004 ? `<div class="tp-payment-advance">${t('pay.keptAdvance')}: <strong>${currency(g.advance)}</strong></div>` : ''}
  </button>`;
}

function tpPeriodLabel(p){
  if (!p) return '';
  const [y, m] = String(p).split('-').map(Number);
  return monthYearFmt(new Date(y, m - 1, 1));
}

/* ---- One payment, broken down ---- */
function openPaymentSheet(key){
  const g = groupedPayments().find(x => x.key === key);
  if (!g) return;

  const billFor = (id) => tp.bills.find(b => b.id === id);

  if (g.refund){
    openModal(t('pay.title'), `
      <div class="tp-sheet">
        <div class="tp-sheet-hero">
          <div class="tp-sheet-hero-label">${t('pay.refunded')}</div>
          <div class="tp-sheet-hero-value">${currency(g.total)}</div>
          <div class="tp-sheet-hero-sub">${dateFmt(g.date)}${g.method ? ' · ' + escapeHtml(g.method) : ''} · ${escapeHtml(g.receiptNo)}</div>
        </div>
        <div class="tp-sheet-hint">${t('pay.refundNote')}</div>
        ${g.remarks ? `<div class="tp-sheet-note">${escapeHtml(g.remarks)}</div>` : ''}
      </div>`, `<button class="tp-btn tp-btn-primary tp-btn-block" id="tpPaySheetClose">${t('common.close')}</button>`);
    document.getElementById('tpPaySheetClose').addEventListener('click', closeModal);
    return;
  }

  openModal(t('pay.title'), `
    <div class="tp-sheet">
      <div class="tp-sheet-hero is-paid">
        <div class="tp-sheet-hero-label">${t('pay.youPaid')}</div>
        <div class="tp-sheet-hero-value">${currency(g.total)}</div>
        <div class="tp-sheet-hero-sub">${dateFmt(g.date)}${g.method ? ' · ' + escapeHtml(g.method) : ''}${g.receiptNo ? ' · ' + escapeHtml(g.receiptNo) : ''}</div>
      </div>

      <div class="tp-sheet-sub">${g.parts.length > 1
        ? t('pay.putTowardsMany') : t('pay.putTowards')}</div>

      ${g.parts.map(p => {
        const b = billFor(p.bill_id);
        const type = p.bill_type || (b && b.bill_type);
        const when = p.period ? tpPeriodLabel(p.period) : (b && b.bill_date ? dateFmt(b.bill_date) : '');
        return `
        <div class="tp-kv">
          <span>${type ? escapeHtml(billTypeLabel(type)) : t('pay.bill')}
            <span class="tp-kv-sub">${when}${p.shop_number ? ' · ' + escapeHtml(p.shop_number) : ''} · #${p.bill_id}</span>
          </span>
          <strong>${currency(p.amount)}</strong>
        </div>`;
      }).join('')}

      ${g.advance > 0.004 ? `
        <div class="tp-kv">
          <span>${t('pay.keptAdvance')}</span>
          <strong>${currency(g.advance)}</strong>
        </div>` : ''}

      <div class="tp-kv tp-kv-total"><span>${t('pay.total')}</span><strong>${currency(g.total)}</strong></div>

      ${(g.remarks || g.parts.some(p => p.remarks)) ? `
        <div class="tp-sheet-note">${escapeHtml(g.remarks || g.parts.find(p => p.remarks).remarks)}</div>` : ''}

      ${g.parts.length > 1 ? `
        <div class="tp-sheet-hint">${t('pay.explainSplit')}</div>` : ''}
      ${g.advance > 0.004 ? `
        <div class="tp-sheet-hint">${t('pay.advanceNote')}</div>` : ''}
    </div>
  `, `${g.receipt ? `<button class="tp-btn tp-btn-ghost tp-btn-block" id="tpReceiptPdf">${t('pay.downloadReceipt')}</button>` : ''}
      <button class="tp-btn tp-btn-primary tp-btn-block" id="tpPaySheetClose">${t('common.close')}</button>`);

  document.getElementById('tpPaySheetClose').addEventListener('click', closeModal);
  document.getElementById('tpReceiptPdf')?.addEventListener('click', () => tenantReceiptPdf(g));
}

function attachPaymentsHandlers(){
  document.querySelectorAll('[data-payment-key]').forEach(card =>
    card.addEventListener('click', () => openPaymentSheet(card.dataset.paymentKey)));
}

/* Printable receipt. jsPDF's built-in fonts have no Devanagari or ₹, so the
   PDF is always in English with "Rs" - the screen stays in the tenant's
   language. */
function tenantReceiptPdf(g){
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'a5' });
    const money = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const p = tp.profile || {};
    const appName = (tp.publicSettings && tp.publicSettings.app_name) || 'Payment receipt';
    doc.setFontSize(14); doc.text(String(appName), 32, 40);
    doc.setFontSize(11); doc.text('PAYMENT RECEIPT', 32, 58);
    doc.setFontSize(9);
    doc.text(`Receipt no: ${g.receiptNo}`, 32, 78);
    doc.text(`Date: ${new Date(g.date).toLocaleDateString('en-IN')}`, 32, 92);
    doc.text(`Received from: ${p.name || ''}   ${p.mobile || ''}`, 32, 106);
    doc.text(`Method: ${g.method || ''}`, 32, 120);
    doc.setFontSize(13); doc.text(`Amount received: ${money(g.total)}`, 32, 142);
    const body = g.parts.map(x => {
      const [y, m] = String(x.period || '').split('-').map(Number);
      const month = y ? new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' }) : '';
      return [month, `${billTypeLabelEn(x.bill_type || '')} #${x.bill_id}${x.shop_number ? ' (' + x.shop_number + ')' : ''}`, money(x.amount)];
    });
    if (g.advance > 0.004) body.push(['', 'Kept as advance', money(g.advance)]);
    doc.autoTable({
      startY: 154, head: [['Month', 'Bill', 'Amount']], body,
      foot: [['', 'Total', money(g.total)]],
      styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [58, 54, 46] },
      footStyles: { fillColor: [240, 238, 232], textColor: 20 },
      columnStyles: { 2: { halign: 'right' } }, margin: { left: 32, right: 32 },
    });
    doc.setFontSize(8.5);
    doc.text('This is a computer-generated receipt.', 32, doc.lastAutoTable.finalY + 18);
    doc.save(`${g.receiptNo}.pdf`);
  } catch (err) {
    showToast(err.message || 'Could not create the PDF', 'error');
  }
}

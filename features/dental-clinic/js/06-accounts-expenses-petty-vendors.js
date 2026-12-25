/* expense form, used for clinic expenses and for lab / material bills */
function expForm(pre, vendorType){
  pre = pre || {};
  const vs = (cl.acc.d.vendors || []).filter(v => v.active !== false && (!vendorType || v.type === vendorType));
  const cats = vendorType ? [vendorType] : otherCats(), sm = pre.serviceMonth || cl.acc.month;
  return `<form class="aform" id="accExpForm" data-vt="${esc(vendorType || '')}" novalidate>
    <label>Date<input type="date" id="exDate" value="${pre.date || (cl.acc.month === todayKey.slice(0, 7) ? todayKey : mEnd(cl.acc.month))}" max="${todayKey}"></label>
    ${vendorType ? `<label class="grow">${esc(vendorType)} vendor *<select id="exVendor">${vs.map(v => `<option value="${esc(v.id)}"${v.id === pre.vendorId ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>`
      : `<label>Category<select id="exCat">${cats.map(c => `<option${c === pre.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
         <label class="grow">Description *<input id="exDesc" value="${esc(pre.desc || '')}" placeholder="e.g. October rent, EB bill Sep–Oct"></label>`}
    <label>For month<input type="month" id="exSvc" value="${esc(sm)}" title="The month this expense belongs to (service month)"></label>
    <label>Amount (₹) *<input type="text" inputmode="decimal" id="exAmt" value="${pre.amount || ''}"></label>
    <label>Bill / invoice no.<input id="exBill" placeholder="optional"></label>
    <label>GST in bill (₹)<input type="text" inputmode="decimal" id="exGst" placeholder="0"></label>
    <label>Payment<select id="exMode"><option value="unpaid">Not paid yet</option>${PMODES.map(([m, l]) => `<option value="${m}"${!vendorType && m === 'cash' && pre.paid !== false ? ' selected' : ''}>Paid · ${l}</option>`).join('')}</select></label>
    <label>Paid on<input type="date" id="exPaidOn" value="${todayKey}" max="${todayKey}" title="Date the money was paid"></label>
    <label>Due date<input type="date" id="exDue" value="${esc(pre.dueDate || dueFor(sm))}" title="When it must be paid by (default: the ${dueDayOf()}th of the next month)"></label>
    <label class="grow">Note<input id="exNote" value="${esc(pre.note || '')}" placeholder="${vendorType === 'Lab' ? 'e.g. Zirconia crown · patient name' : vendorType ? 'e.g. Composite kit, gloves' : 'optional'}"></label>
    <label>Bill copy (photo / PDF)<input type="file" id="exFile" accept="image/*,application/pdf"></label>
    <button class="primary" type="submit">${vendorType ? 'Add bill' : 'Add expense'}</button></form>`;
}
const vName = id => ((cl.acc.d && cl.acc.d.vendors) || []).find(v => v.id === id) || {};
const billCell = x => x.hasDoc ? `<button class="ghost" data-billdoc="${esc(x.id)}" title="View bill copy">📎</button>` : '';
const EXP_COL = {lab:'#0EA5E9', materials:'#8B5CF6', pharma:'#0D7D72', consult:'#F59E0B', salary:'#10B981', petty:'#EC4899', other:'#64748B'};
/* Monthly commitments still to be entered for the month shown, on Expenses → All / Clinic */
function commitCard(d){
  const a = cl.acc, miss = preOrg(a.month) || !d.led ? [] : commitStatus(a.month, d.led).filter(x => !x.done);
  if (!miss.length) return '';
  return `<div class="box cm-card"><h3>Monthly commitments not entered yet <span class="sub${miss[0].late ? ' neg' : ''}">${miss[0].late ? 'overdue · was ' : ''}due by ${esc(fmtDM(dueFor(a.month)))}</span></h3>
    ${miss.map(x => `<div class="cm-row"><span class="cdot${x.late ? ' late' : ''}"></span><b>${esc(x.c.name)}</b><span class="sp"></span><span class="stat">${+x.c.amount ? 'Expected ' + inr(x.c.amount) : ''}</span>${canW('accounts') ? `<button class="sm" data-commit="${esc(x.c.id)}">Add</button>` : ''}</div>`).join('')}</div>`;
}
/* the Expenses filters sit behind one chip on the chip row */
const efShown = () => { const a = cl.acc, f = a.ef || {}; return a.filtOpen === undefined ? !!(f.from || f.to || (a.tab !== 'clinic' && f.src) || f.cat || f.mode || f.st) : a.filtOpen; };
function filterChip(){
  const a = cl.acc, f = a.ef || {}, n = [f.from || f.to, a.tab !== 'clinic' && f.src, f.cat, f.mode, f.st].filter(Boolean).length;
  return `<button type="button" class="acc-chip acc-filt${n ? ' on' : ''}" data-efopen aria-expanded="${efShown()}">Filter${n ? ' · ' + n : ''}</button>`;
}
/* the row's menu: today it holds Delete (asks first) */
const moreBtn = x => `<button class="ghost rowmore" data-ldel aria-label="More for this entry" title="Delete">⋯</button>`;
/* Expenses → All (every source) and → Clinic (entered here: rent, EB … and other vendors' bills) */
function accExpenses(d){
  const a = cl.acc, w = canW('accounts'), clinic = a.tab === 'clinic', f = a.ef = a.ef || {}, led = (d.led || []), fees = d.fees || [];
  // every source in one list, by the month each expense is for (or by date when a date range is picked)
  // a date range looks at every expense, fee and top-up on record (not only the months loaded for the page)
  const range = !!(f.from && f.to), byId = xs => [...new Map(xs.map(x => [x.id, x])).values()];
  const src = range ? byId(led.concat(d.expAll || [], d.pin || [])) : led, srcFees = range ? d.cfeesAll || fees : fees;
  const months = range ? [...new Set(src.concat(srcFees).map(svcMonth))] : [a.month];
  let all = months.flatMap(m => expensesOf(src, srcFees, m, {petty:true}));
  if (range) all = all.filter(x => (x.date || '') >= f.from && (x.date || '') <= f.to);
  if (clinic) all = all.filter(x => x.source === 'other');
  const fs = clinic ? '' : f.src;
  const rows = all.filter(x => (!fs || x.source === fs) && (!f.cat || x.category === f.cat) && (!f.mode || (x.mode || '') === f.mode)
    && (!f.st || (f.st === 'paid' ? x.src === 'ledger' && x.paid !== false : f.st === 'unpaid' ? x.paid === false : f.st === 'overdue' ? payState(x) === 'overdue' : true)))
    .sort((x, y) => String(y.date).localeCompare(String(x.date)));
  // outstanding: unpaid bills (any month), consultant balances, salary still to pay for a finished month
  const unpaid = (d.expAll || []).filter(x => x.paid === false && (!clinic || expSource(x) === 'other')).sort((x, y) => xDue(x).localeCompare(xDue(y))), overdue = unpaid.filter(x => payState(x) === 'overdue');
  const cons = clinic ? [] : cl.doctors.filter(x => x.type === 'consultant').map(c => { const fe = (d.cfeesAll || []).filter(t => t.doctorId === c.id).reduce((s2, t) => s2 + (+t.consultantFee || 0), 0) + paidSum((d.cfeeManual || []).filter(x => x.doctorId === c.id));
    return {c, bal:fe - paidSum((d.cpay || []).filter(x => x.doctorId === c.id))}; }).filter(x => x.bal > 0);
  const sal = !clinic && a.month < todayKey.slice(0, 7) && !preOrg(a.month) ? (d.staff || []).map(r => ({r, due:Math.max(0, Math.round(r.S.pay) - paidSum(r.paid))})).filter(x => x.due > 0) : [];
  const outTot = paidSum(unpaid) + cons.reduce((s2, x) => s2 + x.bal, 0) + sal.reduce((s2, x) => s2 + x.due, 0), nOut = unpaid.length + cons.length + sal.length;
  const party = x => x.vendorId ? vName(x.vendorId).name || '' : x.doctorId ? dName(x.doctorId) : x.staffName || '';
  const detail = x => [party(x), x.patientName && x.patientName !== party(x) ? x.patientName : '', x.note && !/^Consultant fee · /.test(x.note) ? x.note : '', x.billNo ? 'bill ' + x.billNo : '', x.kind === 'petty' ? ({drawer:'from the cash drawer', bank:'from the bank', owner:'from the owner'})[x.from] || '' : ''].filter(Boolean).join(' · ');
  const shownTabs = accTabs().map(t => t[0]), page = k => shownTabs.includes(EXP_SRC[k][1]) ? EXP_SRC[k][1] : 'expenses';
  const tag = k => `<a class="srcl0" data-at="${page(k)}" href="#/clinic/accounts/${page(k)}" title="Open ${EXP_SRC[k][0]}"><span class="extag" style="--c:${EXP_COL[k]}">${EXP_SRC[k][0]}</span></a>`;
  const sel = (id, opts, v, all0) => `<select id="${id}"><option value="">${all0}</option>${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const outRow = (dot, title, sub, right, amt, btn) => `<div class="orow"><span class="cdot${dot}"></span><div><b>${title}</b><span class="sub2">${sub}</span></div><div class="opill">${right}</div><b class="oamt">${amt}</b>${btn || '<span></span>'}</div>`;
  const filtered = !!(f.from || f.to || fs || f.cat || f.mode || f.st), owed = paidSum(rows.filter(x => x.paid === false));
  return `${w && a.exAdd ? `<div class="box exadd"><h3>Add a clinic expense</h3>${expForm(a.pre)}</div>` : ''}
    ${commitCard(d)}
    ${nOut ? `<details class="box exoutl"${a.exOutOpen ? ' open' : ''}><summary><b>${inr(outTot)} to pay</b> <span class="stat${overdue.length ? ' neg' : ''}">· ${plural(nOut, 'bill')}${overdue.length ? ` · ${overdue.length} overdue` : ''}</span></summary>
      ${unpaid.map(x => `<div class="orow" data-led="${esc(x.id)}"><span class="cdot${payState(x) === 'overdue' ? ' late' : ''}"></span><div><b>${esc(catOf(x))}</b><span class="sub2">${esc([party(x), x.note].filter(Boolean).join(' · ').slice(0, 60))} · ${esc(monthLabel(svcMonth(x)))}</span></div><div class="opill">${payPill(x)}</div><b class="oamt">${inr(x.amount)}</b>${w ? '<button class="sm" data-billpay>Mark paid</button>' : '<span></span>'}</div>`).join('')}
      ${cons.map(x => outRow('', 'Consultant fees', esc(x.c.name) + ': not yet paid', `<a class="srcl" data-at="consultants" href="#/clinic/accounts/consultants">Pay in Consultants</a>`, inr(x.bal))).join('')}
      ${sal.map(x => outRow(todayKey > dueFor(a.month) ? ' late' : '', 'Staff salary', esc(fullName(x.r.a)) + ' · ' + esc(monthLabel(a.month)), `<a class="srcl" data-at="salary" href="#/clinic/accounts/salary">Pay in Staff salary</a>`, inr(x.due))).join('')}</details>` : ''}
    <div class="box xcard">
    ${efShown() ? `<div class="exfilt"><input type="date" id="efFrom" value="${esc(f.from || '')}" title="From (leave empty for the whole month)"><i>–</i><input type="date" id="efTo" value="${esc(f.to || '')}" title="To">
      ${clinic ? '' : sel('efSrc', Object.keys(EXP_SRC).filter(k => k !== 'salary' || isOwner()).map(k => [k, EXP_SRC[k][0]]), fs, 'All types')}${sel('efCat', [...new Set(all.map(x => x.category || 'Other'))].sort().map(c => [c, c]), f.cat, 'All categories')}${sel('efMode', PMODES, f.mode, 'Any method')}${sel('efSt', [['paid', 'Paid'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue']], f.st, 'Any status')}
      ${filtered ? '<button class="linkb" id="efClear">Clear filters</button>' : ''}</div>` : ''}
    <div class="awrap" style="margin-top:0"><table class="atbl extbl xtbl"><thead><tr><th>Date</th><th>Category / vendor</th><th>Type</th><th class="num">Amount</th><th></th></tr></thead><tbody>
    ${rows.map(x => { const own = x.source === 'other' && x.src === 'ledger', fee = x.src === 'fee' || (x.doctorId && !x.vendorId);
      return `<tr${x.src === 'ledger' ? ` data-led="${esc(x.id)}"` : ''} class="${a.hl && a.hl === x.id ? 'hlrow' : ''}"><td class="nowrap x-d">${esc(fmtDM(x.date))}${svcMonth(x) !== (x.date || '').slice(0, 7) ? `<span class="sub2">for ${esc(monthLabel(svcMonth(x)).split(' ')[0])}</span>` : ''}</td>
        <td class="x-w"><b>${esc(x.category || '')}</b>${detail(x) ? `<span class="sub2">${esc(detail(x))}</span>` : ''}</td>
        <td class="x-t">${tag(x.source)}</td><td class="num x-a"><b>${inr(x.amount)}</b></td>
        <td class="x-s${!fee && x.paid === false ? ' x-u' : ''}">${x.src === 'ledger' ? billCell(x) : ''}${fee ? '' : x.paid === false ? ` ${payPill(x)}${w && x.src === 'ledger' ? ' <button class="sm" data-billpay>Mark paid</button>' : ''}` : `<span class="stat">${esc((PMODES.find(m => m[0] === x.mode) || [0, 'Paid'])[1])}</span>`}${w && own ? ' ' + moreBtn(x) : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="stat">Nothing here this month.</td></tr>'}
    </tbody></table></div>
    <div class="x-tot"><span>Total <span class="stat">· ${plural(rows.length, 'expense')}</span></span>${owed ? `<span class="neg">${inr(owed)} to pay</span>` : ''}<b>${inr(paidSum(rows))}</b></div></div>`;
}
function accVendorTab(type){
  const a = cl.acc, d = a.d, w = canW('accounts'), low = type.toLowerCase();
  const vs = d.vendors.filter(v => v.type === type);
  const all = d.billsAll.filter(x => vs.some(v => v.id === x.vendorId));
  const f = a.vf && vs.some(v => v.id === a.vf) ? a.vf : '';
  const shown = all.filter(x => (!f || x.vendorId === f) && (a.vonly === 'unpaid' ? x.paid === false : svcMonth(x) === a.month || x.paid === false)).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const mon = parseDay(a.month + '-01').toLocaleDateString([], {month:'short'});
  const vrows = vs.map(v => { const bills = all.filter(x => x.vendorId === v.id), due = paidSum(bills.filter(x => x.paid === false)), mo = paidSum(bills.filter(x => svcMonth(x) === a.month));
    return `<tr data-ven="${esc(v.id)}"${v.active === false ? ' style="opacity:.55"' : ''}><td class="v-n"><b>${esc(v.name)}</b><span class="sub2">${esc([v.phone, v.gstin && 'GSTIN ' + v.gstin, v.notes].filter(Boolean).join(' · '))}</span></td><td class="num" data-l="Bills in ${esc(mon)}">${inr(mo)}</td><td class="num" data-l="Unpaid now"><b class="${due ? 'neg' : ''}">${inr(due)}</b></td>
      <td class="v-a">${w ? `<div class="uact"><button data-vfilter>Show bills</button><button data-vedit>Edit</button><button data-vact>${v.active === false ? 'Activate' : 'Hide'}</button></div>` : ''}</td></tr>`; }).join('');
  const ed = vs.find(v => v.id === a.venEdit), V = ed || {};
  const venForm = w && (ed || a.venAdd || (a.billAdd && !vs.length)) ? `<div class="box"><h3>${ed ? 'Edit vendor' : `Add a ${low} vendor`}</h3><form class="aform" id="accVenForm" data-vt="${type}" data-id="${esc(V.id || '')}" novalidate>
      <label class="grow">Name *<input id="vnName" value="${esc(V.name || '')}" placeholder="${type === 'Lab' ? 'e.g. Smile Dental Lab' : type === 'Pharma' ? 'e.g. Sri Balaji Pharma' : 'e.g. Dental Mart'}"></label>
      ${ed ? `<label>Type<select id="vnType">${VENDOR_TYPES.map(t => `<option${t === V.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
      <label>Phone<input id="vnPhone" value="${esc(V.phone || '')}"></label><label>GSTIN<input id="vnGst" value="${esc(V.gstin || '')}"></label><label class="grow">Notes<input id="vnNotes" value="${esc(V.notes || '')}" placeholder="contact person, bank details…"></label>
      <button class="primary" type="submit">${ed ? 'Save' : 'Add vendor'}</button><button type="button" data-vcancel>Cancel</button></form></div>` : '';
  return `${venForm}
    ${vs.length && w && a.billAdd ? `<div class="box"><h3>Add a ${low} bill</h3>${expForm(Object.assign({}, a.pre, {vendorId:a.pre && a.pre.vendorId || f}), type)}</div>` : ''}
    <div class="box"><div class="awrap" style="margin-top:0"><table class="atbl otbl vtbl"><thead><tr><th>${type} vendor</th><th class="num">Bills in ${esc(mon)}</th><th class="num">Unpaid now</th><th></th></tr></thead><tbody>${vrows || `<tr><td colspan="4" class="stat">No ${low} vendors yet.</td></tr>`}</tbody></table></div></div>
    <div class="box"><div class="vbar" style="padding:0 0 8px"><strong>Bills</strong><select id="vFilter"><option value="">All ${low} vendors</option>${vs.map(v => `<option value="${esc(v.id)}"${v.id === f ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      <select id="vOnly"><option value="month"${a.vonly !== 'unpaid' ? ' selected' : ''}>This month + unpaid</option><option value="unpaid"${a.vonly === 'unpaid' ? ' selected' : ''}>Unpaid only</option></select>
      <span class="sp"></span><span class="stat">Unpaid total: <b class="neg">${inr(paidSum(shown.filter(x => x.paid === false)))}</b></span></div>
    <div class="awrap" style="margin-top:0"><table class="atbl btbl"><thead><tr><th>Date</th><th>Vendor</th><th>Bill no.</th><th>Note</th><th class="num">GST</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead><tbody>
      ${shown.map(x => `<tr data-led="${esc(x.id)}" class="${a.hl && a.hl === x.id ? 'hlrow' : ''}"><td class="b-d">${esc(fmtShort(x.date))}</td><td class="b-v">${esc(vName(x.vendorId).name || '')}</td><td class="b-no${x.billNo ? '' : ' nil'}">${x.billNo ? esc(x.billNo) : '—'}</td><td class="b-nt${x.note ? '' : ' nil'}">${esc(x.note || '')}</td><td class="num b-g${+x.gst ? '' : ' nil'}">${+x.gst ? inr(x.gst) : '—'}</td><td class="num b-a"><b>${inr(x.amount)}</b></td>
        <td class="b-s">${payPill(x)}${x.paid === false && w ? ' <button class="sm" data-billpay>Mark paid</button>' : ''}</td>
        <td class="b-x">${billCell(x)}${w ? moreBtn(x) : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="stat">No bills.</td></tr>'}
    </tbody></table></div></div>`;
}

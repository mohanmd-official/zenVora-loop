function accConsultants(d){
  const a = cl.acc, w = canW('accounts'), inM = x => (x.date || '').slice(0, 7) === a.month;
  const cons = cl.doctors.filter(x => x.type === 'consultant');
  const feeOf = t => +t.consultantFee || 0;
  const sel = a.cf && cons.some(c => c.id === a.cf) ? a.cf : (cons[0] || {}).id; a.cfSel = sel;
  const tot = id => { const fees = d.cfeesAll.filter(t => t.doctorId === id).reduce((s, t) => s + feeOf(t), 0) + paidSum(d.cfeeManual.filter(x => x.doctorId === id)), paid = paidSum(d.cpay.filter(x => x.doctorId === id));
    return {fees, paid, bal:r2(fees - paid)}; };
  const toPay = bal => bal < 0 ? `<span class="stat">${inr(-bal)} paid ahead</span>` : `<b class="${bal > 0 ? 'neg' : ''}">${inr(bal)}</b>`;
  const rows = cons.map(c => {
    const feesM = d.fees.filter(t => t.doctorId === c.id && inM(t)).reduce((s, t) => s + feeOf(t), 0) + paidSum(d.led.filter(x => x.kind === 'expense' && x.doctorId === c.id && inM(x)));
    return `<tr data-cons="${esc(c.id)}" class="clk${c.id === sel ? ' sel' : ''}"><td><b>${esc(c.name)}</b><span class="sub2">${esc(c.specialty || 'Consultant')}${c.phone ? ' · ' + esc(c.phone) : ''}</span></td><td class="num">${inr(feesM)}</td><td class="num">${toPay(tot(c.id).bal)}</td></tr>`; }).join('');
  if (!sel) return '<div class="box"><p class="stat">No consultant doctors. Add them in Clinic setup with type Consultant.</p></div>';
  const T = tot(sel), newest = L => L.filter(x => x.doctorId === sel).sort((x, y) => String(y.date).localeCompare(String(x.date)) || (y.at || 0) - (x.at || 0));
  // one line per payment (and per fee typed by hand; a visit's cost is edited in the visit table below)
  const entry = (x, pay) => `<div class="cp-row"><span><b>${esc(fmtShort(x.date))}${pay ? ' · ' + esc(modeName(x.mode)) : ''}</b><span class="sub2">${esc(x.note || '')}</span></span><b>${inr2(x.amount)}</b>${w ? `<button class="linkb" data-cpedit="${esc(x.id)}" aria-label="Edit this ${pay ? 'payment' : 'fee'}">Edit</button>` : ''}</div>`;
  const pays = newest(d.cpay), manual = newest(d.cfeeManual.filter(x => !x.appointmentId && !x.vendorId));
  const list = d.fees.filter(t => t.doctorId === sel && inM(t)).map(t => ({date:t.date, what:`${t.typeName}${t.tooth ? ' (' + t.tooth + ')' : ''}`, patient:t.patientName, amt:feeOf(t), kind:'Fee'}))
    .concat(d.led.filter(x => x.kind === 'expense' && x.doctorId === sel && inM(x)).map(x => ({date:x.date, what:x.note || 'Fee', patient:x.patientName || '', amt:+x.amount, kind:'Fee'})))
    .concat(d.cpay.filter(x => x.doctorId === sel && inM(x)).map(x => ({date:x.date, what:x.note || 'Payment', patient:'', amt:-x.amount, kind:'Paid'}))).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  return `<div class="cons-grid"><div class="box"><table class="atbl otbl cons-tbl"><thead><tr><th>Consultant</th><th class="num">Fees in ${esc(parseDay(a.month + '-01').toLocaleDateString([], {month:'short'}))}</th><th class="num">To pay</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="box cons-one"><div class="cons-h"><div><h3>${esc(dName(sel))}</h3><span class="stat">Fees ${inr(T.fees)} · Paid ${inr(T.paid)} · ${T.bal < 0 ? `${inr(-T.bal)} paid ahead` : `<span class="${T.bal > 0 ? 'neg' : ''}">To pay ${inr(T.bal)}</span>`}</span></div>
        ${w ? `<div class="uact" data-cons="${esc(sel)}"><button data-cfee>+ Fee</button><button class="primary" data-cpay data-bal="${Math.max(0, T.bal)}">Pay</button></div>` : ''}</div>
      <h4>Payments</h4>${pays.map(x => entry(x, true)).join('') || '<p class="stat">No payments yet.</p>'}
      ${manual.length ? `<details class="cp-fees"><summary>Fees added by hand (${manual.length})</summary>${manual.map(x => entry(x, false)).join('')}</details>` : ''}</div></div>
    ${consVisits(d, sel)}
    <details class="box" style="margin-top:12px"><summary><b>All fees &amp; payments · ${esc(dName(sel))} · ${esc(monthLabel(a.month))}</b></summary>
      ${tbl(['Date', 'Patient', 'For', 'Type', '₹Amount'], list.map(x => ({c:[esc(fmtShort(x.date)), esc(x.patient || '—'), esc(x.what), x.kind === 'Paid' ? '<span class="upill on">Paid</span>' : 'Fee', x.amt < 0 ? '− ' + inr(-x.amt) : inr(x.amt)]})))}</details>
    `;
}
/* consultant visits: the days a consultant came (from their appointments), each patient seen and what the clinic pays for that patient */
function consRows(d, sel){
  const a = cl.acc, inM = x => (x.date || '').slice(0, 7) === a.month;
  const ap = (d.mAppts || []).filter(x => x.doctorId === sel && inM(x) && !['cancelled', 'missed'].includes(x.status));
  const cf = Object.fromEntries((d.led || []).filter(x => x.appointmentId && x.doctorId === sel).map(x => [x.appointmentId, x]));
  const tf = d.fees.filter(t => t.doctorId === sel && inM(t));
  // what was done at the visit: the consultant's treatments that day (with or without a fee), each with its tooth numbers
  const done = (d.trM || []).filter(t => !isMed(t) && t.status !== 'planned' && inM(t));
  const what = (x, tr) => { const T = done.filter(t => t.patientId === x.patientId && t.date === x.date && (t.doctorId === sel || t.appointmentId === x.id)), L = T.length ? T : tr;
    const txt = L.map(t => (t.typeName || '') + (t.tooth ? ' · ' + teethIn(t.tooth).join(', ') : '')).filter(Boolean).join('; ');
    if (txt) return txt;
    // nothing under this consultant: show what was recorded that day under another doctor, so a wrong doctor is easy to spot
    const O = done.filter(t => t.patientId === x.patientId && t.date === x.date && !/consult|opg|x-?ray|iopa/i.test(t.typeName || ''));
    return (x.reason ? x.reason + (O.length ? ' · ' : '') : '') + (O.length ? `under ${dName(O[0].doctorId) || 'another doctor'}: ` + O.map(t => (t.typeName || '') + (t.tooth ? ' · ' + teethIn(t.tooth).join(', ') : '')).join('; ') : ''); };
  // each treatment's fee is counted once: on its own visit, else on the first visit of that patient that day
  const used = new Set(), mine = x => tf.filter(t => !used.has(t.id) && t.patientId === x.patientId && t.date === x.date && (t.appointmentId === x.id || !ap.some(y => y.id === t.appointmentId)));
  const rows = ap.slice().sort((x, y) => (x.date + (x.time || '')).localeCompare(y.date + (y.time || ''))).map(x => { const tr = mine(x); tr.forEach(t => used.add(t.id)); const trFee = tr.reduce((s, t) => s + (+t.consultantFee || 0), 0), c = cf[x.id];
    return {id:x.id, date:x.date, time:x.time || '', patient:x.patientName || '', patientId:x.patientId, what:what(x, tr), trFee, cost:c ? +c.amount || 0 : null, status:x.status}; });
  tf.filter(t => !used.has(t.id)).forEach(t => rows.push({id:'', date:t.date, time:'', patient:t.patientName || '', what:(t.typeName || '') + (t.tooth ? ' · ' + teethIn(t.tooth).join(', ') : ''), trFee:+t.consultantFee || 0, cost:null}));
  return rows.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
}
const consAmt = r => r.trFee + (r.cost || 0);
function consVisits(d, sel){
  const a = cl.acc, w = canW('accounts') || isOwnerLike(), rows = consRows(d, sel), view = a.cview || 'table';
  const days = [...new Set(rows.map(r => r.date))], tot = rows.reduce((s, r) => s + consAmt(r), 0), open = rows.filter(r => r.id && !r.trFee && r.cost == null).length;
  const fd = a.cday && days.includes(a.cday) ? a.cday : '', shown = fd ? rows.filter(r => r.date === fd) : rows;
  let body;
  if (view === 'cal'){
    const s0 = parseDay(a.month + '-01'), lead = (s0.getDay() + 6) % 7, n = +mEnd(a.month).slice(8);
    let cells = '<div class="ccal">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<div class="cch">${x}</div>`).join('') + '<div></div>'.repeat(lead);
    for (let i = 1; i <= n; i++){ const k = `${a.month}-${pad2(i)}`, rs = rows.filter(r => r.date === k);
      cells += `<div class="ccd${rs.length ? ' on' : ''}${k === fd ? ' sel' : ''}${k === todayKey ? ' td' : ''}"${rs.length ? ` data-cday="${k}"` : ''}><span>${i}</span>${rs.length ? `<b>${plural(rs.length, 'patient')}</b><em>${inr(rs.reduce((s, r) => s + consAmt(r), 0))}</em>` : ''}</div>`; }
    body = cells + '</div>' + (fd ? consTable(shown, w) : '<p class="stat">Click a day to see its patients and enter the cost.</p>');
  } else body = consTable(shown, w);
  return `<div class="box" style="margin-top:12px"><div class="cvh"><h3 style="margin:0">${esc(dName(sel))} · ${esc(monthLabel(a.month))}</h3>
      <div class="seg mini"><button data-cview="table" class="${view === 'table' ? 'on' : ''}">☰ Table</button><button data-cview="cal" class="${view === 'cal' ? 'on' : ''}">▦ Calendar</button></div><span class="sp"></span>
      <button data-cexp="csv">⬇ Excel / CSV</button><button data-cexp="print">🖨 Statement</button></div>
    <div class="kpis" style="margin:10px 0"><div class="kpi"><div class="kl">Days visited</div><div class="kv">${days.length}</div></div><div class="kpi"><div class="kl">Patients</div><div class="kv">${rows.length}</div></div>
      <div class="kpi"><div class="kl">Month total</div><div class="kv" id="cvTot">${inr(tot)}</div></div><div class="kpi"><div class="kl">Cost not entered</div><div class="kv${open ? ' neg' : ''}" id="cvOpen">${open}</div></div></div>
    ${fd ? `<div class="stat">Showing ${esc(fmtLong(fd))} · <button class="linkb" data-cday="">show the whole month</button></div>` : ''}
    ${body}
    </div>`;
}
function consTable(rows, w){
  let html = '', last = '';
  rows.forEach(r => { if (r.date !== last){ last = r.date; const rs = rows.filter(x => x.date === r.date); html += `<tr class="wk"><td colspan="5">${esc(fmtLong(r.date))} · ${plural(rs.length, 'patient')} · <span data-cdtot="${r.date}">${inr(rs.reduce((s, x) => s + consAmt(x), 0))}</span></td></tr>`; }
    html += `<tr><td>${esc(r.time ? hm12(r.time) : '—')}</td><td><b>${esc(r.patient || '—')}</b></td><td>${esc(r.what || '')}</td>
      <td class="num">${r.trFee ? `${inr(r.trFee)} <span class="stat">from treatment</span>` : ''}${r.id && !r.trFee ? (w ? `<input type="text" inputmode="decimal" class="tin" data-ccost="${esc(r.id)}" value="${r.cost != null ? r.cost : ''}" placeholder="₹ cost">` : r.cost != null ? inr(r.cost) : '—') : ''}</td>
      <td class="num"><b${r.id ? ` data-camt="${esc(r.id)}"` : ''}>${inr(consAmt(r))}</b></td></tr>`; });
  return `<div class="awrap"><table class="atbl"><thead><tr><th>Time</th><th>Patient</th><th>Treatment / reason</th><th class="num">Cost per patient</th><th class="num">Amount</th></tr></thead><tbody>${html || '<tr><td colspan="5" class="stat">No visits this month.</td></tr>'}</tbody></table></div>`;
}
async function consSaveCost(inp){
  const a = cl.acc, d = a.d, id = inp.dataset.ccost, ap = (d.mAppts || []).find(x => x.id === id); if (!ap) return;
  const raw = inp.value.trim(), ref = cDoc('ledger', 'cf-' + id), {F} = cloud;
  if (isNaN(parseAmt(raw))) return info('Enter the cost as a number, e.g. 1500 or 1500.50.');
  try {
    if (raw === ''){ await auditDelete('ledger', 'cf-' + id); d.led = d.led.filter(x => x.id !== 'cf-' + id); d.cfeeManual = (d.cfeeManual || []).filter(x => x.id !== 'cf-' + id); }
    else { const x = {kind:'expense', category:'Consultant fees', doctorId:ap.doctorId, appointmentId:id, patientId:ap.patientId || '', patientName:ap.patientName || '', amount:parseAmt(raw),
        date:ap.date, mode:'', paid:true, note:`Consultant fee · ${ap.patientName || ''}`, at:Date.now(), by:cloud.user.email || ''};
      await F.setDoc(ref, x); const o = Object.assign({id:'cf-' + id}, x);
      d.led = d.led.filter(y => y.id !== o.id).concat(o); d.cfeeManual = (d.cfeeManual || []).filter(y => y.id !== o.id).concat(o); }
    accDirty(); inp.classList.add('saved'); setTimeout(() => inp.classList.remove('saved'), 900);
    const rows = consRows(d, a.cfSel), set = (sel, v) => { const e = document.querySelector(sel); if (e) e.textContent = v; };     // update the figures in place, so typing is not interrupted
    rows.forEach(r => { if (r.id) set(`[data-camt="${r.id}"]`, inr(consAmt(r))); });
    [...new Set(rows.map(r => r.date))].forEach(k => set(`[data-cdtot="${k}"]`, inr(rows.filter(r => r.date === k).reduce((s, r) => s + consAmt(r), 0))));
    set('#cvTot', inr(rows.reduce((s, r) => s + consAmt(r), 0))); const op = rows.filter(r => r.id && !r.trFee && r.cost == null).length; set('#cvOpen', op);
    const oe = $('#cvOpen'); if (oe) oe.classList.toggle('neg', op > 0);
  } catch(e){ info('Could not save: ' + errText(e)); }
}
function consExport(kind){
  const a = cl.acc, sel = a.cfSel; if (!sel) return;
  const rows = consRows(a.d, sel), tot = rows.reduce((s, r) => s + consAmt(r), 0), nm = dName(sel), ml = monthLabel(a.month), days = new Set(rows.map(r => r.date)).size;
  if (kind === 'csv'){
    const csv = csvOf([[`${nm} · ${ml}`], [], ['Date', 'Time', 'Patient', 'Treatment / reason', 'Amount']].concat(rows.map(r => [r.date, r.time, r.patient, r.what, consAmt(r)]), [[], ['', '', `${days} days · ${rows.length} patients`, 'Month total', tot]]));
    const b = new Blob([csv], {type:'text/csv'}), l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = `${nm.replace(/[^\w]+/g, '-')}-${a.month}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
    return;
  }
  printDoc(`${nm} · ${ml}`, `<h2>Consultant statement · ${esc(nm)}</h2><div class="muted">${esc(ml)} · ${days} days · ${rows.length} patients</div>
    <table><thead><tr><th>Date</th><th>Time</th><th>Patient</th><th>Treatment / reason</th><th class="n">Amount</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(fmtShort(r.date))}</td><td>${esc(r.time ? hm12(r.time) : '')}</td><td>${esc(r.patient)}</td><td>${esc(r.what)}</td><td class="n">${inr(consAmt(r))}</td></tr>`).join('')}
    <tr class="tot"><td colspan="4">Month total</td><td class="n">${inr(tot)}</td></tr></tbody></table>`);
}
/* Staff salary: the month's attendance (salary − short days − short hours + OT + unused leave) + patient-assist incentives = payable; "Pay" records it as a clinic expense */
async function loadStaffPay(month){
  await PAY().payLoad();
  const {F, fs} = cloud, B = monthBounds(month), oc = orgCtx();
  const from = F.Timestamp.fromDate(parseDay(shiftDay(B.s, -1))), to = F.Timestamp.fromDate(parseDay(shiftDay(B.e, 2)));
  const accs = docsOf(await F.getDocs(F.collection(fs, 'orgs', oc.orgId, 'members'))).map(a => Object.assign({uid:a.id}, a)).filter(a => !a.removed && (attRequired(a) || +PAY().attCfg(a).salary))
    .sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const [inc, evs, paid] = await Promise.all([loadIncentives(month),
    Promise.all(accs.map(a => F.getDocs(F.query(PAY().attCol(a.uid), F.where('at', '>=', from), F.where('at', '<', to))).then(qs => qs.docs.map(d => { const x = d.data({serverTimestamps:'estimate'}); return {id:d.id, type:x.type, src:x.src, at:tsMs(x.at)}; })))),
    F.getDocs(F.query(cCol('ledger'), F.where('kind', '==', 'expense'), F.where('category', '==', 'Staff salary'))).then(docsOf).catch(() => [])]);
  return accs.map((a, i) => { a._inc = inc[a.uid] || 0; const S = PAY().attSummary(evs[i], month, a); return {a, S, paid:paid.filter(x => x.staffUid === a.uid && x.salMonth === month)}; });
}
function accSalary(d){
  const a = cl.acc, rows = d.staff || [], w = canW('accounts'), pay = !!PAY() && PAY().payOn();
  if (!pay) return '<div class="empty">Salaries need the <b>Payroll</b> feature for this organization (Zenvora Loop Super Admin → Organizations → Edit → Payroll). Attendance, extra hours and Sundays are in the Attendance tab.</div>';
  const T = rows.reduce((t, r) => { t.pay += r.S.pay; t.paid += paidSum(r.paid); return t; }, {pay:0, paid:0});
  return `<div class="kpis">${kpi('Payable ' + esc(monthLabel(a.month)), inr(T.pay), plural(rows.length, 'staff member'))}${kpi('Paid', inr(T.paid), 'recorded as clinic expenses')}${kpi('Still to pay', inr(Math.max(0, T.pay - T.paid)), a.month < todayKey.slice(0, 7) ? 'for this month' : 'so far this month', T.pay - T.paid > 0 ? 'neg' : '')}</div>
    <div class="box salbox">
    ${rows.map(({a:m, S, paid}) => { const pd = paidSum(paid), due = Math.max(0, Math.round(S.pay) - pd), plus = S.extra + (feat('clinic') ? S.inc || 0 : 0), minus = S.absent ? 0 : S.lopAmt + S.shAmt;
      const sub = [+S.c.salary ? inr(S.c.salary) + '/month' : '<span class="neg">salary not set</span>', S.noAtt ? 'attendance not required' : `leave ${Math.round(S.balance * 100) / 100}/${S.allowed}`, S.absent ? 'no days present' : '', S.lop ? `${Math.round(S.lop * 100) / 100} short day${S.lop > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
      return `<div class="salrow" data-sal="${esc(m.uid)}"><span class="uav">${initial(fullName(m))}</span><div class="salwho"><b>${esc(fullName(m))}</b><span class="sub2">${sub}</span></div>
        <div class="saladj">${Math.round(plus) ? `<span class="ot">+${inr(plus)}</span>` : ''}${Math.round(minus) ? `<span class="neg">−${inr(minus)}</span>` : ''}</div>
        <div class="salpaid"><b>${inr(S.pay)}</b>${pd ? `<span class="upill on">Paid ${inr(pd)}</span>` : ''}${w && due > 0 ? `<button class="salpay" data-salpay="${due}" title="Pay ${inr(due)}">${pd ? 'Pay ' + inr(due) : 'Pay'}</button>` : ''}${w && paid.length ? `<button class="linkb" data-salundo="${esc(paid.map(x => x.id).join(','))}" title="Remove the payment entry">Undo</button>` : ''}</div></div>`; }).join('') || '<p class="stat">No staff yet.</p>'}
    </div>
    <p class="stat">${a.month < PAY().NEW_RULES_FROM ? `<b>Calculated with the old rules (before Dec 2026).</b> Payable = salary − leave deducted + unused leave + overtime` : `Payable = salary${a.month < todayKey.slice(0, 7) ? '' : ' so far'} − short days − short hours + OT hours + unused leave (paid at month end)`}${feat('clinic') ? ' + assist incentives' : ''}. The calculation for each person is in Attendance → Team. <b>Pay</b> records the salary as a clinic expense (category "Staff salary").</p>`;
}

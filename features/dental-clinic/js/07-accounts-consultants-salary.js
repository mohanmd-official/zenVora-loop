function accConsultants(d){
  const cons = cl.doctors.filter(x => x.type === 'consultant');
  const sel = cl.acc.cf && cons.some(c => c.id === cl.acc.cf) ? cl.acc.cf : (cons[0] || {}).id; cl.acc.cfSel = sel;
  if (!sel) return '<div class="box"><p class="stat">No consultant doctors. Add them in Clinic setup with type Consultant.</p></div>';
  return consGrid(d, sel);
}
const signed = v => (v < 0 ? '− ' : '+ ') + inr(Math.abs(v));
const adjWhat = x => `To pay ${inr(x.from)} → ${inr(x.to)}`;
const teethTxt = t => t.tooth ? ' · ' + teethIn(t.tooth).join(', ') : '';
/* the consultant list and the selected doctor: To pay (with Change to pay), every fee of every month, payments, To pay changes */
const monShort = mk => parseDay(mk + '-01').toLocaleDateString([], {month:'short'});
const consMonth = (d, id) => { const a = cl.acc, inM = x => (x.date || '').slice(0, 7) === a.month;
  return {fees:r2(d.fees.filter(t => t.doctorId === id && inM(t)).reduce((s, t) => s + (+t.consultantFee || 0), 0) + paidSum(d.led.filter(x => x.kind === 'expense' && x.doctorId === id && inM(x)))),
    paid:paidSum((d.cpay || []).filter(x => x.doctorId === id && svcMonth(x) === a.month))}; };      // paid FOR this month, whenever it was paid
/* left: the consultants, each with this month's fees / paid and what is still to pay */
function consList(d, sel){
  const MT = {f:0, p:0}, mon = monShort(cl.acc.month);
  const rows = cl.doctors.filter(x => x.type === 'consultant').map(c => { const M = consMonth(d, c.id), bal = consTot(d, c.id).bal, od = consOverdue(d, c.id); MT.f += M.fees; MT.p += M.paid;
    return `<div class="cl-doc${c.id === sel ? ' sel' : ''}" data-cons="${esc(c.id)}" role="button" tabindex="0"><span><b>${esc(c.name)}</b><span class="sub2">${M.fees || M.paid ? `Fees ${inr(M.fees)} · paid ${inr(M.paid)}` : esc(c.specialty || 'Consultant')}</span></span>
      <span class="cl-due"><b class="${bal > 0 ? 'neg' : ''}">${bal < 0 ? inr(-bal) : inr(bal)}</b><span class="sub2${od > 0 ? ' neg' : ''}">${bal < 0 ? 'paid ahead' : od > 0 ? `${inr(od)} overdue` : 'to pay'}</span></span></div>`; }).join('');
  return `<div class="box cons-list">${rows}<div class="cl-tot stat">${esc(mon)} · fees ${inr(MT.f)} · paid ${inr(MT.p)}</div></div>`;
}
/* the strip under the doctor's name: To pay, this month's fees and payments, and the visits */
function consStrip(d, sel){
  const T = consTot(d, sel), M = consMonth(d, sel), mon = monShort(cl.acc.month), rows = consRows(d, sel), open = rows.filter(r => r.id && !r.trFee && r.cost == null).length;
  return `<div class="cp-strip" id="cvStrip"><div><span class="stat">To pay</span><b class="cp-big${T.bal > 0 ? ' neg' : ''}">${T.bal < 0 ? `${inr(-T.bal)} paid ahead` : inr(T.bal)}</b></div>
    <div><span class="stat">Fees in ${esc(mon)}</span><b>${inr(M.fees)}</b></div><div><span class="stat">Paid for ${esc(mon)}</span><b>${inr(M.paid)}</b></div>
    <span class="sp"></span><span class="stat">${rows.length ? `${plural(new Set(rows.map(r => r.date)).size, 'day')} · ${plural(rows.length, 'patient')}${open ? ` · <span class="neg">${plural(open, 'cost')} to enter</span>` : ''}` : `No visits in ${esc(mon)}`}</span></div>`;
}
function consGrid(d, sel){
  const a = cl.acc, w = canW('accounts'), tab = ['visits', 'fees', 'pays'].includes(a.ctab) ? a.ctab : 'visits', c = cl.doctors.find(x => x.id === sel) || {};
  const T = consTot(d, sel), newest = L => (L || []).filter(x => x.doctorId === sel).sort((x, y) => String(y.date).localeCompare(String(x.date)) || (y.at || y.createdAt || 0) - (x.at || x.createdAt || 0));
  const row = (title, sub, amt, btn) => `<div class="cp-row"><span><b>${esc(title)}</b><span class="sub2">${esc(sub || '')}</span></span><b>${amt}</b>${w ? btn : ''}</div>`;
  // every fee: from a treatment, a visit's cost, or typed by hand
  const fees = newest(d.cfeesAll.map(t => ({key:'t:' + t.id, doctorId:t.doctorId, date:t.date, createdAt:t.createdAt, who:t.patientName, what:(t.typeName || '') + teethTxt(t), amt:+t.consultantFee}))
    .concat(d.cfeeManual.map(x => ({key:'l:' + x.id, doctorId:x.doctorId, date:x.date, at:x.at, who:x.appointmentId ? x.patientName : 'Added by hand', what:x.appointmentId ? 'Visit cost' : x.note, amt:+x.amount}))));
  const pays = newest(d.cpay), adj = adjList(d, sel), rows = consRows(d, sel);     // only the newest change can be undone
  const seg = [['visits', `Visits (${rows.length})`], ['fees', `Fees (${fees.length})`], ['pays', `Payments (${pays.length})`]].map(([k, l]) => `<button data-ctab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('');
  let body;
  if (tab === 'fees') body = fees.map(x => row(`${fmtShort(x.date)} · ${x.who || '—'}`, x.what, inr2(x.amt), `<button class="linkb" data-feeedit="${esc(x.key)}" aria-label="Edit this fee">Edit</button>`)).join('') || '<p class="stat">No fees.</p>';
  else if (tab === 'pays') body = (pays.map(x => row(`${fmtShort(x.date)} · ${modeName(x.mode)}`, `for ${parseDay(svcMonth(x) + '-01').toLocaleDateString([], {month:'long', year:'numeric'})}${x.note && !/^Payment · /.test(x.note) ? ' · ' + x.note : ''}`, inr2(x.amount), `<button class="linkb" data-cpedit="${esc(x.id)}" aria-label="Edit this payment">Edit</button>`)).join('') || '<p class="stat">No payments yet.</p>')
    + (adj.length ? `<h4>To pay changes</h4>${adj.map((x, i) => row(i ? fmtShort(x.date) : `${fmtShort(x.date)} · ${adjWhat(x)}`, x.note, signed(+x.amount), i ? '<button class="linkb cp-ghost" disabled aria-hidden="true">Undo</button>' : `<button class="linkb" data-adjundo="${esc(x.id)}" aria-label="Undo this change">Undo</button>`)).join('')}` : '');
  else body = consVisits(d, sel, rows);
  return `<div class="cons-grid">${consList(d, sel)}
    <div class="box cons-one"><div class="cons-h"><div><h3>${esc(c.name || dName(sel))}</h3><span class="stat">${esc(c.specialty || 'Consultant')}${c.phone ? ' · ' + esc(c.phone) : ''}</span></div>
      <div class="uact" data-cons="${esc(sel)}">${w ? `<button data-cfee>+ Fee</button><button class="primary" data-cpay data-bal="${Math.max(0, T.bal)}">Pay</button>` : ''}
        <details class="cmenu"><summary aria-label="More">⋯</summary><div>${w ? `<button data-cadj="${esc(sel)}">Change to pay</button>` : ''}<button data-cexp="csv">Excel / CSV</button><button data-cexp="print">Statement</button></div></details></div></div>
      ${consStrip(d, sel)}
      <div class="seg cp-seg" id="cvSeg">${seg}</div>
      <div class="cp-body">${body}</div></div></div>`;
}
const consReload = () => { cl.acc.key = ''; renderClinic(); clinicSync(true); };
/* a doctor's "To pay" changes, the newest first (by the time they were saved) */
const adjList = (d, id) => (d.cadj || []).filter(x => x.doctorId === id).sort((x, y) => (y.at || 0) - (x.at || 0));
const balText = v => v < 0 ? `${inr2(-v)} paid ahead` : inr2(v);
/* one doctor's fees, payments and To pay changes (and the closed months) read again from the server just before money is worked
   out from them: someone else may have changed them since the page was opened. Returns the page's figures with those rows replaced. */
async function consFresh(docId){
  const d = cl.acc.d, {F} = cloud, get = F.getDocsFromServer || F.getDocs, q = (c, ...w) => get(F.query(cCol(c), ...w.map(x => F.where(...x)))).then(docsOf);
  const got = await Promise.all([q('treatments', ['doctorId', '==', docId]), q('ledger', ['kind', '==', 'expense'], ['category', '==', 'Consultant fees']),
    q('ledger', ['kind', '==', 'cpayout']), q('ledger', ['kind', '==', 'cadjust']), loadCats()]);
  const [fees, manual, pay, adj] = got.slice(0, 4).map(L => L.filter(x => x.doctorId === docId));
  const put = (k, rows) => d[k] = (d[k] || []).filter(x => x.doctorId !== docId).concat(rows);
  put('cfeesAll', fees.filter(feeOwed)); put('cfeeManual', manual.filter(x => !x.vendorId)); put('cpay', pay); put('cadj', adj);
  return d;
}
/* what changing or removing a fee does that may not be expected, to be asked before saving ('' = nothing): the fee's month is
   closed, so that month's expenses and profit change; To pay was set by hand, so it moves once more (it can end up "paid ahead") */
function feeWarn(d, x, docId, old, to){
  if (to === old) return '';
  const mk = svcMonth(x), diff = inr2(Math.abs(r2(to - old))), adj = adjList(d, docId)[0], m = monthLabel(mk);
  const w = [(ameta().closed || {})[mk] ? `${m} accounts are closed. Changing this fee changes ${m}'s expenses and profit by ${diff}.` : '',
    adj ? `To pay was changed by hand on ${fmtShort(adj.date)}. This fee change moves To pay by ${diff} again, to ${balText(r2(consTot(d, docId).bal + to - old))}.` : ''].filter(Boolean).join(' ');
  return w && w + ' Continue?';
}
/* "Change to pay": the difference from today's balance is saved with the reason; nothing else changes */
async function consAdjust(docId){
  const shown = consTot(cl.acc.d, docId).bal, nm = dName(docId);
  const got = await payAsk({title:`Change to pay · ${nm}`, amount:shown < 0 ? '' : String(shown), amountLabel:'New to pay (₹)', zero:true, note:'', noteLabel:'Reason', noteReq:true, modes:false});
  if (!got) return;
  const from = consTot(await consFresh(docId), docId).bal, amount = r2(got.amount - from);
  if (from !== shown){
    if (!amount){ info(`To pay for ${nm} is already ${inr2(from)}.`); return consReload(); }
    if (!await askDlg({title:'To pay has changed', text:`To pay for ${nm} is now ${balText(from)} (the screen showed ${balText(shown)}). Change it to ${inr2(got.amount)}?`, ok:'Change'})) return consReload();
  }
  if (!amount) return;
  await cloud.F.addDoc(cCol('ledger'), {kind:'cadjust', doctorId:docId, amount, from, to:got.amount, note:got.note, date:todayKey, at:Date.now(), by:cloud.user.email || ''});
  info(`To pay for ${nm} changed to ${inr2(got.amount)}.`); consReload();
}
async function consAdjUndo(id){
  const x = (cl.acc.d.cadj || []).find(y => y.id === id); if (!x) return;
  if (!await askDlg({title:'Undo this change?', text:`${adjWhat(x)} on ${fmtShort(x.date)} · ${dName(x.doctorId)}. A copy is kept in the audit log.`, ok:'Undo', danger:true})) return;
  const last = adjList(await consFresh(x.doctorId), x.doctorId)[0];
  if (!last || last.id !== id){ info('Not undone: To pay was changed again. Only the newest change can be undone.'); return consReload(); }
  await auditDelete('ledger', id); info('Change undone.'); consReload();
}
/* Edit / Remove one fee (a reason is needed for both). A treatment's fee stays on the treatment (with its history, even when billed);
   a visit cost or a fee typed by hand is its own ledger entry. */
async function consFeeEdit(key){
  const {F} = cloud, id = key.slice(2), isT = key[0] === 't', find = d => (isT ? d.cfeesAll : d.cfeeManual).find(y => y.id === id);
  const seen = find(cl.acc.d); if (!seen) return;
  const docId = seen.doctorId, nm = dName(docId), val = x => +(isT ? x.consultantFee : x.amount) || 0;
  const got = await payAsk({title:`Edit fee · ${nm}`, amount:String(val(seen)), zero:true, note:'', noteLabel:'Reason', noteReq:true, modes:false, del:'Remove fee'});
  if (!got) return;
  const d = await consFresh(docId), x = find(d);
  if (!x){ info('This fee was already removed.'); return consReload(); }
  const old = val(x), to = got.del ? 0 : got.amount;
  if (!got.del && to === old) return old === val(seen) ? undefined : consReload();
  const warn = feeWarn(d, x, docId, old, to);
  if (got.del){
    if (!await askDlg({title:'Remove this fee?', text:`${inr2(old)} on ${fmtShort(x.date)}${x.patientName ? ' · ' + x.patientName : ''} · ${nm}. ${isT ? 'The treatment and its bill stay as they are.' : 'A copy is kept in the audit log.'}${warn ? ' ' + warn : ''}`, ok:'Remove', danger:true})) return consReload();
  } else if (warn && !await askDlg({title:'Change this fee?', text:warn, ok:'Continue'})) return consReload();
  if (isT) await F.updateDoc(cDoc('treatments', id), {consultantFee:to, feeHist:F.arrayUnion({at:Date.now(), by:cloud.user.email || '', from:old, to, why:got.note})});
  else { const change = {amount:[old, to], reason:['', got.note]};
    if (got.del) await auditDelete('ledger', id, change);
    else await F.updateDoc(cDoc('ledger', id), Object.assign({amount:to}, withHist(x, change))); }
  info(got.del ? 'Fee removed.' : 'Fee updated.'); consReload();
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
function consVisits(d, sel, rows){
  const a = cl.acc, w = canW('accounts') || isOwnerLike(), view = a.cview === 'cal' ? 'cal' : 'list';
  const days = [...new Set(rows.map(r => r.date))], fd = a.cday && days.includes(a.cday) ? a.cday : '', shown = fd ? rows.filter(r => r.date === fd) : rows;
  const tog = rows.length ? `<div class="seg mini cv-tog"><button data-cview="list" class="${view === 'list' ? 'on' : ''}">List</button><button data-cview="cal" class="${view === 'cal' ? 'on' : ''}">Calendar</button></div>` : '';
  if (view === 'cal'){
    const s0 = parseDay(a.month + '-01'), lead = (s0.getDay() + 6) % 7, n = +mEnd(a.month).slice(8);
    let cells = '<div class="ccal">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<div class="cch">${x}</div>`).join('') + '<div></div>'.repeat(lead);
    for (let i = 1; i <= n; i++){ const k = `${a.month}-${pad2(i)}`, rs = rows.filter(r => r.date === k);
      cells += `<div class="ccd${rs.length ? ' on' : ''}${k === fd ? ' sel' : ''}${k === todayKey ? ' td' : ''}"${rs.length ? ` data-cday="${k}"` : ''}><span>${i}</span>${rs.length ? `<b>${plural(rs.length, 'patient')}</b><em>${inr(rs.reduce((s, r) => s + consAmt(r), 0))}</em>` : ''}</div>`; }
    return tog + cells + '</div>' + (fd ? `<div class="stat">${esc(fmtLong(fd))} · <button class="linkb" data-cday="">whole month</button></div>` + consTable(shown, w) : '<p class="stat">Tap a day to see its patients and enter the cost.</p>');
  }
  return tog + consTable(rows, w);
}
function consTable(rows, w){
  return rows.map(r => `<div class="cp-row cv-ln"><span class="cv-d stat">${esc(fmtShort(r.date))}${r.time ? '<br>' + esc(hm12(r.time)) : ''}</span><span><b>${esc(r.patient || '—')}</b><span class="sub2">${esc(r.what || '')}</span></span>
    <span class="cv-c">${r.trFee ? `<b>${inr(r.trFee)}</b><span class="sub2">from treatment</span>` : r.id ? (w ? `<input type="text" inputmode="decimal" class="tin" data-ccost="${esc(r.id)}" value="${r.cost != null ? r.cost : ''}" placeholder="₹ cost" aria-label="Cost for ${esc(r.patient || 'this visit')}">` : r.cost != null ? inr(r.cost) : '—') : ''}</span></div>`).join('') || '<p class="stat">No visits this month.</p>';
}
async function consSaveCost(inp, done){        // done: the box was left (change); the typing timer never opens a dialog
  const a = cl.acc, d = a.d, id = inp.dataset.ccost, ap = (d.mAppts || []).find(x => x.id === id); if (!ap) return;
  const raw = inp.value.trim(), ref = cDoc('ledger', 'cf-' + id), {F} = cloud;
  if (isNaN(parseAmt(raw))) return info('Enter the cost as a number, e.g. 1500 or 1500.50.');
  const had = (d.cfeeManual || []).find(y => y.id === 'cf-' + id), next = raw === '' ? 0 : parseAmt(raw);
  if (had ? raw !== '' && next === +had.amount : raw === '') return;          // nothing changed
  try {
    if (had && next !== +had.amount){
      const warn = feeWarn(await consFresh(had.doctorId), had, had.doctorId, +had.amount || 0, next);
      if (warn && !done) return;                // ask once the box is left, not in the middle of typing
      if (warn && !await askDlg({title:raw === '' ? 'Remove this fee?' : 'Change this fee?', text:warn, ok:'Continue'})){ inp.value = had.amount; return; }
    }
    if (raw === ''){ await auditDelete('ledger', 'cf-' + id); d.led = d.led.filter(x => x.id !== 'cf-' + id); d.cfeeManual = (d.cfeeManual || []).filter(x => x.id !== 'cf-' + id); }
    else { const x = {kind:'expense', category:'Consultant fees', doctorId:ap.doctorId, appointmentId:id, patientId:ap.patientId || '', patientName:ap.patientName || '', amount:parseAmt(raw),
        date:ap.date, mode:'', paid:true, note:`Consultant fee · ${ap.patientName || ''}`, at:Date.now(), by:cloud.user.email || ''};
      const was = (d.cfeeManual || []).find(y => y.id === 'cf-' + id); if (was) Object.assign(x, withHist(was, {amount:[was.amount, x.amount]}));
      await F.setDoc(ref, x); const o = Object.assign({id:'cf-' + id}, x);
      d.led = d.led.filter(y => y.id !== o.id).concat(o); d.cfeeManual = (d.cfeeManual || []).filter(y => y.id !== o.id).concat(o); }
    accDirty(); inp.classList.add('saved'); setTimeout(() => inp.classList.remove('saved'), 900);
    const rows = consRows(d, a.cfSel), set = (sel, v) => { const e = document.querySelector(sel); if (e) e.textContent = v; };     // update the figures in place, so typing is not interrupted
    rows.forEach(r => { if (r.id) set(`[data-camt="${r.id}"]`, inr(consAmt(r))); });
    [...new Set(rows.map(r => r.date))].forEach(k => set(`[data-cdtot="${k}"]`, inr(rows.filter(r => r.date === k).reduce((s, r) => s + consAmt(r), 0))));
    const lst = document.querySelector('#clBody .cons-list'); if (lst) lst.outerHTML = consList(d, a.cfSel);     // the doctors' To pay and the strip; the typing box stays
    const st = $('#cvStrip'); if (st) st.outerHTML = consStrip(d, a.cfSel);
    { const fb = document.querySelector('#cvSeg [data-ctab="fees"]'), n = (d.cfeesAll || []).filter(t => t.doctorId === a.cfSel).length + (d.cfeeManual || []).filter(x => x.doctorId === a.cfSel).length; if (fb) fb.textContent = `Fees (${n})`; }
    set('#cvTot', inr(rows.reduce((s, r) => s + consAmt(r), 0))); const op = rows.filter(r => r.id && !r.trFee && r.cost == null).length; set('#cvOpen', op);
    const oe = $('#cvOpen'); if (oe) oe.classList.toggle('neg', op > 0);
  } catch(e){ inp.value = had ? had.amount : ''; info('The cost was not saved (' + errText(e) + '). It is back to what it was.'); }
}
function consExport(kind){
  const a = cl.acc, sel = a.cfSel; if (!sel) return;
  const rows = consRows(a.d, sel), tot = rows.reduce((s, r) => s + consAmt(r), 0), nm = dName(sel), ml = monthLabel(a.month), days = new Set(rows.map(r => r.date)).size;
  const adj = (a.d.cadj || []).filter(x => x.doctorId === sel).sort((x, y) => String(x.date).localeCompare(String(y.date)) || (x.at || 0) - (y.at || 0)), bal = consTot(a.d, sel).bal;
  const balLabel = bal < 0 ? 'Paid ahead now (all months)' : 'To pay now (all months)';
  if (kind === 'csv'){
    const csv = csvOf([[`${nm} · ${ml}`], [], ['Date', 'Time', 'Patient', 'Treatment / reason', 'Amount']].concat(rows.map(r => [r.date, r.time, r.patient, r.what, consAmt(r)]), [[], ['', '', `${days} days · ${rows.length} patients`, 'Month total', tot]], adj.length ? [[], ['Date', '', '', 'To pay changes', 'Change']].concat(adj.map(x => [x.date, '', '', `${adjWhat(x)} · ${x.note || ''}`, x.amount])) : [], [[], ['', '', '', balLabel, Math.abs(bal)]]));
    const b = new Blob([csv], {type:'text/csv'}), l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = `${nm.replace(/[^\w]+/g, '-')}-${a.month}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000);
    return;
  }
  printDoc(`${nm} · ${ml}`, `<h2>Consultant statement · ${esc(nm)}</h2><div class="muted">${esc(ml)} · ${days} days · ${rows.length} patients</div>
    <table><thead><tr><th>Date</th><th>Time</th><th>Patient</th><th>Treatment / reason</th><th class="n">Amount</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(fmtShort(r.date))}</td><td>${esc(r.time ? hm12(r.time) : '')}</td><td>${esc(r.patient)}</td><td>${esc(r.what)}</td><td class="n">${inr(consAmt(r))}</td></tr>`).join('')}
    <tr class="tot"><td colspan="4">Month total</td><td class="n">${inr(tot)}</td></tr></tbody></table>
    ${adj.length ? `<table><thead><tr><th>Date</th><th>To pay changes</th><th class="n">Change</th></tr></thead><tbody>${adj.map(x => `<tr><td>${esc(fmtShort(x.date))}</td><td>${esc(adjWhat(x))} · ${esc(x.note || '')}</td><td class="n">${signed(+x.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
    <p><b>${balLabel}: ${inr(Math.abs(bal))}</b></p>`);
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
  const inc = feat('clinic'), hrs = ms => Math.round(ms / 360000) / 10;
  // an amount added by hand (+ Add: new joiner, extra amount) is part of that person's total, never "still to pay"
  const L = rows.map(({a:m, S, paid}) => { const add = paidSum(paid.filter(salManual)), calc = Math.round(S.pay), total = calc + add, pd = paidSum(paid);
    return {m, S, paid, add, total, pd, due:Math.max(0, total - pd)}; });
  const T = L.reduce((t, r) => { t.pay += r.total; t.paid += r.pd; t.due += r.due; return t; }, {pay:0, paid:0, due:0});
  const cell = (v, cls = '') => `<td class="num sb${cls}">${Math.round(v) ? inr(v) : '<span class="stat">—</span>'}</td>`;
  return `<div class="kpis">${kpi('Payable ' + esc(monthLabel(a.month)), inr(T.pay), plural(rows.length, 'staff member'))}${kpi('Paid', inr(T.paid), 'recorded as clinic expenses')}${kpi('Still to pay', inr(T.due), a.month < todayKey.slice(0, 7) ? 'for this month' : 'so far this month', T.due > 0 ? 'neg' : '')}</div>
    <div class="box"><div class="awrap"><table class="atbl sal-tbl"><thead><tr><th>Staff</th><th class="num sb">Salary</th><th class="num sb">OT hours</th><th class="num sb">Extra days</th>${inc ? '<th class="num sb">Incentive</th>' : ''}<th class="num sb">Added</th><th class="num">Total</th><th class="sal-st">Status</th></tr></thead><tbody>
    ${L.map(({m, S, paid, add, total, pd, due}) => {
      const sub = [+S.c.salary ? inr(S.c.salary) + '/month' : '<span class="neg">salary not set</span>', S.noAtt ? 'attendance not required' : `leave ${Math.round(S.balance * 100) / 100}/${S.allowed}`, S.absent ? 'no days present' : '', S.lop ? `${Math.round(S.lop * 100) / 100} short day${S.lop > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
      const ded = S.absent ? 0 : (S.lopAmt || 0) + (S.shAmt || 0);
      return `<tr data-sal="${esc(m.uid)}"><td><b>${esc(fullName(m))}</b><span class="sub2">${sub}</span></td>
        <td class="num sb">${inr(S.salary || 0)}${Math.round(ded) ? `<span class="sub2 neg">−${inr(ded)} short</span>` : ''}</td>
        <td class="num sb">${Math.round(S.otHrPay || 0) ? `${inr(S.otHrPay)}<span class="sub2">${hrs(S.OT || 0)} h</span>` : '<span class="stat">—</span>'}</td>
        <td class="num sb">${Math.round(S.otDayPay || 0) ? `${inr(S.otDayPay)}<span class="sub2">${Math.round((S.otDays || 0) * 100) / 100} day${S.otDays === 1 ? '' : 's'}</span>` : '<span class="stat">—</span>'}</td>
        ${inc ? cell(S.inc || 0) : ''}${cell(add)}<td class="num"><b>${inr(total)}</b></td>
        <td class="sal-st">${pd && !due ? '<span class="upill on">Paid</span>' : due && pd ? `<span class="stat">${inr(due)} left</span>` : ''}${w ? `<button class="sm${due > 0 ? ' primary' : ''}" data-salupd="${due}"${pd && !due ? ' disabled title="Fully paid. Use ✎ to change a payment."' : ''}>Update</button><button class="iconb" data-saledit aria-label="Edit ${esc(fullName(m))}'s payments" title="Edit payments"${paid.length ? '' : ' disabled'}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="stat">No staff yet.</td></tr>'}
    </tbody></table></div></div>
    <p class="stat">${a.month < PAY().NEW_RULES_FROM ? '<b>Calculated with the old rules (before Dec 2026).</b> ' : ''}Total = salary (after short days${a.month < PAY().NEW_RULES_FROM ? '' : ' and short hours'}) + OT hours + extra days (unused leave)${inc ? ' + assist incentive' : ''} + amounts added by hand. <b>Update</b> records a payment (or an amount added by hand); ✎ edits or deletes a payment.</p>`;
}
// a salary entry added by hand with + Add. The first + Add entries (25 Dec 2026, before this flag) are told apart by their note;
// anything older is a normal salary payment, whatever its note
const salManual = x => !!x.manual || ((x.at || 0) >= 1798200000000 && !/^Salary /.test(x.note || ''));
/* overdue: fees of months whose due date (the 15th of the next month) has passed, less everything paid and the To pay changes */
function consOverdue(d, id){
  const last = todayKey > dueFor(mShift(todayKey.slice(0, 7), -1)) ? mShift(todayKey.slice(0, 7), -1) : mShift(todayKey.slice(0, 7), -2);
  const mine = L => (L || []).filter(x => x.doctorId === id), old = x => (x.date || '').slice(0, 7) <= last;
  const fees = mine(d.cfeesAll).filter(old).reduce((s, t) => s + (+t.consultantFee || 0), 0) + paidSum(mine(d.cfeeManual).filter(old));
  return Math.max(0, Math.min(consTot(d, id).bal, r2(fees + paidSum(mine(d.cadj)) - paidSum(mine(d.cpay)))));
}
/* ✎: one person's payments for the month, each with Edit (amount, date, mode, note) and Delete (with a reason, audit copy kept) */
function salSheet(uid){
  const a = cl.acc, r = (a.d && a.d.staff || []).find(x => x.a.uid === uid); if (!r) return;
  const {a:m, paid} = r, dl = document.createElement('dialog'); dl.className = 'paydlg salsheet';
  dl.innerHTML = `<div class="ss-h"><div><h3>${esc(fullName(m))}</h3><span class="stat">Payments · ${esc(monthLabel(a.month))}</span></div><button class="iconx" data-x aria-label="Close">✕</button></div>
    ${paid.slice().sort((x, y) => String(y.date).localeCompare(String(x.date))).map(x => `<div class="ss-ln"><span>${esc(fmtShort(x.date))} · ${esc(modeName(x.mode))}<span class="sub2">${esc(x.note || '')}</span></span><b>${inr2(x.amount)}</b><button class="linkb" data-ed="${esc(x.id)}">Edit</button></div>`).join('') || '<p class="stat">No payments yet.</p>'}`;
  const end = () => { dl.close(); dl.remove(); };
  dl.addEventListener('cancel', e => { e.preventDefault(); end(); });
  dl.addEventListener('click', e => { if (e.target === dl || e.target.closest('[data-x]')) return end();
    const ed = e.target.closest('[data-ed]'); if (ed){ end(); salEdit(paid.find(y => y.id === ed.dataset.ed), m); } });
  document.body.appendChild(dl); dl.showModal();
}
async function salEdit(x, m){
  if (!x) return;
  const {F} = cloud, got = await payAsk({title:`Edit payment · ${fullName(m)}`, amount:String(x.amount), date:x.paidDate || x.date, mode0:x.mode, note:x.note || '', noteLabel:'Note / reason', del:'Delete payment'}); if (!got) return;
  if (got.del){
    const why = await askDlg({title:'Delete this payment?', text:`${inr2(x.amount)} on ${fmtShort(x.paidDate || x.date)} · ${fullName(m)}. A copy is kept in the audit log.`, input:'Reason', ok:'Delete', danger:true});
    if (!why || !String(why).trim()) return why === null ? null : info('Enter a reason to delete the payment.');
    await auditDelete('ledger', x.id, {deleted:true, why:String(why).trim()}); info('Payment deleted. A copy is in the audit log.'); cl.acc.key = ''; return renderClinic();
  }
  const up = {amount:got.amount, date:got.date, paidDate:got.date, mode:got.mode, note:got.note}, ch = {};
  Object.keys(up).forEach(k => { const old = k === 'paidDate' ? x.paidDate || x.date : x[k] ?? ''; if (up[k] !== old) ch[k] = [old, up[k]]; });
  if (!Object.keys(ch).length) return;
  const nx = Object.assign({}, x, up), b = F.writeBatch(cloud.fs);
  b.update(cDoc('ledger', x.id), Object.assign(up, withHist(x, ch)));
  if (cashSalary(nx)) mirrorInto(b, x.id, nx); else if (cashSalary(x)) b.delete(cDoc('ledger', 'co-' + x.id));      // the tally's nameless cash copy follows
  await b.commit(); accDirty(); info('Payment updated.'); cl.acc.key = ''; renderClinic();
}
/* Update: the balance for the month when there is one, else an amount added by hand (a new joiner, an extra amount); always with the date paid */
async function salPay(uid, due){
  const {F} = cloud, a = cl.acc, r = (a.d && a.d.staff || []).find(x => x.a.uid === uid); if (!r) return;
  const add = !(+due > 0);
  const got = await payAsk(add ? {title:`Add amount · ${fullName(r.a)} · ${monthLabel(a.month)}`, amount:'', date:true, note:'', noteLabel:'What for (e.g. joined on 20th, festival bonus)', noteReq:true}
    : {title:`Salary · ${fullName(r.a)} · ${monthLabel(a.month)}`, amount:String(due), date:true}); if (!got) return;
  const amt = got.amount, ref = F.doc(cCol('ledger'));
  const sx = {kind:'expense', category:'Staff salary', staffUid:uid, staffName:fullName(r.a), salMonth:a.month, serviceMonth:a.month, dueDate:dueFor(a.month), amount:amt, date:got.date, paidDate:got.date, mode:got.mode, paid:true, paidAt:Date.now(),
    note:add ? `${String(got.note || '').trim()} · ${fullName(r.a)}` : `Salary ${monthLabel(a.month)} · ${fullName(r.a)}`, manual:add, at:Date.now(), by:cloud.user.email || ''};
  const b = F.writeBatch(cloud.fs); b.set(ref, sx); mirrorInto(b, ref.id, sx); await b.commit(); accDirty();
  info(`${inr2(amt)} salary to ${fullName(r.a)} recorded for ${fmtShort(got.date)}.`); a.key = ''; renderClinic();
}

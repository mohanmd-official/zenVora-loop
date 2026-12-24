/* ---------- visit billing: after the summary, take payment and print, then complete the visit ---------- */
async function clOpenBill(appt){
  const {F} = cloud;
  cl.bill = {appt, p:null, T:null, P:null, bill:null, noPay:false};
  $('#clOv').dataset.dirty = ''; $('#clOv').classList.add('on'); $('#clOvBody').innerHTML = '<div class="empty">Loading the bill…</div>';
  try {
    const [ps, ts, pays] = await Promise.all([F.getDoc(cDoc('patients', appt.patientId)), F.getDocs(F.query(cCol('treatments'), F.where('patientId', '==', appt.patientId))).catch(e => { if (can('billing') || can('treatments')) throw e; return {docs:[]}; }),
      can('billing') ? F.getDocs(F.query(cCol('payments'), F.where('patientId', '==', appt.patientId))) : Promise.resolve({docs:[]})]);
    Object.assign(cl.bill, {p:Object.assign({id:appt.patientId}, ps.exists() ? ps.data() : {first:appt.patientName}), T:docsOf(ts), P:docsOf(pays), day:await dayAppts(appt.date)});   // that day's visit times: which visit came first
    const AB = can('billing') ? docsOf(await F.getDocs(F.query(cCol('bills'), F.where('patientId', '==', appt.patientId)))) : [];
    await billCleanup(appt.patientId, AB); cl.bill.B = AB.filter(billLive);
    drawBill();
  } catch(e){ $('#clOvBody').innerHTML = `<div class="auth-err">${esc(errText(e))}</div><button data-ovclose>Close</button>`; }
}
// what this visit still has to be billed for and what is owed on it, worked out the same way as the Treatments and Payments tabs
function visitMoney(B){
  const a = B.appt, visitT = B.T.filter(t => t.appointmentId === a.id), billable = visitT.filter(t => t.status !== 'planned');
  const cov = treatCover(B.T, B.P, B.B), open = billable.filter(t => cov[t.id] && cov[t.id].state === 'open' && cov[t.id].due > 0);
  // the bills that hold this visit: the visit's own, and any its treatments were put on from the patient card
  const vbills = (B.B || []).filter(x => x.id === a.billId || (x.status !== 'draft' && billable.some(t => t.billId === x.id)));
  const own = a.billId ? vbills.find(x => x.id === a.billId) : null;
  // show the bill that still has something due (the visit's own first), else the visit's own
  B.bill = (own && (billDue(own) > 0 || own.status === 'draft') ? own : vbills.find(x => x.status !== 'draft' && billDue(x) > 0)) || own || (!open.length ? vbills[0] : null) || null;
  B.own = own; B.visitBills = vbills.map(x => x.id);
  const part = {}; open.forEach(t => { if (cov[t.id].part > 0) part[t.id] = cov[t.id].part; });
  const visitDue = r2(vbills.reduce((s, x) => s + billDue(x), 0) + open.reduce((s, t) => s + cov[t.id].due, 0));
  // unbilled work of a later visit (also one later the same day) is not this visit's old balance, and nor are later-dated bills
  const from = Math.min(...visitT.map(t => +t.createdAt || Infinity)), start = isFinite(from) ? from : +a.summarizedAt || Infinity;
  // order of visits: date, then appointment time, then when booked / first recorded. Not which summary was saved first.
  const after = id => { const o = (B.day || []).find(x => x.id === id);
    if (o && o.time && a.time && o.time !== a.time) return o.time > a.time;
    if (o && +o.createdAt && +a.createdAt && +o.createdAt !== +a.createdAt) return +o.createdAt > +a.createdAt;
    return Math.min(...B.T.filter(t => t.appointmentId === id).map(t => +t.createdAt || Infinity)) > start; };
  const isLater = t => t.appointmentId !== a.id && (t.date > a.date || (t.date === a.date && !!t.appointmentId && after(t.appointmentId)));
  // a later visit's bill, or a later-dated one, is never old balance here
  const laterBill = x => { if (x.date !== a.date) return x.date > a.date; if (x.appointmentId) return x.appointmentId !== a.id && after(x.appointmentId);
    const on = B.T.filter(t => t.billId === x.id); return !!on.length && on.every(isLater); };
  const lb = payableBills(B.B).filter(x => !B.visitBills.includes(x.id) && laterBill(x)); B.laterBills = lb.map(x => x.id);
  B.later = r2(B.T.filter(t => cov[t.id] && cov[t.id].state === 'open' && isLater(t)).reduce((s, t) => s + cov[t.id].due, 0) + lb.reduce((s, x) => s + billDue(x), 0));
  B.visitDue = visitDue;
  B.open = open; B.part = part; B.settled = !B.bill && !!billable.length && !open.length;      // all of it was paid from an advance
  return {visitT, billable, cov, visitDue, visitNet:r2(billable.reduce((s, t) => s + net(t), 0))};
}
function drawBill(){
  $('#clOv').dataset.dirty = '';
  const B = cl.bill, a = B.appt, money = !!can('billing');        // without Billing the payments aren't loaded: show no amounts at all
  const V = money ? visitMoney(B) : {visitT:B.T.filter(t => t.appointmentId === a.id)}, visitT = V.visitT, w = canW('billing');
  const due = money ? r2(billed(B.T) - paidSum(B.P)) : 0, already = money ? r2(V.visitNet - V.visitDue) : 0, old = money ? r2(due - V.visitDue - B.later) : 0;
  const tr = visitT.filter(t => !isMed(t)), md = visitT.filter(isMed);
  const newItems = money && unbilledAfterPaid(B);        // the bill is paid and there is more: one line says so, below
  const item = (name, sub, amt) => `<div class="vb-it"><div><b>${name}</b>${sub ? `<span>${sub}</span>` : ''}</div>${money ? `<b class="num">${amt}</b>` : ''}</div>`;
  const where = t => { const c = money && V.cov[t.id]; if (!c) return ''; if (c.state === 'settled') return 'paid earlier'; if (c.state === 'bill') return B.bill && B.bill.id === c.bill.id ? '' : 'on ' + c.bill.billNo; return c.part > 0 ? inr2(c.part) + ' paid earlier' : ''; };
  $('#clOvBody').innerHTML = `<div class="vs-h">${canW('treatments') ? '<button type="button" class="vs-back" data-vbback title="Go back and change the treatments or medicines">← Back to summary</button>' : ''}<span class="sp"></span><button type="button" class="ghost vs-x" data-ovclose aria-label="Close">✕</button></div>
    <h2 class="vs-t">Billing</h2>
    <p class="stat vs-sub"><b>${esc(pName(B.p))}</b>${B.p.code ? ' · ' + esc(B.p.code) : ''} · ${esc(fmtShort(a.date))} ${esc(hm12(a.time))} · ${esc(dName(a.doctorId))}</p>
    <div class="vb">
    <div class="vb-card">
      ${tr.map(t => item(esc(t.typeName), esc([t.tooth ? 'Tooth ' + t.tooth : '', dName(t.doctorId), t.status !== 'completed' ? TSTATUS[t.status][0] : '', money && +t.discount ? inr2(t.cost) + ' − ' + inr2(t.discount) : '', where(t)].filter(Boolean).join(' · ')),
        t.status === 'planned' ? '<span class="stat">not billed</span>' : inr2(net(t)))).join('') || (md.length ? '' : '<div class="vb-it"><span class="stat">No treatments were added for this visit.</span></div>')}
      ${md.map(t => { const ed = w && !tLocked(t, B.B);   // before the bill: quantity and price can be changed here
        return item(esc(t.typeName), `${medDose(t)}${+t.days ? ' · ' + (+t.days) + ' days' : ''}${ed ? ` · qty <input type="number" class="mini" min="0" step="1" data-mq="${esc(t.id)}" value="${+t.qty || 0}"> × ₹<input type="text" inputmode="decimal" class="mini" data-mp="${esc(t.id)}" value="${+t.unitPrice || 0}">` : ` · qty ${+t.qty || 0}${money ? ' × ' + inr2(t.unitPrice) : ''}`}${where(t) ? ' · ' + esc(where(t)) : ''}`, inr2(net(t))); }).join('')}
      ${money && (!newItems || old) ? `<div class="vb-sum">
        ${already > 0 && !newItems ? `<div><span>Already paid</span><span>− ${inr2(already)}</span></div>` : ''}
        ${newItems ? '' : `<div class="vb-due"><span>${V.visitDue > 0 ? 'To pay' : 'Balance'}</span><b class="${V.visitDue > 0 ? '' : 'ok'}">${inr2(V.visitDue)}</b></div>`}
        ${old > 0 ? `<div><span>Old balance${w && !B.collect && oldPick(B).length ? ' · <button type="button" class="vb-link" data-vbcollect>Collect</button>' : ''}</span><span>${inr2(old)}</span></div>` : old < 0 ? `<div><span>Advance with the clinic</span><span>${inr2(-old)}</span></div>` : ''}</div>` : ''}</div>
    ${money ? visitBillHtml(B, visitT, w) : '<p class="stat">The bill and payment are handled by someone with Billing access.</p><button type="button" class="ap-main ghost" id="vbLeave">Leave for billing</button>'}</div>`;
  if ($('#vbCash')) cashRefresh('vb');
  vbModeChips();
}
// the method <select> shown as chips (the select stays the value the payment form reads)
function vbModeChips(){
  const sel = $('#vbMode'); if (!sel) return;
  sel.closest('label').classList.add('vb-modelbl');
  sel.insertAdjacentHTML('afterend', `<div class="bk-chips vb-modes">${[...sel.options].map(o => `<button type="button" class="bk-c${o.selected ? ' on' : ''}" data-vbmode="${esc(o.value)}">${esc(o.textContent)}</button>`).join('')}</div>`);
}
// what "Collect" can tick: bills of earlier visits, else the older treatments not billed yet ('' = "Not billed yet")
const oldPick = B => { const ids = payableBills(B.B).filter(x => !(B.visitBills || []).includes(x.id) && !(B.laterBills || []).includes(x.id) && x.date <= B.appt.date).map(x => x.id);
  return ids.length ? ids : !(B.open || []).length && !B.later && unbilledOf(B.T, B.P, B.B).total > 0 ? [''] : []; };
// this visit's bill is paid, and something was added since that isn't billed yet
const unbilledAfterPaid = B => !!(B.bill && B.bill.status !== 'draft' && !billDue(B.bill) && (B.open || []).length && !(!paidOf(B.bill) && B.P.some(x => x.billId === B.bill.id && x.reversedBy) && !B.keepBill));
const vbCtx = () => ({p:cl.bill.p, T:cl.bill.T, P:cl.bill.P, B:cl.bill.B});
const vbLive = x => (x.kind || 'payment') === 'payment' && !x.reversedBy && +x.amount > 0;
function visitBillHtml(B, visitT, w){
  const b = B.bill, a = B.appt, done = !!b || B.noPay || B.settled, pick = B.collect && w ? oldPick(B) : [];
  const thisVisit = B.P.filter(x => x.appointmentId === a.id), paidNow = thisVisit.some(vbLive);
  const recent = B.P.filter(vbLive).sort((x, y) => (y.appointmentId === a.id) - (x.appointmentId === a.id) || (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8);
  const cancelled = b && !paidOf(b) && B.P.some(x => x.billId === b.id && x.reversedBy) && !B.keepBill;   // its payment was cancelled: same bill, or cancel it?
  const mode = x => esc((PMODES.find(m => m[0] === x.mode) || [0, x.mode])[1]);
  let h = '';
  const visit = (B.B || []).filter(x => (B.visitBills || []).includes(x.id)), newItems = unbilledAfterPaid(B);
  const owed = done ? r2(B.visitDue) : 0;          // the same figure as "To pay"
  if (b) h += `<div class="vb-bill"><b>Bill ${esc(b.billNo)}</b> ${newItems ? '' : billBadge(b)}<span class="sp"></span><button type="button" class="vb-link" data-vbprint>🖨 Print bill</button></div>`;
  if (b) h += visit.filter(x => x.id !== b.id).map(x => `<div class="vb-bill"><b>Bill ${esc(x.billNo)}</b> ${newItems ? '' : billBadge(x)} ${inr2(x.total)}<span class="sp"></span><button type="button" class="vb-link" data-vbprint="${esc(x.id)}">🖨 Print bill</button></div>`).join('');
  if (cancelled && w) h += `<div class="vb-choice"><b>The payment on ${esc(b.billNo)} was cancelled.</b><span class="stat">Take the correct payment on the same bill, or cancel the bill too.</span>
      <div class="vb-cbtn"><button type="button" class="primary" data-vbkeep>Continue with the same bill</button>${canEditMoney() ? `<button type="button" class="ap-danger" data-vbcbill>Cancel bill</button>` : ''}</div></div>`;
  else if (b && b.status === 'draft') h += w ? '<button type="button" class="ap-main" data-vbissue>Generate bill</button>' : '';
  else if (b && billDue(b) > 0) h += w ? payForm('vb', vbCtx(), [b.id].concat(B.visitBills || [], pick)) : '';
  else if (newItems) h += w ? `<button type="button" class="ap-main" data-vbgen>${inr2(B.visitDue)} not billed yet · Bill now</button>` : `<p class="stat">${inr2(B.visitDue)} not billed yet.</p>`;
  else if (b){ const last = B.P.filter(x => (x.billId === b.id || x.appointmentId === a.id) && vbLive(x)).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)).slice(-1)[0];
    h += `<div class="vb-paid"><span>✓ Paid in full</span>${last ? `<button type="button" class="vb-link" data-vbrcpt="${esc(last.id)}">🖨 Print receipt</button>` : ''}</div>`; }
  else if (w) h += B.open.length ? '<button type="button" class="ap-main" data-vbgen>Generate bill</button>' : B.settled ? '<div class="vb-paid"><span>✓ Already paid: nothing to bill</span></div>' : '<p class="stat">Nothing to bill for this visit.</p>';
  if (b && b.status !== 'draft' && !cancelled && !newItems && w && B.open.length) h += `<button type="button" class="ap-main ghost" data-vbgen>Bill the new items · ${inr2(r2(B.open.reduce((s, t) => s + net(t) - ((B.part || {})[t.id] || 0), 0)))}</button>`;
  if (pick.length && !(b && (b.status === 'draft' || billDue(b) > 0 || cancelled))) h += payForm('vb', vbCtx(), pick);      // the visit is paid: the form is for the older bills
  if (paidNow && recent.length) h += `<details class="vb-recent"${cl.bill.openRecent ? ' open' : ''}><summary>Recent payments</summary><div class="vb-rlist">${recent.map(x => `<div class="vb-r${x.appointmentId === a.id ? ' now' : ''}">
      <div><b>${inr2(x.amount)}</b> · ${mode(x)}<span>${esc(x.receiptNo || '')} · ${esc(x.billNo || '')} · ${esc(fmtShort(x.date))}${x.appointmentId === a.id ? ' · this visit' : ''}</span></div>
      <button type="button" class="vb-link" data-vbrcpt="${esc(x.id)}" title="Print receipt">🖨</button>${canEditMoney() ? `<button type="button" class="vb-link ap-danger" data-vbpcancel="${esc(x.id)}">Cancel</button>` : ''}</div>`).join('')}</div></details>`;
  h += `<div class="vb-foot">${b ? '' : `<button type="button" class="vb-link" data-vbprint>🖨 Print estimate</button>`}${w && !b ? `<label class="vbchk vb-link" title="Complete the visit without a bill"><input type="checkbox" id="vbNoPay"${B.noPay ? ' checked' : ''}> No bill</label>` : ''}</div>`;
  h += w ? `<button type="button" class="ap-main${done && !cancelled && !owed ? '' : ' ghost'}" id="vbDone"${done && !cancelled ? '' : ' disabled'}>${owed ? `Complete visit · ${inr2(owed)} outstanding` : 'Complete visit'}</button>` : '<button type="button" class="ap-main ghost" id="vbLeave">Leave for billing</button>';
  return h;
}
function printVisitBill(id){
  const one = (id && (cl.bill.B || []).find(x => x.id === id)) || cl.bill.bill;
  if (one) return printBill(one, cl.bill.p, cl.bill.P);
  // no bill yet: an estimate of this visit's treatments and medicines, on the same sheet
  const B = cl.bill, a = B.appt, all = B.T.filter(t => t.appointmentId === a.id && t.status !== 'planned'), open = B.open && B.open.length ? B.open : all, items = open.map(t => billItem(t, (B.part || {})[t.id] || 0));
  printBill(Object.assign({billNo:'', date:a.date, appointmentId:a.id, doctorId:a.doctorId, items}, billSums(items)), B.p, B.P, 'ESTIMATE');
}
async function saveVisitPayment(){
  const {F} = cloud, B = cl.bill, a = B.appt, visitIds = B.visitBills || [];
  try {
    const xs = await payBills('vb', vbCtx()), x = xs[0] || {};
    xs.forEach(y => B.P.push(y)); B.collect = false; drawBill(); info(xs.map(y => `${inr2(y.amount)} on ${y.billNo} · ${y.receiptNo}`).join(' · '));
    // back-entry: the bill is dated earlier than the visit → offer to move the visit and its treatments to the bill date too,
    // so reports (collection, treatments, new patients, appointments) all show the same day
    if (visitIds.includes(x.billId) && x.date < a.date && confirm(`The bill is dated ${fmtLong(x.date)} but this visit is on ${fmtLong(a.date)}. Move the visit and its treatments to ${fmtLong(x.date)} as well?`)){
      try { const vt = B.T.filter(t => t.appointmentId === a.id), b = F.writeBatch(cloud.fs);
        b.update(cDoc('appointments', a.id), {date:x.date, movedFrom:a.date + ' ' + (a.time || ''), movedAt:Date.now()}); vt.forEach(t => b.update(cDoc('treatments', t.id), {date:x.date}));
        await b.commit(); vt.forEach(t => t.date = x.date); a.date = x.date; drawBill(); info(`Visit and ${plural(vt.length, 'treatment')} moved to ${fmtShort(x.date)}.`); }
      catch(e){ info('The payment is saved, but the visit could not be moved: ' + errText(e)); }
    }
  } catch(e){ info('Could not save: ' + errText(e)); }
}
$('#clOv').addEventListener('click', e => {
  if (!cl.bill || !e.target.closest('#clOvBody')) return;
  const save = e.target.closest('[data-vbgen],[data-vbissue],[data-vbreopen],[data-vback],[data-vbpcancel],[data-vbcbill],#vbDone');
  return save ? once('visitbill', () => vbClick(e), save) : vbClick(e);      // a double tap saves once
});
async function vbClick(e){
  const pr = e.target.closest('[data-vbprint]'); if (pr) return printVisitBill(pr.dataset.vbprint);
  const rc = e.target.closest('[data-vbrcpt]'); if (rc){ const x = cl.bill.P.find(p => p.id === rc.dataset.vbrcpt); return printReceipt(x, vbCtx()); }
  if (e.target.id === 'vbNoPay'){ cl.bill.noPay = e.target.checked; const d = $('#vbDone'); d.disabled = !(cl.bill.noPay || cl.bill.bill || cl.bill.settled); d.classList.toggle('ghost', d.disabled); return; }
  const md = e.target.closest('[data-vbmode]'); if (md){ const s = $('#vbMode'); s.value = md.dataset.vbmode; s.dispatchEvent(new Event('change', {bubbles:true}));
    md.parentNode.querySelectorAll('.on').forEach(x => x.classList.remove('on')); md.classList.add('on'); return; }
  if (e.target.closest('[data-vbcollect]')){ cl.bill.collect = true; drawBill(); const f = $('#clVBill'); if (f) f.scrollIntoView({block:'nearest'}); return; }
  if (e.target.closest('[data-vbkeep]')){ cl.bill.keepBill = true; return drawBill(); }
  if (e.target.closest('.vb-recent > summary')) cl.bill.openRecent = !e.target.closest('details').open;
  const B = cl.bill, vt = () => B.T.filter(t => t.appointmentId === B.appt.id && t.status !== 'planned' && (!tLocked(t, B.B) || (B.bill && t.billId === B.bill.id)));
  try {
    if (e.target.closest('[data-vbgen],[data-vbdraft]')){ const dr = !!e.target.closest('[data-vbdraft]'); if (!B.open.length) return; const keep = !!B.own; B.bill = await createBill({p:B.p, appt:B.appt, T:B.open, cover:B.part, status:dr ? 'draft' : 'ack', keep}); (B.B = B.B || []).push(B.bill); if (!keep) B.appt.billId = B.bill.id; B.open.forEach(t => { if (!dr) t.billId = B.bill.id; }); info(`${B.bill.billNo} ${dr ? 'saved as a draft' : 'generated'} · ${inr2(B.bill.total)}`); return drawBill(); }
    const pc = e.target.closest('[data-vbpcancel]');
    if (pc){ const x = B.P.find(y => y.id === pc.dataset.vbpcancel); if (!x) return; const r = await cancelPayment(x, vbCtx()); if (!r) return;
      info(`${x.receiptNo} cancelled.`); return clOpenBill(B.appt); }
    if (e.target.closest('[data-vbcbill]') && B.bill){ const r = await cancelBill(B.bill, vt()); if (!r) return; info(`${B.bill.billNo} cancelled.`); return clOpenBill(B.appt); }
    if (e.target.closest('[data-vbissue]')){ await issueBill(B.bill, vt()); info(`${B.bill.billNo} issued.`); return drawBill(); }
    if (e.target.closest('[data-vbreopen]')){ if (!await reopenBill(B.bill)) return; info(`${B.bill.billNo} is a draft again: ← Back to change the treatments.`); return drawBill(); }
    if (e.target.closest('[data-vback]')){ await ackBill(B.bill); info(`${B.bill.billNo} acknowledged.`); return drawBill(); }
  } catch(err){ return info(errText(err)); }
  if (e.target.closest('#vbLeave')){ $('#clOv').classList.remove('on'); cl.bill = null; return; }
  if (e.target.closest('#vbDone')){
    const left = B.open && !B.noPay ? B.open : [];
    if (left.length && !confirm(`${left.map(t => t.typeName).join(', ')} ${left.length === 1 ? 'is' : 'are'} not billed yet. Complete the visit anyway?`)) return;
    try { await cloud.F.updateDoc(cDoc('appointments', cl.bill.appt.id), {status:'completed', completedAt:Date.now(), billed:!!cl.bill.bill}); } catch(err){ return info(errText(err)); }
    $('#clOv').classList.remove('on'); info(`${cl.bill.appt.patientName}'s visit is completed.`); cl.bill = null; clinicSync(true); renderClinic();
  }
}
$('#clOv').addEventListener('submit', e => { if (e.target.id === 'clVBill'){ e.preventDefault(); once('visitbill', saveVisitPayment, e.submitter); } });


// medicine quantity / price changed on the bill screen (before the bill): saved on the medicine, the bill screen redrawn
document.addEventListener('change', async e => {
  const el = e.target; if (!el.matches || !el.matches('[data-mq],[data-mp]') || !cl.bill || !cl.bill.T) return;
  const id = el.dataset.mq || el.dataset.mp, t = cl.bill.T.find(x => x.id === id); if (!t) return;
  const qty = Math.max(0, Math.round(+(el.dataset.mq ? el.value : t.qty) || 0)), unitPrice = el.dataset.mp ? parseAmt(el.value) : +t.unitPrice || 0, cost = r2(qty * unitPrice);
  if (isNaN(unitPrice)){ info('Enter a valid price.'); return drawBill(); }
  try { await cloud.F.updateDoc(cDoc('treatments', id), {qty, unitPrice, cost}); Object.assign(t, {qty, unitPrice, cost}); drawBill(); }
  catch(x){ info('Could not save: ' + errText(x)); drawBill(); }
});

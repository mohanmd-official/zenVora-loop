/* ---------- visit billing: after the summary, take payment and print, then complete the visit ---------- */
async function clOpenBill(appt){
  const {F} = cloud;
  cl.bill = {appt, p:null, T:null, P:null, bill:null, noPay:false};
  $('#clOv').classList.add('on'); $('#clOvBody').innerHTML = '<div class="empty">Loading the bill…</div>';
  try {
    const [ps, ts, pays] = await Promise.all([F.getDoc(cDoc('patients', appt.patientId)), F.getDocs(F.query(cCol('treatments'), F.where('patientId', '==', appt.patientId))),
      can('billing') ? F.getDocs(F.query(cCol('payments'), F.where('patientId', '==', appt.patientId))) : Promise.resolve({docs:[]})]);
    Object.assign(cl.bill, {p:Object.assign({id:appt.patientId}, ps.exists() ? ps.data() : {first:appt.patientName}), T:docsOf(ts), P:docsOf(pays)});
    const AB = can('billing') ? docsOf(await F.getDocs(F.query(cCol('bills'), F.where('patientId', '==', appt.patientId)))) : [];
    await billCleanup(appt.patientId, AB); cl.bill.B = AB.filter(billLive);
    cl.bill.bill = appt.billId ? cl.bill.B.find(b => b.id === appt.billId) || null : null;
    drawBill();
  } catch(e){ $('#clOvBody').innerHTML = `<div class="auth-err">${esc(errText(e))}</div><button data-ovclose>Close</button>`; }
}
function drawBill(){
  const B = cl.bill, a = B.appt, visitT = B.T.filter(t => t.appointmentId === a.id), visitNet = visitT.filter(t => t.status !== 'planned').reduce((s, t) => s + net(t), 0);
  const due = billed(B.T) - paidSum(B.P), visitPays = B.P.filter(x => x.appointmentId === a.id), w = canW('billing'), old = due - visitNet + paidSum(visitPays);
  const tr = visitT.filter(t => !isMed(t)), md = visitT.filter(isMed);
  const item = (name, sub, amt) => `<div class="vb-it"><div><b>${name}</b>${sub ? `<span>${sub}</span>` : ''}</div><b class="num">${amt}</b></div>`;
  $('#clOvBody').innerHTML = `<div class="vs-h">${canW('treatments') ? '<button type="button" class="vs-back" data-vbback title="Go back and change the treatments or medicines">← Back to summary</button>' : ''}<span class="sp"></span><button type="button" class="ghost vs-x" data-ovclose aria-label="Close">✕</button></div>
    <h2 class="vs-t">Billing</h2>
    <p class="stat vs-sub"><b>${esc(pName(B.p))}</b>${B.p.code ? ' · ' + esc(B.p.code) : ''} · ${esc(fmtShort(a.date))} ${esc(hm12(a.time))} · ${esc(dName(a.doctorId))}</p>
    <div class="vb">
    <div class="vb-card">
      ${tr.map(t => item(esc(t.typeName), esc([t.tooth ? 'Tooth ' + t.tooth : '', dName(t.doctorId), t.status !== 'completed' ? TSTATUS[t.status][0] : '', +t.discount ? inr(t.cost) + ' − ' + inr(t.discount) : ''].filter(Boolean).join(' · ')),
        t.status === 'planned' ? '<span class="stat">not billed</span>' : inr(net(t)))).join('') || (md.length ? '' : '<div class="vb-it"><span class="stat">No treatments were added for this visit.</span></div>')}
      ${md.map(t => { const ed = w && !tLocked(t, B.B);   // before the bill: quantity and price can be changed here
        return item(esc(t.typeName), `${medDose(t)}${+t.days ? ' · ' + (+t.days) + ' days' : ''}${ed ? ` · qty <input type="number" class="mini" min="0" step="1" data-mq="${esc(t.id)}" value="${+t.qty || 0}"> × ₹<input type="number" class="mini" min="0" step="0.5" data-mp="${esc(t.id)}" value="${+t.unitPrice || 0}">` : ` · ${+t.qty || 0} × ${inr(t.unitPrice)}`}`, inr(net(t))); }).join('')}
      <div class="vb-sum">
        ${old ? `<div><span>Old balance</span><span>${inr(old)}</span></div>` : ''}
        ${paidSum(visitPays) > 0 ? `<div><span>Paid in this visit</span><span>− ${inr(paidSum(visitPays))}</span></div>` : ''}
        <div class="vb-due"><span>${due > 0 ? 'To pay' : 'Balance'}</span><b class="${due > 0 ? '' : 'ok'}">${inr(due)}</b></div></div></div>
    ${visitBillHtml(B, visitT, w)}</div>`;
  if ($('#vbCash')) cashRefresh('vb');
  vbModeChips();
}
// the method <select> shown as chips (the select stays the value the payment form reads)
function vbModeChips(){
  const sel = $('#vbMode'); if (!sel) return;
  sel.closest('label').classList.add('vb-modelbl');
  sel.insertAdjacentHTML('afterend', `<div class="bk-chips vb-modes">${[...sel.options].map(o => `<button type="button" class="bk-c${o.selected ? ' on' : ''}" data-vbmode="${esc(o.value)}">${esc(o.textContent)}</button>`).join('')}</div>`);
}
const vbCtx = () => ({p:cl.bill.p, T:cl.bill.T, P:cl.bill.P, B:cl.bill.B});
const vbLive = x => (x.kind || 'payment') === 'payment' && !x.reversedBy && +x.amount > 0;
function visitBillHtml(B, visitT, w){
  const b = B.bill, a = B.appt, done = !!b || B.noPay, billable = visitT.filter(t => t.status !== 'planned');
  const thisVisit = B.P.filter(x => x.appointmentId === a.id), paidNow = thisVisit.some(vbLive);
  const recent = B.P.filter(vbLive).sort((x, y) => (y.appointmentId === a.id) - (x.appointmentId === a.id) || (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8);
  const cancelled = b && !(+b.paid) && B.P.some(x => x.billId === b.id && x.reversedBy) && !B.keepBill;   // its payment was cancelled: same bill, or cancel it?
  const mode = x => esc((PMODES.find(m => m[0] === x.mode) || [0, x.mode])[1]);
  let h = '';
  if (b) h += `<div class="vb-bill"><b>Bill ${esc(b.billNo)}</b> ${billBadge(b)}<span class="sp"></span><button type="button" class="vb-link" data-vbprint>🖨 Print bill</button></div>`;
  if (cancelled && w) h += `<div class="vb-choice"><b>The payment on ${esc(b.billNo)} was cancelled.</b><span class="stat">Take the correct payment on the same bill, or cancel the bill too.</span>
      <div class="vb-cbtn"><button type="button" class="primary" data-vbkeep>Continue with the same bill</button>${canEditMoney() ? `<button type="button" class="ap-danger" data-vbcbill>Cancel bill</button>` : ''}</div></div>`;
  else if (b && b.status === 'draft') h += w ? '<button type="button" class="ap-main" data-vbissue>Generate bill</button>' : '';
  else if (b && billDue(b) > 0) h += w ? payForm('vb', vbCtx(), [b.id]) : '';
  else if (b){ const last = thisVisit.filter(vbLive).slice(-1)[0];
    h += `<div class="vb-paid"><span>✓ Paid in full</span>${last ? `<button type="button" class="vb-link" data-vbrcpt="${esc(last.id)}">🖨 Print receipt</button>` : ''}</div>`; }
  else if (w) h += billable.length ? '<button type="button" class="ap-main" data-vbgen>Generate bill</button>' : '<p class="stat">Nothing to bill for this visit.</p>';
  if (paidNow && recent.length) h += `<details class="vb-recent"${cl.bill.openRecent ? ' open' : ''}><summary>Recent payments</summary><div class="vb-rlist">${recent.map(x => `<div class="vb-r${x.appointmentId === a.id ? ' now' : ''}">
      <div><b>${inr(x.amount)}</b> · ${mode(x)}<span>${esc(x.receiptNo || '')} · ${esc(x.billNo || '')} · ${esc(fmtShort(x.date))}${x.appointmentId === a.id ? ' · this visit' : ''}</span></div>
      <button type="button" class="vb-link" data-vbrcpt="${esc(x.id)}" title="Print receipt">🖨</button>${canEditMoney() ? `<button type="button" class="vb-link ap-danger" data-vbpcancel="${esc(x.id)}">Cancel</button>` : ''}</div>`).join('')}</div></details>`;
  h += `<div class="vb-foot">${b ? '' : `<button type="button" class="vb-link" data-vbprint>🖨 Print estimate</button>`}${w && !b ? `<label class="vbchk vb-link" title="Complete the visit without a bill"><input type="checkbox" id="vbNoPay"${B.noPay ? ' checked' : ''}> No bill</label>` : ''}</div>`;
  h += w ? `<button type="button" class="ap-main${done && !cancelled && !(b && billDue(b)) ? '' : ' ghost'}" id="vbDone"${done && !cancelled ? '' : ' disabled'}>${b && billDue(b) ? `Complete visit · ${inr(billDue(b))} outstanding` : 'Complete visit'}</button>` : '<button type="button" class="ap-main ghost" id="vbLeave">Leave for billing</button>';
  return h;
}
function printVisitBill(){
  if (cl.bill.bill) return printBill(cl.bill.bill, cl.bill.p, cl.bill.P);
  // no bill yet: an estimate of this visit's treatments and medicines, on the same sheet
  const B = cl.bill, a = B.appt, items = B.T.filter(t => t.appointmentId === a.id && t.status !== 'planned').map(t => billItem(t));
  printBill(Object.assign({billNo:'', date:a.date, appointmentId:a.id, doctorId:a.doctorId, items}, billSums(items)), B.p, B.P, 'ESTIMATE');
}
async function saveVisitPayment(){
  const {F} = cloud, B = cl.bill, a = B.appt; if (!B.bill) return;
  try {
    const xs = await payBills('vb', vbCtx()), x = xs[0] || {};
    xs.forEach(y => B.P.push(y)); drawBill(); info(xs.map(y => `${inr(y.amount)} on ${y.billNo} · ${y.receiptNo}`).join(' · '));
    // back-entry: the bill is dated earlier than the visit → offer to move the visit and its treatments to the bill date too,
    // so reports (collection, treatments, new patients, appointments) all show the same day
    if (x.date < a.date && confirm(`The bill is dated ${fmtLong(x.date)} but this visit is on ${fmtLong(a.date)}. Move the visit and its treatments to ${fmtLong(x.date)} as well?`)){
      try { const vt = B.T.filter(t => t.appointmentId === a.id), b = F.writeBatch(cloud.fs);
        b.update(cDoc('appointments', a.id), {date:x.date, movedFrom:a.date + ' ' + (a.time || ''), movedAt:Date.now()}); vt.forEach(t => b.update(cDoc('treatments', t.id), {date:x.date}));
        await b.commit(); vt.forEach(t => t.date = x.date); a.date = x.date; drawBill(); info(`Visit and ${plural(vt.length, 'treatment')} moved to ${fmtShort(x.date)}.`); }
      catch(e){ info('The payment is saved, but the visit could not be moved: ' + errText(e)); }
    }
  } catch(e){ info('Could not save: ' + errText(e)); }
}
$('#clOv').addEventListener('click', async e => {
  if (!cl.bill || !e.target.closest('#clOvBody')) return;
  if (e.target.closest('[data-vbprint]')) return printVisitBill();
  const rc = e.target.closest('[data-vbrcpt]'); if (rc){ const x = cl.bill.P.find(p => p.id === rc.dataset.vbrcpt); return printReceipt(x, vbCtx()); }
  if (e.target.id === 'vbNoPay'){ cl.bill.noPay = e.target.checked; const d = $('#vbDone'); d.disabled = !(cl.bill.noPay || cl.bill.bill); d.classList.toggle('ghost', d.disabled); return; }
  const md = e.target.closest('[data-vbmode]'); if (md){ const s = $('#vbMode'); s.value = md.dataset.vbmode; s.dispatchEvent(new Event('change', {bubbles:true}));
    md.parentNode.querySelectorAll('.on').forEach(x => x.classList.remove('on')); md.classList.add('on'); return; }
  if (e.target.closest('[data-vbkeep]')){ cl.bill.keepBill = true; return drawBill(); }
  if (e.target.closest('.vb-recent > summary')) cl.bill.openRecent = !e.target.closest('details').open;
  const B = cl.bill, vt = () => B.T.filter(t => t.appointmentId === B.appt.id && t.status !== 'planned');
  try {
    if (e.target.closest('[data-vbgen],[data-vbdraft]')){ const dr = !!e.target.closest('[data-vbdraft]'); B.bill = await createBill({p:B.p, appt:B.appt, T:vt(), status:dr ? 'draft' : 'ack'}); (B.B = B.B || []).push(B.bill); B.appt.billId = B.bill.id; vt().forEach(t => { if (!dr) t.billId = B.bill.id; }); info(`${B.bill.billNo} ${dr ? 'saved as a draft' : 'generated'} · ${inr(B.bill.total)}`); return drawBill(); }
    const pc = e.target.closest('[data-vbpcancel]');
    if (pc){ const x = B.P.find(y => y.id === pc.dataset.vbpcancel); if (!x) return; const r = await cancelPayment(x, vbCtx()); if (!r) return;
      info(`${x.receiptNo} cancelled.`); return clOpenBill(B.appt); }
    if (e.target.closest('[data-vbcbill]') && B.bill){ const r = await cancelBill(B.bill, vt()); if (!r) return; info(`${B.bill.billNo} cancelled.`); return clOpenBill(B.appt); }
    if (e.target.closest('[data-vbissue]')){ await issueBill(B.bill, vt()); info(`${B.bill.billNo} issued.`); return drawBill(); }
    if (e.target.closest('[data-vbreopen]')){ await reopenBill(B.bill); info(`${B.bill.billNo} is a draft again: ← Back to change the treatments.`); return drawBill(); }
    if (e.target.closest('[data-vback]')){ await ackBill(B.bill); info(`${B.bill.billNo} acknowledged.`); return drawBill(); }
  } catch(err){ return info(errText(err)); }
  if (e.target.closest('#vbLeave')){ $('#clOv').classList.remove('on'); cl.bill = null; return; }
  if (e.target.closest('#vbDone')){
    try { await cloud.F.updateDoc(cDoc('appointments', cl.bill.appt.id), {status:'completed', completedAt:Date.now(), billed:!!cl.bill.bill}); } catch(err){ return info(errText(err)); }
    $('#clOv').classList.remove('on'); info(`${cl.bill.appt.patientName}'s visit is completed.`); cl.bill = null; clinicSync(true); renderClinic();
  }
});
$('#clOv').addEventListener('submit', e => { if (e.target.id === 'clVBill'){ e.preventDefault(); saveVisitPayment(); } });


// medicine quantity / price changed on the bill screen (before the bill): saved on the medicine, the bill screen redrawn
document.addEventListener('change', async e => {
  const el = e.target; if (!el.matches || !el.matches('[data-mq],[data-mp]') || !cl.bill || !cl.bill.T) return;
  const id = el.dataset.mq || el.dataset.mp, t = cl.bill.T.find(x => x.id === id); if (!t) return;
  const qty = Math.max(0, Math.round(+(el.dataset.mq ? el.value : t.qty) || 0)), unitPrice = Math.max(0, +(el.dataset.mp ? el.value : t.unitPrice) || 0), cost = Math.round(qty * unitPrice * 100) / 100;
  try { await cloud.F.updateDoc(cDoc('treatments', id), {qty, unitPrice, cost}); Object.assign(t, {qty, unitPrice, cost}); drawBill(); }
  catch(x){ info('Could not save: ' + errText(x)); drawBill(); }
});

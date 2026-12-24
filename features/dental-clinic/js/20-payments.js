/* ---------- taking a payment ----------
   The front desk enters what the patient handed over. For cash, anything above what is due is change to give back: only the
   amount applied to the bill is saved and counted as income. (Older payments also carry `cash` note counts: shown as plain amounts.) */
// what the typed amount means against what is due: applied to the bills, change to give back, still due
const payFig = (mode, amount, due) => { const applied = mode === 'cash' ? r2(Math.min(amount, due)) : r2(amount); return {applied, change:Math.max(0, r2(amount - applied)), left:Math.max(0, r2(due - applied))}; };
// the form follows the method and the amount: field label, Ref box, chips and the live change / part payment line (prefix vb: bill after a visit, py: patient card)
function payLive(pre){
  const am = $('#' + pre + 'Amt'), sel = $('#' + pre + 'Mode'), st = $('#' + pre + 'St'); if (!am || !sel || !st) return;
  const cash = sel.value === 'cash', due = pbDue(pre), amt = parseAmt(am.value) || 0, F = payFig(sel.value, amt, due);
  $('#' + pre + 'AmtL').textContent = cash ? 'Amount received (₹)' : 'Amount (₹)';
  $('#' + pre + 'RefL').hidden = cash;
  document.querySelectorAll(`[data-payfor="${pre}"]`).forEach(c => c.classList.toggle('on', c.dataset.paymode === sel.value));
  const [cls, html] = !(amt > 0) ? ['', ''] : !(due > 0) ? ['part', 'Tick what this payment is for.']
    : F.change > 0 ? ['chg', `Change to give back <b>${inr2(F.change)}</b>`]
    : amt > due ? ['bad', `${inr2(r2(amt - due))} more than what is due.`]
    : F.left > 0 ? ['part', `Part payment · <b>${inr2(F.left)}</b> still due`] : ['', ''];
  st.hidden = !html; st.className = 'full paychg ' + cls; st.innerHTML = html;
}
// save a payment; its bill's paid total moves with it, in one write
async function savePaymentDoc(x, billId, billUpd){
  const {F, fs} = cloud, ref = F.doc(cCol('payments')), b = F.writeBatch(fs);
  b.set(ref, x);
  if (billId) b.update(cDoc('bills', billId), Object.assign({}, billUpd, {lastPay:ref.id}));
  await b.commit(); accDirty();
  return ref;
}
const cashLine = x => x && x.cash ? `Received ${inr(x.cash.inTotal)}${x.cash.change ? ` · change ${inr(x.cash.change)}` : ''}` : '';   // older payments only
['input', 'change'].forEach(ev => document.addEventListener(ev, e => { const m = /^(py|vb)(Amt|Mode)$/.exec(e.target.id || ''); if (m) payLive(m[1]); }));
document.addEventListener('click', e => { const c = e.target.closest('[data-paymode]'); if (!c) return;
  const s = $('#' + c.dataset.payfor + 'Mode'); s.value = c.dataset.paymode; s.dispatchEvent(new Event('change', {bubbles:true})); });

/* ---------- Petty cash: one purse ----------
   Ledger entries (never the main drawer): top-up {kind:'petty', source, note}, spend {kind:'pettyspend', note (spent on), memo}, the Owner's
   correction {fix:true, counted}, which sets the balance (its difference is saved as opening / adjust, so it is never an expense), and the
   daily tally {tally:true, amount:0, counted, open, topups, spent, ackBy, ackName, ackAt}, which only records who checked the purse.
   Reception (perm petty) tops up, spends and tallies; only the Owner / Account Manager edits or deletes (rules too). Entries before
   pettyStart() are history only. Older entries carry note counts (`count`, `den`, `back`): only their totals are used. */
const pettyStart = () => { const o = orgCtx() || {}; return ameta().pettyStart || (/abbi/i.test(o.orgId + ' ' + ((o.org || {}).name || '')) ? '2026-12-06' : ''); };
const ptSetsBal = x => !!(x.count || x.fix);                              // `count`: an older tally / correction, counted in notes
const ptCounted = x => x.count ? Object.entries(x.count).reduce((s, [v, n]) => s + v * n, 0) : +x.counted || 0;
const ptIsAck = x => !!(x.tally && x.ackBy);
const ptSort = L => L.slice().sort((x, y) => String(x.date).localeCompare(String(y.date)) || (x.at || 0) - (y.at || 0));
function pettyRun(L){
  const from = pettyStart(), R = {bal:0, diff:{}};
  ptSort(L).filter(x => (x.date || '') >= from).forEach(x => {
    if (ptSetsBal(x)){ const t = ptCounted(x); R.diff[x.id] = r2(t - R.bal); R.bal = t; return; }
    R.bal = r2(R.bal + (x.kind === 'petty' ? 1 : -1) * (+x.amount || 0));
  });
  return R;
}
const ptAll = () => { const d = cl.acc.d || {}; return (d.pin || []).concat(d.pout || []); };
const ptCanAdd = () => canW('petty') || canW('accounts');
const PT_SRC = {drawer:'Main cash drawer', bank:'Bank'};
const ptRunTo = k => pettyRun(ptAll().filter(x => (x.date || '') <= k));
// a day's purse: opening, money in, money out, what it should hold at the end; and its latest tally
function ptDay(k){
  const L = ptAll().filter(x => x.date === k && k >= pettyStart() && !ptSetsBal(x) && !ptIsAck(x)), sum = kind => r2(paidSum(L.filter(x => x.kind === kind)));
  const open = ptRunTo(shiftDay(k, -1)).bal, top = sum('petty'), spent = sum('pettyspend'), close = ptRunTo(k).bal;
  const t = ptSort(ptAll().filter(x => x.tally && x.date === k)).pop();
  // money recorded after the tally was acknowledged: it has to be checked again
  const stale = !!t && ptIsAck(t) && (r2(t.counted) !== close || r2(t.topups) !== top || r2(t.spent) !== spent);
  return {open, top, spent, close, corr:r2(close - open - top + spent), t, stale};
}
const ptLine = f => `Opening ${inr2(f.open)} · Top-ups ${inr2(f.top)} · Spent ${inr2(f.spent)}${f.corr ? ` · Corrected ${f.corr > 0 ? '+' : '−'}${inr2(Math.abs(f.corr))}` : ''} · In purse ${inr2(f.close)}`;

function accPetty(){
  const a = cl.acc, admin = isOwner(), R = pettyRun(ptAll()), add = ptCanAdd(), show = a.ptShow || 'all', td = ptDay(todayKey);
  const kindOf = x => ptSetsBal(x) || ptIsAck(x) ? 'count' : x.kind === 'petty' ? 'top' : 'spend';
  const L = ptSort(ptAll().filter(x => (x.date || '').slice(0, 7) === a.month && (show === 'all' || kindOf(x) === show))).reverse();
  const what = x => ptIsAck(x) ? 'Daily tally' : x.fix ? 'Cash in purse edited' : x.count ? 'Tally · ' + (!R.diff[x.id] ? 'matched' : R.diff[x.id] < 0 ? 'missing' : 'extra')
    : x.kind === 'petty' ? x.opening ? 'Opening' : 'Top-up' : x.change ? 'Change to a patient' : x.adjust ? 'Count correction' : esc(x.note || 'Spend');
  const notes = x => ptIsAck(x) ? esc([`${inr2(x.counted)} in purse`, x.note].filter(Boolean).join(' · ')) : esc(x.kind === 'pettyspend' && !x.change && !x.adjust && !ptSetsBal(x) ? x.memo || '' : x.note || '');
  const amt = x => ptIsAck(x) ? 0 : ptSetsBal(x) ? R.diff[x.id] || 0 : (x.kind === 'petty' ? 1 : -1) * (+x.amount || 0);
  const who = x => esc(x.byName || (x.by || '').split('@')[0]);
  const status = !td.t ? '<b class="wait">Not tallied today</b>' : td.stale ? '<b class="wait">Changed after the tally: check again</b>' : `<b class="ok">${ptIsAck(td.t) ? esc(ackText(td.t)) : 'Tallied today'}</b>`;
  return `<div class="pt-card"><div class="pt-top"><div><div class="stat">Cash in purse</div><div class="pt-balr"><div class="pt-bal">${inr2(R.bal)}</div>${admin ? '<button class="pt-ed" data-pt="fix">Edit cash in purse</button>' : ''}</div></div>
      ${add ? '<div class="pt-act"><button class="primary" data-pt="spend">Add spend</button><button data-pt="top">Top up</button><button data-pt="tally">Daily tally</button></div>' : ''}</div>
    <div class="pt-notes"><span>Today: ${ptLine(td)}</span>${status}</div></div>
    <div class="pt-card pt-list"><div class="pt-tabs">${[['all', 'All'], ['top', 'Top-ups'], ['spend', 'Spent'], ['days', 'Daily tally']].map(([k, l]) => `<button data-ptshow="${k}" aria-pressed="${show === k}">${l}</button>`).join('')}</div>
      ${show === 'days' ? ptDays(R, add) : L.map(x => { const n = amt(x); return `<div class="pt-row" data-led="${esc(x.id)}"><span class="stat">${esc(parseDay(x.date).toLocaleDateString([], {day:'numeric', month:'short'}))}</span><b>${what(x)}</b><span class="stat nt">${notes(x)}</span>
        <span class="stat by">${who(x)}${x.editedName ? `<br>Edited by ${esc(x.editedName)}` : ''}</span><b class="am${n > 0 ? ' in' : ''}">${n ? (n > 0 ? '+' : '−') + inr2(Math.abs(n)) : ''}</b><span class="ac">${admin && !ptSetsBal(x) && !ptIsAck(x) && !x.change ? `<button class="pt-ed" data-pted="${esc(x.id)}">Edit</button>` : ''}</span></div>`; }).join('') || '<p class="stat">No entries this month.</p>'}</div>`;
}

// one line a day: Tallied / Not tallied (today and yesterday can be tallied)
function ptDays(R, add){
  const a = cl.acc, all = ptSort(ptAll()), m0 = a.month + '-01', st = pettyStart() || (all[0] || {}).date || todayKey, from = st > m0 ? st : m0, to = mEnd(a.month) < todayKey ? mEnd(a.month) : todayKey;
  return days(from, to).reverse().map(k => { const f = ptDay(k), t = f.t, n = t && t.count ? R.diff[t.id] || 0 : 0, done = !!t && !f.stale;
    const by = !t ? '' : ptIsAck(t) ? ackText(t) : [t.byName || (t.by || '').split('@')[0], n ? `${inr(Math.abs(n))} ${n < 0 ? 'missing' : 'extra'}` : '', t.note].filter(Boolean).join(' · ');
    return `<div class="pt-row day"><span class="stat">${esc(parseDay(k).toLocaleDateString([], {day:'numeric', month:'short'}))}</span><span><span class="upill ${!t ? 'gone' : f.stale || n ? 'pend' : 'on'}">${!t ? 'Not tallied' : f.stale ? 'Changed' : 'Tallied'}</span></span>
      <span class="stat nt">${ptLine(f)}</span><span class="stat by">${esc(by)}</span>
      <b class="am">${inr2(f.close)}</b><span class="ac">${add && !done && k >= shiftDay(todayKey, -1) ? `<button class="pt-ed" data-pt="tally" data-ptday="${k}">${t ? 'Redo' : 'Tally'}</button>` : ''}</span></div>`; }).join('') || '<p class="stat">No days yet this month.</p>';
}
/* ----- the pop-up: top up, spend, the daily tally, and the Owner's correction of the cash in purse ----- */
let pt = null;                                            // {m:'top'|'spend'|'tally'|'fix', x (entry being edited), day, fig, counted, ask, busy, f}
function ptOpen(m, x, day){
  pt = {m, x:x || null, day:day || todayKey, fig:m === 'tally' ? ptDay(day || todayKey) : null, counted:false, ask:false, busy:false,
    f:{date:x ? x.date : todayKey, amount:x ? String(x.amount || '') : '', src:x ? x.source || 'drawer' : 'drawer', note:x ? x.note || '' : '', memo:x ? x.memo || '' : ''}};
  ptPaint(); $('#ptOv').classList.add('on');
}
function ptClose(){ pt = null; $('#ptOv').classList.remove('on'); $('#ptBox').innerHTML = ''; }
const ptEntry = () => Object.assign({kind:pt.m === 'top' ? 'petty' : 'pettyspend', date:pt.f.date, amount:parseAmt(pt.f.amount) || 0, note:pt.f.note.trim()},
  pt.m === 'top' ? {source:pt.f.src} : pt.f.memo.trim() || (pt.x || {}).memo ? {memo:pt.f.memo.trim()} : {});
// can it be saved? and why not (only once something has been filled in)
function ptCheck(){
  if (pt.m === 'tally') return {ready:pt.counted && !pt.busy, lack:''};
  const amt = parseAmt(pt.f.amount), R = pettyRun(ptAll());
  if (pt.m === 'fix') return {ready:!pt.busy && String(pt.f.amount).trim() !== '' && amt >= 0, lack:''};
  if (!(amt > 0)) return {ready:false, lack:''};
  const e = ptEntry(), N = pettyRun(pt.x ? ptAll().map(x => x.id === pt.x.id ? Object.assign({}, x, e) : x) : ptAll().concat([Object.assign({id:'new', at:Date.now()}, e)]));
  const lack = !pt.f.date || pt.f.date > todayKey ? 'Pick a date up to today.' : !pt.x && pt.f.date < pettyStart() ? `The petty cash starts on ${fmtShort(pettyStart())}.`
    : N.bal < 0 && N.bal < R.bal ? (pt.x ? 'The purse would go below ₹0.' : `Only ${inr2(Math.max(0, R.bal))} in the purse.`) : '';
  return {ready:!lack && !pt.busy && (pt.m !== 'spend' || !!pt.f.note.trim()), lack};
}
function ptPaint(){
  const title = pt.m === 'top' ? pt.x ? 'Edit top-up' : 'Top up' : pt.m === 'spend' ? pt.x ? 'Edit spend' : 'Add spend' : pt.m === 'tally' ? 'Daily tally · ' + esc(fmtShort(pt.day)) : 'Edit cash in purse', f = pt.f, srcs = Object.entries(PT_SRC);
  if (!PT_SRC[f.src]) srcs.push([f.src, 'Other']);                                // older top-ups only
  const inp = (k, l, extra) => `<label>${l}<input data-ptf="${k}" value="${esc(f[k])}"${extra || ''}></label>`, amount = l => inp('amount', l, ' inputmode="decimal" autocomplete="off"');
  const date = inp('date', 'Date', ` type="date" max="${todayKey}"${pt.x ? '' : ` min="${pettyStart()}"`}`), g = pt.fig, row = (l, v, cls) => `<div class="${cls || ''}"><span>${l}</span><b>${v}</b></div>`;
  const body = pt.m === 'top' ? `<div class="pt-f">${amount('Amount (₹)')}${date}<label>Taken from<select data-ptf="src">${srcs.map(([v, l]) => `<option value="${esc(v)}"${v === f.src ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>${inp('note', 'Note')}`
    : pt.m === 'spend' ? `<div class="pt-f">${amount('Amount (₹)')}${date}</div>${inp('note', 'Spent on')}${inp('memo', 'Note (optional)')}`
    : pt.m === 'fix' ? `<div class="pt-sum">${row('As per the entries', inr2(pettyRun(ptAll()).bal))}</div>${amount('Cash in purse (₹)')}${inp('note', 'Reason (optional)')}`
    : `<div class="pt-sum">${row('Opening', inr2(g.open))}${row('Top-ups', inr2(g.top))}${row('Spent', inr2(g.spent))}${g.corr ? row('Corrected', (g.corr > 0 ? '+' : '−') + inr2(Math.abs(g.corr))) : ''}${row('In purse', inr2(g.close), 'tot')}</div>
      <label class="pt-tick"><input type="checkbox" data-ptcounted> Counted: the purse has ${inr2(g.close)}</label>${inp('note', 'Note (optional)')}
      <p class="stat">If the purse doesn't match, don't acknowledge: add the missing spend or top-up, or ask the Account Manager.</p>`;
  $('#ptBox').innerHTML = `<form id="ptForm" class="pt-form" novalidate><div class="pt-h"><h2>${title}</h2></div>${body}
    <div class="pt-err" id="ptErr" role="alert"></div>
    <div class="pt-foot">${pt.x ? `<button type="button" class="pt-del" data-ptdel>${pt.ask ? 'Confirm delete' : 'Delete'}</button>` : ''}<span class="sp"></span><button type="button" class="ghost" data-ptx>Cancel</button><button class="primary" type="submit" id="ptSave">${pt.m === 'tally' ? 'Acknowledge' : 'Save'}</button></div></form>`;
  ptSync();
}
function ptSync(){
  const c = ptCheck(), go = $('#ptSave');
  $('#ptErr').textContent = c.lack; go.disabled = !c.ready; go.hidden = pt.m === 'tally' && !pt.counted;
}
function ptDone(msg){ ptClose(); info(msg); cl.acc.key = ''; cl.clear = true; renderClinic(); clinicSync(true); }
async function ptSave(){
  if (!ptCheck().ready) return;
  const {F} = cloud, me = fullName(orgCtx().me) || '', now = Date.now(), who = {at:now, by:cloud.user.email || '', byName:me, mode:'cash'}, p = pt;
  p.busy = true; ptSync();
  try {
    if (p.m === 'top' || p.m === 'spend'){
      const e = ptEntry();
      if (p.x){
        const was = {}; Object.keys(e).forEach(k => { const o = p.x[k] === undefined ? null : p.x[k]; if (stable(o) !== stable(e[k])) was[k] = {from:o, to:e[k]}; });
        await F.updateDoc(cDoc('ledger', p.x.id), Object.assign(e, {editedName:me, editedAt:now}, withHist(p.x, was)));
        return ptDone('Entry updated.');
      }
      await F.addDoc(cCol('ledger'), Object.assign(who, e)); return ptDone(p.m === 'top' ? 'Topped up.' : 'Spend added.');
    }
    if (p.m === 'fix'){
      const counted = parseAmt(p.f.amount), diff = r2(counted - pettyRun(ptAll()).bal);
      await F.addDoc(cCol('ledger'), Object.assign(who, {date:todayKey, counted, fix:true, note:p.f.note.trim()}, diff < 0 ? {kind:'pettyspend', adjust:true, amount:-diff} : {kind:'petty', opening:true, amount:diff}));
      return ptDone(`Cash in purse is now ${inr2(counted)}.`);
    }
    if (!await tallyAuth()){ p.busy = false; if (pt === p) ptSync(); return; }
    const g = p.fig;
    await F.addDoc(cCol('ledger'), Object.assign(who, {kind:'petty', opening:true, amount:0, tally:true, date:p.day, open:g.open, topups:g.top, spent:g.spent, counted:g.close, note:p.f.note.trim(), ackBy:cloud.uid, ackName:me || who.by, ackAt:now}));
    return ptDone('Petty cash tally acknowledged ✓');
  } catch(e){ p.busy = false; if (pt === p){ ptSync(); $('#ptErr').textContent = 'Could not save: ' + errText(e); } else info('Could not save: ' + errText(e)); }
}
async function ptDelete(){
  if (pt.busy) return;
  if (!pt.ask){ pt.ask = true; $('#ptBox [data-ptdel]').textContent = 'Confirm delete'; return; }
  pt.busy = true; ptSync();
  try { await auditDelete('ledger', pt.x.id); return ptDone('Entry deleted. A copy is in the audit log.'); }
  catch(e){ if (pt){ pt.busy = false; ptSync(); $('#ptErr').textContent = 'Could not delete: ' + errText(e); } }
}
$('#ptOv').addEventListener('click', e => {
  if (!pt) return; const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.ptx !== undefined) return ptClose();
  if (t.dataset.ptdel !== undefined) return ptDelete();
});
['input', 'change'].forEach(ev => $('#ptOv').addEventListener(ev, e => {
  if (!pt) return; const t = e.target, d = t.dataset;
  if (d.ptcounted !== undefined){ pt.counted = t.checked; return ptSync(); }
  if (d.ptf){ if (d.ptf === 'amount') t.value = t.value.replace(/[^\d.,]/g, ''); pt.f[d.ptf] = t.value; ptSync(); }
}));
$('#ptOv').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); if (pt) ptSave(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && pt && !e.target.closest('dialog')){ e.stopPropagation(); ptClose(); } }, true);
$('#clBody').addEventListener('click', e => {
  const b = e.target.closest('[data-pt],[data-pted],[data-ptshow]'); if (!b || b.closest('.htabs')) return;     // patient-record tabs also carry data-pt
  if (b.dataset.ptshow){ cl.acc.ptShow = b.dataset.ptshow; return renderClinic(); }
  if (b.dataset.pted){ const x = ptAll().find(y => y.id === b.dataset.pted); if (x && isOwner()) ptOpen(x.kind === 'petty' ? 'top' : 'spend', x); return; }
  if (b.dataset.pt === 'fix' ? isOwner() : ptCanAdd()) ptOpen(b.dataset.pt, null, b.dataset.ptday);
});

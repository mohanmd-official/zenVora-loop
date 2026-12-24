/* ---------- Petty cash: one purse, counted in notes ----------
   Ledger entries (never the main drawer): top-up {kind:'petty', den}, spend {kind:'pettyspend', den (given), back (change back)} and a count of the
   purse {count, tally:true | fix:true}: a count sets the balance and the notes; its difference is saved as opening / adjust so it is never an expense.
   Reception (perm petty) tops up, spends and tallies; only the Owner / Account Manager edits or deletes (rules too). Entries before
   pettyStart() are history only. Entries without notes (older ones, change given at billing) make the notes unknown until the next count. */
const pettyStart = () => { const o = orgCtx() || {}; return ameta().pettyStart || (/abbi/i.test(o.orgId + ' ' + ((o.org || {}).name || '')) ? '2026-12-06' : ''); };
const ptIsCount = x => !!x.count;
const ptSort = L => L.slice().sort((x, y) => String(x.date).localeCompare(String(y.date)) || (x.at || 0) - (y.at || 0));
function pettyRun(L){
  const from = pettyStart(), R = {bal:0, n:{}, known:true, diff:{}};
  ptSort(L).filter(x => (x.date || '') >= from).forEach(x => {
    if (ptIsCount(x)){ const t = denSum(x.count); R.diff[x.id] = t - Math.round(R.bal); R.bal = t; R.n = Object.assign({}, x.count); R.known = true; return; }
    const s = x.kind === 'petty' ? 1 : -1, amt = +x.amount || 0; R.bal = r2(R.bal + s * amt);
    if (x.den) DENOMS.forEach(v => { R.n[v] = (+R.n[v] || 0) + s * ((+x.den[v] || 0) - (+(x.back || {})[v] || 0)); });
    else if (amt) R.known = false;
  });
  return R;
}
const ptAll = () => { const d = cl.acc.d || {}; return (d.pin || []).concat(d.pout || []); };
const ptCanAdd = () => canW('petty') || canW('accounts');
const denTxt = c => DENOMS.filter(v => +(c || {})[v]).map(v => `₹${v} × ${+c[v]}`).join(', ');
const PT_SRC = {drawer:'Main cash drawer', bank:'Bank'};

function accPetty(){
  const a = cl.acc, admin = isOwner(), R = pettyRun(ptAll()), add = ptCanAdd(), show = a.ptShow || 'all';
  const kindOf = x => ptIsCount(x) ? 'count' : x.kind === 'petty' ? 'top' : 'spend';
  const L = ptSort(ptAll().filter(x => (x.date || '').slice(0, 7) === a.month && (show === 'all' || kindOf(x) === show))).reverse();
  const t = ptSort(ptAll().filter(x => x.tally && x.date === todayKey)).pop(), td = t ? R.diff[t.id] || 0 : 0;
  const chips = R.known ? DENOMS.filter(v => R.n[v] > 0).map(v => `<span class="pt-chip"><b>₹${v}</b> × ${R.n[v]}</span>`).join('') : '<span class="stat">Notes not counted yet. Do the daily tally once.</span>';
  const what = x => ptIsCount(x) ? x.fix ? 'Cash in purse edited' : 'Tally · ' + (!R.diff[x.id] ? 'matched' : R.diff[x.id] < 0 ? 'missing' : 'extra') : x.kind === 'petty' ? x.opening ? 'Opening' : 'Top-up' : x.change ? 'Change to a patient' : x.adjust ? 'Count correction' : esc(x.note || 'Spend');
  const notes = x => ptIsCount(x) ? esc(x.note || denTxt(x.count)) : x.kind === 'petty' ? [denTxt(x.den), esc(x.note || '')].filter(Boolean).join(' · ') : x.change || x.adjust ? esc(x.note || '') : x.den ? 'Gave ' + denTxt(x.den) + (denSum(x.back) ? ' · change ' + denTxt(x.back) : '') : '';
  const amt = x => ptIsCount(x) ? R.diff[x.id] || 0 : (x.kind === 'petty' ? 1 : -1) * (+x.amount || 0);
  const who = x => esc(x.byName || (x.by || '').split('@')[0]);
  return `<div class="pt-card"><div class="pt-top"><div><div class="stat">Cash in purse</div><div class="pt-balr"><div class="pt-bal">${inr2(R.bal)}</div>${admin ? '<button class="pt-ed" data-pt="fix">Edit cash in purse</button>' : ''}</div></div>
      ${add ? '<div class="pt-act"><button class="primary" data-pt="spend">Add spend</button><button data-pt="top">Top up</button><button data-pt="tally">Daily tally</button></div>' : ''}</div>
    <div class="pt-notes"><div>${chips}</div><b class="${t && !td ? 'ok' : 'wait'}">${t ? 'Tallied today' + (td ? ` · ${inr(Math.abs(td))} ${td < 0 ? 'missing' : 'extra'}` : '') : 'Not tallied today'}</b></div></div>
    <div class="pt-card pt-list"><div class="pt-tabs">${[['all', 'All'], ['top', 'Top-ups'], ['spend', 'Spent'], ['days', 'Daily tally']].map(([k, l]) => `<button data-ptshow="${k}" aria-pressed="${show === k}">${l}</button>`).join('')}</div>
      ${show === 'days' ? ptDays(R, add) : L.map(x => { const n = amt(x); return `<div class="pt-row" data-led="${esc(x.id)}"><span class="stat">${esc(parseDay(x.date).toLocaleDateString([], {day:'numeric', month:'short'}))}</span><b>${what(x)}</b><span class="stat nt">${notes(x)}</span>
        <span class="stat by">${who(x)}${x.editedName ? `<br>Edited by ${esc(x.editedName)}` : ''}</span><b class="am${n > 0 ? ' in' : ''}">${n ? (n > 0 ? '+' : '−') + inr2(Math.abs(n)) : ''}</b><span class="ac">${admin && !ptIsCount(x) && !x.change ? `<button class="pt-ed" data-pted="${esc(x.id)}">Edit</button>` : ''}</span></div>`; }).join('') || '<p class="stat">No entries this month.</p>'}</div>`;
}

// one line a day: Tallied / Not tallied (today and yesterday can be counted)
const ptRunTo = k => pettyRun(ptAll().filter(x => (x.date || '') <= k));
function ptDays(R, add){
  const a = cl.acc, all = ptSort(ptAll()), m0 = a.month + '-01', st = pettyStart() || (all[0] || {}).date || todayKey, from = st > m0 ? st : m0, to = mEnd(a.month) < todayKey ? mEnd(a.month) : todayKey;
  return days(from, to).reverse().map(k => { const t = all.filter(x => x.tally && x.date === k).pop(), n = t ? R.diff[t.id] || 0 : 0;
    return `<div class="pt-row day"><span class="stat">${esc(parseDay(k).toLocaleDateString([], {day:'numeric', month:'short'}))}</span><span><span class="upill ${!t ? 'gone' : n ? 'pend' : 'on'}">${!t ? 'Not tallied' : 'Tallied'}</span></span>
      <span class="stat nt">${t ? n ? `${inr(Math.abs(n))} ${n < 0 ? 'missing' : 'extra'}${t.note ? ' · ' + esc(t.note) : ''}` : 'Matched' : ''}</span><span class="stat by">${t ? esc(t.byName || (t.by || '').split('@')[0]) : ''}</span>
      <b class="am">${inr(t ? t.counted : ptRunTo(k).bal)}</b><span class="ac">${add && k >= shiftDay(todayKey, -1) && (!t || k === todayKey) ? `<button class="pt-ed" data-pt="tally" data-ptday="${k}">${t ? 'Redo' : 'Tally'}</button>` : ''}</span></div>`; }).join('') || '<p class="stat">Nothing to tally this month.</p>';
}

/* ----- the form: top-up, spend, daily tally, edit cash in purse ----- */
let pt = null;                                            // {m:'top'|'spend'|'tally'|'fix', x (entry being edited), give, back, side, ask, busy}
function ptOpen(m, x, day){
  const R = m === 'tally' ? ptRunTo(day || todayKey) : pettyRun(ptAll());
  pt = {m, x:x || null, day:day || todayKey, side:'give', ask:false, busy:false, R, give:Object.assign({}, x ? x.den : m === 'fix' && R.known ? R.n : {}), back:Object.assign({}, x ? x.back : {}),
    f:{date:x ? x.date : todayKey, amount:x ? String(x.amount || '') : '', src:x ? x.source || 'drawer' : 'drawer', note:x ? x.note || '' : ''}};
  DENOMS.forEach(v => { if (!(pt.give[v] > 0)) delete pt.give[v]; });
  ptPaint(); $('#ptOv').classList.add('on');
}
function ptClose(){ pt = null; $('#ptOv').classList.remove('on'); $('#ptBox').innerHTML = ''; }
const ptSide = () => pt.m === 'spend' ? pt.side : 'give';
// how many of a note are in the purse (an edited spend's own notes count as back in it); null when the notes are unknown
const ptHave = v => !pt.R.known ? null : Math.max(0, (+pt.R.n[v] || 0) + (pt.x && pt.m === 'spend' ? (+(pt.x.den || {})[v] || 0) - (+(pt.x.back || {})[v] || 0) : 0));
// an entry from before the latest count (or before the fresh start) no longer moves today's notes: don't limit it by them
const ptPast = () => { if (!pt.x) return false; const L = ptSort(ptAll()), i = L.findIndex(y => y.id === pt.x.id); return pt.x.date < pettyStart() || L.slice(i + 1).some(ptIsCount); };
const ptLater = () => ptAll().filter(x => !ptIsCount(x) && (x.date || '') > pt.day);      // money moved after the day being tallied
const ptEntry = () => pt.m === 'top' ? {kind:'petty', date:pt.f.date, amount:parseAmt(pt.f.amount) || 0, source:pt.f.src, note:pt.f.note.trim(), den:Object.assign({}, pt.give)}
  : {kind:'pettyspend', date:pt.f.date, amount:parseAmt(pt.f.amount) || 0, note:pt.f.note.trim(), den:Object.assign({}, pt.give), back:Object.assign({}, pt.back)};
function ptCheck(){
  const g = denSum(pt.give), b = denSum(pt.back), note = pt.f.note.trim(), money = pt.m === 'top' || pt.m === 'spend', total = pt.m === 'spend' ? g - b : g;
  const want = money ? Math.round(parseAmt(pt.f.amount) || 0) : pt.m === 'fix' ? total : Math.round(pt.R.bal);
  const old = money && pt.x && !pt.x.den && !g && !b;                             // an older entry without notes may stay without them
  const match = total === want && (!money || want > 0), started = g > 0 || b > 0 || (money && want > 0);
  let lack = '';
  if (money && (match || (old && want > 0))){
    const e = ptEntry(); if (old){ delete e.den; delete e.back; }
    const N = pettyRun(pt.x ? ptAll().map(x => x.id === pt.x.id ? Object.assign({id:x.id, at:x.at}, e) : x) : ptAll().concat([Object.assign({id:'new', at:Date.now()}, e)]));
    const neg = N.known ? DENOMS.filter(v => N.n[v] < 0) : [];
    lack = !pt.f.date || pt.f.date > todayKey ? 'Pick a date up to today.' : Math.round(N.bal) < 0 && N.bal < pt.R.bal ? (pt.x ? 'The purse would go below ₹0.' : `Only ${inr2(Math.max(0, pt.R.bal))} in the purse.`)
      : neg.length ? `Not enough ${neg.map(v => '₹' + v).join(', ')} in the purse.` : '';
  }
  const diff = g - Math.round(pt.R.bal), ready = !lack && !pt.busy && (pt.m === 'fix' ? true : pt.m === 'tally' ? match || !!note : (match || (old && want > 0)) && (pt.m !== 'spend' || !!note));
  return {g, b, total, want, match, started, lack, diff, ready, old};
}
function ptPaint(){
  const title = pt.m === 'top' ? pt.x ? 'Edit top-up' : 'Top up' : pt.m === 'spend' ? pt.x ? 'Edit spend' : 'Add spend' : pt.m === 'tally' ? 'Daily tally' + (pt.day !== todayKey ? ' · ' + esc(fmtShort(pt.day)) : '') : 'Edit cash in purse', f = pt.f, k = ptSide(), srcs = Object.entries(PT_SRC);
  if (!PT_SRC[f.src]) srcs.push([f.src, 'Other']);                                // older top-ups only
  const amount = `<label>Amount (₹)<input data-ptf="amount" inputmode="decimal" value="${esc(f.amount)}"></label>`, text = l => `<label>${l}<input data-ptf="note" value="${esc(f.note)}"></label>`;
  $('#ptBox').innerHTML = `<form id="ptForm" class="pt-form" novalidate><div class="pt-h"><h2>${title}</h2><b id="ptTotal" aria-live="polite"></b></div>
    ${pt.x ? `<label>Date<input type="date" data-ptf="date" value="${esc(f.date)}" max="${todayKey}"></label>` : ''}
    ${pt.m === 'spend' ? `<div class="pt-f">${amount}${text('Spent on')}</div><div class="seg"><button type="button" data-ptside="give" class="${k === 'give' ? 'on' : ''}" aria-pressed="${k === 'give'}">Given <span id="ptGive"></span></button><button type="button" data-ptside="back" class="${k === 'back' ? 'on' : ''}" aria-pressed="${k === 'back'}">Change back <span id="ptBack"></span></button></div>` : ''}
    ${pt.m === 'top' ? `<div class="pt-f">${amount}<label>Taken from<select data-ptf="src">${srcs.map(([v, l]) => `<option value="${esc(v)}"${v === f.src ? ' selected' : ''}>${l}</option>`).join('')}</select></label>${text('Note')}</div>` : ''}
    <div class="pt-grid">${DENOMS.map(v => { const h = pt.m === 'tally' || (pt.m === 'spend' && k === 'give' && !ptPast()) ? ptHave(v) : null;
      return `<div class="pt-den"><span><b>₹${v}</b>${h == null ? '' : ` <small data-pth="${v}">of ${h}</small>`}</span><button type="button" data-ptd="${v}" data-by="-1" aria-label="One less ₹${v}">−</button><input inputmode="numeric" data-ptn="${v}" aria-label="Number of ₹${v}" value="${+pt[k][v] || 0}"><button type="button" data-ptd="${v}" data-by="1" aria-label="One more ₹${v}">+</button></div>`; }).join('')}</div>
    ${pt.m === 'tally' || pt.m === 'fix' ? `<div class="pt-diff" id="ptDiff"><span>${pt.m === 'fix' ? 'As per the entries' : pt.day !== todayKey ? 'Should have been in purse at close of ' + esc(fmtDM(pt.day)) : 'Should be in purse'} ${inr2(pt.R.bal)}</span><b></b></div><div id="ptWhy">${text(pt.m === 'fix' ? 'Reason (optional)' : 'Reason for the difference')}</div>` : ''}
    ${pt.m === 'tally' && ptLater().length ? `<p class="stat">Enter the notes as they were at the end of ${esc(fmtShort(pt.day))}. ${ptLater().length} later ${ptLater().length === 1 ? 'entry' : 'entries'} (${inr2(ptLater().reduce((s, x) => s + (+x.amount || 0), 0))}) ${ptLater().length === 1 ? 'is' : 'are'} not part of this count.</p>` : ''}
    <div class="pt-err" id="ptErr" role="alert"></div>
    <div class="pt-foot">${pt.m === 'fix' ? '<button type="button" class="pt-del" data-ptzero>Set to ₹0</button>' : ''}${pt.x ? `<button type="button" class="pt-del" data-ptdel>${pt.ask ? 'Confirm delete' : 'Delete'}</button>` : ''}<span class="sp"></span><button type="button" class="ghost" data-ptx>Cancel</button><button class="primary" type="submit" id="ptSave">Save</button></div></form>`;
  ptSync();
}
function ptSync(){
  const c = ptCheck(), T = $('#ptTotal'), money = pt.m === 'top' || pt.m === 'spend';
  T.textContent = pt.m === 'fix' ? inr(c.total) : c.match ? inr(c.total) + ' ✓' : inr(Math.max(0, c.total)) + (c.want ? ' of ' + (money ? inr2(parseAmt(pt.f.amount)) : inr(c.want)) : '');
  T.className = pt.m === 'fix' ? '' : c.match ? 'ok' : c.started && !c.old ? 'bad' : '';
  if ($('#ptGive')){ $('#ptGive').textContent = inr(c.g); $('#ptBack').textContent = inr(c.b); }
  if (!money){
    const D = $('#ptDiff'), none = !c.g && Math.round(pt.R.bal) > 0 && pt.m === 'tally';
    D.className = 'pt-diff ' + (none ? '' : c.diff ? 'warn' : 'ok'); D.lastElementChild.textContent = none ? 'Count the notes' : c.diff ? `${inr(Math.abs(c.diff))} ${c.diff < 0 ? 'missing' : 'extra'}` : 'Matched';
    $('#ptWhy').hidden = pt.m === 'tally' && !c.diff;
    document.querySelectorAll('#ptBox [data-pth]').forEach(s => s.classList.toggle('off', c.g > 0 && (+pt.give[s.dataset.pth] || 0) !== ptHave(s.dataset.pth)));
  }
  $('#ptErr').textContent = c.lack; $('#ptSave').disabled = !c.ready;
}
function ptSet(v, n){
  const k = ptSide(), max = pt.m === 'spend' && k === 'give' && !ptPast() ? ptHave(v) : null;
  n = Math.max(0, Math.floor(+n || 0)); if (max != null) n = Math.min(n, max);
  if (n) pt[k][v] = n; else delete pt[k][v];
  ptSync(); return n;
}
function ptDone(msg){ ptClose(); info(msg); cl.acc.key = ''; cl.clear = true; renderClinic(); clinicSync(true); }
async function ptSave(){
  const c = ptCheck(); if (!c.ready) return;
  const {F} = cloud, me = fullName(orgCtx().me) || '', now = Date.now(), who = {at:now, by:cloud.user.email || '', byName:me, mode:'cash'};
  if (pt.m === 'tally' && ptLater().length && !confirm(`Is this what was in the purse at the END of ${fmtLong(pt.day)}? Money spent or added since then must not be in this count.`)) return;
  pt.busy = true; ptSync();
  try {
    if (pt.m === 'top' || pt.m === 'spend'){
      const e = ptEntry();
      if (pt.x){
        if (c.old){ delete e.den; delete e.back; }
        const was = {}; Object.keys(e).forEach(k => { const o = pt.x[k] === undefined ? null : pt.x[k]; if (stable(o) !== stable(e[k])) was[k] = {from:o, to:e[k]}; });
        await F.updateDoc(cDoc('ledger', pt.x.id), Object.assign(e, {editedName:me, editedAt:now}, withHist(pt.x, was)));
        return ptDone('Entry updated.');
      }
      const m = pt.m; await F.addDoc(cCol('ledger'), Object.assign(who, e)); return ptDone(m === 'top' ? 'Topped up.' : 'Spend added.');
    }
    const x = Object.assign(who, {date:pt.day, count:Object.assign({}, pt.give), counted:c.g, note:pt.m === 'fix' || c.diff ? pt.f.note.trim() : ''}, pt.m === 'fix' ? {fix:true} : {tally:true},
      c.diff < 0 ? {kind:'pettyspend', adjust:true, amount:-c.diff} : {kind:'petty', opening:true, amount:c.diff});
    const msg = pt.m === 'fix' ? `Cash in purse is now ${inr(c.g)}.` : c.diff ? `Tally saved: ${inr(Math.abs(c.diff))} ${c.diff < 0 ? 'missing' : 'extra'}.` : 'Tally matched.';
    await F.addDoc(cCol('ledger'), x); return ptDone(msg);
  } catch(e){ if (pt){ pt.busy = false; ptSync(); $('#ptErr').textContent = 'Could not save: ' + errText(e); } }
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
  if (t.dataset.ptzero !== undefined){ pt.give = {}; return ptPaint(); }
  if (t.dataset.ptside){ pt.side = t.dataset.ptside; return ptPaint(); }
  if (t.dataset.ptd){ const v = t.dataset.ptd; $(`#ptBox [data-ptn="${v}"]`).value = ptSet(v, (+pt[ptSide()][v] || 0) + +t.dataset.by); }
});
$('#ptOv').addEventListener('input', e => {
  if (!pt) return; const t = e.target, d = t.dataset;
  if (d.ptn){ const n = ptSet(d.ptn, t.value.replace(/\D/g, '')); if (t.value !== '') t.value = n; return; }
  if (d.ptf){ if (d.ptf === 'amount') t.value = t.value.replace(/[^\d.,]/g, ''); pt.f[d.ptf] = t.value; ptSync(); }
});
$('#ptOv').addEventListener('focusin', e => { if (e.target.dataset.ptn) e.target.select(); });
$('#ptOv').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); if (pt) ptSave(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && pt){ e.stopPropagation(); ptClose(); } }, true);
$('#clBody').addEventListener('click', e => {
  const b = e.target.closest('[data-pt],[data-pted],[data-ptshow]'); if (!b || b.closest('.htabs')) return;     // patient-record tabs also carry data-pt
  if (b.dataset.ptshow){ cl.acc.ptShow = b.dataset.ptshow; return renderClinic(); }
  if (b.dataset.pted){ const x = ptAll().find(y => y.id === b.dataset.pted); if (x && isOwner()) ptOpen(x.kind === 'petty' ? 'top' : 'spend', x); return; }
  if (b.dataset.pt === 'fix' ? isOwner() : ptCanAdd()) ptOpen(b.dataset.pt, null, b.dataset.ptday);
});

/* ---------- events ---------- */
// a page in the Clinic menu (left "Features" menu, or the row of pages on a phone)
function clGoSec(k){ cl.sec = k; if (cl.sec === 'setup') cl.members = null; if (cl.sec === 'assists') cl.asKey = ''; if (cl.sec === 'patients' && cl.pid){ cl.pUnsub.forEach(u => { try { u(); } catch(_){} }); cl.pUnsub = []; cl.pid = null; } cl.newP = false;
  if (state.settings.view !== 'clinic') setView('clinic'); else renderClinic(); }
/* type-to-search for long dropdowns (treatments, medicines): the select stays (hidden) and is set from the typed name */
let srchN = 0;
function enhanceSrch(sel){
  if (sel._srch) return; sel._srch = true;
  const id = 'srchdl' + (++srchN), inp = document.createElement('input'), dl = document.createElement('datalist'), ph = sel.options[0] && !sel.options[0].value ? sel.options[0].text.replace(/—/g, '').trim() : '';
  inp.className = 'srchin'; inp.setAttribute('list', id); inp.autocomplete = 'off'; inp.placeholder = '🔍 ' + (ph || 'Type to search…'); dl.id = id;
  const fill = () => { dl.innerHTML = [...sel.options].filter(o => o.value).map(o => `<option value="${esc(o.text)}"></option>`).join(''); };
  fill(); if (sel.value && sel.selectedOptions[0]) inp.value = sel.selectedOptions[0].text;
  sel.hidden = true; sel.after(inp, dl);
  // the selection always matches the text: an exact name (typed or tapped in the list) picks, anything else picks nothing. Enter picks the first match.
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase(), cur = sel.selectedOptions[0];
    const full = x => !!q && (x.text.toLowerCase() === q || String(x.dataset.name || '').toLowerCase() === q);
    const o = cur && cur.value && full(cur) ? cur : [...sel.options].find(x => x.value && full(x)), nv = o ? o.value : '';
    if (sel.value !== nv){ sel.value = nv; sel.dispatchEvent(new Event('change', {bubbles:true})); sel.dispatchEvent(new Event('input', {bubbles:true})); }
    inp.classList.toggle('bad', !!q && !o);
  });
  inp.addEventListener('blur', () => { if (sel.value && sel.selectedOptions[0]) { inp.value = sel.selectedOptions[0].text; inp.classList.remove('bad'); } });
  inp.addEventListener('focus', () => { inp.select();
    const r = sel.closest('.srowf'); if (r && sel.value) r._was = {v:sel.value, cost:r.querySelector('[data-sf="cost"]').value}; });   // picking the same treatment again keeps its cost
  // Enter picks the first match; it never submits the whole form
  inp.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); e.stopPropagation();
    const q = inp.value.trim().toLowerCase(), opts = [...sel.options].filter(o => o.value);
    const o = sel.value ? sel.selectedOptions[0] : q ? opts.find(x => x.text.toLowerCase().startsWith(q)) || opts.find(x => x.text.toLowerCase().includes(q)) : null; if (!o) return;
    const changed = sel.value !== o.value; sel.value = o.value; inp.value = o.text; inp.classList.remove('bad');
    if (changed){ sel.dispatchEvent(new Event('change', {bubbles:true})); sel.dispatchEvent(new Event('input', {bubbles:true})); }
  });
  sel.addEventListener('change', () => { if (sel.value) (sel.closest('[data-mr],[data-sr]') || sel.parentElement).querySelectorAll('.mr-err').forEach(x => x.remove());
    if (document.activeElement !== inp && sel.selectedOptions[0]) { inp.value = sel.value ? sel.selectedOptions[0].text : ''; inp.classList.remove('bad'); } });
}
// a search box whose text is not a picked item blocks the save, with a message on its row (an exact name is taken). A new empty row is left out.
const PICK_TREATMENT = 'Pick the treatment from the list, or add it in Clinic setup → Treatment pricing.';
const PICK_MEDICINE = 'Pick the medicine from the list, or add it in Clinic setup → Medicine pricing.';
function srchUnpicked(sel, msg, saved){
  const host = sel.closest('[data-mr],[data-sr]') || sel.parentElement, inp = sel.parentElement.querySelector('input.srchin'), typed = ((inp || {}).value || '').trim();
  host.querySelectorAll('.mr-err').forEach(x => x.remove());
  if (sel.value || (!typed && !saved)) return false;
  const o = typed && [...sel.options].find(x => x.value && [x.text, x.dataset.name || ''].some(n => n.trim().toLowerCase() === typed.toLowerCase()));
  if (o){ sel.value = o.value; inp.value = o.text; inp.classList.remove('bad');
    const cost = host.querySelector('[data-sf="cost"]'); if (cost && !cost.value.trim()) cost.value = +o.dataset.cost || 0;
    if (host.matches('[data-mr]')) medCalc(host);
    return false; }
  const main = host.querySelector('.sr-main'), html = `<div class="mr-err" role="alert">${esc(msg)}</div>`;
  if (main) main.insertAdjacentHTML('afterend', html); else host.insertAdjacentHTML('beforeend', html);
  if (inp){ inp.classList.add('bad'); inp.focus(); }
  info(msg); return true;
}
new MutationObserver(() => document.querySelectorAll('select.srch').forEach(enhanceSrch)).observe(document.body, {childList:true, subtree:true});

/* tooth chart (FDI numbering): click teeth to pick them; the treatment cost = price × number of teeth */
const TROWS = [[18, 17, 16, 15, 14, 13, 12, 11, '|', 21, 22, 23, 24, 25, 26, 27, 28], [48, 47, 46, 45, 44, 43, 42, 41, '|', 31, 32, 33, 34, 35, 36, 37, 38]];
const TROWS_KID = [[55, 54, 53, 52, 51, '|', 61, 62, 63, 64, 65], [85, 84, 83, 82, 81, '|', 71, 72, 73, 74, 75]];
const isTooth = n => /^[1-8][1-8]$/.test(String(n)) && (+String(n)[0] <= 4 ? +String(n)[1] <= 8 : +String(n)[1] <= 5);
const PEDO_L = 'ABCDE';                                   // primary teeth letters A (central incisor) … E (second molar)
const toothTok = t => { const m = /^([1-8])([a-e])$/i.exec(t); return m ? String(+m[1] <= 4 ? +m[1] + 4 : +m[1]) + (PEDO_L.indexOf(m[2].toUpperCase()) + 1) : t; };   // Dentee styles 6D / 2D (quadrant + letter) → FDI 64
const normTeeth = s => String(s || '').split(/[\s,;+&]+/).filter(Boolean).map(toothTok).join(', ');
const teethIn = s => String(s || '').split(/[\s,;+&]+/).map(toothTok).filter(isTooth);
const teethCount = s => { const n = teethIn(s).length; return n || 1; };
let toothFor = null;
function toothPop(inp){
  let pop = $('#toothPop'); if (!pop){ pop = document.createElement('div'); pop.id = 'toothPop'; document.body.append(pop);
    pop.addEventListener('mousedown', e => e.preventDefault());
    pop.addEventListener('click', e => { e.stopPropagation(); if (!toothFor) return; const b = e.target.closest('[data-tn]'), x = e.target.closest('[data-tx]');
      if (b){ const cur = teethIn(toothFor.value), n = b.dataset.tn, other = String(toothFor.value || '').split(/[\s,;+&]+/).filter(t => t && !isTooth(toothTok(t)));
        const next = cur.includes(n) ? cur.filter(t => t !== n) : cur.concat(n), order = TROWS.concat(TROWS_KID).flat().map(String);
        toothFor.value = next.sort((p, q) => order.indexOf(p) - order.indexOf(q)).concat(other).join(', '); toothFor.dispatchEvent(new Event('input', {bubbles:true})); drawTooth(); }
      if (x){ if (x.dataset.tx === 'adult' || x.dataset.tx === 'pedo'){ pop.dataset.kid = x.dataset.tx === 'pedo' ? '1' : ''; drawTooth(); } if (x.dataset.tx === 'clear'){ toothFor.value = ''; toothFor.dispatchEvent(new Event('input', {bubbles:true})); drawTooth(); } if (x.dataset.tx === 'done') closeTooth(); } });
  }
  toothFor = inp;
  { const cur = teethIn(inp.value), pid = cl.sum ? cl.sum.appt.patientId : cl.pid, pt = (cl.p && cl.p.id === pid ? cl.p : null) || (cl.allP || []).find(x => x.id === pid), age = pt ? parseInt(ageOf(pt)) : NaN;     // open on Pedo for primary teeth or a child under 12
    pop.dataset.kid = cur.length ? (cur.some(t => +t[0] >= 5) ? '1' : '') : (age < 12 ? '1' : ''); }
  drawTooth();
  const r = inp.getBoundingClientRect(), W = Math.min(560, innerWidth - 16);
  pop.style.width = W + 'px'; pop.style.left = Math.max(8, Math.min(r.left, innerWidth - W - 8)) + scrollX + 'px'; pop.style.top = (r.bottom + 6 + scrollY) + 'px'; pop.classList.add('on');
}
function drawTooth(){
  const pop = $('#toothPop'); if (!pop || !toothFor) return;
  const sel = teethIn(toothFor.value), rows = pop.dataset.kid ? TROWS_KID : TROWS;
  const kid = !!pop.dataset.kid, lab = n => kid ? `${n}<small>${PEDO_L[(n % 10) - 1]}</small>` : n;
  const row = (r, l) => `<div class="trow2${kid ? ' kid' : ''}"><span class="tlab">${l}</span>${r.map(n => n === '|' ? '<i class="tmid"></i>' : `<button type="button" data-tn="${n}" class="${sel.includes(String(n)) ? 'on' : ''}" title="${kid ? 'Primary ' + n + ' (' + Math.floor(n / 10) + PEDO_L[(n % 10) - 1] + ')' : 'Permanent ' + n}">${lab(n)}</button>`).join('')}</div>`;
  const other = sel.filter(t => (+t[0] >= 5) !== kid).length;
  pop.innerHTML = `<div class="tph"><div class="seg mini"><button type="button" data-tx="adult" class="${kid ? '' : 'on'}">Adult (permanent)</button><button type="button" data-tx="pedo" class="${kid ? 'on' : ''}">Pedo (primary)</button></div>
    <span class="stat">${sel.length ? sel.length + (sel.length > 1 ? ' teeth' : ' tooth') + ' · cost × ' + sel.length + (other ? ` (${other} on the ${kid ? 'Adult' : 'Pedo'} chart)` : '') : 'FDI numbers · patient\'s right ← → left'}</span><span class="sp"></span>
    <button type="button" data-tx="clear">Clear</button><button type="button" class="primary" data-tx="done">Done</button></div>
    ${row(rows[0], 'Upper')}${row(rows[1], 'Lower')}
    ${kid ? '<div class="stat" style="margin-top:4px">Primary teeth: 55–51 · 61–65 (upper), 85–81 · 71–75 (lower); the letter is the old style (A = central incisor … E = 2nd molar), e.g. 64 = 6D.</div>' : ''}`;
}
function closeTooth(){ const pop = $('#toothPop'); if (pop) pop.classList.remove('on'); toothFor = null; }
document.addEventListener('focusin', e => { if (toothFor && e.target !== toothFor && !(e.target.closest && e.target.closest('#toothPop'))) closeTooth(); });
document.addEventListener('click', e => { if (e.target.matches && e.target.matches('input[data-teeth]')){ if (toothFor !== e.target) toothPop(e.target); return; } if (toothFor && !e.target.closest('#toothPop')) closeTooth(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && toothFor){ closeTooth(); e.stopImmediatePropagation(); } });     // Esc on the tooth chart closes only the chart
addEventListener('scroll', () => { if (!toothFor) return; const pop = $('#toothPop'), r = toothFor.getBoundingClientRect(); pop.style.top = (r.bottom + 6 + scrollY) + 'px'; }, true);
function toothCost(el){                 // price of the chosen treatment × number of teeth
  const row = el.closest('.srowf');
  if (row){ const o = row.querySelector('[data-sf="type"]').selectedOptions[0], c = row.querySelector('[data-sf="cost"]'), n = teethCount(row.querySelector('[data-sf="tooth"]').value);
    if (o && o.value && c){ c.value = (+o.dataset.cost || 0) * n; c.title = n > 1 ? `${inr(+o.dataset.cost || 0)} × ${n} teeth` : ''; } return; }
  if (el.closest('#clTForm')){ const o = $('#tfType').selectedOptions[0]; if (o && o.value) $('#tfCost').value = (+o.dataset.cost || 0) * teethCount($('#tfTooth').value); }
}
document.addEventListener('input', e => { if (e.target.matches && e.target.matches('input[data-teeth]')) toothCost(e.target); });
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-sf="type"],#tfType')) setTimeout(() => { toothCost(e.target);
  const r = e.target.closest('.srowf'); if (r && r._was && r._was.v === e.target.value) r.querySelector('[data-sf="cost"]').value = r._was.cost; }, 0); });

/* reschedule by dragging an appointment tile (mouse, pen or touch) to another time slot (day view) or another day (week view) */
{ let D = null;
  const clb = $('#clBody'), target = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest('#clBody [data-slot], #clBody [data-drop], #clBody [data-dday]'); };
  const clear = () => document.querySelectorAll('.dropok,.achip.dragging,.ap-line.dragging').forEach(x => x.classList.remove('dropok', 'dragging'));
  clb.addEventListener('pointerdown', e => { if (e.button !== 0) return; const c = e.target.closest('.achip[data-drag], .ap-line[data-drag]'); if (!c) return; D = {id:c.dataset.appt, c, x:e.clientX, y:e.clientY, on:false}; });
  document.addEventListener('pointermove', e => {
    if (!D) return;
    if (!D.on){ if (Math.hypot(e.clientX - D.x, e.clientY - D.y) < 6) return;
      D.on = true; window.__apDrag = true; D.c.classList.add('dragging'); const g = D.c.cloneNode(true); g.classList.add('dragghost'); g.classList.remove('dragging'); g.style.width = D.c.offsetWidth + 'px'; document.body.append(g); D.g = g;
      try { D.c.setPointerCapture(e.pointerId); } catch(_){} }
    e.preventDefault(); D.g.style.left = (e.clientX + 8) + 'px'; D.g.style.top = (e.clientY + 8) + 'px';
    const t = target(e.clientX, e.clientY); document.querySelectorAll('.dropok').forEach(x => x !== t && x.classList.remove('dropok')); if (t) t.classList.add('dropok');
    if (!D.sc){ let el = D.c.parentElement; while (el && el !== document.body && !(/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement; D.sc = el && el !== document.body ? el : document.scrollingElement; }
    const r = D.sc === document.scrollingElement ? {top:0, bottom:innerHeight} : D.sc.getBoundingClientRect();
    if (e.clientY < r.top + 60) D.sc.scrollTop -= 14; else if (e.clientY > r.bottom - 50) D.sc.scrollTop += 14;     // scroll while dragging near the edge
  });
  const end = async e => {
    if (!D) return; const d = D; D = null;
    if (!d.on) return; if (d.g) d.g.remove(); window.__apDrag = false;
    const blockClick = ev => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', blockClick, {capture:true, once:true}); setTimeout(() => document.removeEventListener('click', blockClick, true), 300);
    const t = e.type === 'pointerup' ? target(e.clientX, e.clientY) : null; clear();
    const a = (cl.appts || []).find(x => x.id === d.id); if (!t || !a) return renderClinic();
    const time = t.dataset.slot || t.dataset.drop || a.time, date = t.dataset.dday || a.date;
    if (time === a.time && date === a.date) return renderClinic();
    if (date < todayKey) { info("Appointments can't be moved into the past."); return renderClinic(); }
    const clash = apClash((cl.appts || []).filter(x => x.date === date), a.doctorId, time, a.duration, d.id);     // by length, like booking
    if (clash && !await askDlg({title:'Move anyway?', text:`${dName(a.doctorId)} already has ${clash.patientName} at ${hm12(time)}.`, ok:'Move anyway'})) return renderClinic();
    const upd = {date, time, movedFrom:a.date + ' ' + a.time, movedAt:Date.now()}; if (a.status === 'missed'){ Object.assign(upd, {status:'scheduled', autoMissed:false}); autoMissed.delete(a.id); }
    try { await cloud.F.updateDoc(cDoc('appointments', d.id), upd); Object.assign(a, upd); info(`${a.patientName} moved to ${date === todayKey ? 'today' : fmtShort(date)} ${hm12(time)}.`); }
    catch(err){ info('Could not move: ' + errText(err)); }
    renderClinic();
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  clb.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('.achip[data-drag], .ap-line[data-drag]')) e.preventDefault(); });
}
$('#clBody').addEventListener('input', e => {
  const mr = e.target.closest('[data-mr]'); if (mr && e.target.matches('[data-mf]')){ medCalc(mr, e.target); const tt = $('#rxTot'); if (tt) tt.textContent = inr([...document.querySelectorAll('#rxMeds [data-mr]')].reduce((s, r) => s + parseInt((r.querySelector('b[data-mf="cost"]').textContent || '0').replace(/[^0-9]/g, '') || 0), 0)); }
  if (e.target.matches('[data-tlc]')) tallyCalc();
  if (e.target.matches('[data-ccost]')){ clearTimeout(e.target._t); e.target._t = setTimeout(() => consSaveCost(e.target), 700); }
  if (e.target.id === 'clQ'){ cl.q = e.target.value; clearTimeout(clQTimer); clQTimer = setTimeout(clDoSearch, 250); }
  if (e.target.id === 'pfDob' && $('#pfAge')){ const a = $('#pfAge'); a.disabled = !!e.target.value; a.value = ''; a.placeholder = e.target.value ? ageOf({dob:e.target.value}) : 'if DOB unknown'; }
});
/* Patient assists filters: a focused box (the dropdown just used, or the search box) used to hold back the redraw, so the
   list never changed. Apply the filter and redraw. */
function asFilterSet(t){ const f = cl.asst.f, k = t.dataset.asf; if (f[k] === t.value) return; f[k] = t.value; document.activeElement.blur(); renderClinic(); }
$('#clBody').addEventListener('change', async e => {
  if (e.target.matches && e.target.matches('[data-ccost]')){ clearTimeout(e.target._t); return consSaveCost(e.target, true); }
  const {F} = cloud, t = e.target;
  if (t.id === 'tfType'){ const o = t.selectedOptions[0]; $('#tfCost').value = o && o.value ? o.dataset.cost : ''; }
  if (t.matches('[data-dhf]')){ cl.dhF[t.dataset.dhf] = t.value; return renderClinic(); }
  if (t.matches('[data-asf]')) return asFilterSet(t);
  if (t.id === 'aPick' && t.value){ cl.aDate = t.value; t.blur(); renderClinic(); }
  if (t.id === 'clPSort'){ cl.psort = t.value; return renderClinic(); }
  if (t.id === 'aDocF'){ cl.aDoc = t.value; renderClinic(); }
  if (t.matches('[data-apdoc]')){ const id = t.dataset.apdoc, s = new Set(apDocs());   // doctor picker: "All doctors" clears the choice
    if (!id) s.clear(); else if (t.checked) s.add(id); else s.delete(id);
    cl.aDocs = [...s]; if (cl.aDocs.length === cl.doctors.filter(d => d.active !== false).length) cl.aDocs = []; t.blur(); return renderClinic(); }
  if (t.matches('[data-dcolor]')){ try { await F.updateDoc(cDoc('doctors', t.closest('[data-doc]').dataset.doc), {color:t.value}); info('Doctor colour saved.'); } catch(err){ info(errText(err)); } return; }
  if (t.id === 'vFilter'){ cl.acc.vf = t.value; renderClinic(); }
  if (['efFrom', 'efTo', 'efSrc', 'efCat', 'efMode', 'efSt'].includes(t.id)){ const f = cl.acc.ef = cl.acc.ef || {}, k = {efFrom:'from', efTo:'to', efSrc:'src', efCat:'cat', efMode:'mode', efSt:'st'}[t.id]; f[k] = t.value;
    if (f.from && f.to && f.from > f.to) [f.from, f.to] = [f.to, f.from];
    if ((k === 'from' || k === 'to') && f.from && f.to && (f.from.slice(0, 7) < mShift(cl.acc.month, -5) || f.to.slice(0, 7) > mShift(cl.acc.month, 1))){ cl.acc.month = f.to.slice(0, 7) > todayKey.slice(0, 7) ? todayKey.slice(0, 7) : f.to.slice(0, 7); cl.acc.key = ''; }
    cl.clear = true; document.activeElement.blur(); return renderClinic(); }
  if (t.id === 'vOnly'){ cl.acc.vonly = t.value; renderClinic(); }
  if (t.id === 'stLogo' && t.files[0]){ try { const logo = await logoFromFile(t.files[0]); await F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId), {logo}); info('Logo updated.'); } catch(err){ info(errText(err)); } return; }
  if (t.id === 'tfDoc'){ const dd = cl.doctors.find(x => x.id === t.value), f = $('#tfFeeWrap'); if (f) f.hidden = !(dd && dd.type === 'consultant'); }
  if (t.matches('[data-rpgroup]')){ const o = cl.rep; o.group = t.value;
    if (o.group === 'month' && o.from.slice(0, 7) === o.to.slice(0, 7)){ o.from = todayKey.slice(0, 4) + '-01-01'; o.to = todayKey; o.preset = ''; }
    if (o.group === 'year' && o.from.slice(0, 4) === o.to.slice(0, 4)){ o.from = (+todayKey.slice(0, 4) - 4) + '-01-01'; o.to = todayKey; o.preset = ''; }
    document.activeElement.blur(); return renderClinic(); }
  if (t.matches('[data-rpmode]')){ cl.rep.mode = t.value; document.activeElement.blur(); return renderClinic(); }
  if (t.matches('[data-rpdoc]')){ cl.rep.dfil = t.value; document.activeElement.blur(); return renderClinic(); }
  try {
    if (t.matches('[data-cmamt],[data-asrate],[data-asunit],[data-medprice],[data-tycost]') && isNaN(parseAmt(t.value))) return info('Enter a number, e.g. 6000 or 4500.50.');
    if (t.matches('[data-tst]')){ await F.updateDoc(cDoc('treatments', t.closest('[data-tid]').dataset.tid), {status:t.value}); accDirty(); }
    if (t.id === 'stDueDay'){ const v = Math.round(+t.value || 0); if (v < 1 || v > 28) return info('Pick a day from 1 to 28.'); const m = ameta(); m.dueDay = v; await saveAMeta(m); cl.ameta = Object.assign({}, cl.ameta || {}, {dueDay:v}); info(`Payments are now due by day ${v} of the next month.`); clinicSync(true); return renderClinic(); }
    if (t.matches('[data-cmamt]')){ const m = ameta(), c = m.commitments.find(x => x.id === t.closest('[data-cm]').dataset.cm); c.amount = parseAmt(t.value); await saveAMeta(m); info('Saved.'); }
    if (t.matches('[data-asrate]')){ const rates = Object.assign({}, cl.asRates || {}, {[t.closest('[data-asr]').dataset.asr]:parseAmt(t.value)});
      await F.setDoc(cDoc('assistPay', 'rates'), {rates}); cl.asRates = rates; cl.asKey = ''; info('Saved.'); document.activeElement.blur(); return renderClinic(); }
    if (t.matches('[data-asunit]')){ const d = cl.asst.d, id = 'e-' + t.closest('[data-as]').dataset.as, unit = parseAmt(t.value), x = {unit, amount:r2(unit * Math.max(1, +t.dataset.q || 1)), at:Date.now()};   // ₹ per tooth × teeth
      await F.setDoc(cDoc('assistPay', id), x); const r = (d.pay || []).find(p => p.id === id); if (r) Object.assign(r, x); else (d.pay = d.pay || []).push(Object.assign({id}, x)); cl.asst.incEdit = null; info('Saved.'); document.activeElement.blur(); return renderClinic(); }
    if (t.matches('[data-medprice]')){ await F.updateDoc(cDoc('medicines', t.closest('[data-med]').dataset.med), {price:parseAmt(t.value)}); info('Saved.'); }
    if (t.matches('[data-medunit]')){ await F.updateDoc(cDoc('medicines', t.closest('[data-med]').dataset.med), {unit:t.value}); info('Saved.'); }
    if (t.matches('[data-tyneed]')){ await F.updateDoc(cDoc('treatmentTypes', t.closest('[data-ty]').dataset.ty), {needsDoc:t.value}); info('Saved.'); clinicSync(true); }
    if (t.matches('[data-doclogin]')){ const dd = cl.doctors.find(x => x.id === t.closest('[data-doc]').dataset.doc); await F.updateDoc(cDoc('doctors', dd.id), {memberUid:t.value});
      const m = (cl.members || []).find(x => x.id === t.value);
      if (m && (dd.type === 'chief') && isOwner() && !(m.perms || {}).assistApprove){ await F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'members', m.id), {perms:Object.assign({}, m.perms || {}, {assistApprove:true})}); m.perms = Object.assign({}, m.perms, {assistApprove:true}); info(`Saved. ${fullName(m)} can now approve patient assists.`); }
      else info('Saved.'); }
    if (t.matches('[data-dtype]')){ await F.updateDoc(cDoc('doctors', t.closest('[data-doc]').dataset.doc), {type:t.value}); info('Saved.'); }
    if (t.matches('[data-tycost]')){ await F.updateDoc(cDoc('treatmentTypes', t.closest('[data-ty]').dataset.ty), {cost:parseAmt(t.value)}); info('Saved.'); }
  } catch(err){ info('Could not save: ' + errText(err)); }
});
$('#clBody').addEventListener('submit', e => { e.preventDefault(); once('form:' + e.target.id, () => clBodySubmit(e), e.submitter); });
async function clBodySubmit(e){
  const {F} = cloud, id = e.target.id, by = cloud.user.email || '';
  try {
    if (id === 'clPForm') return clSavePatient();
    if (id === 'clTForm'){
      if (srchUnpicked($('#tfType'), PICK_TREATMENT)) return;
      const ty = cl.types.find(t => t.id === $('#tfType').value); if (!ty) return info('Choose a treatment.');
      const doctorId = $('#tfDoc').value; if (!doctorId) return info('Choose the doctor who did this treatment.');
      if (['#tfCost', '#tfDisc', '#tfFee'].some(k => isNaN(parseAmt(($(k) || {}).value)))) return info('Enter cost, discount and fee as numbers, e.g. 6000 or 4500.50.');
      const cost = parseAmt($('#tfCost').value), discount = Math.min(cost, parseAmt($('#tfDisc').value));
      await F.addDoc(cCol('treatments'), {patientId:cl.pid, patientName:pName(cl.p), date:$('#tfDate').value || todayKey, typeId:ty.id, typeName:ty.name, tooth:$('#tfTooth').value.trim(),
        doctorId, doctorName:dName(doctorId), cost, discount, consultantFee:(cl.doctors.find(x => x.id === doctorId) || {}).type === 'consultant' ? parseAmt($('#tfFee').value) : 0, status:$('#tfStatus').value, notes:$('#tfNotes').value.trim(), createdAt:Date.now(), by}); accDirty();
      info(`${ty.name} added for ${dName(doctorId)}.`);
    }
    if (id === 'clPayForm'){
      const xs = await payBills('py', {p:cl.p, T:cl.pT, P:cl.pP, B:cl.pB}); cl.clear = true; cl.payPick = null;
      info(xs.map(x => `${inr2(x.amount)} on ${x.billNo} · ${x.receiptNo}`).join(' · ') + (xs.change ? ` · give back ${inr2(xs.change)} change` : '')); if (xs[0]) printReceipt(xs[0], {P:(cl.pP || []).filter(y => !xs.some(z => z.id === y.id)).concat(xs)});
    }
    if (id === 'clBillEdit'){ const b = (cl.pB || []).find(x => x.id === e.target.dataset.bill); if (!b) return; const d = await saveBillEdit(b); cl.billEdit = null; info(`${b.billNo} changed: ${d}`); return renderClinic(); }
    if (id === 'clPayEdit'){ const x = (cl.pP || []).find(y => y.id === e.target.dataset.pay); if (!x) return; const d = await savePayEdit(x); cl.payEdit = null; info(`${x.receiptNo} changed: ${d}`); return renderClinic(); }
    if (id === 'clPhForm') return clUploadPhotos();
    if (id === 'clRxForm') return saveRx();
    if (id === 'clAsForm') return asSubmit();
    if (id === 'clAsAdmin') return asAdminAdd();
    if (id === 'clAsEdit') return asAdminEdit(e.target.dataset.as);
    if (id.startsWith('acc')) return accSubmit(id, e.target);
    if (id === 'clDocForm2') return clUploadDocs();
    if (id === 'clDocForm'){
      const name = $('#dcName').value.trim(); if (!name) return info('Enter the doctor\'s name.');
      await F.addDoc(cCol('doctors'), {name, type:$('#dcType').value, specialty:$('#dcSpec').value.trim(), phone:$('#dcPhone').value.trim(), active:true, createdAt:Date.now()});
      info(`${name} added.`);
    }
    if (id === 'clMedForm'){
      const name = $('#mdName').value.trim(); if (!name) return info('Enter the medicine name.');
      if ((cl.meds || []).some(m => m.name.toLowerCase() === name.toLowerCase())) return info('That medicine is already in the list.');
      await F.addDoc(cCol('medicines'), {name, price:parseAmt($('#mdPrice').value) || 0, unit:$('#mdUnit').value, active:true, createdAt:Date.now()});
      info(`${name} added.`); cl.clear = true; document.activeElement.blur(); return renderClinic();
    }
    if (id === 'clTypeForm'){
      const name = $('#tyName').value.trim(); if (!name) return info('Enter the treatment name.');
      if (cl.types.some(t => t.name.toLowerCase() === name.toLowerCase())) return info('That treatment is already in the list.');
      await F.addDoc(cCol('treatmentTypes'), {name, cost:parseAmt($('#tyCost').value) || 0, active:true});
    }
    if (id === 'clSetForm'){
      await F.setDoc(cDoc('clinicMeta', 'settings'), {clinicName:$('#stName').value.trim(), address:$('#stAddr').value.trim(), phone:$('#stPhone').value.trim(), gstin:$('#stGst').value.trim(),
        prefix:($('#stPre').value.trim() || 'PT').toUpperCase().replace(/[^A-Z0-9]/g, ''), open:$('#stOpen').value || '09:00', close:$('#stClose').value || '21:00'}, {merge:true});
      info('Clinic details saved.');
    }
    cl.clear = true; document.activeElement.blur(); renderClinic();
  } catch(err){ info('Could not save: ' + errText(err)); }
}
$('#clBody').addEventListener('click', async e => {
  const {F} = cloud, t = e.target;
  if (cl.aPick && !t.closest('.ap-docs')){ cl.aPick = false; renderClinic(); }
  if (t.closest('[data-apdocs]')){ cl.aPick = !cl.aPick; return renderClinic(); }
  if (t.closest('#apDateBtn')){ const p = $('#aPick'); try { p.showPicker(); } catch(_){ p.focus(); p.click(); } return; }
  const apv = t.closest('[data-apview]'); if (apv){ cl.aView = apv.dataset.apview; return renderClinic(); }
  if (t.classList.contains('ap-ov') || t.closest('[data-apclose]')){ cl.aOpen = null; return renderClinic(); }
  const go = t.closest('[data-openp]'); if (go){ e.stopPropagation(); cl.sec = 'patients'; cl.ptab = 'profile'; return clOpenPatient(go.dataset.openp); }
  const pr = t.closest('[data-pid]'); if (pr){ cl.ptab = 'profile'; return clOpenPatient(pr.dataset.pid); }
  if (t.closest('#clNewP')) return clOpenPatient(null);
  if (t.closest('#clPRefresh')){ cl.allP = null; loadAllPatients(true); return renderClinic(); }
  if (t.closest('#clDelP')) return clDeletePatient();
  if (t.closest('#clBack') || t.closest('#clBack2')){ cl.pUnsub.forEach(u => { try { u(); } catch(_){} }); cl.pUnsub = []; cl.pid = null; cl.newP = false; return renderClinic(); }
  const pt = t.closest('[data-pt]'); if (pt){ cl.ptab = pt.dataset.pt; return renderClinic(); }
  const bk = t.closest('[data-book]'); if (bk){ return clOpenBook(bk.dataset.book ? {patientId:bk.dataset.book, patientName:pName(cl.p)} : {}); }
  const asf = t.closest('[data-astat]'); if (asf){ cl.aStat = cl.aStat === asf.dataset.astat ? '' : asf.dataset.astat; return renderClinic(); }
  const sl = t.closest('[data-slot]'); if (sl && t === sl) return clOpenBook({time:sl.dataset.slot});
  const ad = t.closest('[data-ad]'); if (ad){ const n = +ad.dataset.ad; cl.aDate = n ? shiftDay(cl.aDate, n * (cl.aMode === 'week' ? 7 : 1)) : todayKey; return renderClinic(); }
  const am = t.closest('[data-am]'); if (am){ cl.aMode = am.dataset.am; return renderClinic(); }
  const gd = t.closest('[data-goday]'); if (gd){ cl.aDate = gd.dataset.goday; cl.aMode = 'day'; return renderClinic(); }
  const rp = t.closest('[data-rp]'); if (rp){ const o = cl.rep; o.preset = 'today'; o.group = 'day'; [o.from, o.to] = presetRange(); return renderClinic(); }
  const rps = t.closest('[data-rpshift]'); if (rps){ const o = cl.rep, n = +rps.dataset.rpshift;
    if (o.group === 'month' || o.group === 'year'){ const step = o.group === 'year' ? 12 : Math.max(1, (+o.to.slice(0, 4) - +o.from.slice(0, 4)) * 12 + (+o.to.slice(5, 7) - +o.from.slice(5, 7)) + 1);
      const f = mShift(o.from.slice(0, 7), n * step) + '-01', e = mEnd(mShift(o.to.slice(0, 7), n * step)); o.from = f; o.to = e > todayKey ? todayKey : e; }
    else { const span = days(o.from, o.to).length || 1; o.from = shiftDay(o.from, n * span); o.to = shiftDay(o.to, n * span); if (o.to > todayKey){ o.to = todayKey; if (o.from > todayKey) o.from = todayKey; } }
    o.preset = o.from === todayKey && o.to === todayKey ? 'today' : ''; return renderClinic(); }
  if (t.closest('[data-rpgo]')){ const rg = t.closest('[data-range]'), o = cl.rep, f = rg.querySelector('[data-rf]').value, to = rg.querySelector('[data-rt]').value;
    if (!f || !to) return info('Choose both dates.'); if (f > to) return info('"From" must be on or before "To".');
    o.from = f; o.to = to > todayKey ? todayKey : to; o.preset = f === todayKey && to === todayKey ? 'today' : ''; return renderClinic(); }
  const rpv = t.closest('[data-rpv]'); if (rpv){ cl.rep.view = rpv.dataset.rpv; return renderClinic(); }
  const dr = t.closest('[data-drill]'); if (dr){ const o = cl.rep, k = dr.dataset.drill;
    if (k.length === 7){ o.from = k + '-01'; o.to = mEnd(k) > todayKey ? todayKey : mEnd(k); o.group = 'day'; }
    else { o.from = k + '-01-01'; o.to = k + '-12-31' > todayKey ? todayKey : k + '-12-31'; o.group = 'month'; }
    o.preset = ''; return renderClinic(); }
  const cmb = t.closest('[data-closem]'); if (cmb){ const pm = cmb.dataset.closem; if (!confirm(`Close the accounts for ${monthLabel(pm)}? This tells the team the month is checked and done.`)) return;
    const m = ameta(); m.closed = Object.assign({}, m.closed || {}, {[pm]:{by:cloud.uid, name:fullName(orgCtx().me) || '', at:Date.now()}});
    try { await saveAMeta(m); cl.ameta = m; info(`${monthLabel(pm)} accounts closed.`); clinicSync(true); } catch(err){ info(errText(err)); } return renderClinic(); }
  const am2 = t.closest('[data-am2]'); if (am2){ cl.acc.month = mShift(cl.acc.month, +am2.dataset.am2); return renderClinic(); }
  const at = t.closest('[data-at]'); if (at){ Object.assign(cl.acc, {tab:at.dataset.at, pre:null, exAdd:false, billAdd:false, venAdd:false, venEdit:null, exOutOpen:false, filtOpen:undefined}); return renderClinic(); }
  if (t.closest('.exoutl > summary')){ cl.acc.exOutOpen = !t.closest('details').open; return; }     // stays as left when the page redraws
  if (t.closest('[data-efopen]')){ cl.acc.filtOpen = !efShown(); return renderClinic(); }
  const cm = t.closest('[data-commit]'); if (cm){ const c = ameta().commitments.find(x => x.id === cm.dataset.commit); if (!c) return;
    const a = cl.acc, bill = BILL_TYPES.find(k => catKey(k) === catKey(c.name)), pre = {category:c.name, amount:c.amount || '', desc:`${c.name} · ${monthLabel(a.month)}`, serviceMonth:a.month};
    if (bill) Object.assign(a, {tab:bill.toLowerCase(), billAdd:true, pre}); else Object.assign(a, {tab:['expenses', 'clinic'].includes(a.tab) ? a.tab : 'clinic', exAdd:true, pre});
    cl.clear = true; renderClinic(); const fm = $('#accExpForm'); if (fm) fm.scrollIntoView({block:'nearest'}); return; }
  const vb = t.closest('[data-vbill]'); if (vb){ const v = cl.acc.d.vendors.find(x => x.id === vb.closest('[data-ven]').dataset.ven); cl.acc.tab = 'expenses'; cl.acc.pre = {vendorId:v.id, category:v.type === 'Other' ? (expCats()[0] || '') : v.type, note:v.name + ' bill'}; return renderClinic(); }
  const rk = t.closest('[data-rk]'); if (rk){ cl.rep.kind = rk.dataset.rk; cl.rep.doc = ''; return renderClinic(); }
  const rd = t.closest('[data-repdoc]'); if (rd){ cl.rep.doc = rd.dataset.repdoc; const el = $('#repOut'); if (el){ el.innerHTML = clReportHtml(); numberTables(el); } return; }
  if (t.closest('[data-repcsv]') && repCsv){ download(new Blob([csvText(repCsv)], {type:'text/csv'}), `${slugify(orgCtx().org.name)}-${cl.rep.kind}-${cl.rep.from}-to-${cl.rep.to}.csv`); return; }
  if (t.closest('[data-repprint]')){ const el = $('#repOut').cloneNode(true); el.querySelectorAll('button,.rbar').forEach(b => b.remove()); return printDoc(el.querySelector('strong') ? el.querySelector('strong').textContent : 'Report', `<p>${esc(el.querySelector('.stat') ? el.querySelector('.stat').textContent : '')}</p>` + el.innerHTML.replace(/class="[^"]*"/g, '')); }
  const ph = t.closest('[data-ph]');
  if (ph && !t.closest('[data-phdel]')) return clViewPhoto(ph.dataset.ph);
  try {
    if (t.closest('[data-phdel]')){ if (!confirm('Delete this photo?')) return; const id = t.closest('[data-ph]').dataset.ph; await F.deleteDoc(cDoc('patients', cl.pid, 'photos', id)); await F.deleteDoc(cDoc('patients', cl.pid, 'photoData', id)); info('Photo deleted.'); }
    if (t.closest('#rxAdd')){ const box = $('#rxMeds'); box.insertAdjacentHTML('beforeend', medRow(box.children.length)); return; }
    if (t.closest('[data-mrdel]') && t.closest('#rxMeds')){ t.closest('[data-mr]').remove(); return; }
    const rxp = t.closest('[data-rxprint]'); if (rxp) return printRx(rxp.dataset.rxprint);
    const ast = t.closest('[data-astab]'); if (ast){ cl.asst.tab = ast.dataset.astab; cl.asst.person = ''; return renderClinic(); }
    if (t.closest('[data-assort]')){ cl.asst.desc = !cl.asst.desc; return renderClinic(); }
    const asm = t.closest('[data-asm]'); if (asm){ cl.asst.month = mShift(cl.asst.month, +asm.dataset.asm); cl.asKey = ''; return renderClinic(); }
    const asp = t.closest('[data-asperson]'); if (asp){ cl.asst.person = asp.dataset.asperson; return renderClinic(); }
    if (t.closest('[data-asok]')) return asDecide([t.closest('[data-as]').dataset.as], 'approved');
    if (t.closest('[data-asno]')) return asDecide([t.closest('[data-as]').dataset.as], 'rejected');
    if (t.closest('[data-asvoid]')) return asVoid(t.closest('[data-as]').dataset.as);
    if (t.closest('[data-asedit]')){ cl.asst.edit = t.closest('[data-as]').dataset.as; return renderClinic(); }
    if (t.closest('[data-asedx]')){ cl.asst.edit = null; return renderClinic(); }
    if (t.closest('[data-asaddopen]')){ cl.asst.addOpen = !cl.asst.addOpen; return renderClinic(); }
    const ass = t.closest('[data-asst]'); if (ass){ cl.asst.f.st = ass.dataset.asst; return renderClinic(); }
    if (t.closest('[data-asincedit]')){ cl.asst.incEdit = t.closest('[data-as]').dataset.as; renderClinic(); const i = $('#clBody [data-asunit]'); if (i){ i.focus(); i.select(); } return; }
    if (t.closest('[data-tdel]')){ if (!confirm('Delete this treatment?')) return; await F.deleteDoc(cDoc('treatments', t.closest('[data-tid]').dataset.tid)); accDirty(); }
    if (t.closest('#gbGo')) return once('genbill', genBillSubmit, t.closest('#gbGo'));
    if (t.closest('[data-bshowx]')){ cl.billShowX = !cl.billShowX; return renderClinic(); }
    if (t.closest('[data-gobill]')){ cl.billOpen = t.closest('[data-gobill]').dataset.gobill; }
    if (cl.ptab === 'billing' && await billAction(e)) return;
    if (t.closest('[data-pcancel]')){ const x = (cl.pP || []).find(y => y.id === t.closest('[data-pay]').dataset.pay); if (!x) return; return once('paycancel', async () => { const r = await cancelPayment(x, {B:cl.pB}); if (r) info(`${x.receiptNo} cancelled: ${inr2(x.amount)} reversed.`); renderClinic(); }, t.closest('button')); }
    if (t.closest('[data-rcpt]')){ const x = (cl.pP || []).find(p => p.id === t.closest('[data-pay]').dataset.pay); if (x) printReceipt(x); }
    if (t.closest('[data-ldel]')){ const id = t.closest('[data-led]').dataset.led, x = ((cl.acc.d.expAll || []).concat(cl.acc.d.led || [])).find(y => y.id === id) || {};
      if (!await askDlg({title:`Delete ${catOf(x) || 'entry'} · ${inr2(x.amount)}?`, text:`Entry dated ${fmtShort(x.date)}. A copy is kept in the audit log.`, ok:'Delete', danger:true})) return;
      await auditDelete('ledger', id); cl.acc.key = ''; renderClinic(); clinicSync(true); }
    if (t.closest('[data-vact]')){ const v = cl.acc.d.vendors.find(x => x.id === t.closest('[data-ven]').dataset.ven); await F.updateDoc(cDoc('vendors', v.id), {active:v.active === false}); cl.acc.key = ''; renderClinic(); }
    if (t.closest('[data-cmdel]')){ const m = ameta(), id = t.closest('[data-cm]').dataset.cm, gone = m.commitments.find(c => c.id === id); if (gone) m.oldCats = [...new Set((m.oldCats || []).concat(gone.name))]; m.commitments = m.commitments.filter(c => c.id !== id); await saveAMeta(m); }
    if (t.closest('[data-catdel]')){ const m = ameta(), gone = t.closest('[data-cat]').dataset.cat; m.oldCats = [...new Set((m.oldCats || []).concat(gone))]; m.cats = m.cats.filter(c => c !== gone); await saveAMeta(m); }
    const cvw = t.closest('[data-cview]'); if (cvw){ cl.acc.cview = cvw.dataset.cview; return renderClinic(); }
    const cdy = t.closest('[data-cday]'); if (cdy){ cl.acc.cday = cdy.dataset.cday; return renderClinic(); }
    const cex = t.closest('[data-cexp]'); if (cex) return consExport(cex.dataset.cexp);
    const cj = t.closest('[data-cadj]'), cu = t.closest('[data-adjundo]'), fe = t.closest('[data-feeedit]');
    if ((cj || cu || fe) && canW('accounts')){
      await once('consfee', () => cj ? consAdjust(cj.dataset.cadj) : cu ? consAdjUndo(cu.dataset.adjundo) : consFeeEdit(fe.dataset.feeedit)); return; }
    const cf = t.closest('[data-cfee]'), cp = t.closest('[data-cpay]');
    if (cf || cp){
      const docId = t.closest('[data-cons]').dataset.cons, nm = dName(docId);
      const got = await payAsk(cf ? {title:`Consultant fee for ${nm}`, amount:'', date:true, dateLabel:'Date', note:'', modes:false} : {title:`Payment to ${nm}`, amount:cp.dataset.bal > 0 ? cp.dataset.bal : '', date:true, month:cl.acc.month, note:''});
      if (!got) return;
      const amt = got.amount;
      // a fee is only owed (no payment mode: the cash drawer is not touched); a payment records how it was paid
      await F.addDoc(cCol('ledger'), cf ? {kind:'expense', category:'Consultant fees', doctorId:docId, amount:amt, date:got.date, mode:'', note:got.note, at:Date.now(), by:cloud.user.email || ''}
        : {kind:'cpayout', doctorId:docId, amount:amt, date:got.date, serviceMonth:got.month, mode:got.mode, note:got.note || `Payment · ${monthLabel(got.month)}`, at:Date.now(), by:cloud.user.email || ''});
      info(cf ? `Fee of ${inr2(amt)} added for ${nm}.` : `Payment of ${inr2(amt)} to ${nm} recorded.`); cl.acc.key = ''; renderClinic();
    }
    // a consultant payment entered by mistake: change it, or delete it (an audit copy is kept); fees are edited in consFeeEdit
    const ce = t.closest('[data-cpedit]');
    if (ce && canW('accounts')){
      const id = ce.dataset.cpedit, x = (cl.acc.d.cpay || []).find(y => y.id === id); if (!x) return;
      const nm = dName(x.doctorId);
      const got = await payAsk({title:`Edit payment · ${nm}`, amount:String(x.amount), date:x.date, month:svcMonth(x), note:x.note || '', mode0:x.mode, del:'Delete payment'});
      if (!got) return;
      if (got.del){
        if (!await askDlg({title:'Delete this payment?', text:`${inr2(x.amount)} on ${fmtShort(x.date)} · ${nm}. A copy is kept in the audit log.`, ok:'Delete', danger:true})) return;
        await auditDelete('ledger', id); info('Payment deleted. A copy is in the audit log.');
      } else {
        const up = {amount:got.amount, date:got.date, serviceMonth:got.month, note:got.note, mode:got.mode}, ch = {};
        Object.keys(up).forEach(k => { const old = k === 'note' ? x.note || '' : x[k]; if (up[k] !== old) ch[k] = [old == null ? '' : old, up[k]]; });
        if (!Object.keys(ch).length) return;
        await F.updateDoc(cDoc('ledger', id), Object.assign(up, withHist(x, ch))); info('Payment updated.');
      }
      cl.acc.key = ''; renderClinic(); clinicSync(true); return;
    }
    if (t.closest('[data-adoc]')){ cl.aOpen = null; const id = t.closest('[data-appt]').dataset.appt, a = (cl.appts || []).concat(cl.pA || []).find(x => x.id === id); if (a) apptDocForm(a); return; }
    const as = t.closest('[data-ast]');
    if (as){ const id = as.closest('[data-appt]').dataset.appt, upd = {status:as.dataset.ast};
      if (['completed', 'bill'].includes(upd.status) || ['cancelled', 'missed'].includes(upd.status)) cl.aOpen = null;
      const cur = (cl.appts || []).concat(cl.pA || []).find(x => x.id === id);
      if (upd.status === 'waiting' && cur && cur.date > todayKey) return info('Check in on the day of the visit.');
      if (upd.status === 'scheduled' && cur && cur.date < todayKey && ['missed', 'cancelled'].includes(cur.status)){     // a past day can't be re-opened as it is: pick a new one
        cl.aOpen = null; renderClinic(); return clOpenBook(Object.assign({}, cur, {reopen:true, date:todayKey, time:''})); }
      if (upd.status === 'completed'){ const a = (cl.appts || []).find(x => x.id === id); if (a) clOpenSummary(a, true); return; }
      if (upd.status === 'bill'){ const a = (cl.appts || []).find(x => x.id === id); if (a) clOpenBill(a); return; }
      if (upd.status === 'waiting') upd.checkedInAt = Date.now(); if (upd.status === 'engaged') upd.engagedAt = Date.now();
      await F.updateDoc(cDoc('appointments', id), upd); if (['missed', 'cancelled'].includes(upd.status)) clinicSync(true); return; }
    const ba = t.closest('[data-billappt]'); if (ba){ const a = (cl.pA || []).find(x => x.id === ba.closest('[data-appt]').dataset.appt); if (a) clOpenBill(a); return; }
    const sa = t.closest('[data-sumappt]'); if (sa){ const a = (cl.pA || []).find(x => x.id === sa.closest('[data-appt]').dataset.appt); if (a) clOpenSummary(a, !!sa.dataset.complete); return; }
    const dc = t.closest('[data-doc2]'); if (dc && !t.closest('[data-docdel]')){ const x = (cl.pD || []).find(y => y.id === dc.dataset.doc2); return openStoredFile(cDoc('patients', cl.pid, 'docData', dc.dataset.doc2), x ? x.kind : 'Document'); }
    if (t.closest('[data-docdel]')){ if (!confirm('Delete this document?')) return; const id = t.closest('[data-doc2]').dataset.doc2; await F.deleteDoc(cDoc('patients', cl.pid, 'docs', id)); await F.deleteDoc(cDoc('patients', cl.pid, 'docData', id)); info('Document deleted.'); return; }
    const bd = t.closest('[data-billdoc]'); if (bd) return openStoredFile(cDoc('ledgerDocs', bd.dataset.billdoc), 'Bill');
    if (t.closest('[data-billpay]')){ const id = t.closest('[data-led]').dataset.led, d = cl.acc.d, x = ((d.expAll || []).concat(d.led || [])).find(y => y.id === id) || {};
      const got = await payAsk({title:`Mark paid · ${catOf(x) || 'Expense'}${x.amount ? ' · ' + inr2(x.amount) : ''}`, date:true}); if (!got) return;
      const mode = got.mode, pd = got.date;
      const up = Object.assign({paid:true, paidAt:Date.now(), paidDate:pd, mode, paidBy:cloud.user.email || ''}, withHist(x, {paid:[false, true], mode, paidDate:pd}));
      const b = F.writeBatch(cloud.fs); b.update(cDoc('ledger', id), up); mirrorInto(b, id, Object.assign({}, x, up)); await b.commit();
      info(`Marked paid on ${fmtShort(pd)}.`); cl.acc.key = ''; clinicSync(true); return renderClinic(); }
    if (t.closest('[data-venadd]')){ Object.assign(cl.acc, {venAdd:!cl.acc.venAdd || !!cl.acc.venEdit, venEdit:null, billAdd:false}); cl.clear = true; return renderClinic(); }
    if (t.closest('[data-billadd]')){ Object.assign(cl.acc, {billAdd:!cl.acc.billAdd, venAdd:false, venEdit:null, pre:null}); return renderClinic(); }
    if (t.closest('[data-vedit]')){ Object.assign(cl.acc, {venEdit:t.closest('[data-ven]').dataset.ven, venAdd:false, billAdd:false}); cl.clear = true; renderClinic(); const fm = $('#accVenForm'); if (fm) fm.scrollIntoView({block:'nearest'}); return; }
    if (t.closest('[data-vcancel]')){ cl.acc.venAdd = false; cl.acc.venEdit = null; return renderClinic(); }
    if (t.closest('[data-vfilter]')){ cl.acc.vf = t.closest('[data-ven]').dataset.ven; return renderClinic(); }
    const td = t.closest('[data-td]'); if (td){ const n = +td.dataset.td, d0 = cl.acc.tday || todayKey; cl.acc.tday = n ? shiftDay(d0, n) : todayKey; if (cl.acc.tday > todayKey) cl.acc.tday = todayKey; return renderClinic(); }
    const sp = t.closest('[data-salpay],[data-saladd]'); if (sp){ const uid = t.closest('[data-sal]').dataset.sal, r = (cl.acc.d.staff || []).find(x => x.a.uid === uid); if (!r) return;
      const add = sp.hasAttribute('data-saladd');      // an amount typed by hand: a new joiner, an extra amount …
      const got = await payAsk(add ? {title:`Add salary · ${fullName(r.a)} · ${monthLabel(cl.acc.month)}`, amount:'', note:'', noteLabel:'What for (e.g. joined on 20th, festival bonus)', noteReq:true}
        : {title:`Salary · ${fullName(r.a)} · ${monthLabel(cl.acc.month)}`, amount:sp.dataset.salpay}); if (!got) return;
      const amt = got.amount;
      const ref = F.doc(cCol('ledger')), sx = {kind:'expense', category:'Staff salary', staffUid:uid, staffName:fullName(r.a), salMonth:cl.acc.month, serviceMonth:cl.acc.month, dueDate:dueFor(cl.acc.month), amount:amt, date:todayKey, paidDate:todayKey, mode:got.mode, paid:true, paidAt:Date.now(), note:add ? `${String(got.note || '').trim()} · ${fullName(r.a)}` : `Salary ${monthLabel(cl.acc.month)} · ${fullName(r.a)}`, manual:add, at:Date.now(), by:cloud.user.email || ''};
      const b = F.writeBatch(cloud.fs); b.set(ref, sx); mirrorInto(b, ref.id, sx); await b.commit();
      info(`${inr2(amt)} salary to ${fullName(r.a)} recorded as a clinic expense.`); cl.acc.key = ''; return renderClinic(); }
    const su = t.closest('[data-salundo]'); if (su){ if (!confirm('Remove the salary payment entry?')) return; for (const id of su.dataset.salundo.split(',')) await auditDelete('ledger', id); cl.acc.key = ''; return renderClinic(); }
    if (t.closest('#efClear')){ cl.acc.ef = {}; cl.clear = true; return renderClinic(); }
    if (t.closest('#exAddBtn')){ cl.acc.exAdd = !cl.acc.exAdd; if (!cl.acc.exAdd) cl.acc.pre = null; return renderClinic(); }
    const exs = t.closest('[data-exsrc]'); if (exs){ const f = cl.acc.ef = cl.acc.ef || {}; f.src = f.src === exs.dataset.exsrc ? '' : exs.dataset.exsrc; cl.clear = true; return renderClinic(); }
    const srl = t.closest('a.srcl[data-at]'); if (srl){ e.preventDefault(); cl.acc.tab = srl.dataset.at; return renderClinic(); }
    const tdl = t.closest('[data-tldel]'); if (tdl){ if (!confirm(`Delete the saved tally for ${fmtLong(tdl.dataset.tldel)}? The day goes back to "Not tallied yet" and can be counted again.`)) return;
      await auditDelete('tallies', tdl.dataset.tldel); cl.acc.key = ''; info('Tally deleted.'); clinicSync(true); return renderClinic(); }
    const tdy = t.closest('[data-tday]'); if (tdy){ cl.acc.tday = tdy.dataset.tday; return renderClinic(); }
    if (t.closest('#tlSave')) return once('tally', saveTally, t.closest('#tlSave'));
    if (t.closest('#auditBtn')) return auditPack(+$('#fySel').value);
    if (t.closest('#lgUpBtn')) return $('#stLogo').click();
    const cr = t.closest('[data-cons]'); if (cr && !t.closest('button')){ cl.acc.cf = cr.dataset.cons; return renderClinic(); }
    if (t.closest('[data-edit-appt]')){ cl.aOpen = null; const a = (cl.appts || []).find(x => x.id === t.closest('[data-appt]').dataset.appt); if (a) clOpenBook(Object.assign({}, a)); return; }
    const apo = t.closest('[data-apopen]'); if (apo){ if (window.__apDrag) return; cl.aOpen = apo.dataset.apopen; return renderClinic(); }
    const ac = t.closest('.achip[data-appt]'); if (ac){ const a = (cl.appts || []).find(x => x.id === ac.dataset.appt); if (a){ cl.sec = 'patients'; cl.ptab = 'appointments'; clOpenPatient(a.patientId); } return; }
    if (t.closest('[data-docact]')){ const r = t.closest('[data-doc]'), d = cl.doctors.find(x => x.id === r.dataset.doc); await F.updateDoc(cDoc('doctors', d.id), {active:d.active === false}); }
    if (t.closest('[data-tyact]')){ const r = t.closest('[data-ty]'), ty = cl.types.find(x => x.id === r.dataset.ty); await F.updateDoc(cDoc('treatmentTypes', ty.id), {active:ty.active === false}); }
    if (t.closest('[data-medact]')){ const m = cl.meds.find(x => x.id === t.closest('[data-med]').dataset.med); await F.updateDoc(cDoc('medicines', m.id), {active:m.active === false}); }
    if (t.closest('#medSeed')){ const b = F.writeBatch(cloud.fs); DEFAULT_MEDS.forEach(([name, price, unit]) => b.set(F.doc(cCol('medicines')), {name, price, unit, active:true, createdAt:Date.now()})); await b.commit(); info('Common dental medicines added: check the prices.'); }
    if (t.closest('#tySeed')){ const b = F.writeBatch(cloud.fs); DEFAULT_TYPES.forEach(([name, cost]) => b.set(F.doc(cCol('treatmentTypes')), {name, cost, active:true})); await b.commit(); info('Common dental treatments added: edit prices as needed.'); }
  } catch(err){ info('That did not work: ' + errText(err)); }
});
/* booking overlay */
// unsaved typing in a pop-up: a tap outside (or Esc) asks first. The pop-ups clear dataset.dirty when they are (re)drawn.
['input', 'change'].forEach(ev => $('#clOv').addEventListener(ev, e => { $('#clOv').dataset.dirty = '1'; }));
const ovMayClose = () => askDlg({title:'Discard changes?', text:'What you typed here is not saved.', ok:'Discard', no:'Keep editing', danger:true});
const ovShut = () => { $('#clOv').dataset.dirty = ''; $('#clOv').classList.remove('on'); cl.book = null; cl.sum = null; cl.bill = null; cl.cz = null; if (state.settings.view === 'clinic') renderClinic(); };
$('#clOv').addEventListener('click', e => {
  if (e.target.closest('form button:not([type=submit])')) $('#clOv').dataset.dirty = '1';
  if (e.target.id === 'clOv' && $('#clOv').dataset.dirty) return once('ovask', async () => { if (await ovMayClose()) ovShut(); });
  if (e.target.id === 'clOv' || e.target.closest('[data-ovclose]')) return ovShut();
  if ((e.target.id === 'smNoTr' || e.target.id === 'smNoMed') && cl.sum){ $('#smTrArea').hidden = $('#smNoTr').checked; $('#smMedArea').hidden = $('#smNoMed').checked;
    const both = $('#smNoTr').checked && $('#smNoMed').checked; $('#smSkipWrap').hidden = both; if (both){ $('#smSkipDesc').checked = false; $('#smNotes').focus(); } return; }
  if (e.target.closest('#smAdd')){ const box = $('#smRows'), n = box.children.length; box.insertAdjacentHTML('beforeend', sumRow(n, cl.sum.appt)); return; }
  if (e.target.closest('[data-srdel]')){ e.target.closest('[data-sr]').remove(); return; }
  if (e.target.closest('#smMedAdd')){ const box = $('#smMeds'); box.insertAdjacentHTML('beforeend', medRow(box.children.length)); return; }
  if (e.target.closest('[data-mrdel]')){ e.target.closest('[data-mr]').remove(); const t = $('#smMedTot'); if (t) t.textContent = inr(medTotal()); return; }
  if (e.target.closest('[data-smback]')){ const S = cl.sum; cl.sum = null;
    if (S && S.back === 'bill') return clOpenBill(S.appt);
    $('#clOv').classList.remove('on'); if (S && S.completing) info(`${S.appt.patientName} is still In chair.`); if (state.settings.view === 'clinic') renderClinic(); return; }
  if (e.target.closest('[data-vbback]') && cl.bill){ const a = cl.bill.appt; cl.bill = null; return clOpenSummary(a, false, 'bill'); }
  const bkc = e.target.closest('[data-bkdoc],[data-bkdur],[data-bkt]');
  if (bkc && cl.book){ const [k, id] = bkc.dataset.bkdoc !== undefined ? ['bkdoc', 'bkDoc'] : bkc.dataset.bkdur !== undefined ? ['bkdur', 'bkDur'] : ['bkt', 'bkTime'];
    $('#' + id).value = bkc.dataset[k]; bkc.parentNode.querySelectorAll('.on').forEach(x => x.classList.remove('on')); bkc.classList.add('on');
    if (k !== 'bkt') bkRefresh(); return; }
  const bm = e.target.closest('[data-bkmode]');
  if (bm && cl.book){ const keep = {doctorId:$('#bkDoc').value, date:$('#bkDate').value, time:$('#bkTime').value, duration:+$('#bkDur').value || 15, reason:$('#bkReason').value}; Object.assign(cl.book, keep, {mode:bm.dataset.bkmode}); $('#clOvBody').innerHTML = clBookForm(); bkRefresh(); const f = $(cl.book.mode === 'new' ? '#npFirst' : '#bkQ'); if (f) f.focus(); return; }
  const r = e.target.closest('[data-pick]');
  if (r){ cl.book.patientId = r.dataset.pick; cl.book.patientName = r.dataset.name; const keep = {doctorId:$('#bkDoc').value, date:$('#bkDate').value, time:$('#bkTime').value, duration:+$('#bkDur').value || 15, reason:$('#bkReason').value}; Object.assign(cl.book, keep); $('#clOvBody').innerHTML = clBookForm(); bkRefresh(); }
});
let bkTimer = null;
$('#clOv').addEventListener('input', e => {
  if (e.target.id !== 'bkQ') return;
  clearTimeout(bkTimer);
  bkTimer = setTimeout(async () => {
    const q = e.target.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, ''), box = $('#bkRes'); if (!box) return;
    if (q.length < 2){ box.innerHTML = ''; return; }
    try { const qs = await cloud.F.getDocs(cloud.F.query(cCol('patients'), cloud.F.where('keys', 'array-contains', q), cloud.F.limit(8)));
      box.innerHTML = docsOf(qs).map(p => `<button type="button" data-pick="${esc(p.id)}" data-name="${esc(pName(p))}"><b>${esc(pName(p))}</b> <span class="stat">${esc(p.code || '')} · ${esc(p.phone || '')}</span></button>`).join('') || '<span class="stat">No match: fill in the new patient below.</span>'; }
    catch(err){ box.textContent = errText(err); }
  }, 250);
});
$('#clOv').addEventListener('change', e => { if (e.target.id === 'bkDate' && cl.book) bkLoadDay(e.target.value); });
$('#clOv').addEventListener('input', e => { if (e.target.id === 'bkTime' && cl.book) bkRefresh(); });
$('#clOv').addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'clDocFix') return saveDocFix(); if (e.target.id === 'clBookForm') once('book', clSaveBook, e.submitter); if (e.target.id === 'clSumForm') once('summary', clSaveSummary, e.submitter); });
const medEv = e => { const mr = e.target.closest('[data-mr]'); if (mr && e.target.matches('[data-mf]')){ medCalc(mr, e.target); const t = $('#smMedTot'); if (t) t.textContent = inr(medTotal()); } };
$('#clOv').addEventListener('input', medEv);
/* live totals on "What happened in this appointment?": treatments (cost − discount, planned ones not billed) + medicines */
function sumTotals(){
  const box = $('#smTotals'); if (!box) return;
  const noTr = $('#smNoTr') && $('#smNoTr').checked, noMed = $('#smNoMed') && $('#smNoMed').checked;
  let cost = 0, disc = 0;
  if (!noTr) document.querySelectorAll('#smRows [data-sr]').forEach(r => { const g = k => r.querySelector(`[data-sf="${k}"]`), c = parseAmt(g('cost').value) || 0, d = rowDisc(r), n = g('net');
    if (n) n.textContent = d && c ? `${inr2(c)} − ${inr2(d)} = ${inr2(c - d)}` : '';
    if (g('type').value && g('status').value !== 'planned'){ cost += c; disc += d; } });
  const md = noMed ? 0 : medTotal(), q = k => box.querySelector(`[data-tt=${k}]`);
  q('cost').textContent = inr2(cost); q('disc').textContent = disc ? '− ' + inr2(disc) : inr2(0); q('md').textContent = inr2(md); q('all').textContent = inr2(cost - disc + md);
}
['input', 'change', 'click'].forEach(ev => $('#clOv').addEventListener(ev, () => setTimeout(sumTotals, 0)));
$('#clOv').addEventListener('change', e => {
  medEv(e);
  const r = e.target.closest('[data-sr]'); if (!r) return;
  if (e.target.matches('[data-sf="type"]')){ const o = e.target.selectedOptions[0]; r.querySelector('[data-sf="cost"]').value = o && o.value ? o.dataset.cost : ''; }
  if (e.target.matches('[data-sf="doc"]')){ const dd = cl.doctors.find(x => x.id === e.target.value); r.querySelector('[data-sf="fee"]').hidden = !(dd && dd.type === 'consultant'); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#clOv').classList.contains('on')){
    const shut = () => { $('#clOv').classList.remove('on'); cl.book = null; };
    if (!$('#clOv').dataset.dirty) shut(); else { e.preventDefault(); once('ovask', async () => { if (await ovMayClose()) shut(); }); } }
  else if (e.key === 'Escape' && (cl.aOpen || cl.aPick)){ cl.aOpen = null; cl.aPick = false; renderClinic(); } });

/* People → Add / Edit person → Clinic access (Account Manager): a preset in one tap, then each area as a switch, in groups */
const CGROUPS = [['Patients & visits', ['patients', 'appointments', 'treatments']], ['Money', ['billing', 'cancelBills', 'accounts', 'petty', 'tally']], ['Reports', ['reports', 'doctorReports']], ['Admin', ['setup', 'assistApprove']]];
const cpLabel = k => (CPRESETS.find(x => x[0] === k) || [0, ''])[1].replace(' clinic', '');
function cpNote(adm, on){
  if (adm) return 'Account Managers have full access to the clinic.';
  const f = CPRESETS.find(x => x[2].slice().sort().join() === on.slice().sort().join());
  // who adds treatments & medicines (Clinic setup → Clinic details)
  const trt = !on.includes('billing') || on.includes('treatments') ? '' : trtByFront() ? ' · Billing also lets them add treatments & medicines' : ' · Cannot add treatments or medicines: Clinic setup says doctors only';
  return `${f ? cpLabel(f[0]) : 'Custom'}: ${on.length ? `${on.length} of ${CPERMS.length} areas` : 'nothing in the clinic'}${trt}`;
}
function clinicAccessHtml(m){
  if (!feat('clinic')) return '';
  const perms = m.perms || {}, adm = isAdminRole(m.role), on = CPERMS.filter(([k]) => perms[k]).map(p => p[0]), dis = adm ? ' disabled' : '';
  const cur = (CPRESETS.find(x => x[2].slice().sort().join() === on.slice().sort().join()) || [''])[0], lab = Object.fromEntries(CPERMS.map(p => [p[0], p]));
  return `<div class="cp-pre" role="group" aria-label="Presets">${CPRESETS.map(([k]) => `<button type="button" data-cpre="${k}" aria-pressed="${!adm && k === cur}"${dis}>${esc(cpLabel(k))}</button>`).join('')}</div>
    <div class="cp-note" data-cpnote>${esc(cpNote(adm, on))}</div>
    <div class="cp-groups">${CGROUPS.map(([g, K]) => `<div><h5>${esc(g)}</h5>${K.filter(k => lab[k]).map(k => `<label class="cp-t" title="${esc(lab[k][2])}"><span>${esc(g === 'Reports' ? lab[k][1].replace(/ reports$/, '') : lab[k][1])}</span><input type="checkbox" id="cp_${k}" data-cp="${k}"${adm || perms[k] ? ' checked' : ''}${dis}></label>`).join('')}</div>`).join('')}</div>
    ${m.uid && isOwner() && (adm || perms.tally || perms.accounts || perms.petty) ? `<div><button type="button" data-tpreset="${esc(m.uid)}" data-tpname="${esc(fullName(m))}" title="Forgotten: they choose a new one at their next tally">Reset tally password</button></div>` : ''}`;
}
function cpSync(f){
  if (!f) return; const on = [...f.querySelectorAll('[data-cp]')].filter(c => c.checked).map(c => c.dataset.cp);
  const cur = (CPRESETS.find(x => x[2].slice().sort().join() === on.slice().sort().join()) || [''])[0];
  f.querySelectorAll('[data-cpre]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cpre === cur));
  const n = f.querySelector('[data-cpnote]'); if (n) n.textContent = cpNote(false, on);
}


// Clinic setup → Clinic options: switch a part of the clinic on / off for everyone
document.addEventListener('change', async e => {
  const el = e.target; if (!el.matches || !el.matches('[data-mod],[data-aselig]')) return;
  if (el.dataset.aselig){
    const all = (cl.dir || []).map(p => p.uid), cur = Array.isArray((cl.settings || {}).asElig) ? cl.settings.asElig : all;
    const asElig = el.checked ? [...new Set(cur.concat(el.dataset.aselig))] : cur.filter(u => u !== el.dataset.aselig);
    try { await cloud.F.setDoc(cDoc('clinicMeta', 'settings'), {asElig}, {merge:true}); cl.settings = Object.assign({}, cl.settings, {asElig}); cl.asKey = ''; info(el.checked ? 'Added to incentives.' : 'Removed from incentives.'); }
    catch(e){ el.checked = !el.checked; info('Could not save: ' + errText(e)); }
    return;
  }
  const mods = Object.assign({}, (cl.settings || {}).mods || {}, {[el.dataset.mod]:el.checked});
  try { await cloud.F.setDoc(cDoc('clinicMeta', 'settings'), {mods}, {merge:true}); cl.settings = Object.assign({}, cl.settings, {mods}); if (cl.acc) cl.acc.key = '';
    info(`${(CMODS.find(m => m[0] === el.dataset.mod) || [0, ''])[1]} switched ${el.checked ? 'on' : 'off'} for everyone.`); el.blur(); renderClinic(); }
  catch(x){ el.checked = !el.checked; info('Could not save: ' + errText(x)); }
});

/* a small form for recording money: amount, date, method chips (none pre-chosen, so nothing silently becomes "bank"), note.
   Resolves with {amount, mode, date, note}, or null when closed. */
const grouped = v => { const n = parseAmt(v); return n > 0 ? n.toLocaleString('en-IN', {maximumFractionDigits:2}) : String(v ?? ''); };     // 12000 → 12,000 (parseAmt reads both)
function payAsk({title, amount, date, dateLabel = 'Paid on', note, modes = true, mode0 = '', del = '', amountLabel = 'Amount (₹)', zero = false, noteLabel = 'Note', noteReq = false, month}){
  return new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'paydlg';
    d.innerHTML = `<form novalidate><h3>${esc(title)}</h3>
      ${amount !== undefined ? `<label>${esc(amountLabel)}<input name="amt" inputmode="decimal" autocomplete="off" value="${esc(grouped(amount))}"></label>` : ''}
      ${month ? `<label>For month<input type="month" name="mo" value="${esc(month)}" max="${todayKey.slice(0, 7)}"></label>` : ''}
      ${date ? `<label>${esc(dateLabel)}<input type="date" name="on" value="${esc(date === true ? todayKey : date)}" max="${todayKey}"></label>` : ''}
      ${modes ? `<span class="paydlg-l">Paid how?</span><div class="paydlg-m">${PMODES.map(([k, l]) => `<button type="button" data-pm="${k}" aria-pressed="${k === mode0}">${esc(l)}</button>`).join('')}</div>` : ''}
      ${note !== undefined ? `<label>${esc(noteLabel)}<input name="nt" value="${esc(note)}"></label>` : ''}
      <p class="paydlg-e" role="alert"></p>
      <div class="paydlg-f">${del ? `<button type="button" class="paydlg-del" data-del>${esc(del)}</button>` : ''}<button type="button" data-x>Cancel</button><button class="primary" type="submit">Save</button></div></form>`;
    let mode = PMODES.some(m => m[0] === mode0) ? mode0 : '';
    const end = v => { d.close(); d.remove(); done(v); }, err = t => { d.querySelector('.paydlg-e').textContent = t; }, val = n => ((d.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    d.addEventListener('click', e => { const m = e.target.closest('[data-pm]'); if (m){ mode = m.dataset.pm; d.querySelectorAll('[data-pm]').forEach(x => x.setAttribute('aria-pressed', x === m)); err(''); }
      else if (e.target.closest('[data-del]')){ if (noteReq && !val('nt')) return err(`Enter the ${noteLabel.toLowerCase()}.`); end({del:true, note:val('nt')}); }
      else if (e.target.closest('[data-x]')) end(null); });
    d.addEventListener('cancel', e => { e.preventDefault(); end(null); });
    d.addEventListener('keydown', e => e.stopPropagation());
    d.addEventListener('focusout', e => { if (e.target.name === 'amt') e.target.value = grouped(e.target.value); });
    d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation();
      const amt = parseAmt(val('amt')), on = val('on');
      if (amount !== undefined && !(zero ? val('amt') !== '' && amt >= 0 : amt > 0)) return err('Enter the amount, e.g. 6000 or 4500.50.');
      if (noteReq && !val('nt')) return err(`Enter the ${noteLabel.toLowerCase()}.`);
      if (date && (!on || on > todayKey)) return err('Pick a date up to today.');
      if (modes && !mode) return err('Choose how it was paid.');
      if (month && !/^\d{4}-\d{2}$/.test(val('mo'))) return err('Pick the month this payment is for.');
      end({amount:amt, mode, date:on, note:val('nt'), month:month ? val('mo') : undefined}); });
    document.body.appendChild(d); d.showModal();
  });
}

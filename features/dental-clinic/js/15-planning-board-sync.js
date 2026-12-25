/* ---------- the Planning Board connection ----------
   Clinic work that needs a person's attention becomes a task on their Planning Board, grouped by epic,
   and ticks itself off when the work is done in the clinic. Ids are stable so nothing is duplicated. */
let syncBusy = false, syncTimer2 = null;
// the reminders' bigger reads stay open as live queries (read once, then only changes; see 23-live-data.js)
const syncT90 = () => liveQ('sync-t90', () => cloud.F.query(cCol('treatments'), cloud.F.where('date', '>=', shiftDay(todayKey, -90))));
const syncA14 = () => liveQ('sync-a14', () => cloud.F.query(cCol('appointments'), cloud.F.where('date', '>=', shiftDay(todayKey, -14))));
function clinicSync(soon){ clearTimeout(syncTimer2); syncTimer2 = setTimeout(clinicSyncNow, soon ? 1200 : 0); }
async function clinicSyncNow(){
  const oc = orgCtx(); if (!oc || oc.support || !feat('clinic') || !appReady || syncBusy) return;
  syncBusy = true; window.__lastSync = Date.now();
  try {
    const {F} = cloud, W = F.where, q = (c, ...w) => F.getDocs(F.query(cCol(c), ...w)).then(docsOf), R = [], mk = todayKey.slice(0, 7), y = shiftDay(todayKey, -1);
    if (!cl.doctors.length) cl.doctors = await q('doctors').catch(() => []);
    if (!cl.types.length) cl.types = await q('treatmentTypes').catch(() => []);
    const tAt = (day, h) => { const d = parseDay(day); d.setHours(h, 0, 0, 0); return d.getTime(); };
    const push = (id, epic, title, o = {}) => R.push(Object.assign({id:'zc-' + id, epic, title, day:todayKey, priority:'med'}, o));
    // ---- organization reminders (one shared copy; anyone can close it for everyone) ----
    const ORG = [], OWN = [], cats = new Set(), ocats = new Set();
    // a kind switched off in Organization → Planning Board is neither created nor auto-closed
    const MODCAT = {tally:'tally', lab:'lab', vendor:'materials', salpay:'salary', conspay:'consultants'};
    const kindOn = t => remKind(otLane(t)) && (!MODCAT[t.cat] || modOn(MODCAT[t.cat]));
    const opush = (cat, id, epic, title, o = {}) => { const t = Object.assign({id:'zc-' + id, cat, epic, title, day:todayKey, priority:'med'}, o); if (kindOn(t)) ORG.push(t); };
    const wpush = (cat, id, epic, title, o = {}) => { const t = Object.assign({id:'zc-' + id, cat, epic, title, day:todayKey, priority:'high'}, o); if (kindOn(t)) OWN.push(t); };
    if (can('treatments') === true || can('appointments') === true){ cats.add('sum');
      (await q('appointments', W('summaryPending', '==', true))).forEach(a => opush('sum', 'sum-' + a.id, 'Treatment plan description', `Treatment plan description needs to be updated for ${a.patientName} (${fmtDM(a.date)}, ${dName(a.doctorId)})`, {priority:'high', link:{pid:a.patientId, tab:'appointments'}})); }
    if (can('treatments') === true || can('billing') === true){ cats.add('doc');
      (await syncT90()).filter(t => t.date >= shiftDay(todayKey, -90) && !isMed(t) && typeNeeds(t) && !t.docAttached && t.status !== 'planned')
        .forEach(t => opush('doc', 'doc-' + t.id, 'Patient documents', `Upload ${typeNeeds(t)} for ${t.patientName} (${t.typeName}, ${fmtDM(t.date)})`, {link:{pid:t.patientId, tab:'docs'}})); }
    if (can('appointments') === true){ cats.add('fu'); cats.add('miss');
      const recent = (await syncA14()).filter(a => a.date >= shiftDay(todayKey, -14) && a.date <= todayKey);
      if (canW('appointments')){                                   // a visit still "Scheduled" after its day is over becomes Missed (and gets a call-back reminder)
        const stale = recent.filter(a => a.date < todayKey && a.status === 'scheduled');
        for (const a of stale){ try { await F.updateDoc(cDoc('appointments', a.id), {status:'missed', autoMissed:true, missedAt:Date.now()}); Object.assign(a, {status:'missed', autoMissed:true}); const c = (cl.appts || []).find(x => x.id === a.id); if (c) Object.assign(c, {status:'missed', autoMissed:true}); } catch(_){} }
        if (stale.length && state.settings.view === 'clinic' && cl.sec === 'appointments') renderClinic();
      }
      recent.filter(a => a.date >= shiftDay(todayKey, -7)).forEach(a => {
        if (a.imported && !a.autoMissed) return;                  // history brought in from Dentee doesn't raise reminders
        if (a.status === 'completed' && a.date >= y) opush('fu', 'fu-' + a.id, 'Patient follow-ups', `Follow up with ${a.patientName}: seen on ${fmtDM(a.date)} by ${dName(a.doctorId)}${a.reason ? ' (' + a.reason + ')' : ''}`, {day:shiftDay(a.date, 1), link:{pid:a.patientId, tab:'appointments'}});
        if (a.status === 'missed' || (a.date < todayKey && ['scheduled', 'waiting'].includes(a.status))){ const d1 = shiftDay(a.date, 1) > todayKey ? shiftDay(a.date, 1) : todayKey;
          opush('miss', 'miss-' + a.id, 'Patient follow-ups', `Call ${a.patientName} to reschedule: missed ${fmtDM(a.date)} ${hm12(a.time)} with ${dName(a.doctorId)}`, {priority:'high', day:d1, link:{pid:a.patientId, tab:'appointments'}}); }
      }); }
    // ---- owner reminders: Account Manager and Chief doctor only ----
    const owner = isOwnerLike(), rem = remOn();          // the Account Manager can switch organization reminders off for everyone
    if (isAdminRole(oc.role)) await ensureChiefFlag();
    if (owner && rem){
      const pm = mShift(mk, -1), am = cl.ameta || await F.getDoc(cDoc('clinicMeta', 'accounts')).then(s => s.exists() ? s.data() : null).catch(() => null);
      if (am) cl.ameta = am;
      ocats.add('close');
      if (!preOrg(pm) && !((am && am.closed) || {})[pm]) wpush('close', 'close-' + pm, 'Accounts', `Close the accounts for ${monthLabel(pm)}${+todayKey.slice(8) > 5 ? ' (was due by the 5th)' : ' by the 5th of this month'}`, {link:{sec:'accounts', tab:'overview', month:pm}});
      if (can('accounts') === true){
        ['commit', 'vendor', 'lab', 'tally', 'pay', 'paysum', 'conspay'].concat(PAY() && PAY().canPayAtt() ? ['salpay'] : []).forEach(c => ocats.add(c));   // only who can see salaries opens or closes that reminder
        await payReminders(wpush, q, W);
        const days = [1, 2, 3].map(n => shiftDay(todayKey, -n));
        const [pays, tals] = await Promise.all([q('payments', W('date', '>=', days[2]), W('date', '<=', days[0])), q('tallies', W('date', '>=', days[2]), W('date', '<=', days[0]))]);
        days.forEach(d => { if (pays.some(p => p.date === d) && !tals.some(t => t.date === d)) wpush('tally', 'tally-' + d, 'Daily tally', `Daily tally not done for ${fmtShort(d)}`, {link:{sec:'accounts', tab:'tally', day:d}}); });
        tals.filter(t => t.digitalDiff).forEach(t => wpush('tally', 'tddiff-' + t.date, 'Daily tally', `GPay / UPI, card or bank ${t.digitalDiff > 0 ? 'excess' : 'shortfall'} of ${inr(Math.abs(t.digitalDiff))} on ${fmtShort(t.date)}: review`, {link:{sec:'accounts', tab:'tally', day:t.date}}));
        tals.filter(t => t.diff).forEach(t => wpush('tally', 'tdiff-' + t.date, 'Daily tally', `Cash ${t.diff > 0 ? 'excess' : 'shortfall'} of ${inr(Math.abs(t.diff))} on ${fmtShort(t.date)}: review`, {link:{sec:'accounts', tab:'tally', day:t.date}}));
      }
    }
    const keep = cs => { [...cs].forEach(c => { const ln = otLane({cat:c, day:''}); if (!remKind(ln) && !(c === 'fu' && remKind('review'))) cs.delete(c); }); return cs; };
    if (rem) await otMerge('orgTasks', ORG, keep(cats), ['fu']);
    if (owner && rem) await otMerge('ownerTasks', OWN, keep(ocats), []);
    // ---- personal: only the visits waiting for your payment ----
    if (remKind('billing') && can('billing') === true){
      (await q('appointments', W('status', '==', 'billing'))).forEach(a => push('bill-' + a.id, 'Billing pending', `Take payment & complete the visit: ${a.patientName} (${fmtDM(a.date)})`, {priority:'high', link:{pid:a.patientId, tab:'appointments'}}));
    }
    const remChanged = stable(R.map(r => r.id + r.title)) !== stable((cl.reminders || []).map(r => r.id + r.title));
    cl.reminders = R;
    if (remChanged && state.settings.view === 'home') renderSoon('home', () => { if (state.settings.view === 'home') renderHome(); });
    if (!agendaOn()) return;
    let changed = false;
    // older versions copied every clinic reminder onto each person's board: those copies go; the shared ones live in "Organization reminders"
    const before = state.items.length;
    state.items = state.items.filter(it => !/^zc-/.test(it.id) || (/^zc-bill-/.test(it.id) && (remKind('billing') || it.status === 'done')));
    if (state.items.length !== before) changed = true;
    R.forEach(r => {
      const it = state.items.find(i => i.id === r.id);
      if (!it){ state.items.push({id:r.id, title:r.title, epic:r.epic, link:r.link, priority:r.priority, status:'todo', desc:'Added automatically from the clinic. It ticks itself off when done.', comments:[], created:Date.now(), day:r.day, plannedDay:r.day, ord:nextOrd()}); changed = true; }
      else if (it.status !== 'done' && it.title !== r.title){ it.title = r.title; changed = true; }
    });
    const live = new Set(R.map(r => r.id));
    state.items.forEach(it => { if (/^zc-/.test(it.id) && !live.has(it.id) && it.status !== 'done' && it.day <= todayKey){ it.status = 'done'; it.doneAt = Date.now(); changed = true; } });
    if (changed) commit();
  } catch(e){ console.warn('clinic sync', e); }
  finally { syncBusy = false; }
}
/* Merge freshly worked-out reminders into the shared list (in a transaction, so two people syncing never undo each other):
   new ones are added open; ones whose work is done in the clinic close themselves ("auto"), except follow-ups,
   which stay until a person closes them; closed ones are kept 14 days so everyone can see who closed them. */
/* payment reminders (Account Manager & Chief doctor): one per obligation, linked to its record; never duplicated (fixed ids) */
async function payReminders(wpush, q, W){
  const dd = dueDayOf(), pm = mShift(todayKey.slice(0, 7), -1), cm = todayKey.slice(0, 7), soon = shiftDay(todayKey, 3);
  const whenTxt = due => todayKey > due ? `OVERDUE since ${fmtDM(due)}` : todayKey === due ? 'due TODAY' : `due ${fmtDM(due)}`;
  const [vens, unpaid, ledR] = await Promise.all([q('vendors'), ledQ([['kind', '==', 'expense'], ['paid', '==', false]]).then(xs => xs.filter(x => !isSalary(x))),     // shared reminders never quote a salary
    ledQ([['date', '>=', mShift(pm, -1) + '-01'], ['date', '<=', todayKey]])]);
  // 1) every unpaid bill / expense: from 3 days before its due date until it is marked paid
  unpaid.forEach(x => { const due = xDue(x); if (due > soon) return; const v = vens.find(z => z.id === x.vendorId) || {};
    // a Lab / Materials / Pharma bill opens its own page (Expenses → All when that page is switched off)
    const tab = x.vendorId && BILL_TYPES.includes(v.type) ? v.type.toLowerCase() : 'expenses';      // clOpenLink falls back to Expenses → All when that page is off
    wpush('pay', 'pay-' + x.id, 'Payments due', `Pay ${catOf(x, v)}${v.name ? ' · ' + v.name : x.note ? ' · ' + x.note.slice(0, 40) : ''} ${inr(x.amount)} for ${monthLabel(svcMonth(x))}: ${whenTxt(due)}`,
      {priority:todayKey >= due ? 'high' : 'med', link:{sec:'accounts', tab, month:svcMonth(x), led:x.id}}); });
  // 2) commitments (rent, EB …) not entered yet for last month / this month once its due date is near
  [pm, cm].forEach(mk => { const due = dueFor(mk); if (due > soon || preOrg(mk)) return;
    const missing = commitStatus(mk, ledR, vens).filter(x => !x.done).map(x => x.c.name);
    if (missing.length) wpush('commit', 'acct-' + mk, 'Payments due', `Enter & pay ${monthLabel(mk)} commitments (${whenTxt(due)}): ${missing.join(', ')}`, {priority:todayKey >= due ? 'high' : 'med', link:{sec:'accounts', tab:'expenses', month:mk}}); });
  // 3) staff salary for last month (people with a salary and no salary payment recorded)
  if (!preOrg(pm) && PAY() && feat('attendance') && PAY().payOn() && PAY().canPayAtt()){ const due = dueFor(pm);
    if (due <= soon){ try { await PAY().payLoad(); const mem = docsOf(await cloud.F.getDocs(cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'members'))).filter(m => !m.removed && m.active !== false && +PAY().attCfg(Object.assign({uid:m.id}, m)).salary > 0
      && !(m.createdAt && dayKey(tsMs(m.createdAt)).slice(0, 7) > pm));          // not for months before they joined
      const paidS = (await q('ledger', W('kind', '==', 'expense'), W('category', '==', 'Staff salary'))).filter(x => x.salMonth === pm);
      const left = mem.filter(m => !paidS.some(x => x.staffUid === m.id));
      if (left.length) wpush('salpay', 'sal-' + pm, 'Payments due', `Pay ${monthLabel(pm)} salary (${whenTxt(due)}): ${left.map(m => fullName(m)).join(', ')}`, {priority:todayKey >= due ? 'high' : 'med', link:{sec:'accounts', tab:'salary', month:pm}}); } catch(e){} } }
  // 4) consultants with fees not yet paid (up to the end of last month)
  { const due = dueFor(pm);
    if (due <= soon){ const [fees, man, outs, adj] = await Promise.all([q('treatments', W('consultantFee', '>', 0)), ledQ([['kind', '==', 'expense']]), q('ledger', W('kind', '==', 'cpayout')), q('ledger', W('kind', '==', 'cadjust'))]);
      cl.doctors.filter(c => c.type === 'consultant').forEach(c => { const upto = mEnd(pm);
        // fees up to that month; every payment and "To pay" change counts
        const owed = consTot({cfeesAll:fees.filter(t => feeOwed(t) && t.date <= upto), cfeeManual:man.filter(x => !x.vendorId && (x.date || '') <= upto), cpay:outs, cadj:adj}, c.id).bal;
        if (owed > 0) wpush('conspay', 'cons-' + c.id + '-' + pm, 'Payments due', `Pay ${c.name} ${inr(owed)} consultant fees up to ${monthLabel(pm)} (${whenTxt(due)})`, {priority:todayKey >= due ? 'high' : 'med', link:{sec:'accounts', tab:'consultants', month:pm}}); }); } }
  // 5) monthly outstanding summary for last month
  { const due = dueFor(pm), xs = unpaid.filter(x => svcMonth(x) === pm);
    if (xs.length) wpush('paysum', 'paysum-' + pm, 'Payments due', `${monthLabel(pm)}: ${plural(xs.length, 'payment')} outstanding (${inr(paidSum(xs))}), ${whenTxt(due)}`, {priority:todayKey >= due ? 'high' : 'med', link:{sec:'accounts', tab:'expenses', month:pm}}); }
}
async function otMerge(docId, items, cats, manualCats){
  if (!cats.size) return;
  const {F, fs} = cloud, ref = cDoc('clinicMeta', docId), now = Date.now(), me = fullName(orgCtx().me) || cloud.user.email || '';
  try {
    await F.runTransaction(fs, async tx => {
      const s = await tx.get(ref), cur = (s.exists() && s.data().items) || {}, live = new Set(items.map(i => i.id));
      let ch = false;
      items.forEach(i => { const c = cur[i.id];
        // a consultant balance can come back (a "To pay" change undone, a payment deleted): its self-closed reminder opens again
        if (!c || (i.cat === 'conspay' && c.status === 'done' && c.doneHow === 'auto')){ cur[i.id] = {cat:i.cat, epic:i.epic, title:i.title, day:i.day, priority:i.priority, link:i.link || null, status:'open', createdAt:now}; ch = true; }
        else if (c.status === 'open' && (c.title !== i.title || c.day !== i.day || stable(c.link || null) !== stable(i.link || null))){ c.title = i.title; c.day = i.day; c.link = i.link || null; ch = true; } });
      Object.entries(cur).forEach(([id, c]) => {
        if (c.status === 'open' && cats.has(c.cat) && !manualCats.includes(c.cat) && !live.has(id)){ Object.assign(c, {status:'done', doneHow:'auto', doneBy:cloud.uid, doneName:'Done in the clinic', doneAt:now}); ch = true; }
        if (c.status === 'done' && !live.has(id) && now - (c.doneAt || 0) > 14 * 86400000){ delete cur[id]; ch = true; } });
      if (ch) tx.set(ref, {items:cur, at:now});
    });
  } catch(e){ console.warn('reminders', docId, e); }
}
async function otSet(docId, id, done){
  const {F, fs} = cloud, ref = cDoc('clinicMeta', docId), me = fullName(orgCtx().me) || cloud.user.email || '';
  try {
    await F.runTransaction(fs, async tx => {
      const s = await tx.get(ref), cur = (s.exists() && s.data().items) || {}; if (!cur[id]) return;
      if (done) Object.assign(cur[id], {status:'done', doneHow:'manual', doneBy:cloud.uid, doneName:me, doneAt:Date.now()});
      else Object.assign(cur[id], {status:'open', doneHow:'', doneBy:'', doneName:'', doneAt:0});
      tx.set(ref, {items:cur, at:Date.now()});
    });
    info(done ? 'Closed for everyone in the organization.' : 'Reopened.');
  } catch(e){ info('Could not save: ' + errText(e)); }
}
const isOwnerLike = () => { const oc = orgCtx(); return !!(oc && !oc.support && (isAdminRole(oc.role) || (oc.me && oc.me.isChief))); };
let chiefChecked = false;
async function ensureChiefFlag(){            // the Chief doctor's login is marked so the rules can show them owner reminders
  if (chiefChecked) return; chiefChecked = true;
  const {F, fs} = cloud, oc = orgCtx();
  for (const d of cl.doctors.filter(x => x.type === 'chief' && x.memberUid)){
    try { const r = F.doc(fs, 'orgs', oc.orgId, 'members', d.memberUid), s = await F.getDoc(r); if (s.exists() && !s.data().isChief) await F.updateDoc(r, {isChief:true}); } catch(e){}
  }
}
/* live copy of the shared reminders for the Planning Board and Home */
function otWatch(){
  const oc = orgCtx(); if (!oc || oc.support || !feat('clinic')) return;
  const key = oc.orgId + '|' + cloud.uid + '|' + isOwnerLike(); if (cl.otKey === key) return; cl.otKey = key;
  (cl.otUnsub || []).forEach(u => { try { u(); } catch(e){} }); cl.otUnsub = [];
  const {F} = cloud, again = () => {
    const v = state.settings.view;
    if (v === 'board') renderSoon('orgrem', renderOrgRem);
    if (v === 'home') renderSoon('home', () => { if (state.settings.view === 'home') renderHome(); });
  };
  cl.otUnsub.push(F.onSnapshot(cDoc('clinicMeta', 'orgTasks'), s => { cl.orgT = (s.exists() && s.data().items) || {}; again(); }, () => { cl.orgT = {}; }));
  if (isOwnerLike()) cl.otUnsub.push(F.onSnapshot(cDoc('clinicMeta', 'ownerTasks'), s => { cl.ownT = (s.exists() && s.data().items) || {}; again(); }, () => { cl.ownT = {}; }));
}
const otList = () => [...Object.entries(cl.orgT || {}).map(([id, t]) => Object.assign({id, src:'orgTasks'}, t)), ...Object.entries(cl.ownT || {}).map(([id, t]) => Object.assign({id, src:'ownerTasks', owner:true}, t))];
const otOpen = () => otList().filter(t => t.status === 'open' && (t.day || '') <= todayKey && remKind(otLane(t))).sort((a, b) => (b.priority === 'high') - (a.priority === 'high') || (a.createdAt || 0) - (b.createdAt || 0));
const agoTxt = ms => { const h = Math.floor((Date.now() - ms) / 3600000); return h < 1 ? 'just now' : h < 24 ? h + 'h ago' : Math.floor(h / 24) + 'd ago'; };
function otRow(t){
  const open = t.status === 'open';
  return `<div class="otr${open ? '' : ' done'}${t.priority === 'high' && open ? ' hi' : ''}" data-ot="${esc(t.id)}" data-otsrc="${esc(t.src)}">
    <div class="otm"><b>${esc(t.title)}</b><div class="otc"><span class="epic">${esc(t.epic)}</span>${t.owner ? '<span class="otown">Account Manager &amp; Chief only</span>' : ''}
      ${open ? `<span class="stat">open since ${esc(agoTxt(t.createdAt || Date.now()))}</span>` : `<span class="otby">✓ ${t.doneHow === 'auto' ? 'Done in the clinic' : 'Closed by ' + esc(t.doneName || '')} · ${esc(fmtTime(t.doneAt))}</span>`}</div></div>
    ${t.link ? '<button data-otopen>Open</button>' : ''}${open ? '<button class="primary" data-otdone>✓ Close</button>' : (t.doneHow === 'auto' ? '' : '<button data-otreopen title="Reopen for everyone">Reopen</button>')}</div>`;
}
let orgRemOpen = (() => { try { return localStorage.getItem('zl-orgrem') !== '0'; } catch(e){ return true; } })();
/* Organization reminders, laid out like a Jira board: one column per kind of work, each with its own count.
   Yesterday's visits are on their own; older follow-ups go with the call-backs for missed visits. */
const OT_LANES = [
  ['review', "Review calls · yesterday's patients", t => t.cat === 'fu' && t.day === todayKey],
  ['notes', 'Notes to update', t => t.cat === 'sum'],
  ['calls', 'Call-backs & older follow-ups', t => t.cat === 'miss' || t.cat === 'fu'],
  ['docs', 'Documents to upload', t => t.cat === 'doc'],
  ['tally', 'Tally & month close', t => ['tally', 'close'].includes(t.cat)],
  ['money', "Expenses & payments due", t => ['commit', 'vendor', 'lab', 'pay', 'paysum', 'salpay', 'conspay'].includes(t.cat)],
  ['other', 'Other', () => true]];
const otLane = t => (OT_LANES.find(l => l[2](t)) || OT_LANES[OT_LANES.length - 1])[0];
let orgRemDone = false;
const OT_SHORT = {review:'Review calls', calls:'Call-backs', notes:'Notes to update', docs:'Documents', tally:'Tally', money:'Payments due', other:'Other'};
let orgRemKind = '', orgRemShow = 'open';   // the selected kind, and Open or Closed (last 14 days)
/* one minimal row: a round tick to close it, the title, where it came from, and Open */
function otLine(t){
  const open = t.status === 'open';
  return `<div class="pbr${open ? '' : ' done'}${t.priority === 'high' && open ? ' hi' : ''}" data-ot="${esc(t.id)}" data-otsrc="${esc(t.src)}">
    ${open ? '<button class="pbck" data-otdone title="Close it for everyone" aria-label="Close it for everyone"></button>' : '<span class="pbck on" aria-hidden="true">✓</span>'}
    <span class="pbrt"><b>${esc(t.title)}</b><span class="stat">${[esc(t.epic || ''), t.owner ? 'Account Manager &amp; Chief only' : '', open ? 'open since ' + esc(agoTxt(t.createdAt || Date.now())) : (t.doneHow === 'auto' ? 'done in the clinic' : 'closed by ' + esc(t.doneName || '')) + ' · ' + esc(fmtTime(t.doneAt))].filter(Boolean).join(' · ')}</span></span>
    <span class="pbra">${t.link ? '<button class="ghost" data-otopen>Open</button>' : ''}${!open && t.doneHow !== 'auto' ? '<button class="ghost" data-otreopen title="Reopen for everyone">Reopen</button>' : ''}</span></div>`;
}
/* Clinic reminders on the Planning Board: every kind that is switched on has its button and open count (0 too);
   Open / Closed shows that kind's open reminders, or those closed in the last 14 days */
function renderOrgRem(){
  const host = $('#orgRem'); if (!host) return;
  const oc = orgCtx(); if (!oc || oc.support || !feat('clinic') || !remOn()){ host.innerHTML = ''; return; }
  clLoad(); otWatch();
  const L = otList(), open = otOpen(), done = L.filter(t => t.status === 'done' && remKind(otLane(t))).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const lanes = OT_LANES.map(([k, name]) => ({k, name, xs:open.filter(t => otLane(t) === k), cx:done.filter(t => otLane(t) === k)}))
    .filter(l => l.k === 'other' ? l.xs.length || l.cx.length : remKind(l.k));
  if (!lanes.some(l => l.k === orgRemKind)) orgRemKind = (lanes.find(l => l.xs.length) || lanes[0] || {}).k || '';
  const cur = lanes.find(l => l.k === orgRemKind), list = cur ? (orgRemShow === 'closed' ? cur.cx : cur.xs) : [];
  const nm = cur ? (OT_SHORT[cur.k] || cur.name).toLowerCase() : '';
  host.innerHTML = `<div class="orgrem pbrem${orgRemOpen ? ' open' : ''}">
    <div class="pbrh"><h2>Clinic reminders</h2><span class="stat">${open.length ? open.length + ' open' : 'All done'}</span><span class="sp"></span><button class="ghost" data-ortoggle>${orgRemOpen ? 'Hide' : 'Show'}</button></div>
    ${orgRemOpen && lanes.length ? `<div class="pbkinds">${lanes.map(l => `<button class="wchip${l.k === orgRemKind ? ' on' : ''}${l.xs.length ? '' : ' zero'}" data-orkind="${l.k}" title="${esc(l.name)}">${esc(OT_SHORT[l.k] || l.name)} <b>${l.xs.length}</b></button>`).join('')}</div>
      <div class="pbshow"><div class="og-seg">${[['open', 'Open'], ['closed', 'Closed']].map(([k, n]) => `<button type="button" data-orshow="${k}" aria-pressed="${orgRemShow === k}">${n}</button>`).join('')}</div>${orgRemShow === 'closed' ? '<span class="stat">last 14 days</span>' : ''}</div>
      <div class="pblist">${list.map(otLine).join('') || `<p class="stat pbnone">Nothing ${orgRemShow === 'closed' ? 'closed' : 'open'} in ${esc(nm)}.</p>`}</div>` : ''}</div>`;
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-ordone]')){ orgRemDone = !orgRemDone; return renderOrgRem(); }
  const ok = e.target.closest('[data-orkind]'); if (ok){ orgRemKind = ok.dataset.orkind; return renderOrgRem(); }
  const os = e.target.closest('[data-orshow]'); if (os){ orgRemShow = os.dataset.orshow; return renderOrgRem(); }
  if (e.target.closest('[data-ortoggle]')){ orgRemOpen = !orgRemOpen; try { localStorage.setItem('zl-orgrem', orgRemOpen ? '1' : '0'); } catch(_){} return renderOrgRem(); }
  const r = e.target.closest('[data-ot]'); if (!r) return;
  const t = otList().find(x => x.id === r.dataset.ot && x.src === r.dataset.otsrc); if (!t) return;
  if (e.target.closest('[data-otdone]')) return otSet(t.src, t.id, true);
  if (e.target.closest('[data-otreopen]')) return otSet(t.src, t.id, false);
  if (e.target.closest('[data-otopen]') && t.link) return openLink(t.link);
});
setInterval(() => { if (orgCtx() && appReady && !document.hidden) clinicSync(); }, 10 * 60000);   // only the tab on screen; a tab in the background doesn't read
function clOpenLink(link){             // core's openLink() comes here for clinic links (see 99-register.js)
  if (!link) return;
  setView('clinic');
  if (link.sec === 'accounts'){ cl.sec = 'accounts'; if (link.tab) cl.acc.tab = ['lab', 'materials', 'pharma'].includes(link.tab) && !modOn(link.tab === 'lab' ? 'lab' : 'materials') ? 'expenses' : link.tab; if (link.day) cl.acc.tday = link.day; if (link.month) cl.acc.month = link.month; cl.acc.hl = link.led || ''; if (link.led){ cl.acc.ef = {}; cl.acc.vf = ''; cl.acc.vonly = ''; } cl.acc.key = '';
    if (state.settings.view !== 'clinic') setView('clinic'); else renderClinic();
    if (link.led) setTimeout(() => { const r = document.querySelector(`#clBody tr[data-led="${link.led}"]`); if (r) r.scrollIntoView({block:'center', behavior:'smooth'}); }, 900); return; }
  if (link.pid){ cl.sec = 'patients'; cl.ptab = link.tab || 'profile'; clOpenPatient(link.pid); }
}


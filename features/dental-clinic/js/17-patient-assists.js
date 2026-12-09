/* ---------- Patient assists: who assisted on each treatment; the treating doctor (or the Chief doctor) approves for incentive ----------
   One record per assistant per treatment (id t-<treatmentId>-<uid>), so the same contribution can never be counted twice.
   Records are created when the treatments are saved at the visit ("Assisted by" per treatment), or logged by staff themselves.
   Status: pending → approved | rejected; an Owner / Account Manager may add or correct any record for any date (reason required,
   kept in `history`; an approved record goes back to pending for re-approval) and void one (never deleted).
   Incentive amounts live only in assistPay (Owner, Account Manager, Chief doctor): staff see status and eligibility, never amounts. */
const AS_ST = {pending:['Pending approval', 'pend'], approved:['Approved for incentive', 'on'], rejected:['Rejected for incentive', 'gone'], void:['Voided', 'gone']};
const AS_ELIG = {pending:'Pending', approved:'Eligible', rejected:'Not eligible', void:'—'};
const asApprover = () => canW('assistApprove');
const asOwner = () => { const oc = orgCtx(); return !!(oc && !oc.support && isAdminRole(oc.role)); };
const asMoneySee = () => { const oc = orgCtx(); return !!(oc && (asOwner() || isOwnerLike() || oc.support)); };   // incentive amounts: Owner, Account Manager, Chief doctor
const asTreating = () => cl.doctors.some(d => d.memberUid && d.memberUid === cloud.uid);                                      // a doctor linked to this login
const approverOf = doctorId => (cl.doctors.find(d => d.id === doctorId) || {}).memberUid || '';
// approval status is for the Chief doctor / approvers / admins only; other staff see plain data
const asSeeStatus = () => !!(orgCtx() && (orgCtx().support || asOwner() || isOwnerLike() || asApprover()));
const asCanAdd = () => !!(orgCtx() && !orgCtx().support && (asOwner() || (asApprover() && canW('treatments'))));
// staff names for the chips (the directory, without yourself and the doctors who do the procedures)
// who earns incentives: clinicMeta/settings.asElig (list of uids, set in Clinic setup); not set yet = everyone
const asIsElig = uid => { const L = (cl.settings || {}).asElig; return !Array.isArray(L) || L.includes(uid); };
// reception (Proxy attendance) logs assists for every eligible staff member, without seeing approval or amounts
const asProxy = () => !!(orgCtx() && !orgCtx().support && (orgCtx().me || {}).attProxy && !asSeeStatus());
const asProxyList = dir => (dir || []).filter(p => asIsElig(p.uid) && !cl.doctors.some(d => d.memberUid && d.memberUid === p.uid)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
const asMineWho = dir => { const L = asProxyList(dir); return asProxy() && L.length ? (L.some(p => p.uid === cl.asst.mineWho) ? cl.asst.mineWho : (L.find(p => p.uid === cloud.uid) || L[0]).uid) : cloud.uid; };
// My assists: the month shown (picked from the year and month row)
const asMineMk = () => cl.asst && cl.asst.mineMonth || todayKey.slice(0, 7);
function asMonthRow(){
  const mk = asMineMk(), y = +mk.slice(0, 4), cy = +todayKey.slice(0, 4), now = todayKey.slice(0, 7);
  return `<div class="as-months"><select data-asyear aria-label="Year">${[cy, cy - 1, cy - 2].map(v => `<option value="${v}"${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select>
    <div class="as-mrow">${[...Array(12)].map((_, i) => { const k = y + '-' + pad2(i + 1); return `<button data-asmon="${k}" aria-pressed="${k === mk}"${k > now ? ' disabled' : ''}>${parseDay(k + '-01').toLocaleDateString([], {month:'short'})}${k === now ? '<small>Current</small>' : ''}</button>`; }).join('')}</div></div>`;
}
const asChipList = dir => (dir || []).filter(p => asIsElig(p.uid) && p.uid !== cloud.uid && !cl.doctors.some(d => d.memberUid && d.memberUid === p.uid)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
const asChips = (dir, cur, attr) => `<div class="as-chips" role="group" aria-label="Staff">${[{uid:'', name:'Everyone'}].concat(asChipList(dir)).map(p => `<button ${attr}="${esc(p.uid)}" aria-pressed="${p.uid === (cur || '')}">${esc(p.name)}</button>`).join('')}</div>`;
function asTabs(){ return [['mine', 'My assists', !!(orgCtx() && !orgCtx().support) && !asSeeStatus() && (asIsElig(cloud.uid) || asProxy())], ['approve', asOwner() || asApprover() ? 'All assists' : 'Approvals', asApprover() || asOwner() || asTreating()], ['incentives', 'Incentives', asMoneySee()]].filter(t => t[2]); }
// people who can be picked as assistants: the organization directory (names only)
async function asStaff(){
  if (cl.dir) return cl.dir;
  if (typeof team !== 'undefined' && team.dir && team.dir.length) return (cl.dir = team.dir);
  try { cl.dir = docsOf(await cloud.F.getDocs(cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'dir'))).map(p => Object.assign({uid:p.id}, p)).filter(p => p.active !== false); } catch(e){ cl.dir = []; }
  return cl.dir;
}
const asHist = (x, change, reason) => (x.history || []).concat([{at:Date.now(), by:cloud.user.email || '', change, reason:reason || '', before:{uid:x.uid || '', name:x.name || '', typeName:x.typeName || '', date:x.date || '', doctorId:x.doctorId || '', status:x.status || ''}}]).slice(-30);
const asAudit = (x, change, reason, after) => cloud.F.addDoc(cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'audit'), {at:Date.now(), by:cloud.user.email || '', byName:fullName(orgCtx().me) || '', type:'assist', target:{id:x.id || '', patientId:x.patientId || '', treatmentId:x.treatmentId || '', appointmentId:x.appointmentId || '', patientName:x.patientName || ''}, before:{uid:x.uid || '', name:x.name || '', typeName:x.typeName || '', date:x.date || '', status:x.status || ''}, after:after || null, change, reason:reason || ''}).catch(() => {});
// keep the patient list's "Assisted by" column up to date (names only)
const asPatientNames = (pid, names, date) => pid && names.length ? cloud.F.updateDoc(cDoc('patients', pid), {assistedBy:{names, date}}).catch(() => {}) : null;
/* at the visit: the assistants picked for each saved treatment. Adds missing records, voids pending ones that were unticked
   (an approved / rejected one stays: only an Owner or Account Manager may change it) */
async function syncTreatmentAssists(a, saved){
  const {F} = cloud, by = cloud.user.email || '', byName = fullName(orgCtx().me) || by, dir = await asStaff(), names = new Set();
  for (const {tid, t, uids} of saved){
    let have = [];
    try { have = docsOf(await F.getDocs(F.query(cCol('assists'), F.where('treatmentId', '==', tid)))); } catch(e){}
    for (const uid of uids){
      const p = dir.find(x => x.uid === uid) || {name:''}; names.add(p.name);
      if (have.some(x => x.uid === uid && x.status !== 'void')) continue;
      const vd = have.some(x => x.uid === uid && x.status === 'void');                       // a voided record keeps its id; a re-pick gets a new one
      await F.setDoc(cDoc('assists', `t-${tid}-${uid}` + (vd ? '-r' + Date.now().toString(36) : '')), {uid, name:p.name || '', date:t.date || a.date, patientId:a.patientId, patientName:a.patientName, appointmentId:a.id, treatmentId:tid, typeId:t.typeId || 'other', typeName:t.typeName || '', doctorId:t.doctorId || '', approverUid:approverOf(t.doctorId), note:'', status:'pending', addedBy:by, addedByName:byName, at:Date.now(), history:[], ...(teethCount(t.tooth) > 1 ? {qty:teethCount(t.tooth)} : {})});
    }
    for (const x of have.filter(x => x.status === 'pending' && !uids.includes(x.uid)))
      await F.updateDoc(cDoc('assists', x.id), {status:'void', history:asHist(x, 'removed at the visit', '')}).catch(() => {});
  }
  await asPatientNames(a.patientId, [...names].filter(Boolean), a.date);
}
const asState = () => cl.asst || (cl.asst = {tab:'', month:todayKey.slice(0, 7), person:'', f:{st:'pending', who:'', ty:''}, desc:false});
function asLoad(){
  const {F} = cloud, A = asState();
  const key = orgCtx().orgId + '|' + A.tab + '|' + A.month + '|' + A.f.from + '|' + (A.tab === 'mine' && asProxy() ? asMineMk().slice(0, 4) : '');
  if (cl.asKey === key) return; cl.asKey = key; A.d = null; A.qtyDone = false;
  const W = F.where, q = (c, ...w) => F.getDocs(F.query(cCol(c), ...w)).then(docsOf), jobs = {};
  if (A.tab === 'mine'){ jobs.mine = asProxy() ? q('assists', W('date', '>=', asMineMk().slice(0, 4) + '-01-01'), W('date', '<=', asMineMk().slice(0, 4) + '-12-31')) : q('assists', W('uid', '==', cloud.uid)); jobs.dir = asStaff(); if (can('appointments') || can('treatments')) jobs.appts = q('appointments', W('date', '>=', shiftDay(todayKey, -7)), W('date', '<=', todayKey)).catch(() => []); }
  const mb = monthBounds(A.month);
  if (A.tab === 'approve'){ jobs.all = asApprover() || asOwner() ? q('assists', W('date', '>=', mb.s), W('date', '<=', mb.e)) : q('assists', W('approverUid', '==', cloud.uid)).then(L => L.filter(x => x.date >= mb.s && x.date <= mb.e)); jobs.dir = asStaff();
    jobs.tr = inRange('treatments', mb.s, mb.e).catch(() => []); if (asMoneySee()) jobs.pay = q('assistPay').catch(() => []); }
  if (A.tab === 'incentives'){ jobs.all = q('assists', W('status', '==', 'approved')); jobs.pay = q('assistPay'); jobs.dir = asStaff(); }
  const ks = Object.keys(jobs);
  Promise.all(ks.map(k => jobs[k])).then(v => { if (cl.asKey !== key) return; const d = {}; ks.forEach((k, i) => d[k] = v[i]); A.d = d; if (d.pay) cl.asRates = asRatesOf(d.pay); if (cl.sec === 'assists') renderClinic(); })
    .catch(e => { if (cl.asKey === key){ A.d = {err:errText(e)}; if (cl.sec === 'assists') renderClinic(); } });
}
function clAssists(){
  const A = asState(), tabs = asTabs();
  if (!tabs.some(t => t[0] === A.tab)) A.tab = tabs.length ? tabs[0][0] : '';
  if (!A.tab) return '<div class="clhead"><h2>Patient assists</h2></div><div class="empty">Patient assists aren\'t switched on for you.</div>';
  asLoad();
  const head = `<div class="clhead"><h2>Patient assists</h2>${A.tab !== 'mine' ? `<div class="mnav"><button data-asm="-1">‹</button><b>${esc(monthLabel(A.month))}</b><button data-asm="1"${A.month >= todayKey.slice(0, 7) ? ' disabled' : ''}>›</button></div>` : ''}</div>
    ${tabs.length > 1 ? `<div class="htabs">${tabs.map(([k, l]) => `<button data-astab="${k}" class="${A.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}`;
  const d = A.d; if (!d) return head + '<div class="empty">Loading…</div>'; if (d.err) return head + `<div class="auth-err">${esc(d.err)}</div>`;
  return head + ({mine:asMine, approve:asApprove, incentives:asIncentives})[A.tab](d);
}
const asRow = (x, extra) => `<td>${esc(fmtShort(x.date))}</td><td><b>${esc(x.patientName)}</b></td><td>${esc(x.typeName || '—')}</td><td>${esc(dName(x.doctorId) || '—')}</td><td class="stat">${esc(x.note || '')}</td>${extra}`;
const asBadge = x => `<span class="upill ${AS_ST[x.status || 'pending'][1]}">${AS_ST[x.status || 'pending'][0]}</span>${x.status === 'rejected' && x.rejectReason ? `<span class="sub2">${esc(x.rejectReason)}</span>` : ''}`;
function asMine(d){
  const A = cl.asst, who = asMineWho(d.dir), wn = (asProxyList(d.dir).find(p => p.uid === who) || {}).name || '', M = d.mine.filter(x => x.status !== 'void' && x.uid === who && (x.date || '').slice(0, 7) === asMineMk()).sort((a, b) => (A.mineOld ? -1 : 1) * (String(b.date).localeCompare(String(a.date)) || (b.at || 0) - (a.at || 0))), mk = todayKey.slice(0, 7);
  const pats = [...new Set((d.appts || []).filter(a => a.status !== 'cancelled').map(a => a.patientName))].sort();
  const types = cl.types.filter(t => t.active !== false);
  return `${asProxy() ? `<div class="as-chips" role="group" aria-label="Staff">${asProxyList(d.dir).map(p => `<button data-asmwho="${esc(p.uid)}" aria-pressed="${p.uid === who}">${esc(p.name)}</button>`).join('')}</div>` : ''}<div class="as-card">${asMonthRow()}<div class="as-bar"><div><b class="as-big">${M.length}</b> <span class="stat">patients assisted in ${esc(monthLabel(asMineMk()))}</span></div><span class="sp"></span><button class="ghost" data-asminesort>${A.mineOld ? 'Oldest first' : 'Newest first'}</button><button class="primary" data-asmineadd>+ Add assist${asProxy() && who !== cloud.uid ? ' for ' + esc(wn) : ''}</button></div>
    ${A.mineAdd ? `<div class="ov on as-ov" data-asclose><div class="modal as-dlg" role="dialog" aria-label="Add assist"><form id="clAsForm" class="areq" novalidate><h2>Add assist${asProxy() && who !== cloud.uid ? ' for ' + esc(wn) : ''}</h2>
      <div class="two"><label>Date<input type="date" id="asDate" value="${todayKey}" max="${todayKey}" min="${shiftDay(todayKey, -7)}"></label>
      <label>Patient<input id="asPat" list="asPats" placeholder="Patient name"><datalist id="asPats">${pats.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label></div>
      <label>Treatment<select id="asType"><option value="">— Select —</option>${types.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}<option value="other">Other</option></select></label>
      <div class="two"><label>Doctor<select id="asDoc">${docOpts('', '— Select —')}</select></label><label>What you did<input id="asNote" placeholder="optional"></label></div>
      <div class="foot"><button type="button" class="ghost" data-asclose>Cancel</button><button class="primary" type="submit">Add</button></div></form></div></div>` : ''}
    <div class="as-rows">${M.map(x => `<div class="as-row"><span class="stat">${esc(fmtShort(x.date))}</span><b>${esc(x.patientName || '')}</b><span>${esc(x.typeName || '—')}</span><span class="stat">${esc(dName(x.doctorId) || '—')}</span><span class="stat">${esc(x.note || '')}</span></div>`).join('') || '<p class="stat">Nothing in this month.</p>'}</div></div>`;
}
/* Tooth numbers and incentive: an assist on a treatment done on 2 teeth counts twice. The number of teeth comes from the
   treatment (linked by id, else the same patient + date + treatment) and is kept on the assist as qty (only when more than 1).
   Incentive = ₹ per tooth (the rate in Clinic setup, or the amount set on that assist) × teeth. */
const asRatesOf = pay => ((pay || []).find(p => p.id === 'rates') || {}).rates || {};
const asTrOf = (x, T) => (T || []).find(t => t.id === x.treatmentId) || (T || []).find(t => !x.treatmentId && t.patientId === x.patientId && t.date === x.date && (t.typeId || 'other') === (x.typeId || 'other') && !isMed(t));
const asQty = x => Math.max(1, +x.qty || 1);
function asMoney(x, pay){   // {unit, qty, total}
  const e = (pay || []).find(p => p.id === 'e-' + x.id), q = asQty(x), rates = asRatesOf(pay);
  if (e && e.unit != null) return {unit:+e.unit || 0, qty:q, total:(+e.unit || 0) * q};
  if (e) return {unit:Math.round((+e.amount || 0) / q), qty:q, total:+e.amount || 0};      // set before per-tooth amounts: kept as the total
  const u = +(rates[x.typeId || 'other'] || 0); return {unit:u, qty:q, total:u * q};
}
function asQtySync(all, T){  // keep qty in step with the treatment's tooth numbers (Owner / Account Manager, once per month view)
  if (!asOwner() || !T || !T.length) return;
  all.forEach(x => { const t = asTrOf(x, T); if (!t || x.status === 'void') return; const n = teethCount(t.tooth); if (n === asQty(x)) return;
    x.qty = n; cloud.F.updateDoc(cDoc('assists', x.id), {qty:n}).catch(() => {}); });
}
function asApprove(d){
  if (asCanAdd()) loadAllPatients();      // the add form below searches every patient, not only those seen on the Patients page
  const A = cl.asst, f = A.f, own = asOwner(), dir = d.dir || [], all = (d.all || []).filter(x => x.status !== 'void' || f.st === 'void');
  if (!A.qtyDone){ A.qtyDone = true; asQtySync(d.all || [], d.tr); }
  const L = all.filter(x => (f.st === 'all' || (x.status || 'pending') === f.st) && (!f.who || x.uid === f.who))
    .sort((a, b) => (A.desc ? -1 : 1) * String(a.date).localeCompare(String(b.date)) || String(a.patientName).localeCompare(String(b.patientName)));
  const money = asMoneySee() && d.pay;
  const mayDecide = x => (x.status || 'pending') === 'pending' && (asApprover() || own || x.approverUid === cloud.uid);
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  const cnt = st => (d.all || []).filter(x => (!f.who || x.uid === f.who)) .filter(x => st === 'all' ? x.status !== 'void' : (x.status || 'pending') === st).length, pend = all.filter(x => mayDecide(x) && (!f.who || x.uid === f.who));
  const sts = [['pending', own || asApprover() ? 'To approve' : 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']].concat(own ? [['void', 'Voided']] : []);
  const waiting = money ? pend.reduce((s, x) => s + asMoney(x, d.pay).total, 0) : 0;
  // one card per assist, grouped under its day
  const tip = x => [x.addedByName && x.addedByName !== x.name ? 'Added by ' + x.addedByName : ''].concat((x.history || []).map(h => `${fmt(h.at)} ${h.by}: ${h.change}${h.reason ? ' (' + h.reason + ')' : ''}`)).filter(Boolean).join('\n');
  const amount = x => { if (!money || x.status === 'rejected' || x.status === 'void') return '';
    const m = asMoney(x, d.pay);
    if (asOwner() && A.incEdit === x.id) return `<label class="asinc">₹ per tooth <input type="number" data-asunit data-q="${m.qty}" min="0" step="10" value="${m.unit}" autofocus></label>`;
    return `<${asOwner() ? 'button class="asamt" data-asincedit title="Change the ₹ per tooth"' : 'span class="asamt"'}><b>${inr(m.total)}</b>${m.qty > 1 ? `<small>${inr(m.unit)} × ${m.qty}</small>` : ''}</${asOwner() ? 'button' : 'span'}>`; };
  const card = x => { const t = asTrOf(x, d.tr), tn = t ? teethIn(t.tooth) : [], others = all.filter(y => y.id !== x.id && x.patientId && y.patientId === x.patientId), hist = (x.history || []).length;
    return `<div class="ascard" data-as="${esc(x.id)}" title="${esc(tip(x))}">
      <div class="asmain">${x.patientId ? `<a class="plink" href="#/clinic/patients/${esc(x.patientId)}/assists" target="_blank" title="Open the patient (new tab)"><b>${esc(x.patientName || '')}</b> ↗</a>` : `<b>${esc(x.patientName || '')}</b>`}
        <span class="sub2">${esc(x.typeName || '—')}${tn.length ? ` · ${tn.length > 1 ? 'teeth' : 'tooth'} ${esc(tn.join(', '))}` : ''} · ${esc(dName(x.doctorId) || '—')}</span>
        ${others.length ? `<span class="sub2 asmore-p">${plural(others.length, 'more assist')} for this patient${others.some(y => y.treatmentId && y.treatmentId === x.treatmentId && y.status === 'approved') ? ' · <b>already approved on this treatment</b>' : ''}</span>` : ''}</div>
      ${f.who ? '' : `<span class="aswho">${esc(x.name || '')}</span>`}
      ${f.st === 'pending' ? '' : `<span>${asBadge(x)}</span>`}
      <span class="asamtw">${amount(x)}</span>
      <div class="asact">${mayDecide(x) ? '<button class="primary" data-asok>Approve</button><button data-asno>Reject</button>' : ''}
        ${own && x.status !== 'void' ? `<details class="asmenu"><summary aria-label="More: edit, void, history">⋯</summary><div><button data-asedit>Edit</button><button class="danger" data-asvoid>Void</button>${hist ? `<span class="stat">✎ changed ${hist}× (hover the card for details)</span>` : ''}</div></details>` : ''}</div>
      ${A.edit === x.id ? `<div class="asedrow"><form class="aform" id="clAsEdit" data-as="${esc(x.id)}" novalidate>
        <label>Staff<select id="aeWho">${dir.map(p => opt(p.uid, p.name, x.uid)).join('')}</select></label><label>Date<input type="date" id="aeDate" value="${esc(x.date)}" max="${todayKey}"></label>
        <label>Treatment<select id="aeType">${cl.types.map(t => opt(t.id, t.name, x.typeId)).join('')}<option value="other"${x.typeId === 'other' ? ' selected' : ''}>Other</option></select></label><label>Doctor<select id="aeDoc">${docOpts(x.doctorId, '— Select —')}</select></label>
        <label class="grow">Reason for the change *<input id="aeWhy" placeholder="e.g. wrong assistant picked"></label><button class="primary" type="submit">Save</button><button type="button" data-asedx>Cancel</button>
        ${x.status === 'approved' ? '<span class="stat">Approved: saving sends it back to the doctor for re-approval.</span>' : ''}</form></div>` : ''}
    </div>`; };
  const days = []; L.forEach(x => { const g = days[days.length - 1]; if (g && g.date === x.date) g.xs.push(x); else days.push({date:x.date, xs:[x]}); });
  const pick = asChipList(dir).find(p => p.uid === f.who), add = asCanAdd();
  return `${asChips(dir, f.who, 'data-aswho')}<div class="as-card">
    <div class="as-bar"><div class="as-seg">${sts.map(([k, l]) => `<button data-asst="${k}" aria-pressed="${f.st === k}">${l} <span>${cnt(k)}</span></button>`).join('')}</div><span class="sp"></span>
      ${money && pend.length ? `<span class="stat">${inr(waiting)} waiting</span>` : ''}<button class="ghost" data-assort>${A.desc ? 'Newest first' : 'Oldest first'}</button>
      ${add ? pick ? `<button class="primary" data-asaddopen>+ Add assist for ${esc(pick.name)}</button>` : '<span class="stat">Pick a name to add an assist</span>' : ''}</div>
    ${add && pick && A.addOpen ? `<div class="ov on as-ov" data-asclose><div class="modal as-dlg" role="dialog" aria-label="Add assist for ${esc(pick.name)}"><form id="clAsAdmin" class="areq" novalidate><input type="hidden" id="aaWho" value="${esc(pick.uid)}"><h2>Add assist for ${esc(pick.name)}</h2>
        <div class="two"><label>Date<input type="date" id="aaDate" value="${todayKey}" max="${todayKey}"></label>
        <label>Patient<input id="aaPat" list="aaPats" placeholder="Name or number" autocomplete="off"><datalist id="aaPats">${asPatOpts()}</datalist></label></div>
        <label>Treatment<select id="aaType">${asTypeOpts(null)}</select></label>
        <div class="two"><label>Doctor<select id="aaDoc">${docOpts('', '— Select —')}</select></label><label>Note<input id="aaWhy" placeholder="optional"></label></div>
        <div class="foot"><button type="button" class="ghost" data-asclose>Cancel</button><button class="primary" type="submit">Add</button></div></form></div></div>` : ''}
    ${days.map(g => `<div class="asday"><div class="asdayh"><b>${esc(fmtLong(g.date))}</b><span class="stat">${plural(g.xs.length, 'assist')}${money ? ' · ' + inr(g.xs.filter(x => x.status !== 'rejected' && x.status !== 'void').reduce((s, x) => s + asMoney(x, d.pay).total, 0)) : ''}</span></div>${g.xs.map(card).join('')}</div>`).join('') || '<p class="stat">Nothing here this month.</p>'}
  </div>`;
}
/* incentive earned per staff member in a month: approved patient assists × the rate for that treatment (or the amount set on the entry) */
function incentivesByUid(all, payDocs, month){
  const out = {};
  (all || []).filter(x => x.status === 'approved' && (x.date || '').slice(0, 7) === month).forEach(x => { out[x.uid] = (out[x.uid] || 0) + asMoney(x, payDocs).total; });
  return out;
}
async function loadIncentives(month){
  if (!feat('clinic') || !asOwner()) return {};
  try { const {F} = cloud, q = (c, ...w) => F.getDocs(F.query(cCol(c), ...w)).then(docsOf);
    const [all, pay] = await Promise.all([q('assists', F.where('status', '==', 'approved')), q('assistPay')]);
    return incentivesByUid(all, pay, month); } catch(e){ return {}; }
}
function asIncentives(d){
  const A = cl.asst, amt = x => asMoney(x, d.pay).total;
  const people = {}; d.all.forEach(x => { const p = people[x.uid] = people[x.uid] || {uid:x.uid, name:x.name || '', m:[], all:[]}; p.all.push(x); if ((x.date || '').slice(0, 7) === A.month) p.m.push(x); });
  const P = Object.values(people).sort((a, b) => a.name.localeCompare(b.name)), sum = xs => xs.reduce((s, x) => s + amt(x), 0);
  if (A.person){
    const p = people[A.person] || {name:'', m:[], all:[]}, M = p.m.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return `${asChips(d.dir, A.person, 'data-asperson')}<div class="as-card as-tot"><div><span class="stat">${esc(p.name || (asChipList(d.dir).find(x => x.uid === A.person) || {}).name || '')} · ${esc(monthLabel(A.month))}</span><b>${inr(sum(M))}</b></div><div><b class="as-mid">${M.length}</b><span class="stat">approved assists</span></div><div><b class="as-mid">${inr(sum(p.all))}</b><span class="stat">earned so far</span></div></div>
      <div class="awrap"><table class="atbl"><thead><tr><th>Date</th><th>Patient</th><th>Treatment</th><th>Doctor</th><th>Note</th><th class="num">Incentive (₹ per tooth)</th></tr></thead><tbody>
      ${M.map(x => `<tr data-as="${esc(x.id)}">${asRow(x, `<td class="num">${(m => asOwner() ? `<span class="asinc"><input type="number" data-asunit data-q="${m.qty}" min="0" step="10" value="${m.unit}" title="₹ per tooth">${m.qty > 1 ? ` × ${m.qty} = <b>${inr(m.total)}</b>` : ''}</span>` : inr(m.total))(asMoney(x, d.pay))}</td>`)}</tr>`).join('') || '<tr><td colspan="6" class="stat">No approved assists this month.</td></tr>'}
      </tbody></table></div>`;
  }
  return `${asChips(d.dir, '', 'data-asperson')}<div class="as-card as-tot"><div><span class="stat">Total incentive · ${esc(monthLabel(A.month))}</span><b>${inr(P.reduce((s, p) => s + sum(p.m), 0))}</b></div><div><b class="as-mid">${P.reduce((s, p) => s + p.m.length, 0)}</b><span class="stat">approved assists</span></div><div><b class="as-mid">${inr(P.reduce((s, p) => s + sum(p.all), 0))}</b><span class="stat">earned so far</span></div></div>
    <div class="awrap"><table class="atbl"><thead><tr><th>Staff</th><th class="num">Approved (month)</th><th class="num">Incentive (month)</th><th class="num">Approved so far</th><th class="num">Earned so far</th></tr></thead><tbody>
      ${P.map(p => `<tr class="clk" data-asperson="${esc(p.uid)}"><td><b>${esc(p.name)}</b></td><td class="num">${p.m.length}</td><td class="num"><b>${inr(sum(p.m))}</b></td><td class="num">${p.all.length}</td><td class="num">${inr(sum(p.all))}</td></tr>`).join('') || '<tr><td colspan="5" class="stat">No approved assists yet.</td></tr>'}
    </tbody></table></div>
    <p class="stat" style="margin-top:10px">₹ per tooth for each treatment: Clinic setup → Patient assist incentives.</p>`;
}
async function asSubmit(){
  const {F} = cloud, oc = orgCtx(), ty = $('#asType').value, pat = $('#asPat').value.trim();
  if (!pat) return info('Enter the patient\'s name.'); if (!ty) return info('Choose the treatment you assisted with.');
  const D = cl.asst.d || {}, who = asMineWho(D.dir), wn = who === cloud.uid ? fullName(oc.me) || cloud.user.email || '' : (asProxyList(D.dir).find(p => p.uid === who) || {}).name || '';
  const t = cl.types.find(x => x.id === ty), ap = ((cl.asst.d && cl.asst.d.appts) || []).find(a => a.patientName === pat), doc = $('#asDoc').value || (ap ? ap.doctorId : '');
  try {
    await F.addDoc(cCol('assists'), {uid:who, name:wn, date:$('#asDate').value || todayKey, patientName:pat, patientId:ap ? ap.patientId : '', appointmentId:ap ? ap.id : '', treatmentId:'', typeId:t ? t.id : 'other', typeName:t ? t.name : 'Other', doctorId:doc, approverUid:approverOf(doc), note:$('#asNote').value.trim(), status:'pending', addedBy:cloud.user.email || '', addedByName:fullName(oc.me) || '', at:Date.now(), history:[]});
    info('Added.'); cl.asst.mineAdd = false; cl.asKey = ''; cl.clear = true; document.activeElement.blur(); renderClinic();
  } catch(e){ info('Could not save: ' + errText(e)); }
}
// Owner / Account Manager: add for someone, any date
/* "Add an assist for someone": the patient list (loaded here too, not only after the Patients page was opened), and once a
   patient is picked, that patient's own treatments first; choosing one fills in its date and doctor and links the assist to it. */
const asPatOpts = () => (cl.allP || []).map(p => `<option value="${esc(pName(p))} · ${esc(p.code || '')}">`).join('');
const asPickedPat = () => { const v = (($('#aaPat') || {}).value || '').trim(), code = (v.split('·')[1] || '').trim(); return v ? (cl.allP || []).find(x => code ? x.code === code : pName(x).toLowerCase() === v.toLowerCase()) : null; };
function asTypeOpts(T, p){
  const types = cl.types.filter(t => t.active !== false), mine = (T || []).filter(t => !isMed(t) && t.status !== 'planned').sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40);
  return `<option value="">— Select —</option>${mine.length ? `<optgroup label="${esc(pName(p))}'s treatments">${mine.map(t => `<option value="t:${esc(t.id)}">${esc(fmtShort(t.date))} · ${esc(t.typeName)}${t.tooth ? ' (' + esc(t.tooth) + ')' : ''} · ${esc(dName(t.doctorId) || t.doctorName || '')}</option>`).join('')}</optgroup>` : ''}
    <optgroup label="Any treatment">${types.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}<option value="other">Other</option></optgroup>`;
}
async function asPatPicked(){
  const p = asPickedPat(), sel = $('#aaType'); if (!sel) return;
  if (!p){ cl.asst.pT = null; sel.innerHTML = asTypeOpts(null); return; }
  const L = liveDocs('treatments'), T = L ? L.filter(t => t.patientId === p.id) : await cloud.F.getDocs(cloud.F.query(cCol('treatments'), cloud.F.where('patientId', '==', p.id))).then(docsOf).catch(() => []);
  cl.asst.pT = T; sel.innerHTML = asTypeOpts(T, p); if (T.some(t => !isMed(t) && t.status !== 'planned')) sel.selectedIndex = 1;
  asTreatPicked();
}
function asTreatPicked(){
  const v = ($('#aaType') || {}).value || ''; if (!v.startsWith('t:')) return;
  const t = (cl.asst.pT || []).find(x => x.id === v.slice(2)); if (!t) return;
  if ($('#aaDate')) $('#aaDate').value = t.date; if ($('#aaDoc') && t.doctorId) $('#aaDoc').value = t.doctorId;
}
document.addEventListener('change', e => { if (e.target.id === 'aaPat') asPatPicked(); if (e.target.id === 'aaType') asTreatPicked(); });
document.addEventListener('zl:patients', () => { const dl = $('#aaPats'); if (dl) dl.innerHTML = asPatOpts(); });
document.addEventListener('input', e => { if (e.target.id === 'aaPat' && asPickedPat()) asPatPicked(); });
async function asAdminAdd(){
  const {F} = cloud, who = $('#aaWho').value, date = $('#aaDate').value, ty = $('#aaType').value, why = $('#aaWhy').value.trim(), pv = $('#aaPat').value.trim();
  if (!who || !date || !ty || !pv) return info('Enter the date, patient and treatment.');
  const code = (pv.split('·')[1] || '').trim(), p = (cl.allP || []).find(x => code ? x.code === code : pName(x).toLowerCase() === pv.toLowerCase());
  const tr = ty.startsWith('t:') ? (cl.asst.pT || []).find(y => y.id === ty.slice(2)) : null;   // one of this patient's treatments
  const st = (cl.asst.d.dir || []).find(x => x.uid === who) || {name:''}, t = tr ? {id:tr.typeId || 'other', name:tr.typeName} : cl.types.find(x => x.id === ty), doc = $('#aaDoc').value || (tr && tr.doctorId) || '';
  const x = {uid:who, name:st.name, date, patientName:p ? pName(p) : pv, patientId:p ? p.id : '', appointmentId:tr ? tr.appointmentId || '' : '', treatmentId:tr ? tr.id : '', typeId:t ? t.id : 'other', typeName:t ? t.name : 'Other', doctorId:doc, approverUid:approverOf(doc), note:'', status:'pending', addedBy:cloud.user.email || '', addedByName:fullName(orgCtx().me) || '', at:Date.now(), history:[{at:Date.now(), by:cloud.user.email || '', change:'added for ' + st.name, reason:why}], ...(tr && teethCount(tr.tooth) > 1 ? {qty:teethCount(tr.tooth)} : {})};
  if (!p) return info('Pick the patient from the list.');
  try { let r;
    if (tr){ const id = `t-${tr.id}-${who}`, ex = await F.getDoc(cDoc('assists', id)); if (ex.exists() && ex.data().status !== 'void') return info(`${st.name} is already recorded on this treatment.`);
      if (ex.exists()) return info('This assist was voided before; restore it from the list (Voided) instead.'); await F.setDoc(cDoc('assists', id), x); r = {id}; }
    else r = await F.addDoc(cCol('assists'), x); await F.updateDoc(cDoc('assists', r.id), {status:'approved', approvedBy:cloud.user.email || '', approverName:fullName(orgCtx().me) || '', approvedAt:Date.now(), rejectReason:''});
    asAudit(Object.assign({id:r.id}, x, {status:''}), 'added on behalf', why, {uid:who, name:st.name, typeName:x.typeName, date}); if (p) asPatientNames(p.id, [st.name], date);
    info(`Added for ${st.name}.`); cl.asst.addOpen = false; cl.asKey = ''; renderClinic(); } catch(e){ info('Could not save: ' + errText(e)); }
}
async function asAdminEdit(id){
  const x = cl.asst.d.all.find(y => y.id === id), why = $('#aeWhy').value.trim(); if (!x) return; if (!why) return info('Enter the reason for the change.');
  const st = (cl.asst.d.dir || []).find(p => p.uid === $('#aeWho').value) || {uid:x.uid, name:x.name}, ty = $('#aeType').value, t = cl.types.find(y => y.id === ty), doc = $('#aeDoc').value;
  const upd = {uid:st.uid, name:st.name, date:$('#aeDate').value || x.date, typeId:t ? t.id : 'other', typeName:t ? t.name : 'Other', doctorId:doc, approverUid:approverOf(doc), history:asHist(x, 'corrected', why)};
  if (x.status !== 'pending') Object.assign(upd, {status:'pending', approvedBy:'', approverName:'', approvedAt:0, rejectReason:''});   // re-approval
  try { await cloud.F.updateDoc(cDoc('assists', id), upd); asAudit(x, 'corrected', why, {uid:upd.uid, name:upd.name, typeName:upd.typeName, date:upd.date, status:upd.status || x.status});
    info(x.status === 'approved' ? 'Saved: sent back to the doctor for re-approval.' : 'Saved.'); cl.asst.edit = null; cl.asKey = ''; renderClinic(); } catch(e){ info('Could not save: ' + errText(e)); }
}
async function asVoid(id){
  const A = cl.asst, x = ((A.d && (A.d.all || A.d.mine)) || []).find(y => y.id === id); if (!x) return;
  const why = asOwner() ? prompt('Reason for voiding this assist (kept in the history):') : 'withdrawn by ' + (fullName(orgCtx().me) || 'staff');
  if (why === null || (asOwner() && !why.trim())) return;
  try { await cloud.F.updateDoc(cDoc('assists', id), {status:'void', history:asHist(x, 'voided', why)}); if (asOwner()) asAudit(x, 'voided', why, {status:'void'}); info('Voided: it no longer counts.'); cl.asKey = ''; renderClinic(); }
  catch(e){ info('Could not save: ' + errText(e)); }
}
async function asDecide(ids, status){
  const {F} = cloud, by = cloud.user.email || '', nm = fullName(orgCtx().me);
  let why = '';
  if (status === 'rejected'){ why = prompt('Reason for rejecting (optional):', ''); if (why === null) return; }
  try { for (const id of ids) await F.updateDoc(cDoc('assists', id), {status, approvedBy:by, approverName:nm, approvedAt:Date.now(), rejectReason:status === 'rejected' ? why.trim() : ''});
    info(`${plural(ids.length, 'entry')} ${status === 'approved' ? 'approved for incentive' : 'rejected'}.`); cl.asKey = ''; renderClinic(); }
  catch(e){ info('Could not save: ' + errText(e)); }
}
$('#clBody').addEventListener('click', e => {
  if (e.target.closest('[data-asminesort]')){ cl.asst.mineOld = !cl.asst.mineOld; return renderClinic(); }
  const mo = e.target.closest('[data-asmon]'); if (mo){ cl.asst.mineMonth = mo.dataset.asmon; return renderClinic(); }
  const mw = e.target.closest('[data-asmwho]'); if (mw){ cl.asst.mineWho = mw.dataset.asmwho; return renderClinic(); }
  const w = e.target.closest('[data-aswho]'); if (w){ cl.asst.f.who = w.dataset.aswho; cl.asst.addOpen = false; return renderClinic(); }
  const x = e.target.closest('[data-asclose]'); if (x){ if (x.classList.contains('as-ov') && e.target !== x) return; cl.asst.addOpen = false; cl.asst.mineAdd = false; return renderClinic(); }
  if (e.target.closest('[data-asmineadd]')){ cl.asst.mineAdd = !cl.asst.mineAdd; renderClinic(); const p = $('#asPat'); if (p) p.focus(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#clBody .as-ov')){ e.stopPropagation(); cl.asst.addOpen = false; cl.asst.mineAdd = false; renderClinic(); } }, true);
document.addEventListener('change', e => { if (!e.target.matches || !e.target.matches('[data-asyear]')) return;
  const y = e.target.value, m = asMineMk().slice(5), k = y + '-' + m; cl.asst.mineMonth = k > todayKey.slice(0, 7) ? todayKey.slice(0, 7) : k; e.target.blur(); renderClinic(); });

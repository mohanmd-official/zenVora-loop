/* ---------- Attendance regularization ----------
   Forgot to check in or out? The person (or a Proxy attendance person on their behalf) asks for the missing time;
   their immediate reporting manager approves it (the Account Manager if they report to no one). Only on approval
   is the entry added to their attendance, stamped with the requested time. */
const regs = {list:null, key:'', busy:false};
const RST = {pending:['Waiting for approval', 'pend'], approved:['Approved', 'on'], rejected:['Not approved', 'gone']};
const regCol = () => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attRegs');
const regRef = id => cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'attRegs', id);
const lvCol = () => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attLeaves');
const lvRef = id => cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'attLeaves', id);
function regLoad(force){
  const oc = orgCtx(); if (!oc || oc.support || !feat('attendance') || regs.busy) return;
  const key = oc.orgId + '|' + cloud.uid; if (!force && regs.key === key && regs.list) return;
  regs.key = key; regs.busy = true;
  const {F} = cloud, W = F.where, q = (...w) => F.getDocs(F.query(regCol(), ...w)).then(docsOf).catch(() => []);
  const both = col => { const ql = (...w) => F.getDocs(F.query(col, ...w)).then(docsOf).catch(() => []);
    return Promise.all(isAdminRole(oc.role) ? [F.getDocs(col).then(docsOf).catch(() => [])] : [ql(W('uid', '==', cloud.uid)), ql(W('by', '==', cloud.uid)), ql(W('approver', '==', cloud.uid))])
      .then(r => { const m = new Map(); r.flat().forEach(x => m.set(x.id, x)); return [...m.values()].sort((a, b) => (b.at || 0) - (a.at || 0)); }); };
  Promise.all([both(regCol()), both(lvCol())]).then(([R, L]) => {
    regs.list = R; regs.leaves = L; regs.busy = false;
    const v = state.settings.view;
    if (v === 'home') renderSoon('home', () => { if (state.settings.view === 'home') renderHome(); });
    if (v === 'attendance') renderAttendance();
  });
}
const lvPendingForMe = () => (regs.leaves || []).filter(r => r.status === 'pending' && r.uid !== cloud.uid && (r.approver === cloud.uid || (orgCtx() && isAdminRole(orgCtx().role))));
const reqPendingN = () => regPendingForMe().length + lvPendingForMe().length;
const regPendingForMe = () => (regs.list || []).filter(r => r.status === 'pending' && r.uid !== cloud.uid && (r.approver === cloud.uid || (orgCtx() && isAdminRole(orgCtx().role))));
const regApprover = () => !!(orgCtx() && (isAdminRole(orgCtx().role) || (regs.list || []).concat(regs.leaves || []).some(r => r.approver === cloud.uid)));
const whoSel = (id, people) => people ? `<label class="grow">Person<select id="${id}">${people.map(a => `<option value="${esc(a.uid)}"${a.uid === cloud.uid ? ' selected' : ''}>${esc(fullName(a))}${a.uid === cloud.uid ? ' (you)' : ''}</option>`).join('')}</select></label>` : '';
function regForm(people){
  return `<form class="aform" id="attRegForm" novalidate>${whoSel('rgWho', people)}
      <label>Date<input type="date" id="rgDate" value="${shiftDay(todayKey, -1)}" min="${shiftDay(todayKey, -31)}" max="${todayKey}"></label>
      <label>Check-in<input type="time" id="rgIn"></label><label>Check-out<input type="time" id="rgOut"></label>
      <label class="grow">Reason *<input id="rgWhy" placeholder="e.g. Forgot to check out, left at 6 PM"></label>
      <button class="primary" type="submit">Send for approval</button>
      <p class="stat full" style="margin:0">For a past day when the check-in or check-out was missed. Added to attendance once approved.</p></form>`;
}
function lvForm(people){
  return `<form class="aform" id="attLvForm" novalidate>${whoSel('lvWho', people)}
      <label>From<input type="date" id="lvFrom" value="${todayKey}" min="${shiftDay(todayKey, -31)}" max="${shiftDay(todayKey, 120)}"></label>
      <label>To<input type="date" id="lvTo" value="${todayKey}" min="${shiftDay(todayKey, -31)}" max="${shiftDay(todayKey, 120)}"></label>
      <label class="grow">Reason *<input id="lvWhy" placeholder="e.g. Family function"></label>
      <button class="primary" type="submit">Send for approval</button>
      <p class="stat full" style="margin:0">${OFFS_PER_MONTH} days of leave a month are allocated, earned by working; leave beyond that is deducted from the salary.</p></form>`;
}
// one Requests box: Request leave / Regularize attendance, and the requests sent
function reqBox(people){
  regLoad();
  const f = att.reqForm || '', mine = people ? x => x.by === cloud.uid && x.uid !== cloud.uid : x => x.uid === cloud.uid;
  const all = (regs.list || []).filter(mine).map(x => Object.assign({kind:'reg'}, x)).concat((regs.leaves || []).filter(mine).map(x => Object.assign({kind:'leave'}, x)))
    .sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 20);
  return `<div class="box reqbox"><div class="reqh"><h3>${people ? 'Requests for others' : 'Requests'}</h3><span class="sp"></span>
      <button data-reqf="leave" class="${f === 'leave' ? 'primary' : ''}">🌴 Request leave</button><button data-reqf="reg" class="${f === 'reg' ? 'primary' : ''}">🕘 Regularize attendance</button></div>
    ${f === 'leave' ? lvForm(people) : f === 'reg' ? regForm(people) : ''}
    ${all.length ? `<div style="margin-top:10px">${reqTable(all, 'mine')}</div>` : ''}</div>`;
}
const lvDays = x => Math.round((parseDay(x.to) - parseDay(x.from)) / 864e5) + 1;
const reqWhen = x => x.kind === 'leave' ? `${esc(fmtShort(x.from))}${x.to !== x.from ? ' – ' + esc(fmtShort(x.to)) : ''} <span class="stat">(${plural(lvDays(x), 'day')})</span>`
  : `${esc(fmtShort(x.date))} <span class="stat">${[x.inTime ? 'in ' + hm12(x.inTime) : '', x.outTime ? 'out ' + hm12(x.outTime) : ''].filter(Boolean).join(' · ')}</span>`;
function reqTable(L, mode){
  if (!L.length) return '';
  const p = x => x.kind === 'leave' ? 'lv' : 'reg';
  const act = x => mode === 'approve' && x.status === 'pending' ? `<button class="primary" data-${p(x)}ok="${esc(x.id)}">Approve</button> <button data-${p(x)}no="${esc(x.id)}">Reject</button>`
    : `<span class="upill ${RST[x.status][1]}">${RST[x.status][0]}</span>${x.status !== 'pending' && x.decidedName ? `<span class="sub2">by ${esc(x.decidedName)}</span>` : ''}${mode !== 'approve' && x.status === 'pending' && x.by === cloud.uid ? ` <button class="linkb" data-${p(x)}del="${esc(x.id)}">Withdraw</button>` : ''}`;
  return `<div class="awrap"><table class="atbl"><thead><tr><th>Person</th><th>Request</th><th>When</th><th>Reason</th><th>${mode === 'approve' ? '' : 'Status'}</th></tr></thead><tbody>
    ${L.map(x => `<tr><td><b>${esc(x.name || '')}</b>${x.by !== x.uid ? `<span class="sub2">sent by ${esc(x.byName || '')}</span>` : ''}</td><td>${x.kind === 'leave' ? '🌴 Leave' : '🕘 Regularize'}</td><td>${reqWhen(x)}</td><td class="stat">${esc(x.reason || '')}</td><td style="white-space:nowrap">${act(x)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
function regMineBox(){ return reqBox(null); }
function regProxyBox(people){ return reqBox(people); }
const reqAll = () => (regs.list || []).map(x => Object.assign({kind:'reg'}, x)).concat((regs.leaves || []).map(x => Object.assign({kind:'leave'}, x))).sort((a, b) => (b.at || 0) - (a.at || 0));
function attApprovals(){
  regLoad();
  if (!regs.list) return '<div class="empty">Loading…</div>';
  const mineToDecide = x => x.uid !== cloud.uid && (x.approver === cloud.uid || isAdminRole(orgCtx().role));
  const P = reqAll().filter(x => x.status === 'pending' && mineToDecide(x)), D = reqAll().filter(x => x.status !== 'pending' && mineToDecide(x)).slice(0, 20);
  return (P.length ? reqTable(P, 'approve') : '<div class="empty">Nothing waiting for your approval. 👏</div>')
    + (D.length ? `<h3 style="font-size:13px;margin:16px 0 6px">Decided</h3>` + reqTable(D, 'done') : '');
}
async function regSubmit(){
  const {F, fs} = cloud, oc = orgCtx(), who = $('#rgWho') ? $('#rgWho').value : cloud.uid, d = $('#rgDate').value, i = $('#rgIn').value, o = $('#rgOut').value, why = $('#rgWhy').value.trim();
  if (!d) return info('Pick the date.'); if (!i && !o) return info('Enter the check-in or check-out time that was missed.'); if (!why) return info('Add a reason.');
  const at = t => { const x = parseDay(d); const [hh, mm] = t.split(':').map(Number); x.setHours(hh, mm, 0, 0); return x.getTime(); };
  if ((i && at(i) > Date.now()) || (o && at(o) > Date.now())) return info("That time hasn't happened yet.");
  if (i && o && at(o) <= at(i)) return info('Check-out must be after check-in.');
  try {
    const m = who === cloud.uid ? oc.me : (await F.getDoc(F.doc(fs, 'orgs', oc.orgId, 'members', who))).data() || {};
    const approver = m.reportsTo || oc.org.adminUid || '';
    if (!approver || approver === who) return info('This person has no reporting manager to approve it. Ask the Account Manager to set "Reports to".');
    const r = {uid:who, name:fullName(m) || '', by:cloud.uid, byName:fullName(oc.me) || '', date:d, inTime:i || '', outTime:o || '', inAt:i ? at(i) : 0, outAt:o ? at(o) : 0, reason:why, status:'pending', approver, approverName:m.reportsToName || 'Account Manager', at:Date.now()};
    await F.addDoc(regCol(), r);
    info(`Sent to ${r.approverName} for approval.`); att.reqForm = ''; ['rgIn', 'rgOut', 'rgWhy'].forEach(id => { const e = $('#' + id); if (e) e.value = ''; });
    document.activeElement.blur(); regLoad(true);
  } catch(e){ info('Could not send: ' + errText(e)); }
}
async function lvSubmit(){
  const {F, fs} = cloud, oc = orgCtx(), who = $('#lvWho') ? $('#lvWho').value : cloud.uid, from = $('#lvFrom').value, to = $('#lvTo').value, why = $('#lvWhy').value.trim();
  if (!from || !to) return info('Pick the dates.'); if (to < from) return info('"To" must be on or after "From".'); if (!why) return info('Add a reason.');
  if ((regs.leaves || []).some(x => x.uid === who && x.status !== 'rejected' && x.from <= to && x.to >= from)) return info('There is already a leave request for these dates.');
  try {
    const m = who === cloud.uid ? oc.me : (await F.getDoc(F.doc(fs, 'orgs', oc.orgId, 'members', who))).data() || {};
    const approver = m.reportsTo || oc.org.adminUid || '';
    if (!approver || approver === who) return info('This person has no reporting manager to approve it. Ask the Account Manager to set "Reports to".');
    const r = {uid:who, name:fullName(m) || '', by:cloud.uid, byName:fullName(oc.me) || '', from, to, reason:why, status:'pending', approver, approverName:m.reportsToName || 'Account Manager', at:Date.now()};
    await F.addDoc(lvCol(), r);
    info(`Leave request (${plural(lvDays(r), 'day')}) sent to ${r.approverName}.`); att.reqForm = ''; regLoad(true);
  } catch(e){ info('Could not send: ' + errText(e)); }
}
async function lvDecide(id, ok){
  const r = (regs.leaves || []).find(x => x.id === id); if (!r) return;
  try { await cloud.F.updateDoc(lvRef(id), {status:ok ? 'approved' : 'rejected', decidedBy:cloud.uid, decidedName:fullName(orgCtx().me) || '', decidedAt:Date.now()});
    info(ok ? `Leave approved for ${r.name}.` : 'Leave not approved.'); att.key = ''; regLoad(true); }
  catch(e){ info('Could not save: ' + errText(e)); }
}
// an approved leave covering this day for this person (shown in the attendance table)
const leaveOn = (uid, k) => (regs.leaves || []).find(x => x.uid === uid && x.status === 'approved' && x.from <= k && x.to >= k);
async function regDecide(id, ok){
  const r = (regs.list || []).find(x => x.id === id); if (!r) return;
  const {F, fs} = cloud, b = F.writeBatch(fs), oc = orgCtx();
  b.update(regRef(id), {status:ok ? 'approved' : 'rejected', decidedBy:cloud.uid, decidedName:fullName(oc.me) || '', decidedAt:Date.now()});
  if (ok){
    const ev = (type, ms) => b.set(F.doc(fs, 'orgs', oc.orgId, 'attendance', r.uid, 'events', id + '-' + type), {type, at:F.Timestamp.fromDate(new Date(ms)), src:'reg', reg:id, by:cloud.uid});
    if (r.inAt) ev('in', r.inAt); if (r.outAt) ev('out', r.outAt);
  }
  try { await b.commit(); info(ok ? `Approved: ${r.name}'s attendance for ${fmtShort(r.date)} is updated.` : 'Request not approved.'); att.key = ''; attHome.px = null; regLoad(true); }
  catch(e){ info('Could not save: ' + errText(e)); }
}
document.addEventListener('click', async e => {
  const q = e.target.closest('[data-reqf]'); if (q){ att.reqForm = att.reqForm === q.dataset.reqf ? '' : q.dataset.reqf; return renderAttendance(); }
  const a = e.target.closest('[data-regok],[data-regno],[data-regdel],[data-regday],[data-lvok],[data-lvno],[data-lvdel],[data-lvday]'); if (!a) return;
  if (a.dataset.lvok) return lvDecide(a.dataset.lvok, true);
  if (a.dataset.lvno) return lvDecide(a.dataset.lvno, false);
  if (a.dataset.lvdel){ if (!confirm('Withdraw this leave request?')) return; try { await cloud.F.deleteDoc(lvRef(a.dataset.lvdel)); info('Withdrawn.'); regLoad(true); } catch(err){ info(errText(err)); } return; }
  if (a.dataset.lvday){ att.reqForm = 'leave'; renderAttendance(); const d = a.dataset.lvday; ['#lvFrom', '#lvTo'].forEach(i => { const f = $(i); if (f) f.value = d; }); const w = $('#lvWhy'); if (w){ w.closest('.box').scrollIntoView({behavior:'smooth', block:'center'}); w.focus(); } return; }
  if (a.dataset.regday && !$('#rgDate')){ att.reqForm = 'reg'; renderAttendance(); }
  if (a.dataset.regok) return regDecide(a.dataset.regok, true);
  if (a.dataset.regno) return regDecide(a.dataset.regno, false);
  if (a.dataset.regdel){ if (!confirm('Withdraw this request?')) return; try { await cloud.F.deleteDoc(regRef(a.dataset.regdel)); info('Withdrawn.'); regLoad(true); } catch(err){ info(errText(err)); } return; }
  if (a.dataset.regday){ const f = $('#rgDate'); if (f){ f.value = a.dataset.regday; f.closest('.box').scrollIntoView({behavior:'smooth', block:'center'}); $('#rgOut').focus(); } }
});
document.addEventListener('submit', e => { if (e.target.id === 'attRegForm'){ e.preventDefault(); e.stopPropagation(); regSubmit(); } if (e.target.id === 'attLvForm'){ e.preventDefault(); e.stopPropagation(); lvSubmit(); } }, true);
function wRegs(){ return reqTable(reqAll().filter(x => x.status === 'pending' && x.uid !== cloud.uid && (x.approver === cloud.uid || isAdminRole(orgCtx().role))), 'approve'); }


/* ---------- Attendance regularization ----------
   Forgot to check in or out? The person (or a Proxy attendance person on their behalf) asks for the missing time;
   their immediate reporting manager approves it (the Account Manager if they report to no one). Only on approval
   is the entry added to their attendance, stamped with the requested time. */
const regs = {list:null, leaves:null, key:'', unsub:[]};
const RST = {pending:['Waiting for approval', 'pend'], approved:['Approved', 'on'], rejected:['Not approved', 'gone']};
const regCol = () => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attRegs');
const regRef = id => cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'attRegs', id);
const lvCol = () => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attLeaves');
const lvRef = id => cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'attLeaves', id);
// live, like the rest of the app: a new request or a decision shows without reloading
function regStop(){ regs.unsub.forEach(u => u()); Object.assign(regs, {list:null, leaves:null, key:'', unsub:[]}); }
function regLoad(){
  const oc = orgCtx(); if (!oc || oc.support || !feat('attendance')) return;
  const all = isAdminRole(oc.role) || isProxyMe(), key = [oc.orgId, cloud.uid, oc.role, all].join('|');
  if (regs.key === key) return;
  regStop(); regs.key = key;
  const {F} = cloud, W = F.where;
  const watch = (col, everyone, prop) => {
    const got = new Map(); let want = 1;
    const emit = () => {
      if (regs.key !== key || got.size < want) return;
      const m = new Map(); got.forEach(L => L.forEach(x => m.set(x.id, x)));
      regs[prop] = [...m.values()].sort((a, b) => (b.at || 0) - (a.at || 0));
      if (!regs.list || !regs.leaves) return;
      const v = state.settings.view;
      if (v === 'home') renderSoon('home', () => { if (state.settings.view === 'home') renderHome(); });
      if (v === 'attendance') renderAttendance();
    };
    const sub = (i, q, fail) => regs.unsub.push(F.onSnapshot(q, qs => { got.set(i, docsOf(qs)); emit(); }, fail || (() => { got.set(i, []); emit(); })));
    const own = () => { want = 3; ['uid', 'by', 'approver'].forEach((f, i) => sub(i, F.query(col, W(f, '==', cloud.uid)))); };
    if (everyone) sub(0, col, own); else own();
  };
  // the Account Manager and a Proxy attendance person see everyone's; others their own and those they approve.
  // Managers also see everyone's leave, so an approved leave never reads as "Absent" for them.
  watch(regCol(), all, 'list');
  watch(lvCol(), all || oc.role === 'manager', 'leaves');
}
const lvPendingForMe = () => (regs.leaves || []).filter(r => r.status === 'pending' && r.uid !== cloud.uid && (r.approver === cloud.uid || (orgCtx() && isAdminRole(orgCtx().role))));
const reqPendingN = () => regPendingForMe().length + lvPendingForMe().length;
const regPendingForMe = () => (regs.list || []).filter(r => r.status === 'pending' && r.uid !== cloud.uid && (r.approver === cloud.uid || (orgCtx() && isAdminRole(orgCtx().role))));
const regApprover = () => !!(orgCtx() && (isAdminRole(orgCtx().role) || (regs.list || []).concat(regs.leaves || []).some(r => r.approver === cloud.uid)));
const lvDays = x => Math.round((parseDay(x.to) - parseDay(x.from)) / 864e5) + 1;
const regT = r => { const at = +r.inAt || +r.outAt, date = at ? dayKey(at) : r.date;
  const t = ms => ms ? hhmm(+ms) + (dayKey(+ms) !== date ? ' (' + fmtShort(dayKey(+ms)) + ')' : '') : '';
  return {date, in:t(r.inAt), out:t(r.outAt)}; };
const regTxt = r => { const t = regT(r), f = v => hm12(v.slice(0, 5)) + v.slice(5); return [t.in ? 'in ' + f(t.in) : '', t.out ? 'out ' + f(t.out) : ''].filter(Boolean).join(' · '); };
const reqWhen = x => x.kind === 'leave' ? `${esc(fmtShort(x.from))}${x.to !== x.from ? ' – ' + esc(fmtShort(x.to)) : ''} <span class="stat">(${plural(lvDays(x), 'day')})</span>`
  : `${esc(fmtShort(regT(x).date))} <span class="stat">${esc(regTxt(x))}</span>`;
function reqTable(L, mode){
  if (!L.length) return '';
  const p = x => x.kind === 'leave' ? 'lv' : 'reg';
  const act = x => mode === 'approve' && x.status === 'pending' ? `<button class="primary" data-${p(x)}ok="${esc(x.id)}">Approve</button> <button data-${p(x)}no="${esc(x.id)}">Reject</button>`
    : `<span class="upill ${RST[x.status][1]}">${RST[x.status][0]}</span>${x.status !== 'pending' && x.decidedName ? `<span class="sub2">by ${esc(x.decidedName)}</span>` : ''}${mode !== 'approve' && x.status === 'pending' && x.by === cloud.uid ? ` <button class="linkb" data-${p(x)}del="${esc(x.id)}">Withdraw</button>` : ''}`;
  return `<div class="awrap"><table class="atbl"><thead><tr><th>Person</th><th>Request</th><th>When</th><th>Reason</th><th>${mode === 'approve' ? '' : 'Status'}</th></tr></thead><tbody>
    ${L.map(x => `<tr><td><b>${esc(x.name || '')}</b>${x.by !== x.uid ? `<span class="sub2">sent by ${esc(x.byName || '')}</span>` : ''}</td><td>${x.kind === 'leave' ? '🌴 Leave' : '🕘 Regularize'}</td><td>${reqWhen(x)}</td><td class="stat">${esc(x.reason || '')}</td><td style="white-space:nowrap">${act(x)}</td></tr>`).join('')}
    </tbody></table></div>`;
}
const reqAll = () => (regs.list || []).map(x => Object.assign({kind:'reg'}, x)).concat((regs.leaves || []).map(x => Object.assign({kind:'leave'}, x))).sort((a, b) => (b.at || 0) - (a.at || 0));
function attApprovals(){
  regLoad();
  if (!regs.list) return '<div class="empty">Loading…</div>';
  const mineToDecide = x => x.uid !== cloud.uid && (x.approver === cloud.uid || isAdminRole(orgCtx().role));
  const P = reqAll().filter(x => x.status === 'pending' && mineToDecide(x)), D = reqAll().filter(x => x.status !== 'pending' && mineToDecide(x)).slice(0, 20);
  return (P.length ? reqTable(P, 'approve') : '<div class="empty">Nothing waiting for your approval. 👏</div>')
    + (D.length ? `<h3 style="font-size:13px;margin:16px 0 6px">Decided</h3>` + reqTable(D, 'done') : '');
}
// who approves: the reporting manager while still in the organization, else the Account Manager
async function attApprover(m){
  const oc = orgCtx(), {F, fs} = cloud, boss = m.reportsTo, am = oc.org.adminUid || '';
  if (!boss) return am;
  for (const c of ['members', 'dir']){      // staff can't read members/, but everyone reads the directory
    try { const s = await F.getDoc(F.doc(fs, 'orgs', oc.orgId, c, boss)); if (s.exists()){ const d = s.data(); return d.removed || d.active === false ? am : boss; } } catch(e){}
  }
  return boss;
}
// save a request; if the rules say the manager is gone (we couldn't tell), it goes to the Account Manager
async function reqSend(col, r, who){
  try { await cloud.F.addDoc(col, r); }
  catch(e){
    const am = orgCtx().org.adminUid || '';
    if (e.code !== 'permission-denied' || !am || am === r.approver || am === who) throw e;
    Object.assign(r, {approver:am, approverName:'Account Manager'}); await cloud.F.addDoc(col, r);
  }
}
async function regSubmit(){
  const fail = t => { const e = $('#reqErr'); if (e) e.textContent = t; else info(t); };
  const {F, fs} = cloud, oc = orgCtx(), who = att.req.uid, d = $('#rgDate').value, i = $('#rgIn').value, o = $('#rgOut').value, why = $('#rgWhy').value.trim();
  if (!d) return fail('Pick the date.'); if (!i && !o) return fail('Enter the check-in or check-out time that was missed.'); if (!why) return fail('Add a reason.');
  const at = t => { const x = parseDay(d); const [hh, mm] = t.split(':').map(Number); x.setHours(hh, mm, 0, 0); return x.getTime(); };
  if ((i && at(i) > Date.now()) || (o && at(o) > Date.now())) return fail("That time hasn't happened yet.");
  if (i && o && at(o) <= at(i)) return fail('Check-out must be after check-in.');
  try {
    const m = who === cloud.uid ? oc.me : (await F.getDoc(F.doc(fs, 'orgs', oc.orgId, 'members', who))).data() || {};
    const approver = await attApprover(m);
    if (!approver || approver === who) return fail('This person has no reporting manager to approve it. Ask the Account Manager to set "Reports to".');
    const r = {uid:who, name:fullName(m) || '', by:cloud.uid, byName:fullName(oc.me) || '', date:d, inTime:i || '', outTime:o || '', inAt:i ? at(i) : 0, outAt:o ? at(o) : 0, reason:why, status:'pending', approver, approverName:approver === m.reportsTo && m.reportsToName || 'Account Manager', at:Date.now()};
    await reqSend(regCol(), r, who);
    info(`Sent to ${r.approverName} for approval.`); att.tab = 'reg'; if (att.req) reqClose();
  } catch(e){ fail('Could not send: ' + errText(e)); }
}
async function lvSubmit(){
  const fail = t => { const e = $('#reqErr'); if (e) e.textContent = t; else info(t); };
  const {F, fs} = cloud, oc = orgCtx(), who = att.req.uid, from = $('#lvFrom').value, to = $('#lvTo').value, why = $('#lvWhy').value.trim();
  if (!from || !to) return fail('Pick the dates.'); if (to < from) return fail('"To" must be on or after "From".'); if (!why) return fail('Add a reason.');
  if ((regs.leaves || []).some(x => x.uid === who && x.status !== 'rejected' && x.from <= to && x.to >= from)) return fail('There is already a leave request for these dates.');
  try {
    const m = who === cloud.uid ? oc.me : (await F.getDoc(F.doc(fs, 'orgs', oc.orgId, 'members', who))).data() || {};
    const approver = await attApprover(m);
    if (!approver || approver === who) return fail('This person has no reporting manager to approve it. Ask the Account Manager to set "Reports to".');
    const r = {uid:who, name:fullName(m) || '', by:cloud.uid, byName:fullName(oc.me) || '', from, to, reason:why, status:'pending', approver, approverName:approver === m.reportsTo && m.reportsToName || 'Account Manager', at:Date.now()};
    await reqSend(lvCol(), r, who);
    info(`Leave request (${plural(lvDays(r), 'day')}) sent to ${r.approverName}.`); att.tab = 'leave'; if (att.req) reqClose();
  } catch(e){ fail('Could not send: ' + errText(e)); }
}
async function lvDecide(id, ok){
  const r = (regs.leaves || []).find(x => x.id === id); if (!r) return;
  try { await cloud.F.updateDoc(lvRef(id), {status:ok ? 'approved' : 'rejected', decidedBy:cloud.uid, decidedName:fullName(orgCtx().me) || '', decidedAt:Date.now()});
    info(ok ? `Leave approved for ${r.name}.` : 'Leave not approved.'); }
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
  try { await b.commit(); info(ok ? `Approved: ${r.name}'s attendance for ${fmtShort(regT(r).date)} is updated.` : 'Request not approved.'); attHome.px = null; }
  catch(e){ info('Could not save: ' + errText(e)); }
}
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-regok],[data-regno],[data-regdel],[data-lvok],[data-lvno],[data-lvdel]'); if (!a) return;
  if (a.dataset.lvok) return lvDecide(a.dataset.lvok, true);
  if (a.dataset.lvno) return lvDecide(a.dataset.lvno, false);
  if (a.dataset.lvdel){ if (!confirm('Withdraw this leave request?')) return; try { await cloud.F.deleteDoc(lvRef(a.dataset.lvdel)); info('Withdrawn.'); } catch(err){ info(errText(err)); } return; }
  if (a.dataset.regok) return regDecide(a.dataset.regok, true);
  if (a.dataset.regno) return regDecide(a.dataset.regno, false);
  if (a.dataset.regdel){ if (!confirm('Withdraw this request?')) return; try { await cloud.F.deleteDoc(regRef(a.dataset.regdel)); info('Withdrawn.'); } catch(err){ info(errText(err)); } return; }
});
document.addEventListener('submit', async e => {
  const f = {attRegForm:regSubmit, attLvForm:lvSubmit}[e.target.id]; if (!f) return;
  e.preventDefault(); e.stopPropagation(); const b = e.target.querySelector('[type=submit]'); if (b.disabled) return;
  b.disabled = true; await f(); b.disabled = false;
}, true);
function wRegs(){ return reqTable(reqAll().filter(x => x.status === 'pending' && x.uid !== cloud.uid && (x.approver === cloud.uid || isAdminRole(orgCtx().role))), 'approve'); }


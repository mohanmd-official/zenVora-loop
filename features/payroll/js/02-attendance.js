/* ================= attendance: check-in / check-out, team summary, pay ================= */
/* Leave and pay: the month's Sundays are the paid leave allowed (from the joining date). Any day without a check-in takes one.
   Leave left when the month is over is paid as extra days; days off beyond it are short days (day rate). Short hours (late, leaving
   early, a long break; more than SHORT_GRACE_MIN in a day) come off at the hour rate; once no leave is left, a day short by half the
   shift or more is 0.5 short day instead. OT (after the shift end, or working through the break) is paid; the two are not set off.
   A Sunday worked has no short hours; only time beyond the shift length is OT. Nobody present in the month: nothing is paid.
   These rules start in NEW_RULES_FROM: earlier months (already paid) are worked out by attSummaryOld, unchanged. */
const NEW_RULES_FROM = '2026-12';
const SHORT_GRACE_MIN = 10;
const dfx = x => Math.round((+x || 0) * 100) / 100;                // days, 2 decimals (0.44 day)
const att = {mode:null, month:todayKey.slice(0, 7), ev:{}, accts:[], detail:null, pop:null, unsub:null, key:'', gen:0, tick:null, edits:{}, editsOpen:false};
/* Pay (salary, overtime rate) lives in orgs/{org}/pay/{uid}, which the rules give to the Owner / Account Manager only: everyone
   else gets salary 0 here and no money is shown. Until a member's old pay keys are moved, they are still read from the member. */
const PAY_KEYS = ['salary', 'otMult'];
const payBook = {org:'', map:{}, busy:null, busyOrg:''};
const attCfg = a => { const mine = canPayAtt(), c = Object.assign({shiftStart:'09:00', shiftEnd:'18:00', brk:0, salary:0, otMult:1}, (a && a.att) || {},
    mine && a && payBook.org === orgCtx().orgId ? payBook.map[a.uid] : null);
  return mine ? c : Object.assign(c, {salary:0, otMult:1}); };
const noPayKeys = att => { const o = Object.assign({}, att); PAY_KEYS.forEach(k => delete o[k]); return o; };
/* reads the pay records and moves pay keys still in member documents over to them. false: not allowed, or it could not load */
function payLoad(){
  const oc = orgCtx(); if (!cloud || !oc || !canPayAtt()) return Promise.resolve(false);
  const org = oc.orgId; if (payBook.busy && payBook.busyOrg === org) return payBook.busy;
  payBook.busyOrg = org;
  return payBook.busy = (async () => {
    const {F, fs} = cloud;
    const [ps, ms] = await Promise.all([F.getDocs(F.collection(fs, 'orgs', org, 'pay')), F.getDocs(F.collection(fs, 'orgs', org, 'members'))]);
    const map = {}; ps.docs.forEach(d => { map[d.id] = d.data(); });
    for (const d of ms.docs){
      const old = d.data().att || {}; if (!PAY_KEYS.some(k => k in old)) continue;
      const moved = {}; PAY_KEYS.forEach(k => { if (k in old) moved[k] = old[k]; });
      const b = F.writeBatch(fs);                 // copy and remove together: nothing is lost if this fails
      if (!map[d.id]) b.set(F.doc(fs, 'orgs', org, 'pay', d.id), moved);
      b.update(F.doc(fs, 'orgs', org, 'members', d.id), {att:noPayKeys(old)});
      try { await b.commit(); map[d.id] = map[d.id] || moved; } catch(e){ console.warn('pay not moved', d.id, e.code || e.message); }
    }
    payBook.org = org; payBook.map = map; return true;
  })().catch(e => { console.warn('pay', e.code || e.message); return false; }).finally(() => { payBook.busy = null; });
}
const shiftTxt = c => c.brkS && c.brkE ? `${hm12(c.shiftStart)} – ${hm12(c.brkS)}, ${hm12(c.brkE)} – ${hm12(c.shiftEnd)}` : `${hm12(c.shiftStart)} – ${hm12(c.shiftEnd)}`;
/* work timing fields (People → Add / Edit, Attendance → shift settings): start, end, unpaid break (e.g. 9:30–7:00 with a 60 min lunch) */
const wtFields = (pre, c) => `<label>Work starts<input type="time" id="${pre}S" value="${esc(c.shiftStart)}"></label><label>Work ends<input type="time" id="${pre}E" value="${esc(c.shiftEnd)}"></label>
  <label>Break from<input type="time" id="${pre}BS" value="${esc(c.brkS || '')}" title="Optional: lunch / break start, e.g. 3:00 PM"></label><label>Break to<input type="time" id="${pre}BE" value="${esc(c.brkE || '')}" title="Back from the break, e.g. 4:00 PM"></label>`;
function wtRead(pre, prev){
  const g = k => ($('#' + pre + k) || {}).value || '', S = g('S') || '09:00', E = g('E') || '18:00', BS = g('BS'), BE = g('BE');
  if (toMin(E) <= toMin(S)) throw custom('Work end time must be after the start time.');
  if (!!BS !== !!BE) throw custom('Enter both the break start and the break end, or leave both empty.');
  if (BS && !(toMin(S) < toMin(BS) && toMin(BS) < toMin(BE) && toMin(BE) < toMin(E))) throw custom('The break must be inside the working hours, and end after it starts.');
  return Object.assign({shiftStart:'09:00', shiftEnd:'18:00', brk:0}, prev || {}, {shiftStart:S, shiftEnd:E, brkS:BS, brkE:BE, brk:BS ? toMin(BE) - toMin(BS) : 0});
}
const shiftMs = c => Math.max(1, toMin(c.shiftEnd) - toMin(c.shiftStart) - (+c.brk || 0)) * 60000;
const canManageAtt = () => { const oc = orgCtx(); return !!(oc && (oc.support || isAdminRole(oc.role) || oc.role === 'manager')); };
const attRO = () => !!(orgCtx() && orgCtx().support);          // Zenvora support: look, don't touch
const isProxyMe = () => { const oc = orgCtx(); return !!(oc && !oc.support && feat('attendance') && oc.me && oc.me.attProxy); };
const canMarkAtt = () => !attRO() && (isProxyMe() || canManageAtt());
const attSelf = () => { const oc = orgCtx(); return !!(oc && !oc.support && attRequired(oc.me)); };   // people with Attendance required (Owners / Account Managers: off unless turned on)
const payOn = () => feat('payroll');
const paySee = () => payOn() && canPayAtt();          // salary, payable, pay card, salary CSV columns
// salary and OT rate: admins only. A Manager changes others' work timing and punches, never their own.
const canPayAtt = () => { const oc = orgCtx(); return !!(oc && !oc.support && isAdminRole(oc.role)); };
const attOwnLocked = uid => uid === cloud.uid && !canPayAtt();
const attCol = uid => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attendance', uid, 'events');
const editsCol = uid => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'attendance', uid, 'edits');      // who changed which day (write-once)

function attReset(){ if (att.unsub){ att.unsub(); att.unsub = null; } clearInterval(att.tick); regStop(); Object.assign(att, {edits:{}, gen:att.gen + 1, mode:null, ev:{}, accts:[], acctsOrg:'', sel:null, wk:null, tab:'week', detail:null, key:''}); if (att.req) reqClose(); }

// Pair check-ins with check-outs (several sessions per day are fine)
function sessionsOf(events){
  const ev = (events || []).filter(e => e.at != null).sort((a, b) => a.at - b.at), out = [];
  let open = null;
  const MAX = 16 * 3600000;                         // a forgotten check-out never runs into the next working day
  const abandon = () => { out.push({in:open.at, out:null, ids:[open.id], m:open.src === 'manager'}); open = null; };
  for (const e of ev){
    if (open && (e.at - open.at > MAX || (e.type === 'in' && dayKey(e.at) !== dayKey(open.at)))) abandon();
    if (e.type === 'in'){ if (!open) open = e; }
    else if (open){ out.push({in:open.at, out:e.at, ids:[open.id, e.id], m:open.src === 'manager' || e.src === 'manager'}); open = null; }
  }
  if (open) out.push({in:open.at, out:null, ids:[open.id], m:open.src === 'manager'});
  return out;
}
/* one day against the work timing (times to the minute). The break is a length, not a fixed hour: a gap longer than it is short
   time, working through it is OT. Arriving before the shift start counts for nothing. `now` closes a session still open. */
function dayTimes(k, ss, c, now){
  const at = t => parseDay(k).setHours(0, toMin(t), 0, 0), min = t => Math.floor(t / 60000) * 60000, over = (a, b, x, y) => Math.max(0, Math.min(b, y) - Math.max(a, x));
  const S = at(c.shiftStart), E = at(c.shiftEnd), fixed = !!(c.brkS && c.brkE), bs = fixed ? at(c.brkS) : 0, be = fixed ? at(c.brkE) : 0;
  const iv = ss.map(s => [min(s.in), s.out ? min(s.out) : now ? min(now) : 0]).filter(v => v[1] > v[0]).sort((a, b) => a[0] - b[0]);
  if (parseDay(k).getDay() === 0) return {late:0, early:0, long:0, ot:Math.max(0, iv.reduce((t, [a, b]) => t + b - a, 0) - shiftMs(c))};   // holiday: never short
  const after = iv.reduce((t, [a, b]) => t + Math.max(0, b - Math.max(a, E)), 0);
  const win = iv.map(([a, b]) => [Math.max(a, S), Math.min(b, E)]).filter(v => v[1] > v[0]);
  if (!win.length) return {late:shiftMs(c), early:0, long:0, ot:after};
  const first = win[0][0], last = win[win.length - 1][1], sched = (a, b) => Math.max(0, b - a - (fixed ? over(a, b, bs, be) : 0));
  const gap = last - first - win.reduce((t, [a, b]) => t + b - a, 0), allow = fixed ? over(first, last, bs, be) : (+c.brk || 0) * 60000;
  return {late:sched(S, first), early:sched(last, E), long:Math.max(0, gap - allow), ot:after + (fixed ? Math.max(0, allow - gap) : 0)};
}
// the month under the rules in force then
function attSummary(events, mk, acc){
  if (mk >= NEW_RULES_FROM) return attSummaryNew(events, mk, acc);
  const S = attSummaryOld(events, mk, acc);                   // old figures, plus the names the screens read
  return Object.assign(S, {old:true, absent:false, allowed:S.offs, balance:S.offsLeft, excess:S.lop, halfDays:0, pendDays:0, lateMs:0, earlyMs:0, longMs:0, shAmt:0});
}
// before NEW_RULES_FROM: 4 leave days a month earned by working, short hours counted as leave (do not change: those months are paid)
function attSummaryOld(events, mk, acc){
  const OFFS_PER_MONTH = 4, SHORT_GRACE_MIN = 15;              // the old rules' own values
  const c = attCfg(acc), sh = shiftMs(c), B = monthBounds(mk), now = Date.now();
  const evs0 = (events || []).filter(e => e.at != null), firstEv = evs0.length ? dayKey(Math.min(...evs0.map(e => e.at))) : null;
  let join = acc && acc.createdAt ? dayKey(acc.createdAt) : B.s; if (firstEv && firstEv < join) join = firstEv;
  const byDay = {};
  sessionsOf(events).forEach(s => (byDay[dayKey(s.in)] = byDay[dayKey(s.in)] || []).push(s));
  const rows = []; let P = 0, L = 0, H = 0, OT = 0, SH = 0, effMonth = 0, sun = 0, ahead = 0, aheadFrom = '';
  for (let k = B.s; k <= B.e; k = shiftDay(k, 1)){
    if (k >= join) effMonth++;
    const ss = byDay[k] || [];
    if (k > todayKey && k >= join){ ahead++; aheadFrom = aheadFrom || k; }      // days still to come: not paid yet ("so far")
    if (k > todayKey || k < join){ rows.push({k, st:k > todayKey ? 'future' : 'na', ss}); continue; }
    const open = ss.find(s => !s.out);
    const worked = ss.reduce((t, s) => t + (s.out ? s.out - s.in : (k === todayKey ? now - s.in : 0)), 0);
    const ot = Math.max(0, worked - sh);
    let st;
    if (ss.length){ st = open ? (k < todayKey ? 'missed' : 'in') : 'present'; P++; if (parseDay(k).getDay() === 0) sun++; }
    else { st = k === todayKey ? 'notyet' : 'leave'; if (st === 'notyet'){ ahead++; aheadFrom = k; } }
    if (st === 'leave') L++;
    const short = st === 'present' && k < todayKey && sh - worked > SHORT_GRACE_MIN * 60000 ? sh - worked : 0;   // finished days only
    H += worked; OT += ot; SH += short;
    rows.push({k, st, ss, worked, ot, short});
  }
  if (acc && acc.role && !attRequired(acc)){ L = 0; SH = 0; OT = 0; }          // Attendance not required: never absent, full salary, no extras
  const noAtt = !!(acc && acc.role && !attRequired(acc));
  /* Nothing is paid for days before joining. The month's allocated leave (offs) is pro-rata to the days employed in it:
     round(4 × days employed ÷ days in the month). */
  const offs = Math.round(OFFS_PER_MONTH * effMonth / B.days);
  /* Allocated leave (OFFS_PER_MONTH = 4 a month) is EARNED BY WORKING: the full 4 for a full month's work (month − 4 days),
     less in proportion when someone works less, nothing when they don't work at all. Leave taken beyond what was earned is
     deducted (lop). At month end, allocated leave not taken is paid as extra days (otDays): 30 days worked = salary + 4 days. */
  const shortD = SH / sh, used = L + shortD, offsLeft = Math.max(0, offs - used);
  const W = Math.max(0, P - shortD), need = Math.max(1, effMonth - offs);
  const earned = noAtt ? offs : Math.min(offs, offs * W / need);
  const lop = noAtt ? 0 : Math.max(0, used - Math.min(used, earned));
  const otDays = noAtt || B.e >= todayKey ? 0 : Math.max(0, earned - used);          // unused allocated leave, credited once the month is over
  const perDay = (+c.salary || 0) / B.days, perHour = perDay / (sh / 3600000), mult = +c.otMult || 1;
  const base = perDay * effMonth, lopAmt = lop * perDay, otDayPay = otDays * perDay, otHrPay = (OT / 3600000) * perHour * mult;
  const inc = acc && acc._inc != null ? +acc._inc || 0 : acc && att.inc && att.incM === mk && att.inc[acc.uid] != null ? +att.inc[acc.uid] || 0 : 0;
  // the current month pays only what is earned so far: today (not checked in yet) and the days after it come off until they are worked
  const aheadAmt = noAtt ? 0 : ahead * perDay;
  const noNeg0 = v => Math.abs(v) < 0.5 ? 0 : v;                     // float leftovers never show as ₹-0
  const salary = noNeg0(base - lopAmt - aheadAmt), pay0 = noNeg0(salary + otDayPay + otHrPay);
  return {noAtt, rows, c, sh, B, P, L, H, OT, SH, shortD, offsLeft, lop, otDays, W, need, earned, used, offs, sun, offsUsed:Math.min(used, offs), perDay, perHour, mult, base, lopAmt, otDayPay, otHrPay, inc,
          ahead:noAtt ? 0 : ahead, aheadFrom, aheadAmt, salary, extra:otDayPay + otHrPay, pay:pay0 + inc, done:B.e < todayKey, effMonth};
}
function attSummaryNew(events, mk, acc){
  const c = attCfg(acc), sh = shiftMs(c), B = monthBounds(mk), now = Date.now();
  const evs0 = (events || []).filter(e => e.at != null), firstEv = evs0.length ? dayKey(Math.min(...evs0.map(e => e.at))) : null;
  let join = acc && acc.createdAt ? dayKey(acc.createdAt) : B.s; if (firstEv && firstEv < join) join = firstEv;
  const noAtt = !!(acc && acc.role && !attRequired(acc));     // Attendance not required: never absent, full salary, no extras
  const mine = days(B.s, B.e).filter(k => k >= join), effMonth = mine.length, allowed = mine.filter(k => parseDay(k).getDay() === 0).length;   // nothing before joining
  const byDay = {};
  sessionsOf(events).forEach(s => (byDay[dayKey(s.in)] = byDay[dayKey(s.in)] || []).push(s));
  const rows = []; let P = 0, L = 0, H = 0, OT = 0, SH = 0, sun = 0, halfDays = 0, lateMs = 0, earlyMs = 0, longMs = 0, ahead = 0, aheadFrom = '';
  for (let k = B.s; k <= B.e; k = shiftDay(k, 1)){
    const ss = byDay[k] || [];
    if (k > todayKey && k >= join){ ahead++; aheadFrom = aheadFrom || k; }      // days still to come: not paid yet ("so far")
    if (k > todayKey || k < join){ rows.push({k, st:k > todayKey ? 'future' : 'na', ss}); continue; }
    const open = ss.find(s => !s.out);
    const worked = ss.reduce((t, s) => t + (s.out ? s.out - s.in : (k === todayKey ? now - s.in : 0)), 0);
    let st, ot = 0, short = 0, half = false;
    if (ss.length){ st = open ? (k < todayKey ? 'missed' : 'in') : 'present'; P++; if (parseDay(k).getDay() === 0) sun++; }
    else { st = k === todayKey ? 'notyet' : 'leave'; if (st === 'notyet'){ ahead++; aheadFrom = k; } }
    if (ss.length && !noAtt){
      const t = dayTimes(k, ss, c, k === todayKey ? now : 0), miss = t.late + t.early + t.long; ot = t.ot;
      if (st === 'present' && k < todayKey && miss > SHORT_GRACE_MIN * 60000){          // finished days only
        if (L >= allowed && miss >= sh / 2){ half = true; halfDays += 0.5; }            // no leave left at this point in the month
        else { short = miss; lateMs += t.late; earlyMs += t.early; longMs += t.long; }
      }
    }
    if (st === 'leave' && !noAtt) L++;
    H += worked; OT += ot; SH += short;
    rows.push({k, st, ss, worked, ot, short, half});
  }
  const done = B.e < todayKey, balance = Math.max(0, allowed - L), excess = Math.max(0, L - allowed), lop = excess + halfDays;
  const absent = !noAtt && effMonth > 0 && !P;                 // not one day present: no salary, no paid Sundays, no unused leave
  const otDays = noAtt || absent || !done ? 0 : balance, pendDays = noAtt || absent || done ? 0 : balance;     // unused leave is paid once the month is over
  const perDay = (+c.salary || 0) / B.days, perHour = perDay / (sh / 3600000), mult = +c.otMult || 1;
  const base = perDay * effMonth, lopAmt = lop * perDay, shAmt = (SH / 3600000) * perHour, otDayPay = otDays * perDay, otHrPay = (OT / 3600000) * perHour * mult;
  const inc = acc && acc._inc != null ? +acc._inc || 0 : acc && att.inc && att.incM === mk && att.inc[acc.uid] != null ? +att.inc[acc.uid] || 0 : 0;
  // the current month pays only what is earned so far: today (not checked in yet) and the days after it come off until they are worked
  const aheadAmt = noAtt ? 0 : ahead * perDay;
  const noNeg0 = v => Math.abs(v) < 0.5 ? 0 : v;                     // float leftovers never show as ₹-0
  const salary = absent ? 0 : noNeg0(base - lopAmt - shAmt - aheadAmt), extra = otDayPay + otHrPay;
  return {noAtt, absent, rows, c, sh, B, P, L, H, OT, SH, shortD:SH / sh, sun, allowed, offs:allowed, used:L, offsUsed:Math.min(L, allowed), balance, offsLeft:balance, excess, halfDays, lop, otDays, pendDays,
          lateMs, earlyMs, longMs, perDay, perHour, mult, base, lopAmt, shAmt, otDayPay, otHrPay, inc,
          ahead:noAtt ? 0 : ahead, aheadFrom, aheadAmt, salary, extra, pay:Math.max(0, noNeg0(salary + extra)) + inc, done, effMonth};
}

// the staff who check in
async function attMembers(){
  return (await cloud.F.getDocs(cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'members'))).docs.map(d => Object.assign({uid:d.id}, d.data())).filter(a => !a.removed && attRequired(a))
    .sort((a, b) => roleRank(a.role) - roleRank(b.role) || fullName(a).localeCompare(fullName(b)));
}
async function attLoad(){
  if (!cloud || !cloud.uid || !orgCtx()) return;
  if (att.mode === 'me') return atsLoad();
  const key = orgCtx().orgId + '|' + att.mode + '|' + att.month + '|' + (att.detail || '');
  if (key === att.key) return;
  att.key = key; att.edits = {}; const gen = ++att.gen;
  if (att.unsub){ att.unsub(); att.unsub = null; }
  const {F, fs} = cloud, B = monthBounds(att.month);
  const from = F.Timestamp.fromDate(parseDay(shiftDay(B.s, -1))), to = F.Timestamp.fromDate(parseDay(shiftDay(B.e, 2)));
  const q = uid => F.query(attCol(uid), F.where('at', '>=', from), F.where('at', '<', to));
  const map = d => { const x = d.data({serverTimestamps:'estimate'}); return {id:d.id, type:x.type, src:x.src, at:tsMs(x.at)}; };
  const live = () => gen === att.gen && att.key === key;
  const watch = (uid, done) => F.onSnapshot(q(uid), qs => { att.ev[uid] = qs.docs.map(map); const c = att.edits[uid + '|' + key.split('|')[2]]; if (c) c.stale = true; done(); },
    e => { if (!attRO()) info('Attendance could not load: ' + (e.code || e.message)); att.ev[uid] = att.ev[uid] || []; done(); });
  const show = () => { if (live() && state.settings.view === 'attendance') renderAttendance(); };
  try {
    await payLoad();
    const accts = await attMembers(); if (!live()) return;
    att.accts = accts; att.acctsOrg = orgCtx().orgId;
    if (paySee() && ZL.api('dental-clinic')){ const m0 = att.month; ZL.api('dental-clinic').loadIncentives(m0).then(m => { att.inc = m; att.incM = m0; show(); }); }
    if (att.detail){ att.unsub = watch(att.detail, show); return; }
    const got = new Set(), subs = accts.map(a => watch(a.uid, () => { got.add(a.uid); if (got.size >= accts.length) show(); }));
    att.unsub = () => subs.forEach(u => u());
    if (!accts.length) show();
  } catch(e){ info('Attendance could not load: ' + (e.code || e.message)); }
}

function renderAttendance(){
  if (!cloud || !cloud.uid || !orgCtx()) return;
  regLoad();
  const mgr = canManageAtt(), modes = [mgr && 'team', (attSelf() || canMarkAtt()) && 'me', !attRO() && regApprover() && 'appr'].filter(Boolean);
  if (attRO()) att.mode = 'team'; else if (!modes.includes(att.mode)) att.mode = modes[0] || 'me';
  $('#attMode').hidden = modes.length < 2 || attRO();
  document.querySelectorAll('#attMode button').forEach(b => { b.hidden = !modes.includes(b.dataset.m); b.classList.toggle('on', b.dataset.m === att.mode); });
  { const n = reqPendingN(), ab = $('#attMode [data-m=appr]'); if (ab) ab.textContent = 'Approvals' + (n ? ` (${n})` : ''); }
  const cur = att.month === todayKey.slice(0, 7);
  $('#attTitle').textContent = parseDay(att.month + '-01').toLocaleDateString([], {month:'long', year:'numeric'});
  $('#attNow').disabled = cur;
  { const one = att.mode === 'me'; $('#attBar').style.display = one && $('#attMode').hidden ? 'none' : ''; $('#attBar .daynav').style.display = $('#attTitle').style.display = one ? 'none' : ''; }
  $('#attExport').hidden = !(mgr && att.mode === 'team' && !att.detail);
  attLoad();
  const body = $('#attBody');
  if (body.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;   // don't wipe a form being typed in
  if (body.querySelector('[data-ed].dirty')) return;                                                       // nor unsaved attendance edits
  const sx = (body.querySelector('.ats-staff') || {}).scrollLeft || 0, dy = (body.querySelector('.at-dlg') || {}).scrollTop || 0;
  body.innerHTML = att.mode === 'me' ? atsHtml() : att.mode === 'appr' ? attApprovals() : att.detail ? attDetail() : attTeam();
  { const st = body.querySelector('.ats-staff'); if (st) st.scrollLeft = sx; }
  { const dl = body.querySelector('.at-dlg'); if (dl) dl.scrollTop = dy; }
  numberTables(body);
  attTick();
}

/* Mark attendance: an attendance proxy (or a manager) checks staff in and out */
function markList(accts, ev){
  const rows = accts.filter(a => a.active !== false).map(a => {
    const ss = sessionsOf(ev[a.uid] || []).filter(x => dayKey(x.in) === todayKey), open = ss.find(x => !x.out), last = ss[ss.length - 1];
    return `<tr data-mk="${esc(a.uid)}"><td><b>${esc(fullName(a))}</b>${a.uid === cloud.uid ? ' <span class="stat">(you)</span>' : ''}<div class="stat">${esc(titleOf(a) || ROLE_LABEL[a.role] || '')}</div></td>
      <td>${open ? `<span class="astat in">In since ${esc(timeOnly(open.in))}</span>` : ss.length ? `<span class="astat out">Out at ${esc(timeOnly(last.out))}</span>` : leaveOn(a.uid, todayKey) ? '<span class="astat leave">On leave</span>' : '<span class="astat notyet">Not in yet</span>'}</td>
      <td class="stat">${ss.map(x => `${esc(timeOnly(x.in))}–${x.out ? esc(timeOnly(x.out)) : '…'}`).join(', ') || '—'}</td>
      <td style="text-align:right"><button class="pbtn sm ${open ? 'out' : 'in'}" data-mkt="${open ? 'out' : 'in'}">${open ? 'Check out' : ss.length ? 'Check in again' : 'Check in'}</button></td></tr>`; }).join('');
  return `<div class="awrap"><table class="atbl"><thead><tr><th>Staff</th><th>Now</th><th>Today</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="stat">No staff yet.</td></tr>'}</tbody></table></div>`;
}
async function proxyPunch(uid, type, btn){
  if (uid === cloud.uid){ await punch(type, btn || {}); return true; }      // your own row is a self check-in (the rules accept nothing else from a Manager)
  if (!navigator.onLine) return info("You're offline. Connect to the internet first.");
  const {F} = cloud; if (btn) btn.disabled = true;
  try { await F.addDoc(attCol(uid), {type, at:F.serverTimestamp(), src:'proxy', by:cloud.uid}); info(type === 'in' ? 'Checked in ✔' : 'Checked out ✔'); return true; }
  catch(e){ info('Could not save: ' + (e.code || e.message)); if (btn) btn.disabled = false; return false; }
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-mkt]'); if (!b) return;
  const uid = b.closest('[data-mk]').dataset.mk;
  if (!(await proxyPunch(uid, b.dataset.mkt, b))) return;
  if (state.settings.view === 'home'){ attHome.px = null; renderHome(); } else { att.key = ''; renderAttendance(); }
});
const OLD_NOTE = 'Calculated with the old rules (before Dec 2026)';
// the month in five tiles (Team pop-up, a person's page, Attendance summary)
function attTiles(S){
  const t = (l, v, help, cls = '') => `<div class="at-tile"><span>${l}</span><b class="${cls}">${v}</b><em>${help}</em></div>`;
  const parts = [['late', S.lateMs], ['left early', S.earlyMs], ['long break', S.longMs]].filter(x => x[1]).map(([l, v]) => `${l} ${hm(v)}`).join(' · ');
  return `${S.old ? `<div class="stat at-old">${OLD_NOTE}</div>` : ''}<div class="at-tiles">
    ${t('Present', plural(S.P, 'day'), 'days with a check-in')}
    ${t('Leave balance', S.noAtt ? '—' : `${dfx(S.balance)}/${S.allowed}`, S.noAtt ? 'attendance not required' : `${dfx(S.used)} taken · ${S.old ? `${S.allowed} allocated` : plural(S.allowed, 'Sunday')}`)}
    ${t('Short days', dfx(S.lop), S.old ? 'leave deducted' : S.halfDays ? `${S.excess} beyond balance · ${dfx(S.halfDays)} from half days` : 'leave beyond balance', S.lop ? 'neg' : '')}
    ${t('Short hours', S.SH ? hm(S.SH) : '—', S.old ? 'counted in leave taken' : parts || 'late, left early, long break', S.SH ? 'neg' : '')}
    ${t('OT hours', S.OT ? hm(S.OT) : '—', S.old ? 'beyond the shift length' : 'after shift end or in the break, not before start', S.OT ? 'ot' : '')}
  </div>`;
}
// how Payable is made up (money: only shown to the Owner / Account Manager, the callers check paySee())
function attCalc(S){
  const ln = (l, d, v, cls = '') => `<div class="at-ln"><span>${l}${d ? `<i>${d}</i>` : ''}</span><b class="${cls}">${v}</b></div>`;
  const amt = (v, sign) => Math.round(v) ? `${sign > 0 ? '+' : '−'} ${inr(v)}` : '₹0', cls = (v, sign) => Math.round(v) ? sign > 0 ? 'ot' : 'neg' : '';
  const part = S.effMonth < S.B.days || S.ahead, sal = +S.c.salary;
  return `<div class="at-calc">
    ${!sal ? ln('Monthly salary', '', 'not set') : part && !S.absent ? ln(S.done ? 'Salary' : 'Salary so far', `${S.effMonth - S.ahead} of ${S.B.days} days · ${inr(sal)}/month`, inr(S.base - S.aheadAmt)) : ln('Monthly salary', '', inr(sal))}
    ${S.noAtt || !S.effMonth ? '' : S.absent ? ln('No days present', S.done ? 'absent the whole month: nothing is paid' : 'nothing is payable until a day is worked', '₹0', 'mut')
      : S.old ? ln('Unused leave paid', `${dfx(S.otDays)} days × ${inr(S.perDay)}`, amt(S.otDayPay, 1), cls(S.otDayPay, 1))
        + ln('Leave deducted', `${dfx(S.lop)} × ${inr(S.perDay)}`, amt(S.lopAmt, -1), cls(S.lopAmt, -1))
        + ln('OT hours', `${hm(S.OT)} × ${inr(S.perHour)}/h${S.mult !== 1 ? ` × ${S.mult}` : ''}`, amt(S.otHrPay, 1), cls(S.otHrPay, 1))
      : (S.done ? ln('Unused leave paid', `${plural(S.otDays, 'day')} × ${inr(S.perDay)}`, amt(S.otDayPay, 1), cls(S.otDayPay, 1))
        : ln('Unused leave', `${plural(S.pendDays, 'day')} left so far, paid at month end`, 'pending', 'mut'))
      + ln('Short days', `${dfx(S.lop)} × ${inr(S.perDay)}`, amt(S.lopAmt, -1), cls(S.lopAmt, -1))
      + ln('Short hours', `${hm(S.SH)} × ${inr(S.perHour)}/h`, amt(S.shAmt, -1), cls(S.shAmt, -1))
      + ln('OT hours', `${hm(S.OT)} × ${inr(S.perHour)}/h${S.mult !== 1 ? ` × ${S.mult}` : ''}`, amt(S.otHrPay, 1), cls(S.otHrPay, 1))}
    ${feat('clinic') && S.inc ? ln('Assist incentive', 'approved patient assists', '+ ' + inr(S.inc), 'ot') : ''}
    <div class="at-ln at-tot"><span>${S.done ? 'Payable for ' + parseDay(S.B.s).toLocaleDateString([], {month:'long'}) : 'Payable so far'}</span><b>${inr(S.pay)}</b></div></div>`;
}

const ST_LABEL = {present:'Present', in:'Checked in', leave:'Absent', missed:'Missed check-out', notyet:'Not checked in'};
function attTable(S){
  const rows = S.rows.filter(r => r.st !== 'future' && r.st !== 'na').reverse();
  if (!rows.length) return '<div class="empty" style="margin-top:10px">No working days in this month yet.</div>';
  let html = '', wk = null; const lv = r => (r.st === 'leave' || r.st === 'notyet') && leaveOn(att.detail, r.k);
  const wkTot = w => { const rs = rows.filter(r => weekStart(r.k) === w), sh = rs.reduce((a, r) => a + (r.short || 0), 0), hd = rs.filter(r => r.half).length; return `${hm(rs.reduce((a, r) => a + r.worked, 0))} worked · ${hm(rs.reduce((a, r) => a + r.ot, 0))} overtime${sh ? ` · ${hm(sh)} short` : ''}${hd ? ` · ${hd / 2} short day` : ''} · ${rs.filter(r => r.ss.length).length} day(s) present`; };
  rows.forEach(r => {
    const w = weekStart(r.k);
    if (w !== wk){ wk = w; html += `<tr class="wk"><td colspan="6">Week of ${esc(fmtDM(w))} – ${esc(fmtDM(shiftDay(w, 6)))} · ${wkTot(w)}</td></tr>`; }
    const first = r.ss[0], last = r.ss[r.ss.length - 1];
    html += `<tr>
      <td>${esc(fmtShort(r.k))}</td>
      <td>${lv(r) ? '<span class="astat leave">Leave · approved</span>' : `<span class="astat ${r.st}">${ST_LABEL[r.st]}</span>`}</td>
      <td>${first ? esc(timeOnly(first.in)) : '—'}</td>
      <td>${last && last.out ? esc(timeOnly(last.out)) : last ? '<span class="neg">—</span>' : '—'}</td>
      <td class="num">${r.ss.length ? hm(r.worked) : '—'}</td>
      <td class="num">${[r.ot ? `<span class="ot">+${hm(r.ot)}</span>` : '', r.short ? `<span class="neg">−${hm(r.short)} short</span>` : '', r.half ? '<span class="neg">½ short day</span>' : ''].filter(Boolean).join(' ') || '—'}</td>
    </tr>`;
  });
  return `<div class="awrap"><table class="atbl"><thead><tr><th>Date</th><th>Status</th><th>First in</th><th>Last out</th><th class="num">Worked</th><th class="num">Overtime / short</th></tr></thead><tbody>${html}</tbody></table></div>`;
}

/* Team: the month's leave allowance in one strip, one line per person (Today · Present · Leave balance · Short days · Short hours ·
   OT hours · Payable); tap a person for the pop-up with the calculation (attPop) and Edit times / Shift & salary */
const balPill = S => S.noAtt ? '—' : `<span class="at-bal${S.balance ? '' : ' zero'}">${dfx(S.balance)}/${S.allowed}</span>`;
function attTeam(){
  if (!att.accts.length) return att.key ? '<div class="empty">No people yet. The Account Manager adds them in People, then they can check in here.</div>' : '<div class="empty">Loading team…</div>';
  const cur = att.month === todayKey.slice(0, 7), pay = paySee(), B = monthBounds(att.month), suns = days(B.s, B.e).filter(k => parseDay(k).getDay() === 0).length;
  const none = '<span class="mut">—</span>';
  let inNow = 0, outNow = 0, notIn = 0, onLeave = 0, totPay = 0;
  const rows = att.accts.map(a => {
    const S = attSummary(att.ev[a.uid] || [], att.month, a), t = S.rows.find(r => r.k === todayKey);
    let today = ['—', ''];
    if (cur && t){
      if (t.st === 'in'){ inNow++; today = ['In since ' + timeOnly(t.ss.find(s => !s.out).in), 'in']; }
      else if (t.st === 'present'){ outNow++; today = ['Out · ' + hm(t.worked), 'out']; }
      else if (t.st === 'notyet' && leaveOn(a.uid, todayKey)){ onLeave++; today = ['On leave', 'out']; }
      else if (t.st === 'notyet'){ notIn++; today = ['Not in yet', 'notyet']; }
    }
    if (!a.active) today = ['Disabled', 'out'];
    totPay += S.pay;
    const figs = [S.noAtt ? '' : `Leave ${dfx(S.balance)}/${S.allowed}`, S.lop ? `<span class="neg">${dfx(S.lop)} short day${S.lop > 1 ? 's' : ''}</span>` : '', S.SH ? `<span class="neg">−${hm(S.SH)}</span>` : '', S.OT ? `<span class="ot">OT ${hm(S.OT)}</span>` : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="at-row${pay ? '' : ' nopay'}" data-atpop="${esc(a.uid)}">
      <span class="uav">${initial(fullName(a))}</span>
      <span class="at-n"><b>${esc(fullName(a))}</b><span class="stat">${esc([titleOf(a), shiftTxt(attCfg(a))].filter(Boolean).join(' · '))}</span><span class="at-figs">${figs}</span></span>
      <span class="at-t"><i class="at-dot ${today[1]}"></i>${esc(today[0])}</span>
      <span class="at-w">${S.P}</span><span class="at-w">${balPill(S)}</span>
      <span class="at-w">${S.lop ? `<span class="neg">${dfx(S.lop)}</span>` : '<span class="mut">0</span>'}</span>
      <span class="at-w">${S.SH ? `<span class="neg">${hm(S.SH)}</span>` : none}</span>
      <span class="at-w">${S.OT ? `<span class="ot">${hm(S.OT)}</span>` : none}</span>
      ${pay ? `<b class="num">${inr(S.pay)}</b>` : ''}<span class="at-go" aria-hidden="true">›</span></button>`;
  }).join('');
  return `<div class="at-strip">${cur ? `<div class="at-today"><span class="stat">Today:</span>
      <span class="at-k"><i class="at-dot in"></i><b>${inNow}</b> checked in</span><span class="at-k"><i class="at-dot out"></i><b>${outNow}</b> checked out</span><span class="at-k"><i class="at-dot notyet"></i><b>${notIn}</b> not in yet</span>${onLeave ? `<span class="at-k"><i class="at-dot out"></i><b>${onLeave}</b> on leave</span>` : ''}</div>` : ''}
      <span class="stat">${parseDay(B.s).toLocaleDateString([], {month:'long'})}</span>
      <span class="at-k"><b>${B.days}</b> days</span>${att.month < NEW_RULES_FROM ? `<span class="at-k">${OLD_NOTE}</span>` : `<span class="at-k"><b>${suns}</b> Sundays (holidays) → <b>${suns}</b> leave days allowed</span>`}
      <span class="sp"></span>${pay ? `<span class="at-pay"><span class="stat">Team payable ${cur ? 'so far' : ''}</span><b>${inr(totPay)}</b></span>` : ''}</div>
    <div class="at-card"><div class="at-row at-hd${pay ? '' : ' nopay'}"><span></span><span>Staff</span><span>Today</span><span class="at-w">Present</span><span class="at-w">Leave balance</span><span class="at-w">Short days</span><span class="at-w">Short hours</span><span class="at-w">OT hours</span>${pay ? '<span class="num">Payable</span>' : ''}<span></span></div>${rows}</div>
    <p class="stat">Tap a person for their days, hours${pay ? ' and pay' : ''}${attRO() ? '' : ', or to fix their times'}.</p>
    ${att.pop ? attPop() : ''}`;
}
/* the pop-up for one person: five tiles, then the calculation (money for the Owner / Account Manager only) */
function attPop(){
  const a = att.accts.find(x => x.uid === att.pop); if (!a){ att.pop = null; return ''; }
  const S = attSummary(att.ev[a.uid] || [], att.month, a), pay = paySee(), ro = attRO();
  return `<div class="ov on at-ov" data-atclose><div class="modal at-dlg" role="dialog" aria-label="${esc(fullName(a))}">
    <div class="at-ph"><span class="uav">${initial(fullName(a))}</span><div><h2>${esc(fullName(a))}</h2><span class="stat">${esc([titleOf(a), shiftTxt(S.c), `${Math.round(S.sh / 360000) / 10} h/day`, monthLabel(att.month)].filter(Boolean).join(' · '))}</span></div>
      <button type="button" class="at-x" data-atclose aria-label="Close">✕</button></div>
    ${!S.effMonth ? `<p class="stat">Not employed this month (before the joining date).</p>${pay && S.pay ? `<div class="at-ln at-tot"><span>Payable</span><b>${inr(S.pay)}</b></div>` : ''}` : attTiles(S) + (pay ? attCalc(S) : '')}
    ${attEditsHtml(a.uid)}
    <div class="at-foot">${!S.effMonth ? '' : ro ? `<button type="button" data-staff="${esc(a.uid)}">Days &amp; hours</button>` : `${attOwnLocked(a.uid) ? '' : `<button type="button" data-staffed="${esc(a.uid)}">Edit times</button>`}<button type="button" data-staff="${esc(a.uid)}">${attOwnLocked(a.uid) ? 'Days &amp; hours' : pay && canPayAtt() ? 'Shift &amp; salary' : 'Shift'}</button>`}
      <span class="sp"></span><button type="button" class="primary" data-atclose>Done</button></div>
  </div></div>`;
}

/* "edited by … at …": the days a manager changed this month, with what was there before (loaded when the pop-up opens) */
function attEditsHtml(uid){
  const mk = att.month, key = uid + '|' + mk, c = att.edits[key] || (att.edits[key] = {list:[], stale:true});
  if (c.stale){
    c.stale = false; const {F} = cloud, B = monthBounds(mk);
    F.getDocs(F.query(editsCol(uid), F.where('date', '>=', B.s), F.where('date', '<=', B.e))).then(qs => {
      const L = docsOf(qs).sort((a, b) => b.at - a.at), changed = L.map(x => x.id).join() !== c.list.map(x => x.id).join();
      c.list = L; if (changed && att.edits[key] === c && att.pop === uid) renderAttendance();
    }).catch(() => {});
  }
  if (!c.list.length) return '';
  const who = x => `${esc(x.byName || x.by || '')} at ${esc(new Date(x.at).toLocaleString([], {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}))}`;
  const times = L => (L || []).slice().sort((a, b) => a.at - b.at).map(e => `${e.type === 'in' ? 'in' : 'out'} ${at12(e.at)}`).join(', ') || 'nothing';
  return `<details class="at-edits"${att.editsOpen ? ' open' : ''}><summary>${c.list.length > 1 ? `${c.list.length} edits · last edited` : 'Edited'} by ${who(c.list[0])}</summary>
    ${c.list.map(x => `<div><b>${esc(fmtShort(x.date))}</b> · edited by ${who(x)}<span class="stat">Was: ${esc(times(x.before))}<br>Now: ${esc(times(x.after))}</span></div>`).join('')}</details>`;
}

function attDetail(){
  const a = att.accts.find(x => x.uid === att.detail);
  if (!a) return '<div class="empty">Loading…</div>';
  if (!att.ev[a.uid]) return '<button class="abk" id="attBack">← Team</button><div class="empty">Loading…</div>';
  const S = attSummary(att.ev[a.uid], att.month, a), c = S.c, pay = paySee(), ro = attRO(), own = attOwnLocked(a.uid), payEd = pay && canPayAtt();
  return `<button class="abk" id="attBack">← Team</button>
    <div class="ahead"><div class="uav">${esc(fullName(a).charAt(0).toUpperCase())}</div><div><b>${esc(fullName(a))}</b>${a.role !== 'employee' && ROLE_LABEL[a.role] ? `<em class="rtag">${ROLE_LABEL[a.role]}</em>` : ''}<div class="stat">${esc(titleOf(a) ? titleOf(a) + ' · ' : '')}${esc(a.email || '')}</div></div></div>
    ${attTiles(S)}
    <div class="acards">
      ${ro ? '' : `<div class="box"><h3>Shift${payEd ? ' &amp; pay' : ''} settings</h3>
        <form class="aform" id="attCfgForm">
          ${own ? wtFields('cf', c).replace(/<input /g, '<input disabled ') : wtFields('cf', c)}
          ${payEd ? `<label>Monthly salary (₹)<input type="number" id="cfSal" min="0" step="1" value="${+c.salary || ''}" placeholder="e.g. 15000"></label>
          <label>Overtime rate<select id="cfOT">${[1, 1.5, 2].map(m => `<option value="${m}"${+c.otMult === m ? ' selected' : ''}>${m}× hourly</option>`).join('')}</select></label>` : ''}
          ${own ? '<span class="stat full">Your own timing and punches are changed by the Account Manager.</span>' : '<button class="primary" type="submit">Save</button>'}
        </form>
        
      </div>`}
      ${pay ? `<div class="box paybox"><h3>Pay for ${esc(parseDay(att.month + '-01').toLocaleDateString([], {month:'long'}))}${S.done ? '' : ' (so far)'}</h3>${attCalc(S)}</div>` : ''}
    </div>
    ${ro || own ? attTable(S) : attMonthEditor(S, a)}`;
}

/* Account Manager / Manager: edit the whole month, any number of check-in / check-out sessions a day (e.g. in → lunch out → in → out) */
const hhmm = ms => { const d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
const edSess = (i, o) => `<span class="eds1"><input type="time" data-ein value="${i || ''}" title="Check-in"><i>→</i><input type="time" data-eout value="${o || ''}" title="Check-out"><button type="button" class="danger" data-edrm title="Remove this session">✕</button></span>`;
// one day's punches: its sessions (an overnight check-out included) plus stray punches of that date
function dayEvents(evs, k){
  const mine = new Set(), others = new Set();
  sessionsOf(evs).forEach(s => s.ids.forEach(id => (dayKey(s.in) === k ? mine : others).add(id)));
  return (evs || []).filter(e => e.at != null && (mine.has(e.id) || (dayKey(e.at) === k && !others.has(e.id)))).sort((x, y) => x.at - y.at);
}
const daySig = L => L.map(e => `${e.id}@${Math.floor(e.at / 60000)}`).join(',');
function attMonthEditor(S, a){
  const B = S.B, last = B.e < todayKey ? B.e : todayKey, byDay = Object.fromEntries(S.rows.map(r => [r.k, r]));
  let html = '', wk = null;
  for (let k = last; k >= B.s; k = shiftDay(k, -1)){
    const r = byDay[k] || {k, st:'na', ss:[]}, ss = r.ss || [], w = weekStart(k);
    if (w !== wk){ wk = w; html += `<tr class="wk"><td colspan="5">Week of ${esc(fmtDM(w))} – ${esc(fmtDM(shiftDay(w, 6)))}</td></tr>`; }
    html += `<tr data-ed="${k}" data-sig="${esc(daySig(dayEvents(att.ev[a.uid], k)))}"><td style="white-space:nowrap"><b>${esc(fmtShort(k))}</b></td>
      <td>${r.st === 'na' ? '<span class="stat">—</span>' : (r.st === 'leave' || r.st === 'notyet') && att.detail && leaveOn(att.detail, r.k) ? '<span class="astat leave">Leave · approved</span>' : `<span class="astat ${r.st}">${ST_LABEL[r.st] || ''}</span>`}</td>
      <td class="edsc">${ss.map(x => edSess(hhmm(x.in), x.out ? hhmm(x.out) : '')).join('')}<button type="button" data-edadd title="Add a check-in / check-out">+ Session</button></td>
      <td class="num">${ss.length ? hm(r.worked || 0) + (r.ot ? `<div class="ot" style="font-size:11.5px">+${hm(r.ot)} OT</div>` : '') + (r.short ? `<div class="neg" style="font-size:11.5px">−${hm(r.short)} short</div>` : r.half ? '<div class="neg" style="font-size:11.5px">½ short day</div>' : '') : '—'}</td>
      <td style="white-space:nowrap">${ss.length ? '' : `<button type="button" data-edshift title="Fill with the work timing: ${esc(shiftTxt(S.c))}">Fill shift</button> `}<button type="button" class="primary" data-edsave disabled>Save</button></td></tr>`;
  }
  return `<div class="box" id="attEditor"><h3>Edit attendance for ${esc(parseDay(att.month + '-01').toLocaleDateString([], {month:'long', year:'numeric'}))}</h3>
    <div class="btnrow" style="margin:0 0 8px"><span class="stat">Change the times, then <b>Save</b> that day, or</span><button class="primary" id="edSaveAll" disabled>Save all changed days</button></div>
    <div class="awrap" style="margin-top:0"><table class="atbl edtbl"><thead><tr><th>Date</th><th>Status</th><th>Check-in → Check-out</th><th class="num">Worked</th><th></th></tr></thead><tbody>${html}</tbody></table></div></div>`;
}
function edDirty(row){ row.classList.add('dirty'); row.querySelector('[data-edsave]').disabled = false; const b = $('#edSaveAll'); if (b) b.disabled = false; }
async function attSaveDay(row, quiet){
  const k = row.dataset.ed, uid = att.detail;
  const at = t => { const x = parseDay(k); const [hh, mm] = t.split(':').map(Number); x.setHours(hh, mm, 0, 0); return x; };
  const pairs = [...row.querySelectorAll('.eds1')].map(x => [x.querySelector('[data-ein]').value, x.querySelector('[data-eout]').value]).filter(([i, o]) => i || o);
  for (const [i, o] of pairs){ if (!i){ info(`${fmtShort(k)}: every session needs a check-in time.`); return false; } if (o && at(o) <= at(i)){ info(`${fmtShort(k)}: check-out ${hm12(o)} must be after check-in ${hm12(i)}.`); return false; }
    if (at(i) > Date.now() || (o && at(o) > Date.now())){ info(`${fmtShort(k)}: that time hasn't happened yet.`); return false; } }
  pairs.sort((x, y) => x[0].localeCompare(y[0]));
  for (let n = 1; n < pairs.length; n++) if (!pairs[n - 1][1] || pairs[n][0] < pairs[n - 1][1]){ info(`${fmtShort(k)}: sessions overlap. Each check-in must come after the previous check-out.`); return false; }
  const {F, fs} = cloud, evs = att.ev[uid];
  if (!evs){ info('Attendance is still loading. Try again.'); return false; }
  const old = dayEvents(evs, k);
  if (daySig(old) !== row.dataset.sig){          // a punch arrived after this row was drawn: show it, save nothing
    row.classList.remove('dirty'); edRefresh(row, uid, k);
    if (!quiet) info(`${fmtShort(k)} changed while you were editing. Nothing was saved: the row now shows the latest times, please redo your change.`);
    return 'stale';
  }
  const want = pairs.flatMap(([i, o]) => [{type:'in', at:+at(i)}].concat(o ? [{type:'out', at:+at(o)}] : []));
  const gone = old.slice(), add = want.filter(w => { const n = gone.findIndex(e => e.type === w.type && Math.floor(e.at / 60000) === w.at / 60000); if (n < 0) return true; gone.splice(n, 1); return false; });
  if (gone.length || add.length){
    const b = F.writeBatch(fs), by = cloud.user.email || '';
    gone.forEach(e => b.delete(F.doc(fs, 'orgs', orgCtx().orgId, 'attendance', uid, 'events', e.id)));
    add.forEach(w => b.set(F.doc(attCol(uid)), {type:w.type, at:F.Timestamp.fromDate(new Date(w.at)), src:'manager', by}));
    b.set(F.doc(editsCol(uid)), {date:k, at:Date.now(), by, byName:fullName(orgCtx().me) || '', before:old.map(e => ({type:e.type, at:e.at, src:e.src || ''})), after:want});
    try { await b.commit(); }
    catch(e){ info('Could not save: ' + errText(e)); return false; }
  }
  row.classList.remove('dirty'); edRefresh(row, uid, k);
  if (!quiet) info(`${fmtShort(k)} saved.`);
  return true;
}
// redraw just the saved row (the page is not redrawn while other rows still have unsaved changes)
function edRefresh(row, uid, k){
  const a = att.accts.find(x => x.uid === uid); if (!a || !row.isConnected) return;
  const t = document.createElement('template'); t.innerHTML = attMonthEditor(attSummary(att.ev[uid], att.month, a), a);
  const fresh = t.content.querySelector(`[data-ed="${k}"]`), no = row.querySelector('td.rn');
  if (fresh){ if (no) fresh.prepend(no); row.replaceWith(fresh); }
}
function attTick(){
  clearInterval(att.tick);
  att.tick = setInterval(() => {
    const t = document.getElementById('attTimer');
    if (!t || !['attendance', 'home', 'clinic'].includes(state.settings.view)){ clearInterval(att.tick); return; }
    const open = t.dataset.open ? +t.dataset.open : 0, v = hms(+t.dataset.done + (open ? Date.now() - open : 0));
    if (t.classList.contains('htimer')) t.innerHTML = v.split(':').map(x => `<span>${x}</span>`).join('<i>:</i>'); else t.textContent = v;
  }, 1000);
}

async function punch(type, btn){
  if (!navigator.onLine) return info("You're offline. Connect to the internet to check in or out.");
  const {F, fs} = cloud; btn.disabled = true;
  try { await F.addDoc(attCol(cloud.uid), {type, at:F.serverTimestamp(), src:'self'}); info(type === 'in' ? 'Checked in ✔' : 'Checked out ✔'); }
  catch(e){ info('Could not save: ' + (e.code || e.message)); btn.disabled = false; }
}
function attCsv(){
  const pay = paySee();
  const head = ['Staff', 'Email', 'Job title', 'Shift', 'Present', 'Leave allowed', 'Leave taken', 'Leave balance', 'Short days', 'Short hours', 'OT hours'].concat(pay ? ['Monthly salary', 'Unused leave paid', 'Payable'] : []);
  const lines = [head].concat(att.accts.map(a => { const S = attSummary(att.ev[a.uid] || [], att.month, a);
    return [fullName(a), a.email, a.title || '', `${S.c.shiftStart}-${S.c.shiftEnd}`, S.P, S.allowed, dfx(S.used), dfx(S.balance), dfx(S.lop), (S.SH / 3600000).toFixed(2), (S.OT / 3600000).toFixed(2)].concat(pay ? [+S.c.salary || 0, Math.round(S.otDayPay), Math.round(S.pay)] : []); }));
  download(new Blob([csvText(lines)], {type:'text/csv'}), `${slugify(orgCtx().org.name) || 'team'}-attendance-${att.month}.csv`);
}
// leaving the month: unsaved editor rows belong to it, so ask first; then nothing blocks the redraw
async function attDropEdits(){
  const rows = [...document.querySelectorAll('#attBody [data-ed].dirty')];
  if (rows.length && !await askDlg({title:'Discard unsaved changes?', ok:'Discard', no:'Keep editing', danger:true})) return false;
  rows.forEach(r => r.classList.remove('dirty'));
  if ($('#attBody').contains(document.activeElement)) document.activeElement.blur();
  return true;
}
async function attStepMonth(n){ if (!await attDropEdits()) return; const d = parseDay(att.month + '-01'); d.setMonth(d.getMonth() + n); att.month = dayKey(d).slice(0, 7); renderAttendance(); }
$('#attPrev').onclick = () => attStepMonth(-1);
$('#attNext').onclick = () => attStepMonth(1);
$('#attNow').onclick = async () => { if (!await attDropEdits()) return; att.month = todayKey.slice(0, 7); renderAttendance(); };
$('#attMode').addEventListener('click', e => { const b = e.target.closest('button'); if (b){ att.mode = b.dataset.m; att.detail = null; att.pop = null; renderAttendance(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && att.pop && document.querySelector('.at-ov')){ att.pop = null; renderAttendance(); } });
$('#attExport').onclick = attCsv;
$('#attBody').addEventListener('toggle', e => { if (e.target.matches('.at-edits')) att.editsOpen = e.target.open; }, true);
$('#attBody').addEventListener('input', e => { const r = e.target.closest('[data-ed]'); if (r && e.target.matches('[data-ein],[data-eout]')) edDirty(r); });
$('#attBody').addEventListener('click', async e => {
  const pb = e.target.closest('#punchBtn'); if (pb) return punch(pb.dataset.t, pb);
  const er = e.target.closest('[data-ed]');
  if (er && e.target.closest('[data-edadd]')){ const prev = [...er.querySelectorAll('[data-eout]')].pop(); e.target.closest('[data-edadd]').insertAdjacentHTML('beforebegin', edSess(prev && prev.value ? '' : '', '')); edDirty(er); er.querySelector('.eds1:last-of-type [data-ein]').focus(); return; }
  if (er && e.target.closest('[data-edrm]')){ e.target.closest('.eds1').remove(); edDirty(er); return; }
  if (er && e.target.closest('[data-edshift]')){ const c = attCfg(att.accts.find(x => x.uid === att.detail)); e.target.closest('[data-edshift]').remove(); er.querySelector('[data-edadd]').insertAdjacentHTML('beforebegin', c.brkS && c.brkE ? edSess(c.shiftStart, c.brkS) + edSess(c.brkE, c.shiftEnd) : edSess(c.shiftStart, c.shiftEnd)); edDirty(er); return; }
  if (er && e.target.closest('[data-edsave]')){ const b = e.target.closest('[data-edsave]'); b.disabled = true; if (!(await attSaveDay(er))) b.disabled = false; else { document.activeElement.blur(); renderAttendance(); } return; }
  if (e.target.closest('#edSaveAll')){ const rows = [...document.querySelectorAll('#attBody [data-ed].dirty')], stale = []; let ok = 0;
    for (const r of rows){ const k = r.dataset.ed, res = await attSaveDay(r, true); if (res === 'stale') stale.push(fmtShort(k)); else if (res) ok++; else break; }
    if (stale.length) info(`${ok ? `${plural(ok, 'day')} saved. ` : ''}Not saved, changed while you were editing: ${stale.join(', ')}. Please redo ${stale.length > 1 ? 'those' : 'that'}.`);
    else if (ok) info(`${plural(ok, 'day')} saved.`); document.activeElement.blur(); renderAttendance(); return; }
  if (e.target.closest('#attBack')){ att.detail = null; renderAttendance(); return; }
  const ap = e.target.closest('[data-atpop]'); if (ap){ att.pop = ap.dataset.atpop; att.editsOpen = false; return renderAttendance(); }
  const ac = e.target.closest('[data-atclose]'); if (ac && (e.target === ac || ac.tagName === 'BUTTON')){ att.pop = null; return renderAttendance(); }
  if (e.target.closest('[data-staffed],[data-staff]')) att.pop = null;
  const sed = e.target.closest('[data-staffed]');
  if (sed){ att.detail = sed.dataset.staffed; renderAttendance(); setTimeout(() => { const b = $('#attEditor'); if (b) b.scrollIntoView({behavior:'smooth', block:'start'}); }, 60); return; }
  const row = e.target.closest('[data-staff]');
  if (row){ att.detail = row.dataset.staff; renderAttendance(); }
});
$('#attBody').addEventListener('submit', async e => {
  e.preventDefault();
  const {F, fs} = cloud, uid = att.detail;
  if (attRO()) return;
  if (e.target.id === 'attCfgForm'){
    if (attOwnLocked(uid)) return;
    const acc = att.accts.find(x => x.uid === uid), prev = attCfg(acc);
    let cfg; try { cfg = wtRead('cf', prev); } catch(err){ return info(err.message); }
    const sal = $('#cfSal') ? Math.max(0, +$('#cfSal').value || 0) : null, ot = $('#cfOT') ? +$('#cfOT').value || 1 : null, org = orgCtx().orgId;
    const timing = {shiftStart:cfg.shiftStart, shiftEnd:cfg.shiftEnd, brkS:cfg.brkS, brkE:cfg.brkE, brk:cfg.brk};
    const payOk = canPayAtt() && await payLoad();
    try {
      let pay = null;
      if (payOk){                                   // salary and OT rate go to the pay record, the timing to the member
        const now = attCfg(acc); pay = {salary:sal ?? (+now.salary || 0), otMult:ot ?? (+now.otMult || 1)};
        cfg = Object.assign(noPayKeys((acc || {}).att), timing);
        const b = F.writeBatch(fs); b.set(F.doc(fs, 'orgs', org, 'pay', uid), pay); b.update(F.doc(fs, 'orgs', org, 'members', uid), {att:cfg}); await b.commit();
        payBook.map[uid] = pay;
      } else {
        cfg = Object.assign({}, (acc || {}).att || {}, timing);       // any pay keys stay exactly as stored
        await F.updateDoc(F.doc(fs, 'orgs', org, 'members', uid), {att:cfg});
      }
      const a = att.accts.find(x => x.uid === uid); if (a) a.att = cfg; document.activeElement.blur(); renderAttendance(); info(pay ? 'Saved shift and pay settings.' : canPayAtt() ? 'Saved the work timing. Pay settings could not be loaded, so they are unchanged.' : 'Saved the work timing.'); }
    catch(err){ info('Could not save: ' + (err.code || err.message)); }
  }
});


/* ---------- Attendance summary: one person's week ----------
   Everyone sees their own. A Proxy attendance person (reception) and managers get the staff row on top: pick a name, then
   Check in / out and Request act on that person only. Tabs: week · Leave · Regularisation. */
const at12 = ts => { const d = new Date(ts); return hm12(d.getHours() + ':' + d.getMinutes()); };
const atsTeam = () => canMarkAtt() ? att.accts.filter(a => a.active !== false) : [];
const atsWho = () => { const T = atsTeam(); return T.some(a => a.uid === att.sel) ? att.sel : attSelf() || !T.length ? cloud.uid : T[0].uid; };
const atsMember = uid => att.accts.find(a => a.uid === uid) || (uid === cloud.uid ? orgCtx().me : null) || {};
const atsCanReq = uid => !attRO() && (uid === cloud.uid || isProxyMe());       // the rules let only a Proxy attendance person ask for others
const atsWeek = () => att.wk || weekStart(todayKey);
const atsMonth = () => { const m = shiftDay(atsWeek(), 3).slice(0, 7), n = todayKey.slice(0, 7); return m > n ? n : m; };   // the month the two totals are for
// what is loaded: whole weeks around that month (and the week shown, when it is a future one)
const atsRange = () => { const B = monthBounds(atsMonth()), w = shiftDay(atsWeek(), 6), e = shiftDay(weekStart(B.e), 6); return {s:weekStart(B.s), e:w > e ? w : e}; };
const atsReqs = (uid, kind) => ((kind === 'leave' ? regs.leaves : regs.list) || []).filter(x => x.uid === uid).map(x => Object.assign({kind}, x));

async function atsLoad(){
  const oc = orgCtx(), {F, fs} = cloud;
  if (canMarkAtt() && att.acctsOrg !== oc.orgId){
    const k0 = oc.orgId + '|team'; if (att.key === k0) return; att.key = k0;
    let L = [];
    try { L = await attMembers(); } catch(e){ info('Staff list could not load: ' + errText(e)); }
    if (orgCtx() !== oc || att.key !== k0) return;
    att.accts = L; att.acctsOrg = oc.orgId; return renderAttendance();
  }
  const uid = atsWho(), R = atsRange(), key = [oc.orgId, 'me', uid, R.s, R.e].join('|');
  if (key === att.key) return;
  att.key = key; if (att.unsub){ att.unsub(); att.unsub = null; }
  delete att.ev[uid];
  att.unsub = F.onSnapshot(F.query(attCol(uid), F.where('at', '>=', F.Timestamp.fromDate(parseDay(R.s))), F.where('at', '<', F.Timestamp.fromDate(parseDay(shiftDay(R.e, 1))))),
    qs => { if (att.key !== key) return; att.ev[uid] = qs.docs.map(d => { const x = d.data({serverTimestamps:'estimate'}); return {id:d.id, type:x.type, src:x.src, at:tsMs(x.at)}; }); renderAttendance(); },
    e => info('Attendance could not load: ' + (e.code || e.message)));
}

function atsHtml(){
  const uid = atsWho(), T = atsTeam(), m = atsMember(uid), evs = att.ev[uid], tab = att.tab || 'week';
  if (canMarkAtt() && att.acctsOrg !== orgCtx().orgId) return '<div class="empty">Loading…</div>';
  const chips = T.length ? `<div class="ats-staff" role="group" aria-label="Staff">${T.map(a => `<button data-atsel="${esc(a.uid)}" aria-pressed="${a.uid === uid}">${esc(fullName(a))}</button>`).join('')}</div>` : '';
  if (!evs) return chips + '<div class="ats-card"><div class="stat">Loading…</div></div>';
  const M = atsMonth(), S = attSummary(evs, M, m), R = atsRange(), live = todayKey >= R.s && todayKey <= R.e;
  const ss = sessionsOf(evs).filter(x => dayKey(x.in) === todayKey), open = ss.find(x => !x.out), last = ss[ss.length - 1];
  const now = !live ? '' : open ? 'In since ' + at12(open.in) : last ? 'Out at ' + at12(last.out) : leaveOn(uid, todayKey) ? 'On leave today' : 'Not checked in';
  const mon = M === todayKey.slice(0, 7) ? '' : ' · ' + parseDay(M + '-01').toLocaleDateString([], {month:'short'});
  const wk = atsWeek(), thisWk = weekStart(todayKey), dm = k => parseDay(k).toLocaleDateString([], {day:'numeric', month:'short'});
  return chips + `<div class="ats-card">
    <div class="ats-head"><div class="ats-id"><h2>${esc(fullName(m))}</h2><div>${[esc(titleOf(m) || ROLE_LABEL[m.role] || ''), now].filter(Boolean).join(' · ')}</div></div>
      <div class="ats-n"><b>${S.P}</b>Present days${mon}</div><div class="ats-n"><b>${S.L}</b>Leave taken${mon}</div>
      <div class="ats-act">${live && !attRO() && (uid === cloud.uid ? attSelf() : canMarkAtt()) ? `<button class="ats-punch ${open ? 'out' : 'in'}" data-atpunch="${open ? 'out' : 'in'}">${open ? 'Check out' : 'Check in'}</button>` : ''}${atsCanReq(uid) ? `<button data-atreq="leave">Request</button>` : ''}</div></div>
    <div class="ats-bar"><div class="ats-tabs">${[['week', 'Attendance summary'], ['leave', 'Leave'], ['reg', 'Regularisation']].map(([k, t]) => `<button data-atab="${k}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>
      ${tab === 'week' ? `<div class="ats-wk">${wk !== thisWk ? '<button data-atw="0">This week</button>' : ''}<button data-atw="-7" aria-label="Previous week">‹</button><span>${esc(dm(wk))} – ${esc(dm(shiftDay(wk, 6)))}</span><button data-atw="7" aria-label="Next week">›</button></div>` : ''}</div>
    ${tab === 'week' ? atsDays(uid, m, evs) : atsList(uid, tab)}</div>`;
}
function atsDays(uid, m, evs){
  const wk = atsWeek(), D = days(wk, shiftDay(wk, 6)), by = {};
  [...new Set(D.map(k => k.slice(0, 7)))].forEach(mk => attSummary(evs, mk, m).rows.forEach(r => { by[r.k] = r; }));
  const c = attCfg(m), mins = ts => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  let a = toMin(c.shiftStart) - 30, z = toMin(c.shiftEnd) + 60;                // the line runs a little past the work timing, further if someone did
  D.forEach(k => by[k].ss.forEach(s => { a = Math.min(a, mins(s.in)); z = Math.max(z, s.out ? dayKey(s.out) > k ? 1440 : mins(s.out) : 0); }));
  const L = atsReqs(uid, 'leave'), G = atsReqs(uid, 'reg'), old = shiftDay(todayKey, -31), ask = atsCanReq(uid);
  return `<div class="ats-days">${D.map(k => {
    const r = by[k], ss = r.ss, e = ss[ss.length - 1], lv = L.find(x => x.status === 'approved' && x.from <= k && x.to >= k), lp = L.find(x => x.status === 'pending' && x.from <= k && x.to >= k), gp = G.find(x => x.status === 'pending' && x.date === k);
    const fix = t => ask && k >= old ? `<button class="ats-fix" data-atreq="reg" data-d="${k}">${t ? t + ' · ' : ''}Regularise</button>` : t ? `<span class="ats-tag">${t}</span>` : '';
    const tag = !ss.length && lv ? '<span class="ats-tag lv">Leave</span>' : !ss.length && lp ? '<span class="ats-tag lv">Leave · pending</span>' : gp ? '<span class="ats-tag">Regularisation · pending</span>'
      : r.st === 'missed' ? fix('Missed check-out') : r.st === 'leave' ? '<span class="ats-tag">Absent</span>' + fix('') : '';
    const bars = ss.map(s => { const x = mins(s.in), y = s.out ? dayKey(s.out) > k ? 1440 : mins(s.out) : k === todayKey ? Math.max(x, mins(Date.now())) : x; return `<i style="left:${((x - a) / (z - a) * 100).toFixed(2)}%;width:${(Math.max(1, (y - x) / (z - a) * 100)).toFixed(2)}%"></i>`; }).join('');
    return `<div class="ats-day${k === todayKey ? ' today' : k > todayKey ? ' later' : ''}"><b>${esc(parseDay(k).toLocaleDateString([], {weekday:'short'}))} ${parseDay(k).getDate()}</b>
      <span class="ti">${ss.length ? at12(ss[0].in) : ''}</span><div class="ats-line${ss.length && tag ? ' end' : ''}">${bars}${tag ? `<div>${tag}</div>` : ''}</div>
      <span class="to">${e ? e.out ? at12(e.out) : k === todayKey ? 'Now' : '' : ''}</span><span class="hr">${r.worked >= 30000 ? hm(r.worked) : ''}</span></div>`; }).join('')}</div>`;
}
function atsList(uid, kind){
  const L = atsReqs(uid, kind).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 30), p = kind === 'leave' ? 'lv' : 'reg';
  return `<div class="ats-list">${regs.list ? L.map(x => `<div><b>${esc(fmtShort(kind === 'leave' ? x.from : x.date))}${kind === 'leave' && x.to !== x.from ? ' – ' + esc(fmtShort(x.to)) : ''}</b>
      <span>${kind === 'leave' ? plural(lvDays(x), 'day') : [x.inTime ? 'In ' + hm12(x.inTime) : '', x.outTime ? 'Out ' + hm12(x.outTime) : ''].filter(Boolean).join(' · ')}</span>
      <span class="why">${esc(x.reason || '')}</span>
      <span class="st"><span class="upill ${RST[x.status][1]}">${x.status === 'pending' ? 'Pending' : RST[x.status][0]}</span>${x.status === 'pending' && x.by === cloud.uid ? ` <button class="linkb" data-${p}del="${esc(x.id)}">Withdraw</button>` : ''}</span></div>`).join('') || '<p class="stat">No requests yet.</p>' : '<p class="stat">Loading…</p>'}
    ${atsCanReq(uid) ? `<button class="ats-fix" data-atreq="${kind}">+ ${kind === 'leave' ? 'Leave' : 'Regularisation'} request</button>` : ''}</div>`;
}

/* the request form: always for the person being looked at (att.req.uid) */
function reqOpen(uid, t, d){ att.req = {uid, name:fullName(atsMember(uid)), t, d:d || ''}; reqPaint(); $('#attReqOv').classList.add('on'); }
function reqClose(){ att.req = null; $('#attReqOv').classList.remove('on'); $('#attReqBox').innerHTML = ''; }
function reqPaint(){
  const q = att.req, why = ($('#rgWhy') || $('#lvWhy') || {}).value || '', min = shiftDay(todayKey, -31), max = shiftDay(todayKey, 120), day = q.d || todayKey;
  $('#attReqBox').innerHTML = `<form id="${q.t === 'leave' ? 'attLvForm' : 'attRegForm'}" class="areq" novalidate><h2>${q.uid === cloud.uid && !atsTeam().length ? 'New request' : 'Request for ' + esc(q.name)}</h2>
    <div class="seg">${[['leave', 'Leave'], ['reg', 'Regularisation']].map(([k, t]) => `<button type="button" data-reqt="${k}" class="${q.t === k ? 'on' : ''}" aria-pressed="${q.t === k}">${t}</button>`).join('')}</div>
    ${q.t === 'leave' ? `<div class="two"><label>From<input type="date" id="lvFrom" value="${day}" min="${min}" max="${max}"></label><label>To<input type="date" id="lvTo" value="${day}" min="${min}" max="${max}"></label></div>`
      : `<label>Date<input type="date" id="rgDate" value="${day > todayKey ? todayKey : day}" min="${min}" max="${todayKey}"></label><div class="two"><label>Check-in<input type="time" id="rgIn"></label><label>Check-out<input type="time" id="rgOut"></label></div>`}
    <label>Reason<input id="${q.t === 'leave' ? 'lvWhy' : 'rgWhy'}" value="${esc(why)}"></label><div class="err" id="reqErr" role="alert"></div>
    <div class="foot"><button type="button" class="ghost" data-reqx>Cancel</button><button class="primary" type="submit">Send for approval</button></div></form>`;
}
$('#attReqOv').addEventListener('click', e => {
  if (e.target.id === 'attReqOv' || e.target.closest('[data-reqx]')) return reqClose();
  const t = e.target.closest('[data-reqt]'); if (t){ att.req.t = t.dataset.reqt; reqPaint(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && att.req){ e.stopPropagation(); reqClose(); } }, true);
$('#attBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-atsel],[data-atab],[data-atw],[data-atreq],[data-atpunch]'); if (!b) return;
  const d = b.dataset, uid = atsWho();
  if (d.atsel){ att.sel = d.atsel; return renderAttendance(); }
  if (d.atab){ att.tab = d.atab; return renderAttendance(); }
  if (d.atw){ att.wk = +d.atw ? shiftDay(atsWeek(), +d.atw) : null; return renderAttendance(); }
  if (d.atreq) return reqOpen(uid, d.atreq, d.d);
  if (d.atpunch){ if (uid === cloud.uid) return punch(d.atpunch, b); if (await proxyPunch(uid, d.atpunch, b)) attHome.px = null; }
});

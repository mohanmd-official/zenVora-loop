/* ---------- Appointments ---------- */
const autoMissed = new Set();
function autoMiss(list){                 // past days: a visit left "Scheduled" becomes "Missed" (the reminder to call them is raised by the clinic sync)
  if (!canW('appointments')) return;
  const stale = (list || []).filter(a => a.date < todayKey && a.status === 'scheduled' && !autoMissed.has(a.id)); if (!stale.length) return;
  stale.forEach(a => { autoMissed.add(a.id); a.status = 'missed'; a.autoMissed = true; cloud.F.updateDoc(cDoc('appointments', a.id), {status:'missed', autoMissed:true, missedAt:Date.now()}).catch(() => autoMissed.delete(a.id)); });
  clinicSync(true);
}
function clApptLoad(){
  const {F} = cloud, from = cl.aMode === 'day' ? cl.aDate : weekStart(cl.aDate), to = cl.aMode === 'day' ? cl.aDate : shiftDay(weekStart(cl.aDate), 6);
  const key = orgCtx().orgId + from + to;
  if (cl.aKey === key) return; cl.aKey = key; cl.appts = null;
  if (cl.aUnsub) try { cl.aUnsub(); } catch(e){}
  cl.aUnsub = F.onSnapshot(F.query(cCol('appointments'), F.where('date', '>=', from), F.where('date', '<=', to)), qs => { if (cl.aKey !== key) return; cl.appts = docsOf(qs); autoMiss(cl.appts); if (state.settings.view === 'clinic' && cl.sec === 'appointments') renderClinic(); }, e => { cl.appts = []; info('Appointments could not load: ' + errText(e)); });
}
const toHM = m => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
/* each doctor has a colour (Clinic setup → Doctors), used on appointment tiles */
const DOC_COLORS = ['#2563EB', '#DB2777', '#059669', '#D97706', '#7C3AED', '#0891B2', '#DC2626', '#65A30D', '#9333EA', '#EA580C'];
const docColor = id => { const d = cl.doctors.find(x => x.id === id); if (d && d.color) return d.color; const i = cl.doctors.findIndex(x => x.id === id); return i < 0 ? '#64748B' : DOC_COLORS[i % DOC_COLORS.length]; };
const plink = (id, name, cls = '') => `<a class="plink2 ${cls}" href="#/clinic/patients/${esc(id)}" target="_blank" rel="noopener" title="Open ${esc(name)} in a new tab">${esc(name)}</a>`;
/* the Appointments page: a pinned top bar (date · Day / Week · doctors · status filter · List / Timeline), then
   Timeline = every 15 minutes of clinic hours (a visit on its line, tinted with its doctor's colour; a free time to tap
   and book, or to drop a dragged visit on) · List = the day's visits in time order with one next-step button ·
   Week = the same lines grouped by day. Tapping a visit opens the visit pop-up (apPop): steps, next step, back, more. */
const AP_NEXT = {scheduled:['waiting', 'Check in'], waiting:['engaged', 'In chair'], engaged:['completed', 'Summary'], billing:['bill', 'Bill'], missed:['scheduled', 'Re-open'], cancelled:['scheduled', 'Restore']};
const AP_BACK = {waiting:'scheduled', engaged:'waiting', billing:'engaged', completed:'billing'};
const AP_STEPS = [['scheduled', 'Booked'], ['waiting', 'Waiting'], ['engaged', 'In chair'], ['summary', 'Summary'], ['billing', 'Billing'], ['completed', 'Done']];
const apDocs = () => (cl.aDocs || []).filter(id => cl.doctors.some(d => d.id === id));
const apT = t => hm12(t).replace(/ (AM|PM)$/, '');
const apHour = h => `${(h + 11) % 12 + 1} ${h < 12 ? 'AM' : 'PM'}`;
function apLine(a, opt = {}){
  const w = canW('appointments'), n = AP_NEXT[a.status], drag = w && ['scheduled', 'missed'].includes(a.status);
  return `<div class="ap-line ${a.status}" data-appt="${esc(a.id)}" data-apopen="${esc(a.id)}" style="--dc:${docColor(a.doctorId)}"${drag ? ' data-drag="1" title="Tap to open · drag to a free time to move it"' : ''}>
    <span class="ap-t">${esc(opt.day ? fmtShort(a.date) + ' ' + apT(a.time) : opt.full ? hm12(a.time) : apT(a.time))}</span><i class="ap-bar"></i>
    <span class="ap-n"><b>${esc(a.patientName)}</b>${a.reason ? `<span> · ${esc(a.reason)}</span>` : ''}</span>
    <span class="ap-d">${esc(dName(a.doctorId))}</span><span class="ap-s ${a.status}"><i></i>${ASTATUS[a.status]}</span>
    ${opt.next ? (w && n && a.status !== 'cancelled' ? `<button type="button" class="ap-go${a.status === 'missed' ? ' ghost' : ''}" data-ast="${n[0]}">${n[1]}</button>` : '<span></span>') : ''}</div>`;
}
function clAppointments(){
  clApptLoad();
  const w = canW('appointments'), docs = apDocs(); cl.aDoc = docs.length === 1 ? docs[0] : '';   // a single doctor picked is the default when booking
  const A = (cl.appts || []).filter(a => !docs.length || docs.includes(a.doctorId)).sort((a, b) => String(a.date + a.time).localeCompare(String(b.date + b.time)));
  const week = cl.aMode === 'week', view = cl.aView || 'time', st = cl.aStat || '';
  const title = week ? `${fmtDM(weekStart(cl.aDate))} – ${fmtDM(shiftDay(weekStart(cl.aDate), 6))}` : (cl.aDate === todayKey ? 'Today · ' : '') + parseDay(cl.aDate).toLocaleDateString([], {weekday:'short', day:'numeric', month:'short'});
  const dl = docs.length ? docs.length === 1 ? dName(docs[0]) : `${docs.length} doctors` : 'All doctors';
  const counts = [['', 'All', A.filter(a => a.status !== 'cancelled').length]].concat(Object.keys(ASTATUS).filter(k => k !== 'cancelled').map(k => [k, ASTATUS[k], A.filter(a => a.status === k).length]));
  const head = `<div class="ap-head">
    <div class="ap-row"><h2>Appointments</h2><span class="sp"></span>${w ? '<button class="primary ap-book" data-book="">+ Book</button>' : ''}</div>
    <div class="ap-row"><div class="ap-nav"><button data-ad="-1" aria-label="Previous">‹</button><button type="button" class="ap-date" id="apDateBtn" title="Pick a day">${esc(title)}</button><input type="date" id="aPick" class="ap-pick" value="${cl.aDate}" aria-label="Pick a day"><button data-ad="1" aria-label="Next">›</button>${(week ? weekStart(cl.aDate) !== weekStart(todayKey) : cl.aDate !== todayKey) ? '<button data-ad="0" class="ap-today">Today</button>' : ''}</div>
      <div class="og-seg">${[['day', 'Day'], ['week', 'Week']].map(([k, l]) => `<button type="button" data-am="${k}" aria-pressed="${cl.aMode === k}">${l}</button>`).join('')}</div><span class="sp"></span>
      <div class="ap-docs"><button type="button" class="ap-dbtn" data-apdocs aria-expanded="${!!cl.aPick}">${esc(dl)}<span>▾</span></button>
        ${cl.aPick ? `<div class="ap-dmenu"><label class="ap-dopt"><input type="checkbox" data-apdoc=""${docs.length ? '' : ' checked'}> All doctors</label><div class="ap-dlist">${cl.doctors.filter(d => d.active !== false).map(d => `<label class="ap-dopt"><input type="checkbox" data-apdoc="${esc(d.id)}"${docs.includes(d.id) ? ' checked' : ''}><i style="background:${docColor(d.id)}"></i><span>${esc(d.name)}</span><em>${(cl.appts || []).filter(a => a.doctorId === d.id && a.status !== 'cancelled').length || ''}</em></label>`).join('')}</div></div>` : ''}</div></div>
    <div class="ap-row"><div class="og-seg ap-stats">${counts.map(([k, l, c]) => `<button type="button" data-astat="${k}" aria-pressed="${st === k}">${esc(l)} <b>${c}</b></button>`).join('')}</div>
      ${week ? '' : `<span class="sp"></span><div class="og-seg">${[['list', 'List'], ['time', 'Timeline']].map(([k, l]) => `<button type="button" data-apview="${k}" aria-pressed="${view === k}">${l}</button>`).join('')}</div>`}</div></div>`;
  if (cl.appts === null) return head + '<div class="empty">Loading…</div>';
  const live = A.filter(a => a.status !== 'cancelled' && (!st || a.status === st)), gone = A.filter(a => a.status === 'cancelled');
  const goneBox = gone.length && !st ? `<details class="ap-gone"><summary>Cancelled (${gone.length})</summary>${gone.map(a => apLine(a, {day:week})).join('')}</details>` : '';
  let body;
  if (week){
    const days = [...Array(7)].map((_, i) => shiftDay(weekStart(cl.aDate), i));
    body = `<div class="ap-card">${days.map(d => { const xs = live.filter(a => a.date === d);
      return `<div class="ap-hr"${w ? ` data-dday="${d}"` : ''}><button type="button" class="ap-hl${d === todayKey ? ' now' : ''}" data-goday="${d}">${esc(parseDay(d).toLocaleDateString([], {weekday:'short', day:'numeric'}))}</button><div>${xs.map(a => apLine(a)).join('') || '<span class="ap-none">—</span>'}</div></div>`; }).join('')}</div>`;
  } else if (view === 'list'){
    body = `<div class="ap-card">${live.map(a => apLine(a, {next:true})).join('') || `<div class="ap-none">No ${st ? esc(ASTATUS[st].toLowerCase()) + ' ' : ''}appointments.</div>`}</div>`;
  } else {
    const open = toMin(cl.settings.open || '09:00'), close = toMin(cl.settings.close || '21:00'), out = live.filter(a => toMin(a.time) < open || toMin(a.time) >= close);
    let rows = out.length ? `<div class="ap-hr"><span class="ap-hl">Other</span><div>${out.map(a => apLine(a, {full:true})).join('')}</div></div>` : '';
    for (let h = Math.floor(open / 60) * 60; h < close; h += 60){
      let inner = '';
      for (let m = Math.max(h, open); m < Math.min(h + 60, close); m += 15){
        const at = live.filter(a => toMin(a.time) >= m && toMin(a.time) < m + 15);
        inner += at.length ? at.map(a => apLine(a)).join('') : st ? '' : `<button type="button" class="ap-free"${w ? ` data-slot="${toHM(m)}" title="Book at ${esc(hm12(toHM(m)))}"` : ' disabled'}><span>${esc(apT(toHM(m)))}</span><i></i></button>`;
      }
      if (inner) rows += `<div class="ap-hr"><span class="ap-hl">${apHour(h / 60)}</span><div>${inner}</div></div>`;
    }
    body = `<div class="ap-card">${rows || '<div class="ap-none">No appointments.</div>'}</div>`;
  }
  const hint = week ? 'Tap a day to open it · drag a booked visit onto another day to move it.' : view === 'time' ? 'Tap a patient to open the visit. Tap any empty time to book it.' : 'Tap a patient to open the visit.';
  return head + body + goneBox + `<p class="stat ap-hint">${hint}</p>` + (cl.aOpen ? apPop() : '');
}
/* the visit pop-up: where the visit stands, the next step, a step back, and the rest */
function apPop(){
  const a = (cl.appts || []).find(x => x.id === cl.aOpen); if (!a){ cl.aOpen = null; return ''; }
  const w = canW('appointments'), s = a.status, idx = {scheduled:0, waiting:1, engaged:2, billing:4, completed:5}[s], n = AP_NEXT[s], back = AP_BACK[s];
  const at = ms => ms ? new Date(ms).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}) : '';
  const now = ({scheduled:`Booked for ${hm12(a.time)}. Check in when the patient arrives.`, waiting:`Checked in${a.checkedInAt ? ' at ' + at(a.checkedInAt) : ''}, waiting for the doctor.`, engaged:`In the chair${a.engagedAt ? ' since ' + at(a.engagedAt) : ''}.`,
    billing:'Summary saved. Take payment to complete the visit.', completed:'Visit completed. Back a step reopens billing to correct it.', missed:'Marked missed. Re-open it to put the visit back on the schedule.', cancelled:'Cancelled. Restore it to put the visit back on the schedule.'})[s];
  const more = !w ? '' : (s === 'scheduled' ? '<button type="button" data-edit-appt>Reschedule</button><button type="button" data-ast="missed">Mark missed</button><button type="button" class="ap-danger" data-ast="cancelled">Cancel visit</button>' : '')
    + (back ? `<button type="button" class="aback" data-ast="${back}">↩ Back a step</button>` : '') + (['waiting', 'engaged', 'billing', 'completed'].includes(s) ? '<button type="button" data-adoc>Change doctor</button>' : '');
  return `<div class="ov on ap-ov"><div class="modal ap-dlg" role="dialog" aria-label="${esc(a.patientName)}" data-appt="${esc(a.id)}">
    <div class="ap-dh"><div><h2>${plink(a.patientId, a.patientName)}</h2><span class="stat">${esc([fmtShort(a.date) + ' ' + hm12(a.time), a.reason, dName(a.doctorId)].filter(Boolean).join(' · '))}</span></div><button type="button" class="ghost" data-apclose aria-label="Close">✕</button></div>
    ${idx === undefined ? '' : `<div class="ap-steps">${AP_STEPS.map(([, l], k) => `<span class="${k < idx ? 'done' : k === idx ? 'now' : ''}"><i>${k < idx ? '✓' : k + 1}</i>${l}</span>`).join('')}</div>`}
    <div class="ap-now">${esc(now)}</div>
    ${w && n ? `<button type="button" class="ap-main" data-ast="${n[0]}">${n[1]}</button>` : '<button type="button" class="ap-main ghost" data-apclose>Close</button>'}
    <div class="ap-acts">${more}</div></div></div>`;
}
/* booking pop-up, minimal: patient · doctor chips · day · free 15-minute times (taken ones crossed out, for that doctor) · length · reason.
   The hidden #bkDoc / #bkTime / #bkDur keep the ids clSaveBook reads; the chips only fill them. */
function bkTaken(date, doc, skip){
  const day = cl.bkDay && cl.bkDay.date === date ? cl.bkDay.list : (cl.appts || []).filter(a => a.date === date);
  return day.filter(a => a.id !== skip && a.doctorId === doc && a.status !== 'cancelled');
}
function bkTimesHtml(){
  const b = cl.book, doc = ($('#bkDoc') || {}).value || b.doctorId || '', date = ($('#bkDate') || {}).value || b.date || cl.aDate,
    cur = ($('#bkTime') || {}).value || b.time || '', dur = +(($('#bkDur') || {}).value || b.duration || 15);
  const open = toMin(cl.settings.open || '09:00'), close = toMin(cl.settings.close || '21:00'), now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  const T = doc ? bkTaken(date, doc, b.id) : [];
  let h = '';
  for (let m = open; m < close; m += 15){
    if (date === todayKey && m + 15 <= nowM && toHM(m) !== cur) continue;
    const by = T.find(a => toMin(a.time) < m + dur && toMin(a.time) + (+a.duration || 15) > m), t = toHM(m);
    h += by ? `<button type="button" class="bk-t taken" disabled title="${esc(by.patientName)} at ${esc(hm12(by.time))}">${esc(hm12(t))}</button>`
      : `<button type="button" class="bk-t${t === cur ? ' on' : ''}" data-bkt="${t}">${esc(hm12(t))}</button>`;
  }
  return (h || '<span class="stat">No times left on this day.</span>') + (doc ? '' : '<span class="stat bk-tip">Pick the doctor to see who is free.</span>');
}
async function bkLoadDay(date){
  if (!date || (cl.bkDay && cl.bkDay.date === date)) return bkRefresh();
  try { const qs = await cloud.F.getDocs(cloud.F.query(cCol('appointments'), cloud.F.where('date', '==', date)));
    cl.bkDay = {date, list:docsOf(qs)}; } catch(_){}
  bkRefresh();
}
function bkRefresh(){ const box = $('#bkTimes'); if (box) box.innerHTML = bkTimesHtml(); }
function clBookForm(){
  const b = cl.book, w = b.id ? (cl.appts || []).find(a => a.id === b.id) || b : b, v = k => b[k] !== undefined && b[k] !== '' ? b[k] : w[k];
  const doc = v('doctorId') || cl.aDoc || '', dur = +(v('duration') || 15), lens = [15, 30, 45, 60].concat([15, 30, 45, 60].includes(dur) ? [] : [dur]);
  const docs = cl.doctors.filter(d => d.active !== false || d.id === doc).sort((a, c) => (c.type === 'chief') - (a.type === 'chief'));
  return `<div class="bk-h"><h2>${b.id ? 'Edit visit' : 'Book a visit'}</h2><button type="button" class="ghost" data-ovclose aria-label="Close">✕</button></div>
    <form class="bk" id="clBookForm" novalidate>
      ${b.patientId ? `<div class="bk-f"><span class="bk-l">Patient</span><div class="bk-pt">${esc(b.patientName)}</div></div>`
      : `<div class="bk-f"><span class="bk-l">Patient</span><div class="og-seg bkmode"><button type="button" data-bkmode="old" aria-pressed="${b.mode !== 'new'}">Existing</button><button type="button" data-bkmode="new" aria-pressed="${b.mode === 'new'}">+ New</button></div></div>
        ${b.mode === 'new' ? `<div class="aform npbox">
          <label>Title<select id="npTitle">${['', 'Mr.', 'Mrs.', 'Ms.', 'Miss', 'Master', 'Baby', 'Dr.'].map(x => `<option>${x}</option>`).join('')}</select></label>
          <label class="grow">First name *<input id="npFirst" autocomplete="off"></label><label class="grow">Last name<input id="npLast" autocomplete="off"></label>
          <label>Mobile *<input id="npPhone" inputmode="tel" autocomplete="off"></label>
          <label>Gender<select id="npGender"><option value=""></option><option>Female</option><option>Male</option><option>Other</option></select></label>
          <label>Date of birth<input type="date" id="npDob" max="${todayKey}"></label><label>or Age<input type="number" id="npAge" min="0" max="120" style="width:80px"></label>
          <details class="full bk-more"><summary>More details</summary><div class="aform">
            <label>Other phone<input id="npPhone2" inputmode="tel"></label><label class="grow">Email<input id="npEmail" type="email"></label>
            <label class="grow full">Address<input id="npAddr"></label><label>City<input id="npCity"></label><label>Pincode<input id="npPin" style="width:100px"></label>
            <label class="grow">Referred by<input id="npRef" placeholder="e.g. friend, Google, camp"></label>
            <label class="grow full">Allergies / medical alerts<input id="npAll" placeholder="e.g. Penicillin, diabetic, on blood thinners"></label></div></details></div>`
        : `<div class="bk-q"><input id="bkQ" placeholder="Search name, phone or patient code…" autocomplete="off"><div id="bkRes" class="bkres"></div></div>`}`}
      <div class="bk-f"><span class="bk-l">Doctor</span><div class="bk-chips">${docs.map(d => `<button type="button" class="bk-c${d.id === doc ? ' on' : ''}" data-bkdoc="${esc(d.id)}"><i style="background:${docColor(d.id)}"></i>${esc(d.name)}</button>`).join('')}</div>
        <input type="hidden" id="bkDoc" value="${esc(doc)}"></div>
      <div class="bk-f"><span class="bk-l">Day</span><input type="date" id="bkDate" value="${esc(v('date') || cl.aDate)}"></div>
      <div class="bk-f"><span class="bk-l">Time</span><div class="bk-times" id="bkTimes"></div>
        <label class="bk-own">or type a time <input type="time" id="bkTime" step="300" value="${esc(v('time') || '')}"></label></div>
      <div class="bk-f"><span class="bk-l">Length</span><div class="bk-chips">${lens.map(n => `<button type="button" class="bk-c${n === dur ? ' on' : ''}" data-bkdur="${n}">${n === 60 ? '1 hr' : n === 90 ? '1½ hr' : n + ' min'}</button>`).join('')}</div>
        <input type="hidden" id="bkDur" value="${dur}"></div>
      <div class="bk-f"><span class="bk-l">Reason</span><input id="bkReason" value="${esc(v('reason') || '')}" placeholder="e.g. Toothache, RCT 2nd sitting, review"></div>
      ${b.id ? `<div class="bk-f"><span class="bk-l">Doctor change reason</span><input id="bkWhy" value="${esc(v('transferReason') || '')}" placeholder="Only if the doctor changes"></div>` : ''}
      <button class="ap-main" type="submit">${b.id ? 'Save' : 'Book'}</button>
    </form>`;
}
async function newPatientCode(){          // same style as the clinic's existing numbers (imported Dentee codes: ADC00482)
  const st = cl.settings || {};
  if (st.codeFormat === 'compact') return nextNumber('patient', st.codePrefix || st.prefix || 'PT', 5);
  return nextNumber('patient', (st.prefix || 'PT') + '-', 6);
}
function clOpenBook(o){ cl.book = o; cl.bkDay = null; $('#clOv').classList.add('on'); $('#clOvBody').innerHTML = clBookForm(); bkLoadDay($('#bkDate').value); const q = $('#bkQ'); if (q) q.focus(); }
async function clSaveBook(){
  const {F} = cloud, b = cl.book;
  const d = {doctorId:$('#bkDoc').value, date:$('#bkDate').value, time:$('#bkTime').value, duration:+$('#bkDur').value || 15, reason:$('#bkReason').value.trim()};
  if (!d.doctorId) return info('Choose the doctor.');
  if (!d.date || !d.time) return info('Choose the date and time.');
  try {
    if (!b.patientId){
      if (b.mode !== 'new') return info('Search and pick the patient, or switch to "+ New patient".');
      const v = id => (($('#' + id) || {}).value || '').trim(), ph = v('npPhone').replace(/[^\d+]/g, '');
      if (!v('npFirst')) return info('Enter the new patient\'s first name.');
      if (!/^\+?\d{7,15}$/.test(ph)) return info('Enter a valid mobile number for the new patient.');
      if (!canW('patients')) return info('You can\'t register new patients. Ask someone with Patients access.');
      const dup = await F.getDocs(F.query(cCol('patients'), F.where('keys', 'array-contains', ph.replace(/\D/g, '')), F.limit(3)));
      if (!dup.empty && !confirm(`${dup.docs.map(x => pName(x.data()) + ' (' + (x.data().code || '') + ')').join(', ')} already has this mobile number. Register a new patient anyway?`)) return;
      const dd = cl.doctors.find(x => x.id === d.doctorId) || {}, now = Date.now();
      const p = {title:v('npTitle'), first:v('npFirst'), last:v('npLast'), gender:v('npGender'), dob:v('npDob'), phone:ph, phone2:v('npPhone2').replace(/[^\d+]/g, ''), email:v('npEmail').toLowerCase(),
        address:v('npAddr'), city:v('npCity'), pincode:v('npPin'), referredBy:v('npRef'), allergies:v('npAll'), occupation:'', notes:'', bloodGroup:'',
        primaryDoctorId:dd.type === 'consultant' ? '' : d.doctorId, updatedAt:now, createdAt:now, createdDay:todayKey, createdBy:cloud.user.email || ''};
      if (!p.dob && v('npAge')){ p.ageYears = +v('npAge'); p.ageAt = now; }
      p.code = await newPatientCode(); p.keys = searchKeys(p);
      const ref = await F.addDoc(cCol('patients'), p); b.patientId = ref.id; b.patientName = pName(p);
      if (cl.allP) cl.allP.push(Object.assign({id:ref.id}, p));
      info(`${pName(p)} registered as ${p.code}.`);
    }
    const clash = (cl.appts || []).find(a => a.id !== b.id && a.doctorId === d.doctorId && a.date === d.date && a.status !== 'cancelled' && Math.abs(toMin(a.time) - toMin(d.time)) < Math.max(+a.duration || 15, d.duration));
    if (clash && !confirm(`${dName(d.doctorId)} already has ${clash.patientName} at ${hm12(clash.time)}. Book anyway?`)) return;
    // doctor transfer history: a change of doctor on an existing appointment is logged, never overwritten
    const why = (($('#bkWhy') || {}).value || '').trim(), old = b.id ? (cl.appts || []).concat(cl.pA || []).find(a => a.id === b.id) : null;
    if (why) d.transferReason = why;
    if (old && old.doctorId && old.doctorId !== d.doctorId) d.doctorLog = (old.doctorLog || []).concat([{from:old.doctorId, to:d.doctorId, at:Date.now(), by:cloud.user.email || '', reason:why}]);
    if (b.id) await F.updateDoc(cDoc('appointments', b.id), d);
    else await F.addDoc(cCol('appointments'), Object.assign(d, {patientId:b.patientId, patientName:b.patientName, status:'scheduled', createdAt:Date.now(), createdBy:cloud.user.email || ''}));
    $('#clOv').classList.remove('on'); cl.book = null;
    info(b.id ? 'Appointment updated.' : `Booked ${b.patientName} with ${dName(d.doctorId)} on ${fmtShort(d.date)} at ${hm12(d.time)}.`);
    if (cl.sec === 'appointments'){ cl.aDate = d.date; } renderClinic();
  } catch(e){ info('Could not save: ' + errText(e)); }
}


/* ---------- correct the doctor of a visit (also after it is completed and billed) ----------
   The visit, its treatments, its bill, its payments and its pending assists all move to the new doctor in one write;
   the change is kept in the visit's doctorLog (shown in Patient → Doctor history). */
function apptDocForm(a){
  cl.docFix = a; $('#clOv').classList.add('on');
  $('#clOvBody').innerHTML = `<div class="ah"><h2 style="font-size:16px;margin:0">Change doctor · ${esc(a.patientName || '')}</h2><span class="sp"></span><button data-ovclose>Close</button></div>
    <p class="stat">Visit ${esc(fmtShort(a.date))} ${esc(hm12(a.time))} · now <b>${esc(dName(a.doctorId) || '—')}</b>. Its treatments, bill, payments and assist approvals move to the new doctor.</p>
    <form class="aform" id="clDocFix" novalidate><label>New doctor<select id="dfDoc">${docOpts('', '— Select —')}</select></label>
      <label class="grow">Reason<input id="dfWhy" placeholder="e.g. booked under the wrong doctor"></label><button class="primary" type="submit">Save</button></form>`;
}
async function saveDocFix(){
  const a = cl.docFix, doc = $('#dfDoc').value, why = ($('#dfWhy').value || '').trim(), d = cl.doctors.find(x => x.id === doc);
  if (!a) return; if (!d) return info('Pick the doctor.'); if (doc === a.doctorId) return info('That is already the doctor of this visit.'); if (!why) return info('Give the reason.');
  const {F, fs} = cloud, by = cloud.user.email || '', Q = (c, f, v) => F.getDocs(F.query(cCol(c), F.where(f, '==', v))).then(docsOf).catch(() => []);
  const [T, B, X] = await Promise.all([Q('treatments', 'appointmentId', a.id), can('billing') ? Q('bills', 'appointmentId', a.id) : [], Q('assists', 'appointmentId', a.id)]);
  const bids = B.map(b => b.id), P = !can('billing') ? [] : (await Promise.all([Q('payments', 'appointmentId', a.id)].concat(bids.map(id => Q('payments', 'billId', id))))).flat();
  const bt = F.writeBatch(fs), seen = new Set();
  bt.update(cDoc('appointments', a.id), {doctorId:doc, doctorLog:(a.doctorLog || []).concat([{from:a.doctorId || '', to:doc, at:Date.now(), by, reason:why}])});
  T.forEach(t => bt.update(cDoc('treatments', t.id), {doctorId:doc, doctorName:d.name || ''}));
  B.filter(b => b.status !== 'cancelled').forEach(b => bt.update(cDoc('bills', b.id), {doctorId:doc}));
  P.forEach(x => { if (!seen.has(x.id)){ seen.add(x.id); bt.update(cDoc('payments', x.id), {doctorId:doc}); } });
  X.filter(x => (x.status || 'pending') === 'pending').forEach(x => bt.update(cDoc('assists', x.id), {doctorId:doc, approverUid:d.memberUid || ''}));
  try { await bt.commit(); } catch(e){ return info('Could not save: ' + errText(e)); }
  cl.docFix = null; $('#clOv').classList.remove('on');
  info(`Doctor changed to ${d.name}: the visit, ${plural(T.length, 'treatment')}${B.length ? ', its bill' : ''}${seen.size ? ' and ' + plural(seen.size, 'payment') : ''}.`);
  if (cl.rep) cl.rep.key = ''; renderClinic();
}

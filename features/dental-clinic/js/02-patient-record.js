/* ---------- Patient record ---------- */
function clOpenPatient(pid){
  cl.pUnsub.forEach(u => { try { u(); } catch(e){} }); cl.pUnsub = [];
  Object.assign(cl, {pid, newP:!pid, p:null, pT:null, pP:null, pA:null, pPh:null, edit:{}});
  if (pid && !['profile', 'treatments', 'rx', 'billing', 'payments', 'ledger', 'appointments', 'doctors', 'assists', 'docs', 'photos', 'history'].includes(cl.ptab)) cl.ptab = 'profile';
  cl.pD = null; cl.pAs = null; cl.pB = null; cl.dhF = {from:'', to:''};
  if (!pid){ cl.ptab = 'profile'; return renderClinic(); }
  const {F} = cloud, again = () => { if (state.settings.view === 'clinic' && cl.pid === pid) renderClinic(); };
  cl.pUnsub.push(F.onSnapshot(cDoc('patients', pid), s => { cl.p = s.exists() ? Object.assign({id:pid}, s.data()) : {missing:true}; again(); }, e => info(errText(e))));
  if (can('treatments') || can('billing')) cl.pUnsub.push(F.onSnapshot(F.query(cCol('treatments'), F.where('patientId', '==', pid)), qs => { cl.pT = docsOf(qs); again(); }, () => { cl.pT = []; }));
  if (can('billing')) cl.pUnsub.push(F.onSnapshot(F.query(cCol('payments'), F.where('patientId', '==', pid)), qs => { cl.pP = docsOf(qs); again(); }, () => { cl.pP = []; }));
  if (can('billing') || can('treatments')) cl.pUnsub.push(F.onSnapshot(F.query(cCol('bills'), F.where('patientId', '==', pid)), qs => { cl.pB = docsOf(qs); again(); billCleanup(pid, cl.pB); }, () => { cl.pB = []; }));
  if (can('appointments') || can('treatments')) cl.pUnsub.push(F.onSnapshot(F.query(cCol('appointments'), F.where('patientId', '==', pid)), qs => { cl.pA = docsOf(qs); again(); }, () => { cl.pA = []; }));
  if (can('patients') || can('treatments')) cl.pUnsub.push(F.onSnapshot(cCol('patients', pid, 'docs'), qs => { cl.pD = docsOf(qs); again(); }, () => { cl.pD = []; }));
  if (asSeePatient()) cl.pUnsub.push(F.onSnapshot(F.query(cCol('assists'), F.where('patientId', '==', pid)), qs => { cl.pAs = docsOf(qs).filter(x => x.status !== 'void'); again(); }, () => { cl.pAs = []; }));
  if (can('treatments')) cl.pUnsub.push(F.onSnapshot(cCol('patients', pid, 'photos'), qs => { cl.pPh = docsOf(qs); again(); }, () => { cl.pPh = []; }));
  renderClinic();
}
const docOpts = (sel, blank) => (blank ? `<option value="">${blank}</option>` : '') + cl.doctors.filter(d => d.active !== false || d.id === sel).map(d => `<option value="${esc(d.id)}"${d.id === sel ? ' selected' : ''}>${esc(d.name)}${d.type === 'consultant' ? ' (consultant)' : ''}</option>`).join('');
function clPatient(){
  if (cl.newP) return `<button class="abk" id="clBack">← Patients</button><div class="box"><h3>New patient</h3>${clProfileForm({gender:'', title:''})}</div>`;
  const p = cl.p;
  if (!p) return '<button class="abk" id="clBack">← Patients</button><div class="empty">Loading…</div>';
  if (p.missing) return '<button class="abk" id="clBack">← Patients</button><div class="empty">This patient no longer exists.</div>';
  const T = cl.pT || [], P = cl.pP || [], bill = billed(T), paid = paidSum(P);
  const docs = [...new Set([p.primaryDoctorId].concat(T.map(t => t.doctorId), (cl.pA || []).filter(a => a.status !== 'cancelled').map(a => a.doctorId)).filter(Boolean))];
  const tabs = [['profile', 'Profile', true], ['doctors', 'Doctor history', can('appointments') || can('treatments')], ['assists', 'Assists', asSeePatient() && modOn('assists')], ['treatments', 'Treatments', can('treatments') || can('billing')], ['rx', 'Tablets / prescriptions', can('treatments') || can('billing')], ['billing', 'Bills', can('billing')], ['payments', 'Payments', can('billing')], ['ledger', 'Patient ledger', can('billing')], ['appointments', 'Visits & summaries', can('appointments') || can('treatments')], ['docs', 'Documents', can('patients') || can('treatments')],
    ['photos', 'Pre / post-op photos', can('treatments')], ['history', 'History', true]].filter(t => t[2]);
  if (!tabs.some(t => t[0] === cl.ptab)) cl.ptab = 'profile';
  const body = ({profile:() => clProfileForm(p), doctors:clDoctorHistory, assists:clPAssists, treatments:clTreatments, rx:clRx, billing:clBills, payments:clPayments, ledger:clLedger, appointments:clPAppts, docs:clDocs, photos:clPhotos, history:clHistory})[cl.ptab]();
  return `<button class="abk" id="clBack">← Patients</button>
    <div class="phead">
      <div class="uav" style="width:46px;height:46px;font-size:19px">${initial(p.first)}</div>
      <div class="pinfo"><div><b>${esc(pName(p))}</b> <span class="pcode">${esc(p.code || '')}</span></div>
        <div class="stat">${esc([p.gender, ageOf(p), p.phone, p.bloodGroup && 'Blood ' + p.bloodGroup].filter(Boolean).join(' · '))}</div>
        <div class="stat">Doctors: ${docs.length ? docs.map(id => `<span class="fchip on">${esc(dName(id) || 'Unknown')}${id === p.primaryDoctorId ? ' · primary' : ''}</span>`).join(' ') : '—'}</div>
        ${p.allergies ? `<div class="alert">⚠ Allergies / alerts: ${esc(p.allergies)}</div>` : ''}</div>
      ${pOverview(p)}
      ${can('billing') ? (() => { const LB = (cl.pB || []).filter(b => billLive(b) && b.status !== 'draft'), bt = LB.reduce((s2, b) => s2 + (+b.total || 0), 0), bd = LB.reduce((s2, b) => s2 + billDue(b), 0);
        return `<div class="pmoney"><div><span>Treatment cost</span><b>${inr2(bill)}</b></div><div><span>Paid</span><b>${inr2(paid)}</b></div><div><span>Balance</span><b class="${bill - paid > 0 ? 'neg' : ''}">${inr2(bill - paid)}</b></div>
          <div class="pmsub">Billed ${inr2(bt)} · Billed balance <b class="${bd > 0 ? 'neg' : ''}">${inr2(bd)}</b></div></div>`; })() : ''}
    </div>
    <div class="htabs" data-ord="ptab" data-ordattr="pt" title="Drag a tab to put it where you like">${ordered('ptab', tabs).map(([k, l]) => `<a draggable="true" data-pt="${k}" href="#/clinic/patients/${esc(cl.pid)}/${k}" class="${k === cl.ptab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div style="margin-top:10px">${body}</div>`;
}
/* ---------- patient overview: last visit, assigned doctor, last treatment, assisted by ---------- */
const asSeePatient = () => can('treatments') || asOwner() || asApprover() || asTreating();
// the primary doctor; when none is set, the doctor last seen (or booked, or who treated), so it agrees with "Doctors:"
function assignedDoc(p, seen){
  if (dName(p.primaryDoctorId)) return esc(dName(p.primaryDoctorId));
  const id = (seen.concat(cl.pT || [], (cl.pA || []).filter(a => a.status !== 'cancelled')).find(x => dName(x.doctorId)) || {}).doctorId;
  return id ? esc(dName(id)) + '<small>no primary doctor set</small>' : '—';
}
function pOverview(p){
  const A = (cl.pA || []).filter(a => a.status !== 'cancelled' && a.date <= todayKey).sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time))), last = A[0];
  const T = (cl.pT || []).filter(t => !isMed(t) && t.status !== 'planned').sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0)), lt = T[0];
  const asd = (cl.pAs || []).filter(x => x.status !== 'void').sort((a, b) => String(b.date).localeCompare(String(a.date))), names = asd.length ? [...new Set(asd.filter(x => x.date === asd[0].date).map(x => x.name))] : ((p.assistedBy || {}).names || []);
  const it = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
  return `<div class="pover">${it('Last visit', last ? esc(fmtShort(last.date)) + `<small>${esc(dName(last.doctorId) || '')}</small>` : '—')}${it('Assigned doctor', assignedDoc(p, A))}${it('Last treatment', lt ? esc(lt.typeName) + `<small>${esc(fmtShort(lt.date))}</small>` : '—')}${it('Assisted by', names.length ? esc(names.join(', ')) : '—')}</div>`;
}
/* ---------- doctor assignment / transfer history: every appointment's doctor, the previous one, and each reassignment ---------- */
function clDoctorHistory(){
  if (cl.pA === null) return '<div class="empty">Loading…</div>';
  const f = cl.dhF, A = (cl.pA || []).slice().sort((a, b) => String(a.date + a.time).localeCompare(String(b.date + b.time)));
  const tr = id => (cl.pT || []).filter(t => t.appointmentId === id && !isMed(t)).map(t => t.typeName + (t.tooth ? ` (${t.tooth})` : '')).join(', ');
  let prev = '';
  const rows = A.map(a => { const r = {a, prev:prev, moved:!!prev && prev !== a.doctorId}; if (a.status !== 'cancelled') prev = a.doctorId; return r; })
    .filter(r => (!f.from || r.a.date >= f.from) && (!f.to || r.a.date <= f.to)).reverse();
  const who = e => esc(String(e || '').split('@')[0]);
  return `<div class="sect"><div class="vbar" style="padding:0"><b>Doctor assignment history</b><span class="sp"></span><label class="stat">From <input type="date" data-dhf="from" value="${esc(f.from)}"></label><label class="stat">To <input type="date" data-dhf="to" value="${esc(f.to)}"></label></div>
    <div class="awrap" style="margin-top:6px"><table class="atbl"><thead><tr><th>Date</th><th>Appointment</th><th>Previous doctor</th><th>Doctor</th><th>Treatment</th><th>Transfer reason</th><th>Status</th><th>Assigned by</th></tr></thead><tbody>
    ${rows.map(({a, prev, moved}) => `<tr data-appt="${esc(a.id)}"${moved ? ' class="dhmove"' : ''}><td>${esc(fmtShort(a.date))} <span class="stat">${esc(hm12(a.time))}</span></td><td>${esc(a.reason || '—')}</td><td>${prev ? esc(dName(prev)) : '<span class="stat">first visit</span>'}</td>
      <td><b>${esc(dName(a.doctorId) || '—')}</b>${moved ? ' <span class="fchip on">transferred</span>' : ''}${(a.doctorLog || []).map(l => `<span class="sub2">reassigned ${esc(dName(l.from))} → ${esc(dName(l.to))} · ${esc(fmt(l.at))} · ${who(l.by)}${l.reason ? ' · ' + esc(l.reason) : ''}</span>`).join('')}</td>
      <td>${esc(tr(a.id) || '—')}</td><td>${esc(a.transferReason || ((a.doctorLog || []).slice(-1)[0] || {}).reason || '')}</td><td><span class="ast ${a.status}">${ASTATUS[a.status] || a.status}</span></td><td class="stat">${who(a.createdBy)}${canW('appointments') && a.status !== 'cancelled' ? ` <button class="mini2" data-adoc title="Correct the doctor of this visit">✎</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="stat">No appointments in this period.</td></tr>'}
    </tbody></table></div></div>`;
}
/* ---------- this patient's assists: per treatment, who assisted, approval and incentive eligibility (amounts only for Owner / Admin / Chief) ---------- */
function clPAssists(){
  if (cl.pAs === null) return '<div class="empty">Loading…</div>';
  const X = (cl.pAs || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return `<div class="sect"><div class="awrap" style="margin-top:0"><table class="atbl"><thead><tr><th>Appointment date</th><th>Treatment</th><th>Doctor</th><th>Assistant</th>${asSeeStatus() ? '<th>Approval</th><th>Incentive</th>' : ''}<th>Added by</th></tr></thead><tbody>
    ${X.map(x => `<tr><td>${esc(fmtShort(x.date))}</td><td>${esc(x.typeName || '—')}</td><td>${esc(dName(x.doctorId) || '—')}</td><td><b>${esc(x.name || '')}</b></td>${asSeeStatus() ? `<td>${asBadge(x)}</td><td>${AS_ELIG[x.status || 'pending']}</td>` : ''}<td class="stat">${esc(x.addedByName || String(x.addedBy || '').split('@')[0] || (x.uid === undefined ? '' : x.name))}</td></tr>`).join('') || '<tr><td colspan="7" class="stat">No assists recorded for this patient.</td></tr>'}
    </tbody></table></div>${asOwner() ? '' : ''}</div>`;
}
function clProfileForm(p){
  const ro = !canW('patients');
  const f = (id, label, v, type = 'text', extra = '') => `<label>${label}<input id="${id}" type="${type}" value="${esc(v ?? '')}"${ro ? ' disabled' : ''} ${extra}></label>`;
  const sel = (id, label, v, opts) => `<label>${label}<select id="${id}"${ro ? ' disabled' : ''}>${opts.map(o => `<option${o === (v || '') ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  return `<form class="aform pform" id="clPForm" novalidate>
    <div class="fhead">Personal details</div>
    ${sel('pfTitle', 'Title', p.title, ['', 'Mr.', 'Mrs.', 'Ms.', 'Miss', 'Master', 'Baby', 'Dr.'])}
    ${f('pfFirst', 'First name *', p.first)}${f('pfLast', 'Last name', p.last)}
    ${sel('pfGender', 'Gender', p.gender, ['', 'Female', 'Male', 'Other'])}
    ${f('pfDob', 'Date of birth', p.dob, 'date', `max="${todayKey}"`)}
    <label>Age<input id="pfAge" type="number" min="0" max="120" placeholder="${esc(ageOf(p) || 'if DOB unknown')}" value="${p.dob ? '' : esc(p.ageYears || '')}"${ro || p.dob ? ' disabled' : ''} title="Worked out from the date of birth. Type an age only if the date of birth isn't known."></label>
    ${sel('pfBlood', 'Blood group', p.bloodGroup, ['', 'A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−'])}
    ${f('pfOcc', 'Occupation', p.occupation)}
    <div class="fhead">Contact</div>
    ${f('pfPhone', 'Mobile *', p.phone, 'tel')}${f('pfPhone2', 'Alternate phone', p.phone2, 'tel')}${f('pfEmail', 'Email', p.email, 'email')}
    <label class="grow">Address<input id="pfAddr" value="${esc(p.address || '')}"${ro ? ' disabled' : ''}></label>
    ${f('pfCity', 'City', p.city)}${f('pfPin', 'PIN code', p.pincode)}
    <div class="fhead">Clinical</div>
    <label>Primary doctor<select id="pfDoc"${ro ? ' disabled' : ''}>${docOpts(p.primaryDoctorId, '— Select —')}</select></label>
    ${f('pfRef', 'Referred by', p.referredBy)}
    <label class="grow">Allergies / medical alerts<input id="pfAll" value="${esc(p.allergies || '')}" placeholder="e.g. Penicillin, diabetic, on blood thinners"${ro ? ' disabled' : ''}></label>
    <label class="grow full">Medical history &amp; notes<textarea id="pfNotes" rows="3"${ro ? ' disabled' : ''}>${esc(p.notes || '')}</textarea></label>
    ${ro ? '' : `<div class="btnrow full"><button class="primary" type="submit">${p.id ? 'Save changes' : 'Register patient'}</button>${p.id ? '' : '<button type="button" id="clBack2">Cancel</button>'}${p.id && isOwner() ? '<span class="sp"></span><button type="button" class="danger" id="clDelP">Delete patient…</button>' : ''}</div>`}
  </form>`;
}
async function clDeletePatient(){
  const {F, fs} = cloud, p = cl.p, pid = cl.pid; if (!p || !pid || !isOwner()) return;
  const W = F.where, q = c => F.getDocs(F.query(cCol(c), W('patientId', '==', pid))).then(qs => qs.docs.map(d => d.id));
  let T, P, A, sub;
  info('Checking what will be deleted…');
  try { [T, P, A] = await Promise.all([q('treatments'), q('payments'), q('appointments')]);
    sub = (await Promise.all(['docs', 'docData', 'photos', 'photoData'].map(c => F.getDocs(cCol('patients', pid, c)).then(qs => qs.docs.map(d => ['patients', pid, c, d.id]))))).flat(); }
  catch(e){ return info('Could not check: ' + errText(e)); }
  const tot = billed(cl.pT || []), paid = paidSum(cl.pP || []);
  if (P.length || (cl.pB || []).length) return info(`${pName(p)} has ${plural(P.length, 'payment')} and ${plural((cl.pB || []).length, 'bill')}: money records are never deleted, so this patient can't be deleted.`);
  if (!confirm(`Delete ${pName(p)} (${p.code || ''}) permanently?\n\nThis also deletes ${plural(T.length, 'treatment')} (${inr2(tot)}), ${plural(P.length, 'payment')} (${inr2(paid)}), ${plural(A.length, 'appointment')} and ${plural(sub.length / 2 || 0, 'document / photo')}. Reports, collections and balances will no longer include them.\n\nThis cannot be undone.`)) return;
  if (!confirm(`Last check: delete ${pName(p)} and all their records?`)) return;
  info(`Deleting ${pName(p)} and ${plural(T.length + P.length + A.length, 'record')}…`);
  const refs = [...T.map(id => cDoc('treatments', id)), ...P.map(id => cDoc('payments', id)), ...A.map(id => cDoc('appointments', id)), ...sub.map(x => cDoc(...x)), cDoc('patients', pid)];
  try {
    cl.pUnsub.forEach(u => { try { u(); } catch(_){} }); cl.pUnsub = [];
    for (let i = 0; i < refs.length; i += 400){ const b = F.writeBatch(fs); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); }
    if (cl.allP) cl.allP = cl.allP.filter(x => x.id !== pid);
    cl.pid = null; cl.p = null; info(`${pName(p)} and all their records were deleted.`); cl.acc.key = ''; cl.rep.key = ''; clinicSync(true); renderClinic();
  } catch(e){ info('Could not delete everything: ' + errText(e) + '. Press Delete again to finish.'); }
}
async function clSavePatient(){
  const {F} = cloud, v = id => ($('#' + id) || {}).value || '';
  const d = {title:v('pfTitle'), first:v('pfFirst').trim(), last:v('pfLast').trim(), gender:v('pfGender'), dob:v('pfDob'), bloodGroup:v('pfBlood'), occupation:v('pfOcc').trim(),
    phone:v('pfPhone').replace(/[^\d+]/g, ''), phone2:v('pfPhone2').replace(/[^\d+]/g, ''), email:v('pfEmail').trim().toLowerCase(), address:v('pfAddr').trim(), city:v('pfCity').trim(), pincode:v('pfPin').trim(),
    primaryDoctorId:v('pfDoc'), referredBy:v('pfRef').trim(), allergies:v('pfAll').trim(), notes:v('pfNotes').trim(), updatedAt:Date.now()};
  if (!d.first) return info('Enter the first name.');
  if (!/^\+?\d{7,15}$/.test(d.phone)) return info('Enter a valid mobile number.');
  if (d.dob){ d.ageYears = null; d.ageAt = null; } else if (v('pfAge')){ d.ageYears = +v('pfAge'); d.ageAt = Date.now(); }
  try {
    if (cl.pid){ d.keys = searchKeys(Object.assign({}, cl.p, d)); await F.updateDoc(cDoc('patients', cl.pid), d); info('Saved.'); cl.clear = true; document.activeElement.blur(); renderClinic(); }
    else {
      const dup = await F.getDocs(F.query(cCol('patients'), F.where('keys', 'array-contains', d.phone.replace(/\D/g, '')), F.limit(3)));
      if (!dup.empty && !confirm(`${dup.docs.map(x => pName(x.data())).join(', ')} already has this phone number. Register a new patient anyway?`)) return;
      d.code = await newPatientCode();
      d.keys = searchKeys(d); d.createdAt = Date.now(); d.createdDay = todayKey; d.createdBy = cloud.user.email || '';
      const ref = await F.addDoc(cCol('patients'), d);
      info(`${pName(d)} registered as ${d.code}.`); cl.newP = false; document.activeElement.blur(); clOpenPatient(ref.id);
    }
  } catch(e){ info('Could not save: ' + errText(e)); }
}

/* treatments (each one records the doctor who did it) */
// "Assisted by" under a treatment (names + approval), from this patient's assist records
const asNamesFor = tid => { const xs = (cl.pAs || []).filter(x => x.treatmentId === tid && x.status !== 'void'); return xs.length ? `<span class="sub2">👥 ${xs.map(x => esc(x.name) + (asSeeStatus() ? ` <i class="upill ${AS_ST[x.status || 'pending'][1]}" style="font-style:normal;font-size:10.5px">${AS_ELIG[x.status || 'pending']}</i>` : '')).join(', ')}</span>` : ''; };
function clTreatments(){
  const T = (cl.pT || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || isMed(a) - isMed(b) || (b.createdAt || 0) - (a.createdAt || 0));
  const w = canW('treatments'), money = can('billing') || can('treatments'), wb = canW('billing') && cl.pB !== null && cl.pP !== null, cov = wb || can('billing') ? treatCover(cl.pT, cl.pP, cl.pB) : {};
  const types = cl.types.filter(t => t.active !== false);
  const lastAppt = (cl.pA || []).filter(a => a.date <= todayKey && a.status !== 'cancelled').sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time)))[0];
  const defDoc = (lastAppt && lastAppt.doctorId) || cl.p.primaryDoctorId || '';
  const add = w ? `<details class="box"${cl.pT && cl.pT.length ? '' : ' open'}><summary><h3 style="display:inline">+ Add treatment</h3></summary>
    <form class="aform" id="clTForm" novalidate style="margin-top:8px">
      <label>Date<input type="date" id="tfDate" value="${todayKey}"></label>
      <label class="grow">Treatment<select id="tfType" class="srch"><option value="">— Treatment —</option>${types.map(t => `<option value="${esc(t.id)}" data-cost="${+t.cost || 0}">${esc(t.name)}</option>`).join('')}</select></label>
      <label>Tooth / area<input id="tfTooth" data-teeth autocomplete="off" placeholder="🦷 click to pick" style="min-width:120px"></label>
      <label>Doctor<select id="tfDoc">${docOpts(defDoc, '— Select —')}</select></label>
      <label id="tfFeeWrap"${(cl.doctors.find(x => x.id === defDoc) || {}).type === 'consultant' ? '' : ' hidden'}>Consultant fee (₹)<input type="text" inputmode="decimal" id="tfFee" placeholder="paid to consultant"></label>
      <label>Cost (₹)<input type="text" inputmode="decimal" id="tfCost"></label>
      <label>Discount (₹)<input type="text" inputmode="decimal" id="tfDisc" value="0"></label>
      <label>Status<select id="tfStatus"><option value="planned">Planned</option><option value="progress">In progress</option><option value="completed" selected>Completed</option></select></label>
      <label class="grow">Notes<input id="tfNotes" placeholder="clinical notes"></label>
      <button class="primary" type="submit">Add</button>
    </form>${types.length ? '' : '<p class="stat">Add your treatment list first in Clinic setup.</p>'}</details>` : '';
  const billCell = t => { const c = cov[t.id]; if (!money) return '';
    if (!c) return '<span class="stat">—</span>';
    if (c.state === 'bill') return `<a href="#/clinic/patients/${esc(cl.pid)}/billing" data-gobill="${esc(c.bill.id)}">${esc(c.bill.billNo)}</a> ${billBadge(c.bill)}`;
    if (c.state === 'settled') return '<span class="upill on">Paid earlier</span>';
    return `<span class="stat">Not billed${c.part > 0 ? ` · ${inr2(c.part)} paid earlier` : ''}</span>`; };
  const cols = 7 + (wb ? 1 : 0) + (money ? 1 : 0), groups = [];
  T.forEach(t => { let g = groups.find(x => x.date === t.date); if (!g) groups.push(g = {date:t.date, items:[]}); g.items.push(t); });
  let html = '';
  groups.forEach(g => {
    const open = g.items.filter(t => cov[t.id] && cov[t.id].state === 'open' && cov[t.id].due > 0);
    html += `<tr class="wk"><td colspan="${cols}">${wb && open.length ? `<label class="ckl" style="display:inline"><input type="checkbox" data-gbd="${esc(g.date)}"> </label>` : ''}${esc(fmtShort(g.date))} · ${esc([...new Set(g.items.map(x => dName(x.doctorId) || x.doctorName).filter(Boolean))].join(', '))}</td></tr>`;
    g.items.forEach(t => {
      const lk = tLocked(t, cl.pB), wl = w && !lk && !isMed(t), c = cov[t.id], tick = wb && c && c.state === 'open' && c.due > 0;
      html += `<tr data-tid="${esc(t.id)}">${wb ? `<td>${tick ? `<input type="checkbox" data-gbt="${esc(t.id)}" data-day="${esc(t.date)}" data-amt="${c.due}" title="Tick to bill">` : ''}</td>` : ''}
        <td><b>${isMed(t) ? '💊 ' : ''}${esc(t.typeName)}</b>${isMed(t) && +t.qty ? `<span class="sub2">Qty ${+t.qty}</span>` : ''}${t.tooth ? `<span class="sub2">Tooth / area: ${esc(t.tooth)}</span>` : ''}${t.notes ? `<span class="sub2">${esc(t.notes)}</span>` : ''}${isMed(t) ? '' : asNamesFor(t.id)}</td>
        <td>${esc(dName(t.doctorId) || t.doctorName || '—')}${+t.consultantFee && money ? `<span class="sub2">consultant fee ${inr2(t.consultantFee)}</span>` : ''}</td>
        ${money ? `<td class="num">${inr2(t.cost)}</td><td class="num">${+t.discount ? inr2(t.discount) : '—'}</td><td class="num"><b>${inr2(net(t))}</b></td>` : '<td></td><td></td><td></td>'}
        <td>${isMed(t) ? '<span class="stat">Medicine</span>' : wl ? `<select data-tst class="tst ${t.status}">${Object.entries(TSTATUS).map(([k, [l]]) => `<option value="${k}"${k === t.status ? ' selected' : ''}>${l}</option>`).join('')}</select>` : `<span class="upill ${TSTATUS[t.status][1]}">${TSTATUS[t.status][0]}</span>`}</td>
        ${money ? `<td>${billCell(t)}</td>` : ''}
        <td>${wl ? '<button class="danger" data-tdel title="Delete">✕</button>' : ''}</td></tr>`;
    });
  });
  const nOpen = T.filter(t => cov[t.id] && cov[t.id].state === 'open' && cov[t.id].due > 0).length;
  const gen = wb && nOpen ? `<div class="box gbar"><b>Bill treatments</b><span class="stat">Tick the treatments and medicines to put on one bill</span><span class="sp"></span>
      <label class="stat">Bill date <input type="date" id="gbDate" value="${todayKey}" max="${todayKey}"></label><button class="primary" id="gbGo" disabled>Generate bill (0)</button></div>` : '';
  return `<div class="sect">${add}${gen}
    <div class="awrap" style="margin-top:0"><table class="atbl"><thead><tr>${wb ? '<th></th>' : ''}<th>Treatment</th><th>Doctor</th><th class="num">Cost</th><th class="num">Discount</th><th class="num">Total cost</th><th>Status</th>${money ? '<th>Bill</th>' : ''}<th></th></tr></thead>
    <tbody>${cl.pT === null ? `<tr><td colspan="${cols}">Loading…</td></tr>` : html || `<tr><td colspan="${cols}" class="stat">No treatments yet.</td></tr>`}</tbody></table></div>
    </div>`;
}
/* tablets / prescriptions */
function clRx(){
  const M = (cl.pT || []).filter(isMed).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0)), w = canW('treatments'), money = can('billing') || can('treatments');
  const groups = []; M.forEach(m => { const k = m.date + '|' + (m.appointmentId || ''); let g = groups.find(x => x.k === k); if (!g) groups.push(g = {k, date:m.date, appt:m.appointmentId, doc:m.doctorId, items:[]}); g.items.push(m); });
  const lastAppt = (cl.pA || []).filter(a => a.date <= todayKey && a.status !== 'cancelled').sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time)))[0];
  return `<div class="sect">
    ${w ? `<div class="box"><h3>Add tablets / medicines</h3>
      <form id="clRxForm" novalidate>
        <div class="aform" style="margin-bottom:8px"><label>Date<input type="date" id="rxDate" value="${todayKey}" max="${todayKey}"></label><label>Doctor<select id="rxDoc">${docOpts((lastAppt && lastAppt.doctorId) || cl.p.primaryDoctorId || '', '— Select —')}</select></label></div>
        <div id="rxMeds">${medRow(0)}</div>
        <div class="btnrow"><button type="button" id="rxAdd">+ Another medicine</button><span class="sp"></span><span class="stat">Total <b id="rxTot">₹0</b></span><button class="primary" type="submit">Save</button></div>
      </form>${(cl.meds || []).filter(x => x.active !== false).length ? '' : '<p class="stat">Add your medicine price list in Clinic setup first.</p>'}</div>` : ''}
    ${cl.pT === null ? '<div class="empty">Loading…</div>' : groups.length ? groups.map(g => `<div class="box rxg"><div class="crow"><b>${esc(fmtLong(g.date))}</b><span class="stat">${esc(dName(g.doc) || '')}</span><span class="sp"></span><button data-rxprint="${esc(g.k)}">🖨 Print prescription</button></div>
      <div class="awrap" style="margin-top:6px"><table class="atbl"><thead><tr><th>Medicine</th><th>When</th><th class="num">Days</th><th class="num">Qty</th>${money ? '<th class="num">Price</th><th class="num">Amount</th>' : ''}${w ? '<th></th>' : ''}</tr></thead><tbody>
      ${g.items.map(m => `<tr data-tid="${esc(m.id)}"><td><b>${esc(m.typeName)}</b></td><td>${medDose(m)}</td><td class="num">${+m.days || '—'}</td><td class="num">${+m.qty || 0}</td>${money ? `<td class="num">${inr2(m.unitPrice)}</td><td class="num"><b>${inr2(m.cost)}</b></td>` : ''}${w ? '<td><button class="danger" data-tdel title="Delete">✕</button></td>' : ''}</tr>`).join('')}
      </tbody></table></div></div>`).join('') : '<div class="empty">No tablets or medicines prescribed yet.</div>'}</div>`;
}
function printRx(k){
  const M = (cl.pT || []).filter(m => isMed(m) && m.date + '|' + (m.appointmentId || '') === k), p = cl.p; if (!M.length) return;
  printDoc('Prescription', `<p><b>Patient:</b> ${esc(pName(p))} (${esc(p.code || '')}) · ${esc([p.gender, ageOf(p)].filter(Boolean).join(', '))}<br><b>Date:</b> ${esc(fmtLong(M[0].date))} · <b>Doctor:</b> ${esc(dName(M[0].doctorId) || '')}</p>
    <h2>℞</h2><table><tr><th>#</th><th>Medicine</th><th>Morning – Afternoon – Evening – Night</th><th class="n">Days</th><th class="n">Qty</th></tr>
    ${M.map((m, i) => `<tr><td>${i + 1}</td><td>${esc(m.typeName)}</td><td>${esc(doseTxt(m.dose))}</td><td class="n">${+m.days || ''}</td><td class="n">${+m.qty || ''}</td></tr>`).join('')}</table>
    ${p.allergies ? `<p><b>Allergies:</b> ${esc(p.allergies)}</p>` : ''}<p style="margin-top:40px">Doctor's signature: ______________________</p>`);
}
async function saveRx(){
  const {F} = cloud, doctorId = $('#rxDoc').value, date = $('#rxDate').value || todayKey, by = cloud.user.email || '', now = Date.now();
  if (!doctorId) return info('Choose the doctor who prescribed these.');
  for (const r of document.querySelectorAll('#rxMeds [data-mr]')) if (srchUnpicked(r.querySelector('[data-mf="med"]'), PICK_MEDICINE)) return;
  const rows = [...document.querySelectorAll('#rxMeds [data-mr]')].map(r => { const g = k => r.querySelector(`[data-mf="${k}"]`), o = g('med').selectedOptions[0];
    return {medId:g('med').value, dose:Object.fromEntries(DOSE.map(([k]) => [k, g(k).checked])), days:Math.max(0, +g('days').value || 0), qty:Math.max(0, +g('qty').value || 0), price:o && o.value ? +o.dataset.price || 0 : 0, unit:o && o.value ? o.dataset.unit || '' : ''}; }).filter(m => m.medId);
  if (!rows.length) return info('Choose a medicine.');
  if (rows.some(m => !m.qty)) return info('For each medicine, tick when to take it and enter the number of days.');
  try {
    for (const m of rows){ const md = (cl.meds || []).find(x => x.id === m.medId) || {name:''};
      await F.addDoc(cCol('treatments'), {kind:'medicine', patientId:cl.pid, patientName:pName(cl.p), appointmentId:'', date, medId:m.medId, typeId:'', typeName:md.name, unit:m.unit, dose:m.dose, days:m.days, qty:m.qty, unitPrice:m.price, cost:r2(m.qty * m.price), discount:0, status:'completed', doctorId, doctorName:dName(doctorId), consultantFee:0, tooth:'', notes:'', createdAt:now, by}); }
    info(`${plural(rows.length, 'medicine')} added to the bill.`); cl.clear = true; document.activeElement.blur(); renderClinic();
  } catch(e){ info('Could not save: ' + errText(e)); }
}
function printDoc(title, inner){
  const w = window.open('', '_blank', 'width=820,height=900'); if (!w) return info('Allow pop-ups to print.');
  const s = cl.settings, org = orgCtx().org;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:13px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#111;margin:32px}h1{font-size:20px;margin:0}h2{font-size:15px;margin:18px 0 6px}
    .hd{display:flex;justify-content:space-between;border-bottom:2px solid ${esc(org.color || '#0D7D72')};padding-bottom:10px;margin-bottom:14px}
    table{width:100%;border-collapse:collapse;margin-top:8px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd}td.n,th.n{text-align:right}
    .tot td{font-weight:700;border-top:2px solid #111}.muted{color:#666;font-size:12px}@media print{button{display:none}}</style></head><body>
    <div class="hd"><div style="display:flex;gap:12px;align-items:center">${safeSrc(org.logo) ? `<img src="${esc(safeSrc(org.logo))}" style="height:46px">` : ''}<div><h1>${esc(s.clinicName || org.name)}</h1><div class="muted">${esc([s.address, s.phone, s.gstin && 'GSTIN ' + s.gstin].filter(Boolean).join(' · '))}</div></div></div><div style="text-align:right"><b>${esc(title)}</b><div class="muted">Printed ${esc(new Date().toLocaleString())}</div></div></div>
    ${inner}<p class="muted" style="margin-top:28px">Generated with Zenvora Loop</p><button onclick="print()">Print</button></body></html>`);
  w.document.close(); setTimeout(() => { try { w.print(); } catch(e){} }, 300);
}
// printReceipt: see 22-print-sheets.js
/* patient's appointments */
function clPAppts(){
  const A = (cl.pA || []).slice().sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time))), w = canW('appointments') || canW('treatments');
  return `<div class="sect">${canW('appointments') ? `<div class="btnrow"><button class="primary" data-book="${esc(cl.pid)}">+ Book appointment</button></div>` : ''}
    ${cl.pA === null ? '<div class="empty">Loading…</div>' : A.map(a => `<div class="visit ${a.status}" data-appt="${esc(a.id)}">
      <div class="vhead"><b>${esc(fmtShort(a.date))} · ${esc(hm12(a.time))}</b><span class="stat">${esc(dName(a.doctorId) || '—')}${a.reason ? ' · ' + esc(a.reason) : ''}</span><span class="ast ${a.status}">${ASTATUS[a.status]}</span><span class="sp"></span>
        ${w && a.status === 'engaged' ? '<button class="primary" data-sumappt data-complete="1">Complete visit</button>' : ''}
        ${a.status === 'billing' && can('billing') ? '<button class="primary" data-billappt>Bill & print</button>' : ''}
        ${w && a.status === 'completed' && (a.summaryPending || !a.summary) ? '<button class="primary" data-sumappt>Add treatment summary</button>' : ''}
        ${w && a.status === 'completed' && a.summary ? '<button data-sumappt>Edit summary</button>' : ''}</div>
      ${a.summary ? `<div class="vnote">${esc(a.summary.notes).replace(/\n/g, '<br>')}<span class="stat">— ${esc((a.summary.by || '').split('@')[0])}, ${esc(fmt(a.summary.at))}</span></div>` : a.summaryPending ? '<div class="vnote pend">Summary skipped: it is on the Planning Board until someone adds it.</div>' : ''}
      ${(cl.pT || []).some(t => t.appointmentId === a.id) ? `<div class="fchips">${(cl.pT || []).filter(t => t.appointmentId === a.id).map(t => `<span class="fchip on">${esc(t.typeName)}${t.tooth ? ' (' + esc(t.tooth) + ')' : ''} · ${esc(dName(t.doctorId))}</span>`).join('')}</div>` : ''}
    </div>`).join('') || '<div class="empty">No visits yet. Book an appointment to start.</div>'}</div>`;
}
/* pre-op / post-op photos */
const PSTAGES = [['pre', 'Pre-op'], ['post', 'Post-op'], ['xray', 'X-ray'], ['other', 'Other']];
function clPhotos(){
  const Ph = (cl.pPh || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at || 0) - (a.at || 0)), w = canW('treatments');
  const tOpts = (cl.pT || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(t => `<option value="${esc(t.id)}">${esc(fmtDM(t.date))} · ${esc(t.typeName)}${t.tooth ? ' (' + esc(t.tooth) + ')' : ''}</option>`).join('');
  const byT = {};
  Ph.forEach(x => (byT[x.treatmentId || ''] = byT[x.treatmentId || ''] || []).push(x));
  const card = x => `<figure class="ph" data-ph="${esc(x.id)}"><img src="${esc(safeSrc(x.thumb))}" alt=""><figcaption><span class="pst ${esc(x.stage)}">${esc((PSTAGES.find(s => s[0] === x.stage) || [0, x.stage])[1])}</span> ${esc(fmtDM(x.date))}${x.caption ? '<br>' + esc(x.caption) : ''}</figcaption>${w ? '<button class="phdel" data-phdel title="Delete">✕</button>' : ''}</figure>`;
  const groups = Object.entries(byT).map(([tid, xs]) => {
    const t = (cl.pT || []).find(x => x.id === tid);
    return `<div class="box"><h3>${t ? `${esc(t.typeName)}${t.tooth ? ' · ' + esc(t.tooth) : ''} <span class="sub">${esc(fmtShort(t.date))} · ${esc(dName(t.doctorId))}</span>` : 'General'}</h3>
      <div class="phrow">${PSTAGES.map(([k, l]) => xs.some(x => x.stage === k) ? `<div class="phcol"><div class="stat">${l}</div><div class="phgrid">${xs.filter(x => x.stage === k).map(card).join('')}</div></div>` : '').join('')}</div></div>`;
  }).join('');
  return `<div class="sect">${w ? `<div class="box"><h3>Add photos</h3>
    <form class="aform" id="clPhForm" novalidate>
      <label>Stage<select id="phStage">${PSTAGES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="grow">For treatment<select id="phT"><option value="">— General —</option>${tOpts}</select></label>
      <label>Date<input type="date" id="phDate" value="${todayKey}"></label>
      <label class="grow">Caption<input id="phCap" placeholder="optional"></label>
      <label>Photos<input type="file" id="phFiles" accept="image/*" multiple></label>
      <button class="primary" type="submit" id="phBtn">Upload</button>
    </form></div>` : ''}
    ${cl.pPh === null ? '<div class="empty">Loading…</div>' : groups || '<div class="empty">No photos yet.</div>'}</div>`;
}
function shrink(file, max, q){
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let qq = q, out = c.toDataURL('image/jpeg', qq);
      while (out.length > 900000 && qq > 0.35){ qq -= 0.1; out = c.toDataURL('image/jpeg', qq); }
      res({data:out, w:c.width, h:c.height});
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Not an image')); };
    img.src = url;
  });
}
async function clUploadPhotos(){
  const {F} = cloud, files = [...($('#phFiles').files || [])];
  if (!files.length) return info('Choose one or more photos.');
  const meta = {stage:$('#phStage').value, treatmentId:$('#phT').value, date:$('#phDate').value || todayKey, caption:$('#phCap').value.trim()};
  $('#phBtn').disabled = true; $('#phBtn').textContent = 'Uploading…';
  let n = 0;
  try {
    for (const f of files){
      const full = await shrink(f, 1600, 0.82), th = await shrink(f, 320, 0.7);
      const ref = F.doc(cCol('patients', cl.pid, 'photos'));
      await F.setDoc(F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'patients', cl.pid, 'photoData', ref.id), {data:full.data, w:full.w, h:full.h});
      await F.setDoc(ref, Object.assign({thumb:th.data, at:Date.now(), by:cloud.user.email || ''}, meta));
      n++;
    }
    info(`${plural(n, 'photo')} added.`);
  } catch(e){ info('Upload failed: ' + errText(e)); }
  cl.clear = true; document.activeElement.blur(); renderClinic();
}
async function clViewPhoto(id){
  const x = (cl.pPh || []).find(p => p.id === id); if (!x) return;
  const ov = $('#clOv'); ov.dataset.dirty = ''; ov.classList.add('on');
  $('#clOvBody').innerHTML = `<div class="ah"><b>${esc((PSTAGES.find(s => s[0] === x.stage) || [0, x.stage])[1])} · ${esc(fmtShort(x.date))}</b><span class="sp"></span><button data-ovclose>Close</button></div><img src="${esc(safeSrc(x.thumb))}" class="phbig" id="phBig"><p class="stat">${esc(x.caption || '')}</p>`;
  try { const s = await cloud.F.getDoc(cDoc('patients', cl.pid, 'photoData', id)); if (s.exists() && $('#phBig')) $('#phBig').src = s.data().data; } catch(e){ info(errText(e)); }
}
/* history: one timeline of visits, treatments, payments, photos */
function clHistory(){
  const ev = [];
  (cl.pA || []).forEach(a => ev.push({d:a.date, t:a.time || '', h:`📅 Appointment with ${esc(dName(a.doctorId) || '—')} · <span class="ast ${a.status}">${ASTATUS[a.status]}</span>${a.reason ? ' · ' + esc(a.reason) : ''}`}));
  (cl.pT || []).forEach(t => ev.push({d:t.date, t:'~', h:`🦷 ${esc(t.typeName)}${t.tooth ? ' (' + esc(t.tooth) + ')' : ''} by ${esc(dName(t.doctorId) || t.doctorName || '—')} · ${TSTATUS[t.status][0]}${can('billing') || can('treatments') ? ' · ' + inr2(net(t)) : ''}${t.notes ? `<div class="stat">${esc(t.notes)}</div>` : ''}`}));
  (cl.pP || []).forEach(x => ev.push({d:x.date, t:'~~', h:`💳 Paid ${inr2(x.amount)} (${esc((PMODES.find(m => m[0] === x.mode) || [0, x.mode])[1])})${x.receiptNo ? ' · ' + esc(x.receiptNo) : ''}`}));
  (cl.pA || []).filter(a => a.summary).forEach(a => ev.push({d:a.date, t:(a.time || '') + '~', h:`📝 Visit summary: ${esc(a.summary.notes).replace(/\n/g, '<br>')}`}));
  (cl.pD || []).forEach(x => ev.push({d:x.date, t:'~~~~', h:`📄 ${esc(x.kind)}${x.title ? ' · ' + esc(x.title) : ''}`, img:x.thumb || '', did:x.id}));
  (cl.pPh || []).forEach(x => ev.push({d:x.date, t:'~~~', h:`📷 ${esc((PSTAGES.find(s => s[0] === x.stage) || [0, x.stage])[1])} photo${x.caption ? ' · ' + esc(x.caption) : ''}`, img:x.thumb, id:x.id}));
  if (cl.p.createdAt) ev.push({d:dayKey(cl.p.createdAt), t:'', h:`🆕 Registered${cl.p.createdBy ? ' by ' + esc(cl.p.createdBy) : ''}`});
  ev.sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t));
  let day = null;
  return `<div class="timeline">${ev.map(e => { const hd = e.d !== day ? `<div class="tday">${esc(fmtShort(e.d))}</div>` : ''; day = e.d;
    return hd + `<div class="titem">${e.h}${safeSrc(e.img) ? `<div><img src="${esc(safeSrc(e.img))}" class="tthumb" ${e.did ? `data-doc2="${esc(e.did)}"` : `data-ph="${esc(e.id)}"`}></div>` : ''}</div>`; }).join('') || '<div class="empty">Nothing yet.</div>'}</div>`;
}


/* ---------- Import from Dentee (Account Manager): patients, appointments, treatments, medicines, payments, doctors, price lists ----------
   Read in the browser from Dentee's Excel export and written with the Account Manager's own sign-in, so the security rules apply.
   Every record gets a fixed id ("dt-…"), so running the import again updates instead of duplicating. */
const DT = {file:null, plan:null, busy:false, done:null, cut:true, src:'dentee', dmy:true};
const dtWho = () => DT.src === 'other' ? 'Data import' : 'Dentee import';
const dtNorm = s => String(s || '').toLowerCase().replace(/\bdr\b\.?/g, '').replace(/[^a-z]/g, '');
const dtSlug = s => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'x';
const dtNum = v => { const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')); return isFinite(n) ? n : 0; };
/* Dentee exports clock times in UTC (GMT): 9:00 AM in the clinic is "3:30:00 AM" in the file.
   utc = true for real moments (appointments, receipts, registrations); plain dates (treatment date, DOB) stay as they are. */
function dtDate(s, utc){
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?/i); if (!m) return null;
  let h = +(m[4] || 0); if (m[7]){ const pm = /p/i.test(m[7]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  const mi = +(m[5] || 0), se = +(m[6] || 0);
  if (utc && DT.src !== 'other' && (h || mi || se)) return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], h, mi, se));
  return new Date(+m[3], +m[1] - 1, +m[2], h, mi, se);
}
const DT_MED = /\bmg\b|\d\s*mg|syrup|syr\.|mouth ?wash|tooth ?paste|tooth ?brush|\bgel\b|tablet|\btab\.|\bcap\.|\bwax\b|astringent|^pan\.|zerodol|ketorol|flagyl|augmentin|chymerol|enafix|novamox|ibugesic|^medicine$/i;
const dtUnit = n => /cap\.|capsule|amox|mox\b|wymox/i.test(n) ? 'Capsule' : /syr|syrup/i.test(n) ? 'Syrup (bottle)' : /mouth ?wash/i.test(n) ? 'Mouthwash (bottle)' : /gel|paste|astringent|cream|wax/i.test(n) ? 'Gel / tube' : /brush/i.test(n) ? 'Other' : 'Tablet';
function dtSheets(wb){
  const get = n => { const ws = wb.Sheets[n]; return ws ? XLSX.utils.sheet_to_json(ws, {defval:'', raw:false}) : []; };
  const S = {patients:get('Patient'), treatments:get('Treatment'), payments:get('Payments'), appts:get('Appointments'), doctors:get('Doctors'), types:get('TreatmentType'), meds:get('Medicine'), notes:get('Clinical Notes')};
  if (!S.patients.length || !('PatientCode' in S.patients[0])) throw custom('This doesn\'t look like a Dentee export: no "Patient" sheet with PatientCode.');
  return S;
}
async function dtPlan(S){
  const {F} = cloud, W = F.where;
  // existing data in Zenvora
  const exP = docsOf(await F.getDocs(cCol('patients'))), since = shiftDay(todayKey, -60);
  const recent = (await Promise.all(['payments', 'treatments', 'appointments'].map(c => F.getDocs(F.query(cCol(c), W('date', '>=', since))).then(docsOf).catch(() => [])))).flat().filter(x => !x.imported);
  const ownPast = recent.filter(x => x.date && x.date <= todayKey), firstOwn = ownPast.map(x => x.date).sort()[0] || '';
  const ownWho = [...new Set(ownPast.map(x => x.patientName).filter(Boolean))].slice(0, 4);
  const progressed = {};       // imported visits already moved on in Zenvora (checked in, completed, billed…) keep their status
  docsOf(await F.getDocs(F.query(cCol('appointments'), W('date', '>=', shiftDay(todayKey, -1))))).filter(x => x.imported && x.status !== 'scheduled').forEach(x => progressed[x.id] = x);
  const ownFuture = new Set(docsOf(await F.getDocs(F.query(cCol('appointments'), W('date', '>=', todayKey)))).filter(x => !x.imported && x.status !== 'cancelled').map(x => x.patientId + '|' + x.date));
  // doctors
  const docs = cl.doctors.slice(), docMap = {}, newDocs = [];
  const findDoc = name => { const n = dtNorm(name); if (!n) return null; return docs.find(d => { const m = dtNorm(d.name); return m && (m === n || m.startsWith(n) || n.startsWith(m)); }); };
  S.doctors.concat(S.treatments.map(t => ({DoctorName:t.DoctorName})), S.appts.map(a => ({DoctorName:a.DoctorName})), S.patients.map(p => ({DoctorName:p.DrIncharge}))).forEach(r => {
    const name = String(r.DoctorName || '').trim(); if (!name || docMap[dtNorm(name)]) return;
    let d = findDoc(name);
    if (!d){ const spec = /prostho/i.test(name) ? 'Prosthodontist' : /perio/i.test(name) ? 'Periodontist' : /ortho/i.test(name) ? 'Orthodontist' : /mds/i.test(r.Email || '') ? 'MDS' : '';
      d = {id:'dt-doc-' + dtSlug(dtNorm(name)), name:name.replace(/^dr\.?\s*/i, 'Dr. ').replace(/\s+/g, ' ').trim(), type:'consultant', specialty:spec, phone:String(r.MobileNumber || '').replace(/[^\d+]/g, ''), email:String(r.Email || '').trim(), active:true, createdAt:Date.now(), imported:true};
      newDocs.push(d); docs.push(d); }
    docMap[dtNorm(name)] = d;
  });
  const docOf = name => (docMap[dtNorm(name)] || {}).id || '';
  // treatment list & medicines
  const typeIdx = {}; cl.types.forEach(t => typeIdx[t.name.toLowerCase().trim()] = t);
  const medIdx = {}; (cl.meds || []).forEach(m => medIdx[m.name.toLowerCase().trim()] = m);
  const newTypes = [], newMeds = [], priceOf = {};
  S.types.forEach(r => { const n = String(r.TreatmentName || '').trim(); if (n) priceOf[n.toLowerCase()] = dtNum(r.Cost); });
  const typeFor = name => { const k = name.toLowerCase().trim(); if (typeIdx[k]) return typeIdx[k];
    const t = {id:'dt-type-' + dtSlug(name), name:name.trim(), cost:priceOf[k] || 0, active:true, needsDoc:'', imported:true}; typeIdx[k] = t; newTypes.push(t); return t; };
  const medFor = name => { const k = name.toLowerCase().trim(); if (medIdx[k]) return medIdx[k];
    const m = {id:'dt-med-' + dtSlug(name), name:name.trim(), price:priceOf[k] || 0, unit:dtUnit(name), active:true, createdAt:Date.now(), imported:true}; medIdx[k] = m; newMeds.push(m); return m; };
  S.types.forEach(r => { const n = String(r.TreatmentName || '').trim(); if (!n) return; DT_MED.test(n) ? medFor(n) : typeFor(n); });
  S.meds.forEach(r => { const n = String(r.MedicineName || '').trim(); if (n) medFor(n); });
  // patients: same code may be shared by two people in Dentee, so a patient is code + first name
  const pKey = (code, first) => String(code || '').trim() + '|' + String(first || '').trim().toLowerCase();
  const byCode = {}; S.patients.forEach(p => (byCode[String(p.PatientCode).trim()] = byCode[String(p.PatientCode).trim()] || []).push(p));
  const phoneIdx = {}; exP.forEach(p => { const ph = String(p.phone || '').replace(/\D/g, '').slice(-10); if (ph) (phoneIdx[ph] = phoneIdx[ph] || []).push(p); });
  const pats = [], pById = {}, linked = [];
  let maxNo = 0;
  S.patients.forEach(r => {
    const code0 = String(r.PatientCode || '').trim(), dup = byCode[code0].length > 1 ? byCode[code0].indexOf(r) : 0, code = code0.replace(/^PATIENT-/i, '') + (dup ? '-' + String.fromCharCode(65 + dup) : '');
    maxNo = Math.max(maxNo, +(code0.match(/(\d+)$/) || [0, 0])[1]);
    const reg = dtDate(r.RegistrationDate, true) || new Date(), dob = dtDate(r.DOB), ph = String(r.MobileNumber || r.PhoneNumber || '').replace(/\D/g, '');
    const g = /^f/i.test(r.Gender) ? 'Female' : /^m/i.test(r.Gender) ? 'Male' : '';
    const ex = (phoneIdx[ph.slice(-10)] || []).find(p => String(p.first || '').trim().toLowerCase().split(/\s+/)[0] === String(r.FirstName || '').trim().toLowerCase().split(/\s+/)[0]);
    const d = {title:String(r.Title || '').trim(), first:String(r.FirstName || '').trim(), last:String(r.LastName || '').trim(), gender:g, dob:dob && dob.getFullYear() > 1900 ? dayKey(dob) : '',
      phone:ph, phone2:String(r.PhoneNumber || '').replace(/\D/g, '') !== ph ? String(r.PhoneNumber || '').replace(/\D/g, '') : '', email:String(r.EmailAddress1 || '').trim().toLowerCase(),
      address:[r.AddressLine1, r.AddressLine2, r.Street, r.Area].map(x => String(x || '').trim()).filter(Boolean).join(', '), city:String(r.City || '').trim(), pincode:String(r.ZipCode || '').trim(),
      occupation:String(r.Occupation || '').trim(), allergies:String(r.MedicalAlerts || '').trim(), notes:String(r.PatientNotes || '').trim(), primaryDoctorId:docOf(r.DrIncharge), referredBy:'',
      code, createdAt:reg.getTime(), createdDay:dayKey(reg), updatedAt:reg.getTime(), createdBy:dtWho(), imported:true, denteeCode:code0};
    if (!d.dob && dtNum(r.Age)){ d.ageYears = dtNum(r.Age); d.ageAt = Date.now(); }
    d.keys = searchKeys(d);
    const id = ex ? ex.id : 'dt-' + dtSlug(code);
    if (ex) linked.push({ex, d});
    const P = {id, d, link:!!ex}; pats.push(P); pById[pKey(code0, r.FirstName)] = P;
  });
  S.notes.forEach(n => { const P = pById[pKey(n.PatientCode, n.FirstName)]; if (P && !P.link){ const dd = dtDate(n.DateOfDiagnosis); P.d.notes = [P.d.notes, `${dd ? fmtShort(dayKey(dd)) + ': ' : ''}${[n.ChiefComplaint, n.Diagnosis, n.Notes].filter(Boolean).join(' · ')}`].filter(Boolean).join('\n'); } });
  const patOf = r => pById[pKey(r.PatientCode, r.FirstName)] || (byCode[String(r.PatientCode).trim()] ? pById[pKey(r.PatientCode, byCode[String(r.PatientCode).trim()][0].FirstName)] : null);
  const cutoff = DT.cut && firstOwn ? firstOwn : '';
  const keep = day => !cutoff || day < cutoff;
  // activity per patient per day (to tell a visit that happened from one that didn't)
  const act = new Set(); S.treatments.forEach(t => { const d = dtDate(t.TreatmentDate), P = patOf(t); if (d && P) act.add(P.id + '|' + dayKey(d)); }); S.payments.forEach(t => { const d = dtDate(t.ReceiptDate, true), P = patOf(t); if (d && P) act.add(P.id + '|' + dayKey(d)); });
  // appointments
  const appts = [], apptOf = {}; let skipped = 0;
  S.appts.forEach((r, i) => {
    const s = dtDate(r.StartDateTime, true), e = dtDate(r.EndDateTime, true), P = patOf(r); if (!s || !P) return;
    const day = dayKey(s), past = s.getTime() < Date.now(), st0 = String(r.Status || '').toLowerCase();
    if (past ? !keep(day) : ownFuture.has(P.id + '|' + day)){ skipped++; return; }     // upcoming visits are kept unless already booked in Zenvora
    const status = st0 === 'cancelled' ? 'cancelled' : st0 === 'rescheduled' ? 'cancelled' : !past ? 'scheduled' : act.has(P.id + '|' + day) ? 'completed' : 'missed';
    const reason = [st0 === 'rescheduled' ? 'Rescheduled' : '', String(r.Comments || '').trim()].filter(Boolean).join(' · ');
    const keepA = progressed['dt-a-' + (i + 1)];
    if (keepA){ appts.push({id:keepA.id, d:Object.assign({}, keepA, {date:day, time:pad2(s.getHours()) + ':' + pad2(s.getMinutes())}), keep:true}); delete appts[appts.length - 1].d.id; if (keepA.status === 'completed' && !apptOf[P.id + '|' + day]) apptOf[P.id + '|' + day] = keepA.id; return; }
    const a = {id:'dt-a-' + (i + 1), d:{patientId:P.id, patientName:pName(P.d), doctorId:docOf(r.DoctorName), date:day, time:pad2(s.getHours()) + ':' + pad2(s.getMinutes()), duration:e ? Math.max(5, Math.round((e - s) / 60000)) : 15, reason, status, createdAt:s.getTime(), createdBy:dtWho(), imported:true, importedAt:Date.now()}};
    appts.push(a); if (status === 'completed' && !apptOf[P.id + '|' + day]) apptOf[P.id + '|' + day] = a.id;
  });
  // treatments (Dentee's total = cost × teeth − discount)
  const tr = [];
  S.treatments.forEach((r, i) => {
    const d0 = dtDate(r.TreatmentDate), P = patOf(r); if (!d0 || !P) return;
    const day = dayKey(d0); if (!keep(day)){ skipped++; return; }
    const total = dtNum(r.TreatmentTotalCost), disc = dtNum(r.TreatmentDiscount), name = String(r.TreatmentType || '').trim() || 'Treatment', docId = docOf(r.DoctorName);
    const base = {patientId:P.id, patientName:pName(P.d), appointmentId:apptOf[P.id + '|' + day] || '', date:day, doctorId:docId, doctorName:(docs.find(x => x.id === docId) || {}).name || '', status:'completed', consultantFee:0,
      createdAt:d0.getTime(), by:dtWho(), imported:true, docAttached:true, notes:String(r.TeethTreatmentNote || '').trim()};
    if (DT_MED.test(name)){ const m = medFor(name), up = +m.price || 0, qty = total > 0 && up > 0 && Math.abs(total / up - Math.round(total / up)) < 0.01 ? Math.round(total / up) : 1;
      tr.push({id:'dt-t-' + (i + 1), d:Object.assign(base, {kind:'medicine', medId:m.id, typeId:'', typeName:m.name, unit:m.unit || 'Tablet', dose:{}, days:0, qty, unitPrice:qty === 1 ? total : up, cost:total, discount:0, tooth:''})}); }
    else { const t = typeFor(name); tr.push({id:'dt-t-' + (i + 1), d:Object.assign(base, {typeId:t.id, typeName:t.name, tooth:normTeeth(String(r.Tooths || '').trim()), cost:total + disc, discount:disc})}); }
  });
  // payments
  const MODE = m => /cash/i.test(m) ? 'cash' : /google|gpay|paytm|phone ?pe|upi/i.test(m) ? 'upi' : /credit/i.test(m) ? 'ccard' : /card/i.test(m) ? 'card' : /cheque|check/i.test(m) ? 'cheque' : /neft/i.test(m) ? 'neft' : /rtgs/i.test(m) ? 'rtgs' : /bank|transfer|imps/i.test(m) ? 'bank' : 'cash';
  const pays = [];
  S.payments.forEach(r => {
    if (/cancel/i.test(r.ReceiptStatus || '')) return;
    const d0 = dtDate(r.ReceiptDate, true), P = patOf(r), amt = dtNum(r.ReceiptPayment); if (!d0 || !P || !amt) return;
    const day = dayKey(d0); if (!keep(day)){ skipped++; return; }
    const no = String(r.ReceiptNumber || '').trim(), inv = String(r.InvoiceNumber || '').trim();
    pays.push({id:'dt-r-' + dtSlug(no || String(d0.getTime())), d:{patientId:P.id, patientName:pName(P.d), appointmentId:apptOf[P.id + '|' + day] || '', date:day, amount:Math.round(amt), mode:MODE(r.ModeofPayment), doctorId:(pats.find(x => x === P) && P.d.primaryDoctorId) || '',
      note:`${DT.src === 'other' ? 'Receipt' : 'Dentee receipt'} ${no}${inv ? ' · bill ' + inv : ''}`, receiptNo:'DT-' + no, createdAt:d0.getTime(), by:dtWho(), imported:true}});
  });
  const billed = tr.reduce((s, x) => s + Math.max(0, (+x.d.cost || 0) - (+x.d.discount || 0)), 0), paid = pays.reduce((s, x) => s + x.d.amount, 0);
  return {S, pats, linked, newDocs, newTypes, newMeds, appts, tr, pays, billed, paid, cutoff, firstOwn, skipped, maxNo, ownWho, ownN:ownPast.length, docMatched:Object.values(docMap).filter((d, i, a) => !d.imported && a.indexOf(d) === i)};
}
/* ---------- the Import tab: Dentee as it always was, or any other software's Excel / CSV export ----------
   Other software: each sheet is marked as Patients / Appointments / Treatments / Payments and its columns are matched to
   Zenvora's fields (most are recognised by name). The rows are then turned into the same shape as Dentee's sheets, so one
   importer (dtPlan / dtImport) does the rest: same duplicate checks, same summary, re-running updates instead of duplicating. */
const IMP_KINDS = [['patients', 'Patients'], ['appts', 'Appointments'], ['treatments', 'Treatments'], ['payments', 'Payments'], ['', 'Skip this sheet']];
const IMP_P = [['PatientCode', 'Patient ID / code', /^(patient)?(id|code|no|number|regno|uhid|mrn|filen?o)$|patientcode|patientid|patientno/], ['FullName', 'Patient name (full)', /^(patient)?(full)?name$|patientname/],
  ['MobileNumber', 'Mobile', /mobile|cell|whatsapp|^phone$|contactno|phoneno/]];
const IMP_F = {
  patients:IMP_P.concat([['Title', 'Title', /^(title|salutation|prefix)$/], ['FirstName', 'First name', /^first(name)?$|firstname/], ['LastName', 'Last name', /^(last|sur)(name)?$|lastname|surname/], ['Gender', 'Gender', /gender|^sex$/],
    ['DOB', 'Date of birth', /dob|birth/], ['Age', 'Age', /^age/], ['PhoneNumber', 'Other phone', /altphone|landline|otherphone|phone2|alternate/], ['EmailAddress1', 'Email', /mail/], ['AddressLine1', 'Address', /address|street|area|locality/],
    ['City', 'City', /^(city|town)$/], ['ZipCode', 'Pincode', /pin|zip|postal/], ['MedicalAlerts', 'Allergies / medical alerts', /allerg|medical|alert|history/], ['PatientNotes', 'Notes', /^(notes?|remarks?|comments?)$/],
    ['DrIncharge', 'Doctor', /doctor|^dr|consultant/], ['RegistrationDate', 'Registration date', /reg|created|joined|firstvisit|^date$/]]),
  appts:IMP_P.concat([['StartDateTime', 'Date & time', /datetime|start|appointment(date|time)?$|scheduled/], ['Date', 'Date', /date|day/], ['Time', 'Time', /time|slot/], ['DoctorName', 'Doctor', /doctor|^dr|consultant/],
    ['Status', 'Status', /status|state/], ['Comments', 'Reason / notes', /reason|purpose|note|comment|remark|complaint/]]),
  treatments:IMP_P.concat([['TreatmentDate', 'Date', /date|day|doneon|on$|when/], ['TreatmentType', 'Treatment', /treatment|procedure|service|item|description/], ['TreatmentTotalCost', 'Amount', /amount|cost|total|fee|charge|price|net/],
    ['TreatmentDiscount', 'Discount', /disc/], ['Tooths', 'Tooth numbers', /tooth|teeth/], ['DoctorName', 'Doctor', /doctor|^dr|consultant/], ['TeethTreatmentNote', 'Notes', /note|remark|comment/]]),
  payments:IMP_P.concat([['ReceiptDate', 'Date', /date|day|paidon|on$|when/], ['ReceiptPayment', 'Amount paid', /amount|paid|payment|received|total/], ['ModeofPayment', 'Payment mode', /mode|method|type|via/],
    ['ReceiptNumber', 'Receipt no.', /receipt|voucher|^(no|number)$/], ['InvoiceNumber', 'Bill no.', /bill|invoice/], ['ReceiptStatus', 'Status (cancelled rows are skipped)', /status|cancel/]])};
const impNorm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function impGuessKind(name, cols){
  const n = impNorm(name), c = cols.map(impNorm).join(' ');
  if (/patient|customer|client|register/.test(n)) return 'patients'; if (/appoint|schedule|booking|visit/.test(n)) return 'appts';
  if (/treat|procedure|service|invoiceitem|billitem/.test(n)) return 'treatments'; if (/pay|receipt|collection/.test(n)) return 'payments';
  return /receipt|paid/.test(c) ? 'payments' : /treatment|procedure/.test(c) ? 'treatments' : /appoint|slot/.test(c) ? 'appts' : /gender|dob|birth|address/.test(c) ? 'patients' : '';
}
function impGuessCols(kind, cols){
  const out = {}, used = new Set();
  (IMP_F[kind] || []).forEach(([f, , re]) => { const c = cols.find(x => !used.has(x) && re.test(impNorm(x))); if (c){ out[c] = f; used.add(c); } });
  return out;
}
// any date the export may hold → "M/D/YYYY H:MM" (what dtDate reads); DT.dmy: day first (India) or month first
function impDate(v, t){
  let s = String(v ?? '').trim(); if (!s) return ''; let y, m, d, h = 0, mi = 0, x;
  const MON = 'janfebmaraprmayjunjulaugsepoctnovdec';
  if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})[\s\-\/.]([A-Za-z]{3})[a-z]*[\s\-\/.,]+(\d{2,4})/))) [d, m, y] = [+x[1], MON.indexOf(x[2].toLowerCase()) / 3 + 1, +x[3]];
  else if ((x = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) { [d, m] = DT.dmy ? [+x[1], +x[2]] : [+x[2], +x[1]]; y = +x[3]; }
  else return '';
  if (y < 100) y += y < 50 ? 2000 : 1900;
  const tm = String(t || s.slice(x[0].length)).match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
  if (tm){ h = +tm[1]; mi = +tm[2]; if (tm[3]){ const pm = /p/i.test(tm[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } }
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${m}/${d}/${y}${tm ? ` ${h}:${pad2(mi)}` : ''}` : '';
}
// the mapped sheets, in Dentee's shape
function impSheets(){
  const S = {patients:[], treatments:[], payments:[], appts:[], doctors:[], types:[], meds:[], notes:[]}, ids = {};
  const split = n => { const w = String(n || '').trim().split(/\s+/), t = /^(mr|mrs|ms|miss|master|dr|baby|selvi|thiru)\.?$/i.test(w[0] || '') ? w.shift() : ''; return {Title:t, FirstName:w.shift() || '', LastName:w.join(' ')}; };
  const keyOf = r => r.PatientCode ? 'c:' + String(r.PatientCode).trim() : String(r.MobileNumber || '').replace(/\D/g, '').slice(-10) ? 'm:' + String(r.MobileNumber).replace(/\D/g, '').slice(-10) : 'n:' + impNorm(r.FullName || (r.FirstName || '') + (r.LastName || ''));
  const order = DT.sheets.slice().sort((a, b) => (a.kind !== 'patients') - (b.kind !== 'patients'));
  let n = 0;
  order.forEach(sh => { if (!sh.kind) return;
    sh.rows.forEach(row => {
      const r = {}; Object.entries(sh.map).forEach(([c, f]) => { if (f) r[f] = String(row[c] ?? '').trim(); });
      if (r.FullName && !r.FirstName) Object.assign(r, split(r.FullName), r.Title ? {Title:r.Title} : {});
      ['DOB', 'RegistrationDate', 'TreatmentDate', 'ReceiptDate'].forEach(k => { if (r[k] !== undefined) r[k] = impDate(r[k]); });
      if (sh.kind === 'appts'){ r.StartDateTime = impDate(r.StartDateTime || r.Date, r.StartDateTime ? '' : r.Time); }
      const k = keyOf(r);
      if (sh.kind === 'patients'){ if (!r.FirstName) return; if (!r.PatientCode) r.PatientCode = 'IMP' + pad2(++n).padStart(5, '0'); ids[k] = {code:r.PatientCode, first:r.FirstName}; if (!ids['n:' + impNorm(r.FirstName + r.LastName)]) ids['n:' + impNorm(r.FirstName + r.LastName)] = ids[k];
        const ph = String(r.MobileNumber || '').replace(/\D/g, '').slice(-10); if (ph && !ids['m:' + ph]) ids['m:' + ph] = ids[k]; S.patients.push(r); return; }
      const p = ids[k] || ids['n:' + impNorm((r.FirstName || '') + (r.LastName || ''))]; if (!p) return;
      r.PatientCode = p.code; r.FirstName = p.first;
      ({appts:S.appts, treatments:S.treatments, payments:S.payments})[sh.kind].push(r);
    });
  });
  if (!S.patients.length) throw custom('Mark one sheet as Patients and match at least the patient\'s name.');
  return S;
}
function dtBox(){
  if (!isOwner()) return '';
  const p = DT.plan, other = DT.src === 'other', step = DT.done ? 3 : p ? 2 : DT.sheets ? 1 : 0;
  const k = (l, v, s) => `<div><b class="as-mid">${v}</b><span class="stat">${l}${s ? ' · ' + s : ''}</span></div>`;
  const steps = (other ? ['Choose file', 'Match columns', 'Check & import'] : ['Choose file', 'Check & import']).map((n, i) => { const at = other ? step : step ? step - 1 : 0;
    return `<span class="cs-step${i === at ? ' on' : i < at ? ' done' : ''}">${i + 1} ${n}</span>`; }).join('');
  let body;
  if (DT.busy) body = `<div class="dtprog"><i style="width:${DT.busy.pct || 0}%"></i></div><p class="stat">${esc(DT.busy.msg || 'Working…')}</p>`;
  else if (DT.done) body = `<p>✓ Import finished: ${esc(DT.done)}</p><div class="cs-foot"><button id="dtAgain">Import another file</button></div>`;
  else if (step === 0) body = `<div class="cs-grid"><label>Coming from<select id="dtSrc"><option value="dentee"${other ? '' : ' selected'}>Dentee</option><option value="other"${other ? ' selected' : ''}>Other software (Excel / CSV)</option></select></label>
      ${other ? `<label>Dates in the file<select id="dtDmy"><option value="1"${DT.dmy ? ' selected' : ''}>Day first (31/12/2026)</option><option value="0"${DT.dmy ? '' : ' selected'}>Month first (12/31/2026)</option></select></label>` : '<span></span>'}</div>
    <form id="dtForm" novalidate><label class="cs-drop"><input type="file" id="dtFile" accept=".xlsx,.xls,.csv"><span id="dtFileName">${DT.fname ? esc(DT.fname) + '  ·  click to change' : `Choose the ${other ? 'Excel or CSV' : 'Dentee .xlsx'} export`}</span></label>
      <div class="cs-foot"><span class="stat">Nothing is written until you have seen the summary and pressed Import. Running it again later updates the same records.</span><span class="sp"></span><button class="primary" type="submit">Next</button></div></form>`;
  else if (step === 1) body = DT.sheets.map((sh, i) => `<div class="cs-sheet"><div class="cs-sheeth"><b>${esc(sh.name)}</b><span class="stat">${plural(sh.rows.length, 'row')}</span><span class="sp"></span>
      <select data-imkind="${i}">${IMP_KINDS.map(([v, l]) => `<option value="${v}"${v === sh.kind ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      ${sh.kind ? sh.cols.map(c => `<div class="cs-row cs-map"><span><b>${esc(c)}</b><span class="stat">e.g. ${esc(String((sh.rows.find(r => String(r[c] ?? '').trim()) || {})[c] ?? '—').slice(0, 40))}</span></span><span class="stat">→</span>
        <select data-imcol="${i}" data-c="${esc(c)}"><option value="">Skip this column</option>${IMP_F[sh.kind].map(([f, l]) => `<option value="${f}"${sh.map[c] === f ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`).join('') : ''}</div>`).join('')
    + `<div class="cs-foot"><button class="ghost" id="dtBack">Back</button><span class="sp"></span><button class="primary" id="dtMapGo">Next</button></div>`;
  else body = `<div class="as-tot cs-sum">${k('patients', p.pats.length, p.linked.length ? p.linked.length + ' already here, linked' : '')}${k('appointments', p.appts.length, p.appts.filter(a => a.d.status === 'scheduled').length + ' upcoming')}${k('treatments', p.tr.filter(x => !x.d.kind).length)}${k('payments', inr(p.paid))}${k('balance due', inr(p.billed - p.paid))}</div>
      <p class="stat">Doctors: ${p.docMatched.map(d => esc(d.name)).join(', ') || '—'}${p.newDocs.length ? ` · new: ${p.newDocs.map(d => esc(d.name)).join(', ')} (added as Consultants)` : ''}. New in the price lists: ${plural(p.newTypes.length, 'treatment')}, ${plural(p.newMeds.length, 'medicine')}.
        Past appointments become Completed when the patient had a treatment or payment that day, otherwise Missed. Patients with the same mobile number are linked, not duplicated.</p>
      ${p.firstOwn ? `<label class="ckl"><input type="checkbox" id="dtCut"${DT.cut ? ' checked' : ''}> Skip imported records from ${esc(fmtShort(p.firstOwn))} onwards (Zenvora already has ${plural(p.ownN, 'record')} from then)${DT.cut && p.skipped ? ` · ${p.skipped} skipped` : ''}</label>` : ''}
      <div class="cs-foot"><button class="ghost" id="dtCancel">${other ? 'Back' : 'Cancel'}</button><span class="sp"></span><button class="primary" id="dtGo">Import ${p.pats.length + p.appts.length + p.tr.length + p.pays.length} records</button></div>`;
  return `<div id="dtBox"><div class="cs-steps">${steps}</div>${body}</div>`;
}
async function dtCheck(){
  const f = ($('#dtFile') || {}).files && $('#dtFile').files[0]; if (!f && !DT.raw) return info('Choose the file to import.');
  DT.busy = {pct:20, msg:'Reading the file…'}; DT.done = null; renderClinic();
  try {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    if (f){ DT.fname = f.name; DT.raw = XLSX.read(await f.arrayBuffer(), {type:'array'}); }
    if (DT.src === 'other'){
      DT.sheets = DT.raw.SheetNames.map(name => { const rows = XLSX.utils.sheet_to_json(DT.raw.Sheets[name], {defval:'', raw:false}), cols = rows.length ? Object.keys(rows[0]) : [], kind = impGuessKind(name, cols);
        return {name, rows, cols, kind, map:impGuessCols(kind, cols)}; }).filter(s => s.rows.length);
      if (!DT.sheets.length) throw custom('The file has no rows.');
    } else { DT.file = DT.raw; DT.busy = {pct:60, msg:'Comparing with what is already in Zenvora…'}; renderClinic(); DT.plan = await dtPlan(dtSheets(DT.file)); }
  } catch(e){ info('Could not read the file: ' + errText(e)); DT.plan = null; DT.sheets = null; }
  DT.busy = false; renderClinic();
}
async function dtMapped(){
  DT.busy = {pct:50, msg:'Comparing with what is already in Zenvora…'}; renderClinic();
  try { DT.gen = impSheets(); DT.plan = await dtPlan(DT.gen); } catch(e){ info(errText(e)); DT.plan = null; }
  DT.busy = false; renderClinic();
}
async function dtImport(){
  const p = DT.plan; if (!p) return;
  const {F, fs} = cloud, ops = [];
  p.newDocs.forEach(d => { const {id, ...x} = d; ops.push(['doctors', id, x]); });
  p.newTypes.forEach(d => { const {id, ...x} = d; ops.push(['treatmentTypes', id, x]); });
  p.newMeds.forEach(d => { const {id, ...x} = d; ops.push(['medicines', id, x]); });
  p.pats.filter(x => !x.link).forEach(x => ops.push(['patients', x.id, x.d]));
  p.appts.forEach(x => ops.push(['appointments', x.id, x.d]));
  p.tr.forEach(x => ops.push(['treatments', x.id, x.d]));
  p.pays.forEach(x => ops.push(['payments', x.id, x.d]));
  DT.busy = {pct:0, msg:'Starting…'}; renderClinic();
  try {
    for (let i = 0; i < ops.length; i += 400){
      const b = F.writeBatch(fs); ops.slice(i, i + 400).forEach(([c, id, d]) => b.set(cDoc(c, id), d)); await b.commit();
      DT.busy = {pct:Math.round(Math.min(ops.length, i + 400) / ops.length * 100), msg:`Saved ${Math.min(ops.length, i + 400)} of ${ops.length} records…`}; const bx = $('#dtBox'); if (bx) bx.outerHTML = dtBox();
    }
    try { const ref = cDoc('clinicMeta', 'counter'); await F.runTransaction(fs, async tx => { const s2 = await tx.get(ref), cur = (s2.exists() && s2.data().patient) || 0; if (cur < p.maxNo) tx.set(ref, {patient:p.maxNo}, {merge:true}); }); } catch(e){}
    cl.allP = null; accDirty();
    DT.done = `${p.pats.length} patients (${p.linked.length} linked to existing), ${p.appts.length} appointments, ${p.tr.length} treatments & medicines, ${p.pays.length} payments.`;
    DT.plan = null; DT.file = null; info('Data imported.'); clinicSync(true);
  } catch(e){ info('Import stopped: ' + errText(e) + '. Press Import again: it continues safely.'); }
  DT.busy = false; renderClinic();
}
const dtReset = () => Object.assign(DT, {plan:null, done:null, sheets:null, raw:null, file:null, gen:null, fname:''});
document.addEventListener('submit', e => { if (e.target.id === 'dtForm'){ e.preventDefault(); e.stopPropagation(); dtCheck(); } }, true);
document.addEventListener('click', async e => {
  if (!e.target.closest('#dtBox')) return;
  if (e.target.closest('#dtGo')) return dtImport();
  if (e.target.closest('#dtMapGo')) return dtMapped();
  if (e.target.closest('#dtBack')){ dtReset(); return renderClinic(); }
  if (e.target.closest('#dtCancel')){ if (DT.src === 'other' && DT.sheets) DT.plan = null; else dtReset(); return renderClinic(); }
  if (e.target.closest('#dtAgain')){ dtReset(); return renderClinic(); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t.closest || !t.closest('#dtBox')) return;
  if (t.id === 'dtSrc'){ dtReset(); DT.src = t.value; return renderClinic(); }
  if (t.id === 'dtDmy'){ DT.dmy = t.value === '1'; return; }
  if (t.id === 'dtFile'){ const n = $('#dtFileName'); if (n && t.files[0]) n.textContent = t.files[0].name; DT.raw = null; return; }
  if (t.dataset.imkind !== undefined){ const sh = DT.sheets[+t.dataset.imkind]; sh.kind = t.value; sh.map = impGuessCols(sh.kind, sh.cols); t.blur(); return renderClinic(); }
  if (t.dataset.imcol !== undefined){ DT.sheets[+t.dataset.imcol].map[t.dataset.c] = t.value; return; }
  if (t.id === 'dtCut' && (DT.file || DT.gen)){ DT.cut = t.checked; DT.busy = {pct:50, msg:'Updating the summary…'}; renderClinic(); DT.plan = await dtPlan(DT.src === 'other' ? DT.gen : dtSheets(DT.file)); DT.busy = false; renderClinic(); }
});

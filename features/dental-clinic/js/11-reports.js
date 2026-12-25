/* ---------- Reports (approved minimal design): tabs · period chips · doctor · figure cards · one list ---------- */
const REPORTS = [['collection', 'Collection', 'reports'], ['treatments', 'Treatments', 'reports'], ['doctors', 'Doctors', 'doctorReports'], ['outstanding', 'Balances', 'reports'], ['appointments', 'Appointments', 'reports'], ['newpatients', 'New patients', 'reports']];
const REP_PRESETS = [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['custom', 'Custom']];
function repRange(preset, a){
  if (preset === 'week') return [a.slice(0, 7) + '-01', mEnd(a.slice(0, 7))];      // Week: every week of this month
  if (preset === 'month') return [a.slice(0, 4) + '-01-01', a.slice(0, 4) + '-12-31'];   // Month: every month of this year
  return [a, a];
}
function repLabel(r){
  if (r.preset === 'week') return monthLabel(r.from.slice(0, 7));
  if (r.preset === 'month') return r.from.slice(0, 4);
  if (r.from === r.to) return parseDay(r.from).toLocaleDateString([], {weekday:'short', day:'numeric', month:'short'});
  return `${fmtDM(r.from)} – ${fmtDM(r.to)}`;
}
function repShift(n){
  const r = cl.rep;
  if (r.preset === 'week' || r.preset === 'month'){ r.anchor = mShift(r.from.slice(0, 7), n * (r.preset === 'month' ? 12 : 1)) + '-01'; [r.from, r.to] = repRange(r.preset, r.anchor); return; }
  const span = r.preset === 'today' ? 1 : (days(r.from, r.to).length || 1);
  r.from = shiftDay(r.from, n * span); r.to = shiftDay(r.to, n * span); r.anchor = r.from;
}
function clReports(){
  const r = cl.rep, avail = REPORTS.filter(x => can(x[2]));
  if (!avail.some(x => x[0] === r.kind)) r.kind = avail[0][0];
  if (!REP_PRESETS.some(p => p[0] === r.preset)) r.preset = 'month';
  if (!r.from || r.preset !== 'custom' && repRange(r.preset, r.from).join() !== [r.from, r.to].join()){ r.anchor = r.anchor || todayKey; [r.from, r.to] = repRange(r.preset, r.from || r.anchor); }
  const bal = r.kind === 'outstanding';
  return `<div class="rpt">
    <div class="rp-hd"><h2>Reports</h2><span class="sp"></span>
      ${bal ? `<b>As of today, ${esc(parseDay(todayKey).toLocaleDateString([], {weekday:'short', day:'numeric', month:'short'}))}</b>`
        : `<button class="rp-nav" data-rpshift="-1" aria-label="Previous">‹</button><b class="rp-per">${esc(repLabel(r))}</b><button class="rp-nav" data-rpshift="1" aria-label="Next">›</button>`}
      <details class="cmenu"><summary aria-label="More">⋯</summary><div><button data-repcsv>Download CSV</button><button data-repprint>Print</button></div></details></div>
    <div class="rp-tabs">${avail.map(([k, l]) => `<a data-rk="${k}" href="#/clinic/reports/${k}" class="${k === r.kind ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div class="rp-bar">${bal ? '' : REP_PRESETS.map(([k, l]) => `<button class="rp-chip${r.preset === k ? ' on' : ''}" data-rpp="${k}">${l}</button>`).join('')}
      ${!bal && r.preset === 'custom' ? `<span class="rp-dates"><input type="date" data-rpf value="${r.from}" max="${r.to}" aria-label="From"><span class="muted">to</span><input type="date" data-rpt value="${r.to}" min="${r.from}" aria-label="To"></span>` : ''}
      <span class="sp"></span><select class="rp-sel" data-rpdoc aria-label="Doctor"><option value="">All doctors</option>${cl.doctors.map(d => `<option value="${esc(d.id)}"${r.dfil === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
    <div id="repOut"><div class="empty">Loading…</div></div></div>`;
}
async function clRunReport(){
  const {F} = cloud, r = cl.rep, key = [orgCtx().orgId, r.kind, r.from, r.to].join('|');
  const out = () => { const el = $('#repOut'); if (el) el.innerHTML = clReportHtml(); };
  if (r.key === key && r.data) return out();
  r.key = key; r.data = null;
  const rq = c => F.query(cCol(c), F.where('date', '>=', r.from), F.where('date', '<=', r.to));
  const bills = () => liveCol('bills').catch(() => []);
  try {
    let d = {};
    if (r.kind === 'collection') [d.pay, d.b, d.pt] = await Promise.all([inRange('payments', r.from, r.to).then(xs => xs.filter(x => !x.reversedBy && x.kind !== 'reversal')), bills(), liveCol('patients')]);   // a cancelled payment and its cancellation leave the report together; refunds stay
    if (r.kind === 'treatments'){ const [at, ap, ab, pt] = await Promise.all([liveCol('treatments'), can('billing') || can('reports') ? liveCol('payments') : null, bills(), liveCol('patients')]);
      d.t = at.filter(t => t.date >= r.from && t.date <= r.to); d.pt = pt; if (ap) d.paidBy = paidByTreatment(at, ap, ab); }
    if (r.kind === 'doctors') d.t = await inRange('treatments', r.from, r.to);
    if (r.kind === 'appointments') d.a = docsOf(await F.getDocs(rq('appointments')));
    if (r.kind === 'outstanding') [d.t, d.pay, d.b, d.pt] = await Promise.all([liveCol('treatments'), liveCol('payments'), bills(), liveCol('patients')]);
    if (r.kind === 'newpatients'){        // a patient is "new" on their FIRST visit (first bill, treatment or completed appointment), not the day they were typed in
      const [pay, tr, ap, pts] = await Promise.all([liveCol('payments'), liveCol('treatments'), liveCol('appointments').then(xs => xs.filter(a => a.status === 'completed')), liveCol('patients')]);
      const vis = {}, seen = (id, day) => { if (id && day && day <= todayKey) (vis[id] = vis[id] || new Set()).add(day); };
      pay.forEach(x => seen(x.patientId, x.date)); tr.filter(t => t.status !== 'planned').forEach(t => seen(t.patientId, t.date)); ap.forEach(a => seen(a.patientId, a.date));
      d.p = pts.map(p => { const v = [...(vis[p.id] || [])].sort(), first = v[0] || p.createdDay || '', T = tr.filter(t => t.patientId === p.id && t.date === first && t.status !== 'planned');
        return Object.assign({}, p, {firstDay:first, back:v.some(x => x > first), firstT:T, firstFee:T.reduce((a, t) => a + net(t), 0)}); }).filter(p => p.firstDay >= r.from && p.firstDay <= r.to);
    }
    if (r.key !== key) return;
    r.data = d; out();
  } catch(e){ r.key = ''; const el = $('#repOut'); if (el) el.innerHTML = `<div class="auth-err">${esc(errText(e))}</div>`; }
}
/* how much of each treatment has been paid, from all payments ever: a payment on a bill goes to that bill's treatments in proportion
   to their amounts; payments with no bill (before bills, Dentee) and "earlier balance" lines pay the patient's oldest unpaid treatments
   first. Cancellations / refunds (minus amounts) come off the same way. */
function paidByTreatment(T, P, B){
  const bills = Object.fromEntries(B.map(b => [b.id, b])), byId = Object.fromEntries(T.map(t => [t.id, t])), out = {}, pool = {};
  P.forEach(x => { const a = +x.amount || 0, b = x.billId && bills[x.billId], items = b ? (b.items || []).filter(i => +i.net > 0) : [], tot = items.reduce((s, i) => s + (+i.net || 0), 0);
    if (!b || !tot){ pool[x.patientId] = (pool[x.patientId] || 0) + a; return; }
    items.forEach(i => { const part = a * (+i.net || 0) / tot; if (i.treatmentId && byId[i.treatmentId]) out[i.treatmentId] = (out[i.treatmentId] || 0) + part; else pool[x.patientId] = (pool[x.patientId] || 0) + part; }); });
  const byP = {}; T.filter(t => t.status !== 'planned').forEach(t => (byP[t.patientId] = byP[t.patientId] || []).push(t));
  Object.entries(pool).forEach(([pid, amt]) => { let left = amt; (byP[pid] || []).sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.createdAt || 0) - (b.createdAt || 0)).forEach(t => {
    if (left <= 0) return; const room = Math.max(0, net(t) - (out[t.id] || 0)), take = Math.min(room, left); out[t.id] = (out[t.id] || 0) + take; left -= take; }); });
  Object.keys(out).forEach(k => out[k] = Math.round(out[k]));
  return out;
}
let repCsv = null, repTitle = 'Report';
/* the weeks of a month (Mon – Sun, cut at the month's ends) or the months of a year */
function repBuckets(r){
  if (r.preset === 'month') return Array.from({length:12}, (_, i) => { const m = r.from.slice(0, 4) + '-' + String(i + 1).padStart(2, '0'); return {f:m + '-01', t:mEnd(m), l:monthLabel(m), sh:parseDay(m + '-01').toLocaleDateString([], {month:'short'})}; });
  if (r.preset !== 'week') return [];
  const out = []; let f = r.from;
  while (f <= r.to){ const dow = (parseDay(f).getDay() + 6) % 7, e = shiftDay(f, 6 - dow), t = e > r.to ? r.to : e; out.push({f, t, l:`${+f.slice(8)} – ${fmtDM(t)}`, sh:`${+f.slice(8)}–${fmtDM(t)}`}); f = shiftDay(t, 1); }
  return out;
}
/* one list: cols = grid columns; head [label, right?]; rows {k, cells[html], open?, subs[[html]], subCols, attr}; cells starting with '>' are right-aligned */
function repList(cols, head, rows, tot, subCols, ti = 0){
  const lab = i => String(head[i] || '').replace(/^>/, '').replace(/<[^>]+>/g, '');
  const cell = (h, i, n, t, labels) => { const r = h[0] === '>', role = i === t ? 't' : i === n - 1 ? 'v' : 'm';
    return `<span class="${role}${r ? ' r' : ''}"${labels && r && role === 'm' ? ` data-l="${esc(lab(i))}"` : ''}>${r ? h.slice(1) : h}</span>`; };
  const cells = (L, t, labels) => L.map((h, i) => cell(h, i, L.length, t, labels)).join(''), st = c => ` style="grid-template-columns:${c}"`;
  if (!rows.length) return '';
  return `<div class="rp-tbl"><div class="rp-row hd"${st(cols)}>${cells(head, ti)}</div>`
    + rows.map(x => `<div class="rp-row${x.subs || x.attr ? ' clk' : ''}${x.k && cl.rep.open === x.k ? ' open' : ''}"${st(cols)}${x.subs ? ` data-rpo="${esc(x.k)}"` : ''}${x.attr || ''}>${cells(x.cells, ti, true)}</div>`
      + (x.subs && cl.rep.open === x.k ? `<div class="rp-sub">${x.subs.map(s => `<div class="rp-subrow${s.attr ? ' clk' : ''}"${st(subCols)}${s.attr || ''}>${cells(s.c, 1)}</div>`).join('')}</div>` : '')).join('')
    + (tot ? `<div class="rp-row tot"${st(cols)}>${cells(tot, 0)}</div>` : '') + '</div>';
}
function repBuild(F, T, out){
  const r = cl.rep, d = r.data, inR = x => x >= F && x <= T;
  r.vw = r.vw || {};
  const sub = (a, b) => `<b>${a}</b>${b ? `<span class="sub2">${b}</span>` : ''}`, mut = t => `<span class="muted">${t}</span>`, red = t => `<b class="neg">${t}</b>`;
  const bar = p => `<span class="rp-barl"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></span>`;
  const kp = K => (out.K = K, `<div class="rp-kpis">${K.map(([l, v, s, c]) => `<div class="rp-kpi"><div class="kl">${l}</div><div class="kv${c ? ' ' + c : ''}">${v}</div><div class="muted">${s}</div></div>`).join('')}</div>`);
  const views = (V) => { const vk = V.some(v => v[0] === r.vw[r.kind]) ? r.vw[r.kind] : V[0][0]; return [vk, V.length > 1 ? `<div class="rp-views">${V.map(([k, l]) => `<button class="rp-chip sm${vk === k ? ' on' : ''}" data-rpvw="${k}">${l}</button>`).join('')}</div>` : '']; };
  const card = (inner, empty) => `<div class="rp-card">${inner || `<p class="muted rp-empty">${empty}</p>`}</div>`;
  const ph = id => { const p = (d.pt || []).find(x => x.id === id); return p ? esc(p.phone || '') : ''; };
  const day = x => esc(fmtDM(x)), openp = id => id ? ` data-openp="${esc(id)}"` : '', what = t => esc((isMed(t) ? 'Medicines (tablets)' : t.typeName || '') + (t.tooth ? ' · ' + t.tooth : ''));
  const docOk = id => !r.dfil || id === r.dfil, pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  repTitle = (REPORTS.find(x => x[0] === r.kind) || [0, 'Report'])[1] + (r.kind === 'outstanding' ? ' · as of ' + fmtLong(todayKey) : ' · ' + repLabel(r)) + (r.dfil ? ' · ' + dName(r.dfil) : '');

  if (r.kind === 'collection'){
    const bills = Object.fromEntries((d.b || []).map(b => [b.id, b])), mode = x => (PMODES.find(m => m[0] === x.mode) || [0, x.mode || ''])[1];
    const forOf = x => { const b = bills[x.billId], it = b ? (b.items || []).filter(i => i.name) : []; return it.length ? it.map(i => i.name + (i.tooth ? ' · ' + i.tooth : '')).join(', ') : (x.note || 'Payment'); };
    const P = d.pay.filter(x => inR(x.date) && docOk(x.doctorId)).sort((x, y) => String(y.date).localeCompare(String(x.date)) || String(y.receiptNo || '').localeCompare(String(x.receiptNo || '')));
    const tot = paidSum(P), cash = paidSum(P.filter(x => x.mode === 'cash'));
    repCsv = [['Date', 'Receipt', 'Patient', 'For', 'Doctor', 'Mode', 'Amount']].concat(P.map(x => [x.date, x.receiptNo || '', x.patientName || '', forOf(x), x.doctorId ? dName(x.doctorId) : '', mode(x), +x.amount || 0]));
    return kp([['Collected', inr(tot), plural(P.length, 'payment'), 'pos'], ['Cash', inr(cash), tot ? pct(cash, tot) + ' of collection' : '—'], ['UPI, card & bank', inr(tot - cash), tot ? pct(tot - cash, tot) + ' of collection' : '—']])
      + card(repList('80px minmax(0,1.3fr) minmax(0,1.3fr) 100px 110px', ['Date', 'Patient', 'For', 'Mode', '>Amount'],
        P.map(x => ({attr:openp(x.patientId), cells:[mut(day(x.date)), sub(esc(x.patientName || '—'), ph(x.patientId)), `${esc(forOf(x))}${x.doctorId ? `<span class="sub2">${esc(dName(x.doctorId))}</span>` : ''}`, esc(mode(x)), '><b>' + inr(x.amount) + '</b>']})),
        ['<b>Total</b>', '', '', '', '><b>' + inr(tot) + '</b>'], '', 1), 'No payments in this period.');
  }
  if (r.kind === 'treatments'){
    const PB = d.paidBy, pd = t => PB ? Math.min(net(t), PB[t.id] || 0) : 0, T = d.t.filter(t => inR(t.date) && t.status === 'completed' && docOk(t.doctorId)), G = {};
    T.forEach(t => { const k = isMed(t) ? 'Medicines (tablets)' : t.typeName || '—'; (G[k] = G[k] || []).push(t); });
    const gs = Object.entries(G).map(([n, L]) => ({n, L, e:L.reduce((a, t) => a + net(t), 0), p:L.reduce((a, t) => a + pd(t), 0)})).sort((a, b) => b.e - a.e);
    const E = gs.reduce((a, g) => a + g.e, 0), Pd = gs.reduce((a, g) => a + g.p, 0), mx = Math.max(1, ...gs.map(g => g.e));
    repCsv = [['Date', 'Patient', 'Treatment', 'Tooth', 'Doctor', 'Net'].concat(PB ? ['Paid', 'Due'] : [])].concat(T.map(t => [t.date, t.patientName, t.typeName, t.tooth || '', dName(t.doctorId) || t.doctorName || '', net(t)].concat(PB ? [pd(t), net(t) - pd(t)] : [])));
    return kp([['Earned', inr(E), `${plural(T.length, 'treatment')} · ${plural(new Set(T.map(t => t.patientId)).size, 'patient')}`]].concat(PB ? [['Paid', inr(Pd), 'towards these treatments', 'pos'], ['Due', inr(E - Pd), 'not paid yet', E - Pd > 0 ? 'neg' : '']] : []))
      + card(repList('minmax(0,1fr) 60px 110px 110px 110px', ['Treatment', '>Done', '>Earned', '>Paid', '>Due'],
        gs.map(g => ({k:g.n, cells:[`<b>${esc(g.n)}</b>${bar(g.e / mx * 100)}`, '>' + g.L.length, '><b>' + inr(g.e) + '</b>', '>' + (PB ? inr(g.p) : '—'), '>' + (PB ? (g.e > g.p ? red(inr(g.e - g.p)) : mut(inr(0))) : '—')],
          subs:g.L.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(t => ({attr:openp(t.patientId), c:[mut(day(t.date)), sub(esc(t.patientName || '—'), ph(t.patientId)), `${esc(dName(t.doctorId) || t.doctorName || '')}${t.tooth ? `<span class="sub2">Tooth ${esc(t.tooth)}</span>` : ''}`, '>' + inr(net(t)), '>' + (!PB ? '' : net(t) > pd(t) ? red(inr(net(t) - pd(t)) + ' due') : '<b class="pos">Paid</b>')]}))})),
        ['<b>Total</b>', '><b>' + T.length + '</b>', '><b>' + inr(E) + '</b>', '><b>' + (PB ? inr(Pd) : '—') + '</b>', '><b>' + (PB ? inr(E - Pd) : '—') + '</b>'], '70px minmax(0,1fr) minmax(0,1fr) 100px 110px'), 'No treatments in this period.');
  }
  if (r.kind === 'doctors'){
    const T = d.t.filter(t => inR(t.date) && t.status === 'completed' && docOk(t.doctorId)), ids = [...new Set(T.map(t => t.doctorId).filter(Boolean))];
    const ds = ids.map(id => { const doc = cl.doctors.find(x => x.id === id) || {name:dName(id) || 'Unknown'}, L = T.filter(t => t.doctorId === id), cons = doc.type === 'consultant';
      return {id, doc, L, cons, e:L.reduce((a, t) => a + net(t), 0), f:cons ? L.reduce((a, t) => a + (+t.consultantFee || 0), 0) : 0}; }).sort((a, b) => b.e - a.e);
    const [vk, vw] = views([['all', 'All doctors'], ['cons', 'Consultants']]), S = vk === 'cons' ? ds.filter(x => x.cons) : ds, E = S.reduce((a, x) => a + x.e, 0), Fe = S.reduce((a, x) => a + x.f, 0), mx = Math.max(1, ...S.map(x => x.e));
    repCsv = [['Doctor', 'Type', 'Patients', 'Treatments', 'Earned', 'Consultant fee', 'Clinic keeps']].concat(S.map(x => [x.doc.name, x.cons ? 'Consultant' : 'Clinic doctor', new Set(x.L.map(t => t.patientId)).size, x.L.length, x.e, x.f, x.e - x.f]));
    return kp([['Earned', inr(E), plural(S.length, 'doctor')], ['Consultant fees', inr(Fe), 'owed to visiting doctors', Fe ? 'neg' : ''], ['Clinic keeps', inr(E - Fe), 'earned − consultant fees', 'pos']])
      + card(vw + repList('minmax(0,1fr) 80px 110px 120px 110px', ['Doctor', '>Patients', '>Earned', '>Consultant fee', '>Clinic keeps'],
        S.map(x => ({k:x.id, cells:[`<b>${esc(x.doc.name)}</b><span class="sub2">${x.cons ? 'Consultant' : 'Clinic doctor'}</span>${bar(x.e / mx * 100)}`, '>' + new Set(x.L.map(t => t.patientId)).size, '><b>' + inr(x.e) + '</b>', '>' + (x.f ? red(inr(x.f)) : mut('—')), '><b class="pos">' + inr(x.e - x.f) + '</b>'],
          subs:x.L.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(t => ({attr:openp(t.patientId), c:[mut(day(t.date)), `<b>${esc(t.patientName || '—')}</b>`, what(t), '>' + inr(net(t))]}))})),
        vk === 'cons' ? null : ['<b>Total</b>', '', '><b>' + inr(E) + '</b>', '><b>' + inr(Fe) + '</b>', '><b>' + inr(E - Fe) + '</b>'], '70px minmax(0,1fr) minmax(0,1fr) 100px'), vk === 'cons' ? 'No consultant treatments in this period.' : 'No treatments in this period.');
  }
  if (r.kind === 'outstanding'){       // who owes the clinic money today, highest amount first; tap a patient to open their record
    const T = d.t.filter(t => t.status !== 'planned' && t.date <= todayKey), PB = paidByTreatment(d.t, d.pay, d.b || []), bt = {}, pdp = {}, since = {}, first = {};
    T.forEach(t => { bt[t.patientId] = (bt[t.patientId] || 0) + net(t); if (!first[t.patientId] || t.date < first[t.patientId]) first[t.patientId] = t.date;
      if (net(t) - (PB[t.id] || 0) > 0.5 && (!since[t.patientId] || t.date < since[t.patientId])) since[t.patientId] = t.date; });
    d.pay.filter(x => x.date <= todayKey).forEach(x => pdp[x.patientId] = (pdp[x.patientId] || 0) + (+x.amount || 0));
    const age = x => Math.round((parseDay(todayKey) - parseDay(x)) / 864e5);
    const rows = d.pt.filter(p => !r.dfil || p.primaryDoctorId === r.dfil || T.some(t => t.patientId === p.id && t.doctorId === r.dfil))
      .map(p => ({p, bal:(bt[p.id] || 0) - (pdp[p.id] || 0), since:since[p.id] || first[p.id] || ''})).filter(x => x.bal > 0.5).sort((a, b) => b.bal - a.bal || String(a.since).localeCompare(String(b.since)));
    const tot = rows.reduce((a, x) => a + x.bal, 0);
    repCsv = [['Patient', 'ID', 'Phone', 'Owes since', 'To collect']].concat(rows.map(x => [pName(x.p), x.p.code || '', x.p.phone || '', x.since, x.bal]));
    return kp([['Total outstanding', inr(tot), plural(rows.length, 'patient') + ' owe money', 'neg']])
      + card(repList('minmax(0,1.3fr) minmax(0,1fr) 120px', ['Patient', 'Owes since', '>To collect'],
        rows.map(x => ({attr:openp(x.p.id), cells:[`${sub(esc(pName(x.p)), esc(x.p.phone || ''))}`.replace('</b>', '<span class="rp-go" aria-hidden="true">›</span></b>'), x.since ? mut(day(x.since)) + (age(x.since) > 30 ? ` <span class="rp-pill late">${age(x.since)} days</span>` : '') : mut('—'), '>' + red(inr(x.bal))]})),
        ['<b>Total</b>', '', '>' + red(inr(tot))]), 'Nobody owes the clinic money.');
  }
  if (r.kind === 'appointments'){
    const A = d.a.filter(a => inR(a.date) && docOk(a.doctorId)), c = (L, s) => L.filter(a => a.status === s).length, up = L => L.filter(a => !['completed', 'missed', 'cancelled'].includes(a.status)).length;
    const [vk, vw] = views([['day', 'By day'], ['doc', 'By doctor']]);
    const row = (label, L) => ({cells:[`<b>${esc(label)}</b>`, '>' + L.length, '><b class="pos">' + c(L, 'completed') + '</b>', '>' + (c(L, 'missed') ? red(c(L, 'missed')) : mut(0)), '>' + mut(c(L, 'cancelled'))]});
    const rows = vk === 'doc' ? [...new Set(A.map(a => a.doctorId || ''))].map(id => [id ? dName(id) || 'Unknown' : 'No doctor', A.filter(a => (a.doctorId || '') === id)]).sort((a, b) => b[1].length - a[1].length).map(([l, L]) => row(l, L))
      : [...new Set(A.map(a => a.date))].sort().reverse().map(dd => row(fmtDM(dd), A.filter(a => a.date === dd)));
    repCsv = [[vk === 'doc' ? 'Doctor' : 'Date', 'Booked', 'Completed', 'Missed', 'Cancelled']].concat((vk === 'doc' ? [...new Set(A.map(a => a.doctorId || ''))].map(id => [dName(id) || 'No doctor', A.filter(a => (a.doctorId || '') === id)]) : [...new Set(A.map(a => a.date))].sort().map(dd => [dd, A.filter(a => a.date === dd)])).map(([l, L]) => [l, L.length, c(L, 'completed'), c(L, 'missed'), c(L, 'cancelled')]));
    return kp([['Booked', String(A.length), c(A, 'completed') + ' completed' + (up(A) ? ' · ' + up(A) + ' still to come' : '')], ['Missed', String(c(A, 'missed')), A.length ? pct(c(A, 'missed'), A.length) + ' no-show' : '—', c(A, 'missed') ? 'neg' : ''], ['Cancelled', String(c(A, 'cancelled')), 'by patient or clinic']])
      + card(vw + repList('minmax(0,1fr) 90px 100px 90px 100px', [vk === 'doc' ? 'Doctor' : 'Date', '>Booked', '>Completed', '>Missed', '>Cancelled'], rows,
        ['<b>Total</b>', '><b>' + A.length + '</b>', '><b>' + c(A, 'completed') + '</b>', '><b>' + c(A, 'missed') + '</b>', '><b>' + c(A, 'cancelled') + '</b>']), 'No appointments in this period.');
  }
  if (r.kind === 'newpatients'){
    const P = d.p.filter(p => inR(p.firstDay)).filter(p => !r.dfil || p.primaryDoctorId === r.dfil || p.firstT.some(t => t.doctorId === r.dfil)).sort((a, b) => String(b.firstDay).localeCompare(String(a.firstDay)) || String(b.code || '').localeCompare(String(a.code || '')));
    const src = p => (p.referredBy || '').trim() || 'Not recorded', back = P.filter(p => p.back).length, [vk, vw] = views([['list', 'Patients'], ['src', 'By source']]);
    repCsv = [['First visit', 'Patient', 'ID', 'Phone', 'First treatment', 'Source', 'Came back']].concat(P.map(p => [p.firstDay, pName(p), p.code || '', p.phone || '', p.firstT.map(t => t.typeName).join(', '), src(p), p.back ? 'Yes' : 'Not yet']));
    const S = {}; P.forEach(p => S[src(p)] = (S[src(p)] || 0) + 1);
    const ss = Object.entries(S).sort((a, b) => b[1] - a[1]);
    return kp([['New patients', String(P.length), 'first visit in this period'], ['First-visit earnings', inr(P.reduce((a, p) => a + p.firstFee, 0)), 'from their first treatments', 'pos'], ['Came back', String(back), P.length ? pct(back, P.length) + ' booked a second visit' : '—']])
      + card(vw + (vk === 'src'
        ? repList('minmax(0,1fr) 100px 100px', ['Source', '>Patients', '>Share'], ss.map(([n, c]) => ({cells:[`<b>${esc(n)}</b>${bar(c / Math.max(1, P.length) * 100)}`, '>' + c, '>' + pct(c, P.length)]})), ['<b>Total</b>', '><b>' + P.length + '</b>', '><b>100%</b>'])
        : repList('80px minmax(0,1.2fr) minmax(0,1.2fr) 120px 110px', ['Date', 'Patient', 'First treatment', 'Source', '>Came back'],
          P.map(p => ({attr:openp(p.id), cells:[mut(day(p.firstDay)), sub(esc(pName(p)), esc(p.phone || '')), p.firstT.length ? `${p.firstT.map(what).join(', ')}<span class="sub2">${esc(dName(p.firstT[0].doctorId) || '')}</span>` : mut('—'), esc(src(p)), `><span class="rp-pill${p.back ? ' ok' : ''}">${p.back ? 'Yes' : 'Not yet'}</span>`]})), null, '', 1)), 'No new patients in this period.');
  }
  return '';
}
const REP_CHART = ['collection', 'appointments', 'newpatients'];
const repNum = v => +String(v).replace(/<[^>]+>/g, '').replace(/[^0-9.-]/g, '') || 0;
const repShort = (n, money) => !money ? String(n) : n >= 1e5 ? '₹' + (n / 1e5).toFixed(1) + 'L' : n >= 1e3 ? '₹' + (n / 1e3).toFixed(1) + 'k' : '₹' + n;
/* the first figure of each week / month joined up: green where it rises, red where it falls */
function repChart(S){
  const live = S.filter(x => !x.future), N = S.length, mx = Math.max(1, ...live.map(x => x.n)), money = live[0] && live[0].money;
  const X = i => N > 1 ? 95 + i * (840 / (N - 1)) : 500, Y = n => 250 - n / mx * 200, G = '#1d7a4f', Rd = '#b4380a';
  let g = [0, 1, 2, 3].map(q => `<line x1="60" x2="985" y1="${250 - q / 3 * 200}" y2="${250 - q / 3 * 200}" stroke="var(--line)"/><text x="52" y="${254 - q / 3 * 200}" text-anchor="end" font-size="12" fill="var(--muted)">${repShort(Math.round(mx * q / 3), money)}</text>`).join('');
  S.forEach(x => { if (x.prev) g += `<line x1="${X(x.prev.i)}" y1="${Y(x.prev.n)}" x2="${X(x.i)}" y2="${Y(x.n)}" stroke="${x.n >= x.prev.n ? G : Rd}" stroke-width="3" stroke-linecap="round"/>`; });
  S.forEach(x => { const y = x.future ? 250 : Y(x.n), c = x.future ? 'var(--line)' : x.ch == null ? 'var(--muted)' : x.ch >= 0 ? G : Rd;
    g += `<circle cx="${X(x.i)}" cy="${y}" r="5.5" fill="var(--card,#fff)" stroke="${c}" stroke-width="3"/>${x.future ? '' : `<text x="${X(x.i)}" y="${y - 14}" text-anchor="middle" font-size="13" font-weight="600" fill="var(--ink)">${repShort(x.n, money)}</text>`}<text x="${X(x.i)}" y="288" text-anchor="middle" font-size="13" fill="var(--muted)">${esc(x.b.sh)}</text>`; });
  const last = live[live.length - 1], tr = last && last.ch;
  return `<div class="rp-chartw"><svg class="rp-chart" viewBox="0 0 1000 300" width="100%" role="img" aria-label="Trend">${g}</svg></div>
    <p class="muted rp-trend">${tr == null ? '' : `<b class="${tr >= 0 ? 'pos' : 'neg'}">${tr >= 0 ? '▲ Up' : '▼ Down'} ${Math.abs(tr)}% vs ${esc(last.prev.b.l)}</b> · `}${esc(live[0] ? live[0].K[0][0] : '')} each ${cl.rep.preset === 'week' ? 'week' : 'month'}</p>`;
}
function clReportHtml(){
  const r = cl.rep; if (!r.data) return '<div class="empty">Loading…</div>';
  const B = r.kind === 'outstanding' ? [] : repBuckets(r), drill = B.length && r.drill >= 0 ? B[r.drill] : null, unit = r.preset === 'week' ? 'week' : 'month';
  const main = {}, html = repBuild(drill ? drill.f : r.from, drill ? drill.t : r.to, main);
  if (drill){ repTitle += ' · ' + drill.l; const i = html.indexOf('<div class="rp-card">');
    return html.slice(0, i) + `<div class="rp-card"><div class="rp-back"><button class="rp-chip sm" data-rpdr="-1">‹ All ${unit}s</button><b>${esc(drill.l)}</b></div>` + html.slice(i + '<div class="rp-card">'.length); }
  if (!B.length) return html;
  const csv = repCsv, title = repTitle, S = B.map((b, i) => { if (b.f > todayKey) return {b, i, future:true}; const o = {}; repBuild(b.f, b.t, o); return {b, i, K:o.K, n:repNum(o.K[0][1]), money:/₹/.test(o.K[0][1])}; });
  repCsv = csv; repTitle = title;
  S.forEach((x, j) => { const p = S.slice(0, j).reverse().find(y => !y.future); x.prev = x.future ? null : p; x.ch = !x.future && p && p.n ? Math.round((x.n - p.n) / p.n * 100) : null; });
  const K = main.K, chart = REP_CHART.includes(r.kind) && r.lc === 'chart';
  repCsv = [[unit === 'week' ? 'Week' : 'Month'].concat(K.map(k => k[0]))].concat(S.filter(x => !x.future).map(x => [x.b.l].concat(x.K.map(k => String(k[1]).replace(/<[^>]+>/g, '')))));
  const pill = x => x.ch == null ? '<span class="rp-pill">—</span>' : `<span class="rp-pill ${x.ch > 0 ? 'ok' : x.ch < 0 ? 'late' : ''}">${x.ch > 0 ? '▲ ' : x.ch < 0 ? '▼ ' : ''}${Math.abs(x.ch)}%</span>`;
  const list = repList('140px ' + K.map(() => 'minmax(0,1fr)').join(' ') + ' 110px', [unit === 'week' ? 'Week' : 'Month'].concat(K.map(k => '>' + k[0])).concat(['>vs before']),
    S.map(x => x.future ? {cells:[mut2(esc(x.b.l))].concat(K.map(() => '>' + mut2('—'))).concat(['>' + mut2('not yet')])}
      : {attr:` data-rpdr="${x.i}"`, cells:[`<b>${esc(x.b.l)}</b><span class="rp-go" aria-hidden="true">›</span>`].concat(x.K.map((k, j) => '>' + (j ? k[1] : '<b>' + k[1] + '</b>'))).concat(['>' + pill(x)])}),
    ['<b>Total</b>'].concat(K.map(k => '><b>' + k[1] + '</b>')).concat(['']));
  const cardAt = html.indexOf('<div class="rp-card">');
  return html.slice(0, cardAt) + `<div class="rp-card"><div class="rp-sumhd"><b>Every ${unit} of ${esc(unit === 'week' ? monthLabel(r.from.slice(0, 7)) : r.from.slice(0, 4))}</b><span class="muted">tap a ${unit} to open it</span><span class="sp"></span>`
    + (REP_CHART.includes(r.kind) ? `<button class="rp-chip sm${chart ? '' : ' on'}" data-rplc="list">List</button><button class="rp-chip sm${chart ? ' on' : ''}" data-rplc="chart">Chart</button>` : '') + '</div>'
    + (chart ? repChart(S) : list) + '</div>';
}
const mut2 = t => `<span class="muted">${t}</span>`;

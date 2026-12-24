/* ---------- Clinic setup: one tab at a time, each with its own Save changes ----------
   Organization · People (drawn by core's Organization module, for the Account Manager) · Clinic details (with the clinic
   options, the Planning Board switches and who earns incentives) · Doctors · Treatment pricing · Medicine pricing ·
   Treatment incentives · Import. Changes in a tab are kept as a draft (cs.d) until Save changes; doctors, new treatments and
   new medicines are added or edited in a small dialog with its own Save. */
const CS_TABS = [['org', 'Organization'], ['people', 'People'], ['details', 'Clinic details'], ['doctors', 'Doctors'], ['treatments', 'Treatment pricing'], ['medicines', 'Medicine pricing'], ['incentives', 'Treatment incentives'], ['import', 'Import']];
const cs = {tab:'', d:{}, q:'', dlg:null, saved:false, busy:false};
const csOrgTab = k => k === 'org' || k === 'people';
const csTabs = () => CS_TABS.filter(([k]) => csOrgTab(k) ? isOwner() : k === 'incentives' ? asOwner() && modOn('assists') : k === 'import' ? isOwner() : true);
const csElig = () => { const s = cl.settings || {}; return cs.d.asElig || (Array.isArray(s.asElig) ? s.asElig : (cl.dir || []).map(p => p.uid)); };
const csDirty = () => Object.keys(cs.d).length > 0;
const csSub = {details:'Shown on bills, receipts and prescriptions, and the parts of the clinic you use.', doctors:'Each doctor\'s colour shows on the appointment grid.', treatments:'Default price for each treatment. It can still be changed on the bill.',
  medicines:'Price per tablet, capsule or bottle.', incentives:'₹ per tooth an assistant earns for each approved assist on that treatment.', import:'Bring patients, appointments, treatments and payments from Dentee or any other dental software.'};
function csMark(){ const b = $('#csSave'); if (b){ b.disabled = !csDirty() || cs.busy; b.textContent = 'Save changes'; b.classList.toggle('ok', false); } cs.saved = false; }
const csSearch = () => `<input type="search" class="cs-q" id="csQ" placeholder="Search" value="${esc(cs.q)}" autocomplete="off">`;
const csMatch = n => !cs.q || String(n || '').toLowerCase().includes(cs.q.toLowerCase());

function clSetup(){
  const tabs = csTabs(); if (!tabs.some(t => t[0] === cs.tab)) cs.tab = tabs[0][0];
  const tabBar = `<div class="clhead"><h2>Clinic setup</h2></div>
    <div class="cs-tabs">${tabs.map(([k, l]) => `<button data-cstab="${k}" aria-pressed="${cs.tab === k}">${l}${k === 'org' && (orgView.reqs || []).some(r => r.status === 'pending') ? ' •' : ''}</button>`).join('')}</div>`;
  if (csOrgTab(cs.tab)) return `${tabBar}<div class="as-card cs-card orgbody">${orgHostHtml(cs.tab)}</div>`;
  if (isOwner() && !cl.mLoading){ cl.mLoading = true;                    // one live listener: people added or changed later appear without a reload
    cl.unsub.push(cloud.F.onSnapshot(cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, 'members'), qs => { cl.members = docsOf(qs).filter(m => !m.removed && m.active && !noLogin(m)); if (state.settings.view === 'clinic' && cl.sec === 'setup' && !csOrgTab(cs.tab)) renderClinic(); }, () => {})); }
  if (asOwner() && modOn('assists')){
    if (!cl.asRates && !cl.asRLoad){ cl.asRLoad = true; cloud.F.getDoc(cDoc('assistPay', 'rates')).then(s => { cl.asRates = (s.exists() && s.data().rates) || {}; cl.asRLoad = false; if (cl.sec === 'setup') renderClinic(); }).catch(() => { cl.asRates = {}; cl.asRLoad = false; }); }
    if (!cl.dir) asStaff().then(() => { if (cl.sec === 'setup') renderClinic(); });
  }
  const w = canW('setup') || (cs.tab === 'incentives' && asOwner()), add = {doctors:'+ Add doctor', treatments:'+ Add treatment', medicines:'+ Add medicine'}[cs.tab];
  const body = ({details:csDetails, doctors:csDoctors, treatments:csTreatments, medicines:csMedicines, incentives:csIncentives, import:dtBox})[cs.tab]();
  return `${tabBar}
    <div class="as-card cs-card"><div class="as-bar"><div><h3 class="cs-h">${esc((tabs.find(t => t[0] === cs.tab) || [])[1] || '')}</h3><span class="stat">${csSub[cs.tab]}</span></div><span class="sp"></span>
      ${w && add ? `<button data-csadd>${add}</button>` : ''}${w && cs.tab !== 'doctors' && cs.tab !== 'import' ? `<button class="primary${cs.saved && !csDirty() ? ' ok' : ''}" id="csSave"${csDirty() && !cs.busy ? '' : ' disabled'}>${cs.saved && !csDirty() ? 'Saved ✓' : 'Save changes'}</button>` : ''}</div>
      ${body}</div>${cs.dlg ? csDialog() : ''}`;
}
/* Clinic details + clinic options + who earns incentives */
function csDetails(){
  const s = cl.settings || {}, w = canW('setup'), v = k => cs.d[k] !== undefined ? cs.d[k] : s[k];
  const mods = Object.assign({}, s.mods || {}, cs.d.mods || {}), lg = safeSrc(orgCtx().org.logo);
  const f = (k, l, def, extra) => `<label>${l}<input data-csf="${k}" value="${esc(v(k) ?? def ?? '')}"${w ? '' : ' disabled'}${extra || ''}></label>`;
  const elig = cs.d.asElig || (Array.isArray(s.asElig) ? s.asElig : (cl.dir || []).map(p => p.uid));
  return `${isOwner() ? `<div class="cs-logo">${lg ? `<img src="${esc(lg)}" alt="Clinic logo">` : '<span class="stat">Logo</span>'}<button id="lgUpBtn">${lg ? 'Change logo' : 'Upload logo'}</button><input type="file" id="stLogo" accept="image/*" hidden></div>` : ''}
    <div class="cs-grid">${f('clinicName', 'Clinic name', orgCtx().org.name)}${f('phone', 'Phone')}${f('address', 'Address')}${f('gstin', 'GSTIN')}${f('regNo', 'Registration no.')}${f('prefix', 'Patient ID prefix', 'PT', ' maxlength="6"')}
      <div class="cs-two">${f('open', 'Opens', '09:00', ' type="time"')}${f('close', 'Closes', '21:00', ' type="time"')}</div></div>
    ${isOwner() ? `<h4 class="cs-sub">Who adds treatments &amp; medicines</h4>
    <label class="cs-row cs-opt"><span><b>Who can add and edit</b><span class="stat">Reception = people with Billing access</span></span>
      <select data-cstrt>${[['front', 'Reception and doctors'], ['doc', 'Doctors only']].map(([k, l]) => `<option value="${k}"${(k === 'front') === (cs.d.trtByFront !== undefined ? cs.d.trtByFront : trtByFront()) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
    <h4 class="cs-sub">Clinic options</h4>
    ${CMODS.map(([k, t, sub]) => `<label class="cs-row cs-opt"><span><b>${esc(t)}</b><span class="stat">${esc(sub)}</span></span><input type="checkbox" data-csmod="${k}"${mods[k] === false ? '' : ' checked'}${w ? '' : ' disabled'}></label>`).join('')}
    ${isOwner() ? csPlanner() : ''}
    ${asOwner() && modOn('assists') ? `<h4 class="cs-sub">Who earns incentives <span class="stat">(Patient assists)</span></h4>
      ${cl.dir ? (() => { const D = cl.dir.slice().sort((a, b) => String(a.name).localeCompare(String(b.name))), on = D.filter(p => elig.includes(p.uid)), off = D.filter(p => !elig.includes(p.uid));
        return `<div class="cs-elig">${on.map(p => `<span class="cs-tag">${esc(p.name)}<button type="button" data-csrm="${esc(p.uid)}" aria-label="Remove ${esc(p.name)}">×</button></span>`).join('') || '<span class="stat">Nobody yet.</span>'}</div>
          <input id="csEligQ" class="cs-q" list="csEligL" placeholder="Add a person…" autocomplete="off"><datalist id="csEligL">${off.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>`; })() : '<p class="stat">Loading…</p>'}` : ''}`;
}
/* Planning Board switches for the whole organization (saved on the org as `planner`, with the other Clinic details) */
function csPlanner(){
  const c = Object.assign({}, plannerCfg(), cs.d.planner || {}), off = Object.assign({}, plannerCfg().remOff || {}, (cs.d.planner || {}).remOff || {}), agenda = feat('agenda'), rem = remFeats();
  const row = (attr, k, t, sub, on, dis, cls) => `<label class="cs-row cs-opt${cls || ''}"><span><b>${esc(t)}</b><span class="stat">${esc(sub)}</span></span><input type="checkbox" ${attr}="${esc(k)}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}></label>`;
  return `<h4 class="cs-sub">Planning Board</h4>
    ${row('data-cspl', 'board', 'Planning Board for everyone', agenda ? 'Off: only Account Managers keep it' : 'Not part of your plan', c.board !== false, !agenda)}
    ${row('data-cspl', 'rem', 'Organization reminders', rem.length ? rem.map(f => f.remHint).join(' · ') + ' on the Planning Board' : 'Shared reminders on the Planning Board', c.rem !== false, !(agenda || rem.length))}
    ${c.rem !== false ? remKindList().map(([k, t, sub]) => row('data-csplk', k, t, sub, !off[k], false, ' cs-mini')).join('') : ''}`;
}
function csDoctors(){
  const w = canW('setup'), L = cl.doctors.slice().sort((a, b) => (a.active === false) - (b.active === false) || (b.type === 'chief') - (a.type === 'chief'));   // chief doctor first, inactive last
  return `<div class="cs-list">${L.map(d => { const m = (cl.members || []).find(x => x.id === d.memberUid);
    return `<div class="cs-row cs-doc${d.active === false ? ' off' : ''}"><i style="background:${esc(docColor(d.id))}"></i><b>${esc(d.name)}</b><span class="stat">${esc([DTYPE[d.type || 'primary'], d.specialty, d.phone].filter(Boolean).join(' · '))}</span>
      <span class="stat">${m ? 'Login: ' + esc(fullName(m)) : d.active === false ? 'Inactive' : ''}</span>${w ? `<button class="linkb" data-csedit="doc:${esc(d.id)}">Edit</button>` : '<span></span>'}</div>`; }).join('') || '<p class="stat">No doctors yet.</p>'}</div>`;
}
function csTreatments(){
  const w = canW('setup'), L = cl.types.filter(t => csMatch(t.name)).sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name));
  return `${cl.types.length ? csSearch() : w ? '<button id="tySeed">Add common dental treatments</button>' : ''}
    <div class="cs-list">${L.map(t => { const dr = cs.d['t:' + t.id] || {}, need = dr.needsDoc !== undefined ? dr.needsDoc : needsDocOf(t);
      return `<div class="cs-row cs-pr${t.active === false ? ' off' : ''}" data-csid="t:${esc(t.id)}"><b>${esc(t.name)}</b>
        <select data-csk="needsDoc" title="Document to upload once billed"${w ? '' : ' disabled'}><option value="">No document</option>${DOC_KINDS.map(k => `<option${k === need ? ' selected' : ''}>${k}</option>`).join('')}</select>
        <input data-csk="cost" inputmode="decimal" aria-label="Price of ${esc(t.name)}" value="${esc(dr.cost !== undefined ? dr.cost : +t.cost || 0)}"${w ? '' : ' disabled'}>
        ${w ? `<button class="linkb" data-csedit="type:${esc(t.id)}">Edit</button>` : '<span></span>'}</div>`; }).join('') || (cl.types.length ? '<p class="stat">Nothing matches.</p>' : '<p class="stat">No treatments yet.</p>')}</div>`;
}
function csMedicines(){
  const w = canW('setup'), M = cl.meds || [], L = M.filter(m => csMatch(m.name)).sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name));
  return `${M.length ? csSearch() : w ? '<button id="medSeed">Add common dental medicines</button>' : ''}
    <div class="cs-list">${L.map(m => { const dr = cs.d['m:' + m.id] || {}, u = dr.unit !== undefined ? dr.unit : m.unit || 'Tablet';
      return `<div class="cs-row cs-pr${m.active === false ? ' off' : ''}" data-csid="m:${esc(m.id)}"><b>${esc(m.name)}</b>
        <select data-csk="unit"${w ? '' : ' disabled'}>${MED_UNITS.map(x => `<option${x === u ? ' selected' : ''}>${x}</option>`).join('')}</select>
        <input data-csk="price" inputmode="decimal" aria-label="Price of ${esc(m.name)}" value="${esc(dr.price !== undefined ? dr.price : +m.price || 0)}"${w ? '' : ' disabled'}>
        ${w ? `<button class="linkb" data-csedit="med:${esc(m.id)}">Edit</button>` : '<span></span>'}</div>`; }).join('') || (M.length ? '<p class="stat">Nothing matches.</p>' : '<p class="stat">No medicines yet.</p>')}</div>`;
}
function csIncentives(){
  if (!cl.asRates) return '<p class="stat">Loading…</p>';
  const L = cl.types.filter(t => t.active !== false).concat([{id:'other', name:'Other'}]).filter(t => csMatch(t.name));
  return `${csSearch()}<div class="cs-list">${L.map(t => { const v = cs.d['r:' + t.id];
    return `<div class="cs-row cs-rate" data-csid="r:${esc(t.id)}"><b>${esc(t.name)}</b><input data-csk="rate" inputmode="numeric" aria-label="₹ per tooth for ${esc(t.name)}" value="${esc(v !== undefined ? v.rate : +cl.asRates[t.id] || 0)}"></div>`; }).join('') || '<p class="stat">Nothing matches.</p>'}</div>`;
}
// a new doctor starts with the first colour nobody has
const nextDocColor = () => { const used = new Set(cl.doctors.map(d => String(docColor(d.id)).toUpperCase())); return DOC_COLORS.find(c => !used.has(c)) || DOC_COLORS[cl.doctors.length % DOC_COLORS.length]; };
/* the small dialog: add / edit a doctor, treatment or medicine */
function csDialog(){
  const [kind, id] = cs.dlg.split(':'), opt = (L, cur) => L.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const inp = (k, l, v, extra) => `<label>${l}<input id="csd${k}" value="${esc(v ?? '')}"${extra || ''}></label>`;
  let title, fields, x = null;
  if (kind === 'doc'){ x = cl.doctors.find(d => d.id === id); title = x ? 'Edit ' + x.name : 'Add doctor';
    fields = `${inp('Name', 'Name', x ? x.name : '', ' placeholder="Dr. …"')}<label>Type<select id="csdType">${opt(Object.entries(DTYPE), x ? x.type || 'primary' : 'primary')}</select></label>
      ${inp('Spec', 'Specialty', x ? x.specialty : '', ' placeholder="e.g. Endodontist"')}${inp('Phone', 'Phone', x ? x.phone : '', ' inputmode="tel"')}
      <label>Colour<input type="color" id="csdColor" value="${esc(x ? docColor(x.id) : nextDocColor())}"></label>
      ${cl.members ? `<label>Login<select id="csdLogin"><option value="">— none —</option>${opt(cl.members.map(m => [m.id, fullName(m)]), x ? x.memberUid || '' : '')}</select></label>` : ''}`; }
  if (kind === 'type'){ x = cl.types.find(t => t.id === id); title = x ? 'Edit treatment' : 'Add treatment';
    fields = `<div class="full">${inp('Name', 'Treatment', x ? x.name : '', ' placeholder="e.g. Root canal (RCT)"')}</div>${inp('Cost', 'Default price (₹)', x ? +x.cost || 0 : '', ' inputmode="numeric"')}
      <label>Document after billing<select id="csdNeed"><option value="">No document</option>${DOC_KINDS.map(k => `<option${x && k === needsDocOf(x) ? ' selected' : ''}>${k}</option>`).join('')}</select></label>`; }
  if (kind === 'med'){ x = (cl.meds || []).find(m => m.id === id); title = x ? 'Edit medicine' : 'Add medicine';
    fields = `<div class="full">${inp('Name', 'Medicine', x ? x.name : '', ' placeholder="e.g. Amoxicillin 500 mg"')}</div><label>Unit<select id="csdUnit">${MED_UNITS.map(u => `<option${u === (x ? x.unit || 'Tablet' : 'Tablet') ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
      ${inp('Price', 'Price per unit (₹)', x ? +x.price || 0 : '', ' inputmode="decimal"')}`; }
  return `<div class="ov on as-ov" data-csclose><div class="modal as-dlg" role="dialog" aria-label="${esc(title)}"><form id="csDlg" class="areq" novalidate><h2>${esc(title)}</h2>
    <div class="two">${fields}</div><div class="err" id="csErr" role="alert"></div>
    <div class="foot">${x ? `<button type="button" class="ghost cs-hide" data-cshide>${x.active === false ? (kind === 'doc' ? 'Activate' : 'Show again') : kind === 'doc' ? 'Deactivate' : 'Hide'}</button>` : ''}<span class="sp"></span><button type="button" class="ghost" data-csclose>Cancel</button><button class="primary" type="submit">Save</button></div></form></div></div>`;
}
async function csDlgSave(){
  const {F} = cloud, [kind, id] = cs.dlg.split(':'), val = k => (($('#csd' + k) || {}).value || '').trim(), err = t => { $('#csErr').textContent = t; };
  const name = val('Name'); if (!name) return err('Enter the name.');
  try {
    if (kind === 'doc'){
      const x = {name, type:val('Type'), specialty:val('Spec'), phone:val('Phone'), color:val('Color')}; if ($('#csdLogin')) x.memberUid = val('Login');
      if (id) await F.updateDoc(cDoc('doctors', id), x); else await F.addDoc(cCol('doctors'), Object.assign(x, {active:true, createdAt:Date.now()}));
      const m = (cl.members || []).find(y => y.id === x.memberUid);
      // the rules (and so the menus) know the Chief doctor by this mark on their login
      if (m && x.type === 'chief' && isOwner() && !m.isChief) await F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'members', m.id), {isChief:true}).then(() => { m.isChief = true; }).catch(() => {});
      if (m && x.type === 'chief' && isOwner() && !(m.perms || {}).assistApprove){ await F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, 'members', m.id), {perms:Object.assign({}, m.perms || {}, {assistApprove:true})}); m.perms = Object.assign({}, m.perms, {assistApprove:true}); }
    }
    if (kind === 'type'){
      if (cl.types.some(t => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) return err('That treatment is already in the list.');
      const x = {name, cost:parseAmt(val('Cost')), needsDoc:val('Need')};
      if (isNaN(x.cost)) return err('Enter the price as a number, e.g. 6000 or 4500.50.');
      if (id) await F.updateDoc(cDoc('treatmentTypes', id), x); else await F.addDoc(cCol('treatmentTypes'), Object.assign(x, {active:true}));
      delete cs.d['t:' + id];
    }
    if (kind === 'med'){
      if ((cl.meds || []).some(m => m.id !== id && m.name.toLowerCase() === name.toLowerCase())) return err('That medicine is already in the list.');
      const x = {name, unit:val('Unit'), price:parseAmt(val('Price'))};
      if (isNaN(x.price)) return err('Enter the price as a number, e.g. 6 or 2.50.');
      if (id) await F.updateDoc(cDoc('medicines', id), x); else await F.addDoc(cCol('medicines'), Object.assign(x, {active:true, createdAt:Date.now()}));
      delete cs.d['m:' + id];
    }
    info(id ? 'Saved.' : `${name} added.`); cs.dlg = null; cl.clear = true; if (document.activeElement) document.activeElement.blur();   /* Enter leaves the focus in the dialog, which would block the redraw */
    renderClinic(); if (kind === 'type') clinicSync(true);
  } catch(e){ err('Could not save: ' + errText(e)); }
}
async function csSave(){
  if (!csDirty() || cs.busy) return;
  const {F, fs} = cloud, d = cs.d; cs.busy = true; csMark();
  try {
    if (cs.tab === 'details'){
      const x = {};
      ['clinicName', 'address', 'phone', 'gstin', 'regNo', 'open', 'close'].forEach(k => { if (d[k] !== undefined) x[k] = String(d[k]).trim(); });
      if (d.prefix !== undefined) x.prefix = (String(d.prefix).trim() || 'PT').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (d.mods) x.mods = Object.assign({}, (cl.settings || {}).mods || {}, d.mods);
      if (d.asElig) x.asElig = d.asElig;
      if (Object.keys(x).length) await F.setDoc(cDoc('clinicMeta', 'settings'), x, {merge:true}); cl.settings = Object.assign({}, cl.settings, x);
      if (d.planner){ const oc = orgCtx(), cur = plannerCfg(), next = Object.assign({}, cur, d.planner, {remOff:Object.assign({}, cur.remOff || {}, d.planner.remOff || {})});
        await F.updateDoc(F.doc(fs, 'orgs', oc.orgId), {planner:next}); oc.org.planner = next; setTimeout(render, 0); }
      if (d.trtByFront !== undefined){ const oc = orgCtx(); await F.updateDoc(F.doc(fs, 'orgs', oc.orgId), {trtByFront:d.trtByFront}); oc.org.trtByFront = d.trtByFront; }
      if (x.mods && cl.acc) cl.acc.key = ''; cl.asKey = '';
    } else if (cs.tab === 'incentives'){
      const rates = Object.assign({}, cl.asRates || {}); Object.keys(d).forEach(k => { rates[k.slice(2)] = Math.round(parseAmt(d[k].rate) || 0); });
      await F.setDoc(cDoc('assistPay', 'rates'), {rates}); cl.asRates = rates; cl.asKey = '';
    } else {
      if (Object.values(d).some(v => [v.cost, v.price].some(x => x !== undefined && isNaN(parseAmt(x))))) throw custom('A price is not a number: use e.g. 6000 or 4500.50.');
      const b = F.writeBatch(fs);
      Object.entries(d).forEach(([k, v]) => { const [p, id] = [k.slice(0, 1), k.slice(2)], x = {};
        if (p === 't'){ if (v.cost !== undefined) x.cost = parseAmt(v.cost); if (v.needsDoc !== undefined) x.needsDoc = v.needsDoc; b.update(cDoc('treatmentTypes', id), x); }
        if (p === 'm'){ if (v.price !== undefined) x.price = parseAmt(v.price); if (v.unit !== undefined) x.unit = v.unit; b.update(cDoc('medicines', id), x); } });
      await b.commit(); if (cs.tab === 'treatments') clinicSync(true);
    }
    cs.d = {}; cs.saved = true; info('Changes saved.');
  } catch(e){ info('Could not save: ' + errText(e)); }
  cs.busy = false; document.activeElement.blur(); renderClinic();
}
$('#clBody').addEventListener('input', e => {
  const t = e.target; if (cl.sec !== 'setup') return;
  if (t.id === 'csQ'){ cs.q = t.value; const p = t.selectionStart; cl.clear = true; t.blur(); renderClinic(); const q = $('#csQ'); if (q){ q.focus(); q.setSelectionRange(p, p); } return; }
  if (t.dataset.csf){ cs.d[t.dataset.csf] = t.value; return csMark(); }
  if (t.id === 'csEligQ'){ const p = (cl.dir || []).find(x => String(x.name).toLowerCase() === t.value.trim().toLowerCase()); if (!p) return;
    const cur = csElig(); if (!cur.includes(p.uid)) cs.d.asElig = cur.concat(p.uid); t.value = ''; t.blur(); cs.saved = false; renderClinic(); const q = $('#csEligQ'); if (q) q.focus(); return; }
  const r = t.closest('[data-csid]'); if (r && t.dataset.csk){ const k = r.dataset.csid, v = t.dataset.csk === 'cost' || t.dataset.csk === 'rate' ? t.value.replace(/[^\d.,]/g, '') : t.value;
    if (t.dataset.csk === 'cost' || t.dataset.csk === 'rate') t.value = v; cs.d[k] = Object.assign({}, cs.d[k], {[t.dataset.csk]:v}); csMark(); }
});
$('#clBody').addEventListener('change', e => {
  const t = e.target; if (cl.sec !== 'setup') return;
  if (t.matches('[data-cstrt]')){ cs.d.trtByFront = t.value === 'front'; return csMark(); }
  if (t.dataset.csmod){ cs.d.mods = Object.assign({}, cs.d.mods, {[t.dataset.csmod]:t.checked}); return csMark(); }
  if (t.dataset.cspl){ cs.d.planner = Object.assign({}, cs.d.planner, {[t.dataset.cspl]:t.checked}); cs.saved = false; if (t.dataset.cspl === 'rem'){ cl.clear = true; return renderClinic(); } return csMark(); }
  if (t.dataset.csplk){ const p = cs.d.planner || {}; cs.d.planner = Object.assign({}, p, {remOff:Object.assign({}, p.remOff, {[t.dataset.csplk]:!t.checked})}); return csMark(); }
  const r = t.closest('[data-csid]'); if (r && t.tagName === 'SELECT'){ cs.d[r.dataset.csid] = Object.assign({}, cs.d[r.dataset.csid], {[t.dataset.csk]:t.value}); csMark(); }
});
$('#clBody').addEventListener('click', async e => {
  if (cl.sec !== 'setup') return; const t = e.target;
  const tb = t.closest('[data-cstab]'); if (tb){ if (tb.dataset.cstab === cs.tab) return; if (csDirty() && !confirm('Leave without saving your changes?')) return; Object.assign(cs, {tab:tb.dataset.cstab, d:{}, q:'', saved:false, dlg:null}); orgView.dlg = null; cl.clear = true; return renderClinic(); }
  if (t.closest('#csSave')) return csSave();
  const rm = t.closest('[data-csrm]'); if (rm){ cs.d.asElig = csElig().filter(x => x !== rm.dataset.csrm); cs.saved = false; return renderClinic(); }
  if (t.closest('[data-csadd]')){ cs.dlg = {doctors:'doc', treatments:'type', medicines:'med'}[cs.tab] + ':'; renderClinic(); const n = $('#csdName'); if (n) n.focus(); return; }
  const ed = t.closest('[data-csedit]'); if (ed){ cs.dlg = ed.dataset.csedit; return renderClinic(); }
  const cx = t.closest('[data-csclose]'); if (cx){ if (cx.classList.contains('as-ov') && t !== cx) return; cs.dlg = null; return renderClinic(); }
  if (t.closest('[data-cshide]')){ const [kind, id] = cs.dlg.split(':'), col = {doc:'doctors', type:'treatmentTypes', med:'medicines'}[kind], x = (kind === 'doc' ? cl.doctors : kind === 'type' ? cl.types : cl.meds || []).find(y => y.id === id);
    try { await cloud.F.updateDoc(cDoc(col, id), {active:x.active === false}); cs.dlg = null; info('Saved.'); renderClinic(); } catch(err){ info('Could not save: ' + errText(err)); } }
});
$('#clBody').addEventListener('submit', e => { if (e.target.id === 'csDlg'){ e.preventDefault(); e.stopImmediatePropagation(); once('csdlg', csDlgSave, e.submitter); } }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && cs.dlg && cl.sec === 'setup'){ e.stopPropagation(); cs.dlg = null; renderClinic(); } }, true);

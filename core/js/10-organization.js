/* ================= Organization: People (list / org chart, add & edit in a pop-up) and Organization (sign-in link,
   Planning Board, support access, plan) =================
   A feature may show these two pages inside its own page instead of the top-bar Organization tab (the Clinic shows them
   as the first two tabs of Clinic setup): it declares orgHost:{on(), active(), open(sec), render(), planner} in ZL.add.
   planner: true = it shows the Planning Board switches itself, so Organization leaves them out. */
const orgView = {sec:'people', pv:'list', dlg:null, dsec:'Details', inv:false, supH:false, members:null, reqs:[], invoices:null, pending:[], unsub:[], msg:null, share:'', key:'', tmp:'', noLogin:false,
  reset(){ this.unsub.forEach(u => { try { u(); } catch(e){} }); Object.assign(this, {members:null, invoices:null, pending:[], unsub:[], dlg:null, msg:null, share:'', key:''}); }};
const orgHost = () => (ZL.list.map(f => f.orgHost).find(h => h && h.on()) || null);
const orgHosted = () => !!orgHost();
/* draw People / Organization again wherever they are showing */
function orgRefresh(){ const h = orgHost(); if (state.settings.view === 'org') renderOrg(); else if (h && h.active()) h.render(); }
function orgOpen(sec){ const h = orgHost(); if (h) return h.open(sec); orgView.sec = sec; setView('org'); }
/* the last active Owner can't be demoted, disabled or removed (an organization may start with none: the Account Manager names one) */
const lastOwner = uid => !(orgView.members || []).some(m => m.uid !== uid && m.role === 'owner' && m.active !== false && !m.removed);
/* audit log (orgs/{id}/audit, write-once): who changed a person's role or attendance requirement, from what to what */
async function auditLog(type, target, before, after, reason){
  try { const oc = orgCtx(); await cloud.F.addDoc(cloud.F.collection(cloud.fs, 'orgs', oc.orgId, 'audit'), {at:Date.now(), by:cloud.user.email || '', byName:(oc.me && fullName(oc.me)) || '', type, target, before:before ?? null, after:after ?? null, reason:reason || ''}); } catch(e){}
}
const markHasOwner = () => { const oc = orgCtx(); if (!oc.org.hasOwner) cloud.F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', oc.orgId), {hasOwner:true}).then(() => { oc.org.hasOwner = true; }).catch(() => {}); };
function auditMember(m0, upd){
  const t = {uid:m0.uid || '', name:fullName(m0)};
  if (upd.role && upd.role !== m0.role) auditLog('role', t, m0.role, upd.role);
  if ('attRequired' in upd && upd.attRequired !== attRequired(m0)) auditLog('attendance', t, attRequired(m0), upd.attRequired);
}
const isOrgAdmin = () => { const oc = orgCtx(); return !!(oc && !oc.support && isAdminRole(oc.role)); };
/* People without a login (members/nl-…, noLogin:true): no email or account; reception (Proxy attendance) marks their attendance */
const noLogin = m => !!(m && m.noLogin);
const orgDoc = (...p) => cloud.F.doc(cloud.fs, 'orgs', orgCtx().orgId, ...p);
const orgCol = (...p) => cloud.F.collection(cloud.fs, 'orgs', orgCtx().orgId, ...p);
/* features that add Organization reminders, and the kinds of reminder each one adds: [key, title, about, group] */
const remFeats = () => ZL.list.filter(f => f.remHint && f.flags && f.flags.some(x => feat(x[0])));
const remKindList = () => remFeats().filter(f => f.remKinds).flatMap(f => f.remKinds);

function orgLoad(){
  const oc = orgCtx(); if (!oc) return;
  const key = oc.orgId + '|' + oc.role + '|' + oc.support;
  if (orgView.key === key) return;
  orgView.reset(); orgView.key = key;
  const {F} = cloud, again = () => { if (orgView.key === key && !orgView.dlg) orgRefresh(); };   // never redraw under an open pop-up
  orgView.unsub.push(F.onSnapshot(orgCol('members'), qs => {
    orgView.members = qs.docs.map(d => Object.assign({uid:d.id}, d.data()));
    if (isOrgAdmin()){                                  // keep the seat count the Super Admin bills on up to date
      const seats = orgView.members.filter(m => m.active && !m.removed && !noLogin(m)).length;
      if (oc.org.seats !== seats) F.updateDoc(F.doc(cloud.fs, 'orgs', oc.orgId), {seats}).catch(() => {});
      dirSync(orgView.members);                         // the names colleagues pick from when giving a task
    }
    again();
  }, e => { orgView.members = []; info('People could not load: ' + (e.code || e.message)); again(); }));
  if (isOrgAdmin()){
    orgView.unsub.push(F.onSnapshot(orgCol('invoices'), qs => { orgView.invoices = qs.docs.map(d => Object.assign({id:d.id}, d.data())); again(); }, () => {}));
    orgView.unsub.push(F.onSnapshot(orgCol('pending'), qs => { orgView.pending = qs.docs.map(d => Object.assign({uid:d.id}, d.data())); again(); }, () => {}));
  }
}

/* the top-bar Organization page (organizations without a host feature, managers, and the support view) */
function renderOrg(){
  const oc = orgCtx(); if (!oc) return;
  const h = orgHost(); if (h) return h.open(orgView.sec);           // e.g. the Clinic shows People / Organization in Clinic setup
  const admin = isOrgAdmin(), secs = admin ? ['people', 'org'] : ['people'];
  if (!secs.includes(orgView.sec)) orgView.sec = 'people';
  document.querySelectorAll('#orgSeg button').forEach(b => { b.hidden = !secs.includes(b.dataset.s); b.classList.toggle('on', b.dataset.s === orgView.sec); });
  const pend = (orgView.reqs || []).filter(r => r.status === 'pending').length;
  $('#orgSeg [data-s=org]').textContent = 'Organization' + (pend ? ` (${pend})` : '');
  $('#orgTitle').innerHTML = `<span class="sw" style="background:${esc(oc.org.color || '#0D7D72')}"></span> ${esc(oc.org.name)}`;
  orgLoad();
  const L = orgView.members;
  $('#orgStat').textContent = L ? `${(n => n + (n === 1 ? ' active person' : ' active people'))(L.filter(m => m.active && !m.removed).length)}${oc.support ? ' · read-only support view' : ''}` : '';
  const body = $('#orgBody');
  if (keepTyping(body)) return;
  document.querySelectorAll('.orgbody').forEach(el => { if (el !== body) el.innerHTML = ''; });   // one copy of the forms at a time
  body.innerHTML = orgSection(orgView.sec, false);
  numberTables(body);
}
/* People / Organization drawn inside a host feature's page (put it in an element with class="orgbody") */
function orgHostHtml(sec){
  orgLoad(); const ob = $('#orgBody'); if (ob) ob.innerHTML = '';
  return orgSection(sec === 'org' && isOrgAdmin() ? 'org' : 'people', true);
}
const orgSection = (sec, hosted) => (sec === 'org' ? orgOrg(hosted) : orgPeople()) + (orgView.dlg && sec === 'people' ? orgDialog() : '');
const ogSort = L => L.filter(m => !m.removed).sort((a, b) => roleRank(a.role) - roleRank(b.role) || fullName(a).localeCompare(fullName(b)));
const ogStatus = m => !m.active ? ['Disabled', 'off'] : noLogin(m) ? ['No login', 'off'] : m.mustChangePassword ? ['Awaiting first sign-in', 'pend'] : ['Active', 'on'];
const ogRoleTitle = m => [m.title, m.role !== 'employee' && ROLE_LABEL[m.role] !== m.title ? ROLE_LABEL[m.role] : ''].filter(Boolean).join(' · ');

/* a gentle reminder while only one person is Owner / Account Manager; dismissing it is remembered on this device */
const adminNoteKey = () => 'zl2admin-' + orgCtx().orgId;
function needs2ndAdmin(L){
  try { if (localStorage.getItem(adminNoteKey())) return false; } catch(e){}
  return L.filter(m => !m.removed && m.active !== false && !noLogin(m) && isAdminRole(m.role)).length === 1;
}
function orgPeople(){
  const admin = isOrgAdmin(), L = orgView.members;
  if (!L) return '<div class="empty">Loading people…</div>';
  const list = ogSort(L), n = list.length;
  const head = `<div class="og-head"><div><h3>People</h3><span class="stat">${n} ${n === 1 ? 'person' : 'people'}${admin ? ' · logins, access and work hours' : ''}</span></div><span class="sp"></span>
    <div class="og-seg" role="group" aria-label="Show">${[['list', 'List'], ['chart', 'Org chart']].map(([k, l]) => `<button type="button" data-pv="${k}" aria-pressed="${orgView.pv === k}">${l}</button>`).join('')}</div>
    ${admin ? '<button type="button" class="primary" data-pa="add">+ Add person</button>' : ''}</div>
    ${msgHtml(orgView.msg)}${shareHtml('pShare', orgView.share)}${admin && needs2ndAdmin(L) ? `<div class="og-line og-2adm"><span class="stat">Add a second admin so you're never locked out.</span><button type="button" data-2adm>Dismiss</button></div>` : ''}`;
  const pend = admin && orgView.pending.length ? `<h4 class="og-sub">Waiting to join</h4>${orgView.pending.map(p => `<div class="og-line"><span><b>${esc(p.name || p.email)}</b><span class="stat">${esc(p.email)}</span></span><button type="button" class="primary" data-pend="${esc(p.uid)}">Add to team</button></div>`).join('')}<h4 class="og-sub">Team</h4>` : '';
  if (orgView.pv === 'chart') return head + orgChart();
  const parts = m => ZL.part('person', 'summary', m).join(' · ');
  const rows = list.map(m => {
    const me = m.uid === cloud.uid, st = ogStatus(m);
    return `<div class="og-row" data-uid="${esc(m.uid)}"><span class="uav">${initial(fullName(m))}</span>
      <span><b>${esc(fullName(m))}</b>${me ? ' <span class="stat og-you">(you)</span>' : ''}<span class="stat">${esc(ogRoleTitle(m) || 'Employee')}</span></span>
      <span class="stat og-acc">${esc(parts(m))}</span>
      <span class="og-st" title="${noLogin(m) ? '' : esc('Last seen ' + (m.lastLogin ? fmt(m.lastLogin) : 'never'))}"><i class="og-dot ${st[1]}"></i>${st[0]}</span>
      ${admin ? '<button type="button" class="og-edit" data-pa="edit">Edit</button>' : '<span></span>'}</div>`;
  }).join('');
  return `${head}${pend}<div class="og-list">${rows || '<div class="empty">Nobody here yet.</div>'}</div>
    ${admin ? '' : '<p class="stat">Only the Account Manager can add people or change roles.</p>'}`;
}

function orgChart(){
  const L = orgView.members;
  if (!L) return '<div class="empty">Loading…</div>';
  const list = L.filter(m => !m.removed), ids = new Set(list.map(m => m.uid)), kids = {};
  const roots = [];
  list.sort((a, b) => roleRank(a.role) - roleRank(b.role) || fullName(a).localeCompare(fullName(b))).forEach(m => {
    if (m.reportsTo && ids.has(m.reportsTo) && m.reportsTo !== m.uid) (kids[m.reportsTo] = kids[m.reportsTo] || []).push(m); else roots.push(m);
  });
  const seen = new Set();
  const node = m => {
    if (seen.has(m.uid)) return ''; seen.add(m.uid);
    const ch = (kids[m.uid] || []).map(node).join('');
    return `<li><div class="tnode${m.active ? '' : ' off'}"><div class="uav">${initial(fullName(m))}</div><div><b>${esc(fullName(m))}</b>${m.role !== 'employee' ? `<em class="rtag">${ROLE_LABEL[m.role]}</em>` : ''}<br><span>${esc(m.title && m.title !== ROLE_LABEL[m.role] ? m.title : m.role === 'employee' ? 'Employee' : '')}${(kids[m.uid] || []).length ? `${m.title && m.title !== ROLE_LABEL[m.role] || m.role === 'employee' ? ' · ' : ''}${plural(kids[m.uid].length, 'direct report')}` : ''}</span></div></div>${ch ? `<ul>${ch}</ul>` : ''}</li>`;
  };
  let html = roots.map(node).join('');
  const orphans = list.filter(m => !seen.has(m.uid));                // reporting loops: show them anyway
  if (orphans.length) html += orphans.map(m => { kids[m.uid] = []; return node(m); }).join('');
  return `<div class="og-chart">${html ? `<ul class="tree">${html}</ul>` : '<div class="empty">Nobody here yet.</div>'}
    ${isOrgAdmin() ? '<p class="stat">Change who someone reports to with Edit, in the List.</p>' : ''}</div>`;
}

/* Add person / Edit person pop-up: Details, then one section per feature (Clinic access, Attendance …). Every section
   stays in the form (only hidden), so the features read their fields as before. */
function orgDialog(){
  const add = orgView.dlg === 'add', m = add ? null : (orgView.members || []).find(x => x.uid === orgView.dlg);
  if (!add && !m) return '';
  const oc = orgCtx(), list = ogSort(orgView.members || []), me = !!m && m.uid === cloud.uid, nl = m ? noLogin(m) : orgView.noLogin;
  const toOpts = (sel, self) => `<option value="">— Nobody (top of the organization)</option>` + list.filter(x => x.uid !== self && !noLogin(x)).map(x => `<option value="${esc(x.uid)}"${x.uid === sel ? ' selected' : ''}>${esc(fullName(x))}${x.title ? ' · ' + esc(x.title) : ''}</option>`).join('');
  const roleOpts = sel => ['employee', 'manager', 'orgadmin', 'owner'].map(r => `<option value="${r}"${r === sel ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('');
  const groups = [];
  ZL.list.filter(f => f.person).sort((x, y) => (x.person.order || 50) - (y.person.order || 50)).forEach(f => {
    const p = f.person, h = add ? (p.addHtml ? p.addHtml() : '') : (p.editHtml ? p.editHtml(m, me) : '');
    if (!h) return;
    const g = groups.find(x => x.n === (p.sec || 'More')); if (g) g.h += h; else groups.push({n:p.sec || 'More', h, login:!!p.loginOnly});
  });
  const secs = [{n:'Details'}].concat(groups);
  if (!secs.some(s => s.n === orgView.dsec) || nl && (secs.find(s => s.n === orgView.dsec) || {}).login) orgView.dsec = 'Details';
  const sec = (s, inner) => `<div class="og-sec" data-sec="${esc(s.n)}"${s.n === orgView.dsec ? '' : ' hidden'}${s.login ? ' data-login' : ''}>${inner}</div>`;
  const tabs = secs.length > 1 ? `<div class="og-seg og-tabs" role="tablist">${secs.map(s => `<button type="button" role="tab" data-psec="${esc(s.n)}" aria-selected="${s.n === orgView.dsec}"${s.login ? ' data-login' : ''}>${esc(s.n)}</button>`).join('')}</div>` : '';
  let details;
  if (add) details = `<label class="og-sw"><span><b>Has a login</b><span class="stat">Off: no email or password · reception marks their attendance</span></span><input type="checkbox" id="paLogin"${nl ? '' : ' checked'}></label>
    <div class="og-two"><label>Full name<input id="paName" autocomplete="off" placeholder="e.g. Priya S"></label><label>Job title<input id="paTitle" autocomplete="off" placeholder="e.g. Dental assistant"></label>
      <label>Reports to<select id="paTo">${toOpts(cloud.uid, '')}</select></label><label data-login>Role<select id="paRole">${roleOpts('employee')}</select></label>
      <label data-login>Email<input id="paEmail" type="email" autocomplete="off" placeholder="name@example.com"></label>
      <label data-login>Temporary password<span class="pwgen"><input id="paPass" value="${esc(orgView.tmp)}" autocomplete="off"><button type="button" id="paGen" title="Generate a new password" aria-label="Generate a new password">↻</button></span></label></div>`;
  else {
    const st = ogStatus(m), roleDis = me ? ' disabled title="You can\'t change your own role"' : m.role === 'owner' && oc.role !== 'owner' ? ' disabled title="Only an Owner can change another Owner"' : '';
    details = `<div class="og-two"><label>Full name<input id="peName" value="${esc(m.name || '')}"></label><label>Job title<input id="peTitle" value="${esc(m.title || '')}"></label>
      <label>Reports to<select id="peTo">${toOpts(m.reportsTo || '', m.uid)}</select></label>${nl ? '' : `<label>Role<select id="peRole"${roleDis}>${roleOpts(m.role)}</select></label>`}</div>
      <div class="og-login">${nl ? '<span><b>No login</b><span class="stat">Reception marks their attendance</span></span>'
        : `<span><b>Login</b><span class="stat">${[esc(m.email), st[0], m.lastLogin ? 'last seen ' + esc(fmt(m.lastLogin)) : ''].filter(Boolean).join(' · ')}</span></span>${me ? '' : '<button type="button" data-pa="reset" title="Email them a link to choose a new password">Reset password</button>'}`}
        ${me ? '' : `<button type="button" data-pa="toggle">${m.active ? 'Disable' : 'Enable'}</button>`}</div>`;
  }
  const title = add ? 'Add person' : fullName(m);
  return `<div class="ov on og-ov" data-ogclose><div class="modal og-dlg" role="dialog" aria-label="${esc(title)}">
    <form id="${add ? 'pAdd' : 'pEdit'}"${add ? '' : ` data-uid="${esc(m.uid)}"`} class="${add && nl ? 'nologin' : ''}" novalidate>
      <div class="og-dh"><h2>${esc(title)}</h2>${add ? '' : `<span class="stat">${esc(ogRoleTitle(m))}</span>`}</div>
      ${tabs}${sec(secs[0], details)}${groups.map(g => sec(g, g.h)).join('')}
      <div class="og-foot">${!add && !me ? '<button type="button" class="og-rm" data-pa="remove">Remove</button>' : ''}<span class="sp"></span>
        <button type="button" class="ghost" data-pa="cancel">Cancel</button><button class="primary" type="submit" id="${add ? 'paSubmit' : 'peSubmit'}">${add ? nl ? 'Add person' : 'Create login' : 'Save'}</button></div>
    </form></div></div>`;
}

/* Organization: sign-in link, Planning Board (unless the host shows it), support access and the plan, one row each */
const DUR = [[1, '1 hour'], [24, '24 hours'], [168, '7 days']];
const durLabel = h => (DUR.find(d => d[0] === +h) || [0, `${h} hours`])[1];
function orgOrg(hosted){
  const oc = orgCtx(), org = oc.org, c = plannerCfg(), agenda = feat('agenda'), rem = remFeats(), now = Date.now(), h = orgHost();
  const line = (t, sub, right, cls) => `<div class="og-line${cls ? ' ' + cls : ''}"><span><b>${t}</b>${sub ? `<span class="stat">${sub}</span>` : ''}</span>${right || '<span></span>'}</div>`;
  const tg = (k, on, dis, kind) => `<input type="checkbox" ${kind || 'data-pl'}="${esc(k)}"${on ? ' checked' : ''}${dis ? ' disabled' : ''} aria-label="${esc(k)}">`;
  let pb = '';
  if (!(hosted && h && h.planner)){
    const K = remKindList(), off = c.remOff || {};
    pb = line('Planning Board for everyone', agenda ? 'Off: only Account Managers keep it. Tasks come back when it is on again.' : 'Not part of your plan. Ask Zenvora Loop to add it.', tg('board', c.board !== false, !agenda))
      + line('Organization reminders', esc(rem.length ? rem.map(f => f.remHint).join(' · ') + ' on the Planning Board and Home' : 'Shared reminders on the Planning Board and Home'), tg('rem', c.rem !== false, !(agenda || rem.length)))
      + (c.rem !== false ? K.map(([k, t, sub]) => line(esc(t), esc(sub), tg(k, !off[k], false, 'data-plk'), 'mini')).join('') : '');
  }
  const assign = line('Who can give tasks to colleagues', 'A task given to someone shows on both their boards', `<select data-pl="assign"${agenda ? '' : ' disabled'}>${[['all', 'Everyone'], ['mgr', 'Managers & Account Managers'], ['off', 'Nobody']].map(([v, l]) => `<option value="${v}"${c.assign === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
  // support access
  const open = (org.supportUntil || 0) > now, reqs = (orgView.reqs || []).slice().sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0)), pend = reqs.filter(r => r.status === 'pending'), old = reqs.filter(r => r.status !== 'pending');
  const ST = {approved:'Approved', denied:'Denied', revoked:'Revoked', cancelled:'Withdrawn'};
  const sup = line('Support access', open ? `Zenvora Loop support can view your people and attendance (read-only) until ${esc(fmt(org.supportUntil))}` : `Zenvora Loop support can't see your data.${pend.length ? '' : ' No requests waiting.'}`,
      `<span class="og-acts">${open ? '<button type="button" class="danger" data-sup="revoke">Revoke now</button>' : ''}${old.length ? `<button type="button" data-ogx="supH">${orgView.supH ? 'Hide history' : 'History'}</button>` : ''}</span>`)
    + pend.map(r => `<div class="og-line mini" data-req="${esc(r.id)}"><span><b>${esc(r.reason || 'Support access')}</b><span class="stat">Asked ${esc(fmt(r.requestedAt))} by ${esc(r.by || 'Zenvora Loop')} · read-only</span></span>
        <span class="og-acts"><select data-h aria-label="Allow for">${DUR.map(([hh, l]) => `<option value="${hh}"${hh === +r.hours ? ' selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="primary" data-sup="approve">Approve</button><button type="button" data-sup="deny">Deny</button></span></div>`).join('')
    + (orgView.supH ? old.map(r => line(esc(r.reason || 'Support access'), `${esc(ST[r.status] || r.status)} · asked ${esc(fmt(r.requestedAt))} · for ${esc(durLabel(r.hours))}${r.status === 'approved' && r.until ? ` · until ${esc(fmt(r.until))}` : ''}`, '', 'mini')).join('') : '');
  // plan and invoices
  const p = org.plan || {}, inv = orgView.invoices, due = (inv || []).filter(i => i.status !== 'paid').reduce((a, i) => a + (+i.amount || 0), 0);
  const plan = line('Plan', `${esc(p.name || 'Standard')} · ${inr(p.fee)} a month · ${org.seats || 0} active logins · ${due ? `<span class="neg">${inr(due)} to pay</span>` : 'nothing outstanding'}`, `<button type="button" data-ogx="inv">${orgView.inv ? 'Hide invoices' : 'Invoices'}</button>`)
    + (orgView.inv ? `<div class="awrap og-inv"><table class="atbl"><thead><tr><th>Invoice for</th><th class="num">Amount</th><th>Due by</th><th>Status</th><th>Paid on</th></tr></thead><tbody>
      ${inv === null ? '<tr><td colspan="5">Loading…</td></tr>' : inv.length ? inv.slice().sort((a, b) => String(b.period).localeCompare(String(a.period))).map(i => `<tr><td>${esc(monthName(i.period))}</td><td class="num">${inr(i.amount)}</td><td>${esc(i.due ? fmtShort(i.due) : '—')}</td><td><span class="upill ${i.status === 'paid' ? 'on' : 'pend'}">${i.status === 'paid' ? 'Paid' : 'Due'}</span></td><td>${i.paidAt ? esc(fmt(i.paidAt)) : '—'}</td></tr>`).join('') : '<tr><td colspan="5" class="stat">No invoices yet.</td></tr>'}
      </tbody></table><p class="stat">Billing questions or plan changes: ${esc(ADMIN_EMAIL)}</p></div>` : '');
  const ln = orgLink(linkName(oc.orgId, org));
  return `<div class="og-head"><div><h3>Organization</h3><span class="stat">Sign-in link, ${pb ? 'Planning Board, ' : ''}task rules, support access and your plan</span></div></div>
    <div class="og-list">${line('Sign-in link', `${esc(ln)} · shows your name and logo`, `<button type="button" data-copylink="${esc(ln)}">Copy link</button>`)}${pb}${assign}${sup}${plan}</div>`;
}
async function savePlanner(k, v){
  const oc = orgCtx(), cur = Object.assign({board:true, rem:true, assign:'all'}, oc.org.planner || {}), next = Object.assign({}, cur, {[k]:v});
  if (k === 'remOff') next.remOff = Object.assign({}, cur.remOff || {}, v);   // {kind: true} = that kind switched off
  try { await cloud.F.updateDoc(cloud.F.doc(cloud.fs, 'orgs', oc.orgId), {planner:next}); oc.org.planner = next; info('Saved for everyone in ' + oc.org.name + '.'); if (document.activeElement) document.activeElement.blur(); render(); orgRefresh(); }
  catch(err){ info('Could not save: ' + errText(err)); orgRefresh(); }
}
const monthName = mk => /^\d{4}-\d{2}$/.test(mk || '') ? parseDay(mk + '-01').toLocaleDateString([], {month:'long', year:'numeric'}) : (mk || '—');

function noReportLoop(uid, to){
  const by = Object.fromEntries((orgView.members || []).map(m => [m.uid, m]));
  for (let x = to, n = 0; x && n < 100; x = by[x] && by[x].reportsTo, n++) if (x === uid) return false;
  return true;
}
const ogDone = () => { orgView.dlg = null; if (document.activeElement) document.activeElement.blur(); orgRefresh(); };
async function addNoLogin(){
  const {F} = cloud, name = $('#paName').value.trim(), title = $('#paTitle').value.trim(), reportsTo = $('#paTo').value, mg = (orgView.members || []).find(m => m.uid === reportsTo);
  orgView.share = '';
  try {
    if (!name) throw custom('Enter their name.');
    if ((orgView.members || []).some(m => !m.removed && fullName(m).toLowerCase() === name.toLowerCase())) throw custom(`${name} is already in ${orgCtx().org.name}.`);
    const extra = Object.assign({}, ...ZL.part('person', 'read', 'add', 'employee', null)); delete extra.perms;
    $('#paSubmit').disabled = true;
    await F.setDoc(orgDoc('members', 'nl-' + F.doc(orgCol('members')).id), Object.assign({noLogin:true, email:'', name, title, reportsTo, reportsToName:mg ? fullName(mg) : '', reportsToTitle:mg ? (mg.title || ROLE_LABEL[mg.role] || '') : '', role:'employee', perms:{}, active:true, removed:false, mustChangePassword:false, createdAt:Date.now(), createdBy:cloud.user.email || ''}, extra));
    orgView.msg = {t:`${name} is added. Reception can mark their attendance.`, ok:true};
  } catch(err){ return formErr('pAdd', {t:errText(err)}, '#paSubmit'); }
  ogDone();
}
async function addPerson(){
  if (!$('#paLogin').checked) return addNoLogin();
  const {F, fs} = cloud, oc = orgCtx();
  const name = $('#paName').value.trim(), email = $('#paEmail').value.trim().toLowerCase(), title = $('#paTitle').value.trim();
  const reportsTo = $('#paTo').value, role = $('#paRole').value, pass = $('#paPass').value;
  orgView.share = '';
  try {
    const extra = Object.assign({}, ...ZL.part('person', 'read', 'add', role, null)), {perms = {}} = extra;   // features' fields (clinic access, work timing …)
    delete extra.perms;
    if (!name) throw custom('Enter their name.');
    if (!EMAIL_RE.test(email)) throw custom('Enter a valid email address.');
    if (email === ADMIN_EMAIL) throw custom('That is the Zenvora Loop Super Admin account.');
    if (pass.length < 8) throw custom('The temporary password needs at least 8 characters.');
    const ex = (orgView.members || []).find(m => (m.email || '').toLowerCase() === email);
    if (ex && !ex.removed) throw custom(`${email} is already in ${oc.org.name}.`);
    $('#paSubmit').disabled = true;
    if (ex){                                                   // removed earlier: bring them back
      await F.updateDoc(orgDoc('members', ex.uid), Object.assign({active:true, removed:false, name, title, reportsTo, role}, extra));
      await F.sendPasswordResetEmail(cloud.auth, email);
      orgView.msg = {t:`${email} was in ${oc.org.name} before. Access is restored and a password-reset email was sent.`, ok:true};
    } else {
      const pend = orgView.pending.find(p => (p.email || '').toLowerCase() === email);
      if (pend){ await joinPending(pend.uid, {name, title, reportsTo, role}); orgView.msg = {t:`${email} already had a login and has joined ${oc.org.name}.`, ok:true}; }
      else {
        let uid;
        try { uid = await createAuthUser(name, email, pass); }
        catch(err){ if (err.code === 'auth/email-already-in-use') throw custom(`${email} already has a Zenvora Loop login (from before organizations, or in another organization). Ask Zenvora Loop (${ADMIN_EMAIL}) to move it into ${oc.org.name}: it then appears in People under "Waiting to join" and you click Add to team.`); throw err; }
        const now = Date.now();
        await F.setDoc(F.doc(fs, 'accounts', uid), {orgId:oc.orgId, email, createdAt:now});
        const mg = (orgView.members || []).find(m => m.uid === reportsTo);
        await F.setDoc(orgDoc('members', uid), Object.assign({email, name, title, reportsTo, reportsToName:mg ? fullName(mg) : '', reportsToTitle:mg ? (mg.title || ROLE_LABEL[mg.role] || '') : '', role, perms, active:true, removed:false, mustChangePassword:true, createdAt:now, createdBy:cloud.user.email || ''}, extra));
        orgView.share = inviteText(oc.org.name, email, pass, linkName(oc.orgId, oc.org));
        orgView.msg = {t:`${name} can now sign in. Share the login details below.`, ok:true};
      }
    }
    orgView.tmp = genPass();
    if (role === 'owner') markHasOwner();
  } catch(err){ return formErr('pAdd', {t:errText(err)}, '#paSubmit'); }
  ogDone();
}
async function joinPending(uid, extra){
  const {F} = cloud, p = orgView.pending.find(x => x.uid === uid); if (!p) return;
  await F.setDoc(orgDoc('members', uid), Object.assign({email:(p.email || '').toLowerCase(), name:p.name || '', title:'', reportsTo:'', role:'employee', active:true, removed:false, mustChangePassword:false, createdAt:Date.now(), createdBy:cloud.user.email || ''}, extra || {}));
  await F.deleteDoc(orgDoc('pending', uid));
}
async function saveEdit(form){
  const uid = form.dataset.uid, upd = {name:$('#peName').value.trim(), title:$('#peTitle').value.trim(), reportsTo:$('#peTo').value};
  if ($('#peRole') && !$('#peRole').disabled) upd.role = $('#peRole').value;
  const m0 = (orgView.members || []).find(m => m.uid === uid) || {}, bad = t => formErr('pEdit', {t}, '#peSubmit');
  const after = [];      // a feature's own write after the member is saved (e.g. Payroll: salary in the pay record)
  try { ZL.part('person', 'read', 'edit', upd.role || m0.role, m0).forEach(p => { if (p && p._after){ after.push(p._after); delete p._after; } Object.assign(upd, p); }); } catch(err){ return bad(err.message); }
  if (!upd.name) return bad('Enter their name.');
  if (!noReportLoop(uid, upd.reportsTo)) return bad("That would make a reporting loop: pick someone who doesn't report to this person.");
  { const mg = (orgView.members || []).find(m => m.uid === upd.reportsTo); upd.reportsToName = mg ? fullName(mg) : ''; upd.reportsToTitle = mg ? (mg.title || ROLE_LABEL[mg.role] || '') : ''; }
  if (m0.role === 'owner' && upd.role && upd.role !== 'owner' && lastOwner(uid)) return bad('This is the only Owner: make someone else Owner first.');
  if (m0.role === 'owner' && uid !== cloud.uid && orgCtx().role !== 'owner') return bad(`${fullName(m0)} is an Owner: only an Owner can change their details.`);
  $('#peSubmit').disabled = true;
  try { await cloud.F.updateDoc(orgDoc('members', uid), upd); auditMember(m0, upd); if (upd.role === 'owner') markHasOwner();
    for (const f of after) await f();
    orgView.msg = null; ogDone(); info('Saved.'); }
  catch(err){ bad('Could not save: ' + errText(err)); }
}

/* events: on the top-bar page (#orgBody) and wherever a host feature shows People / Organization (.orgbody) */
const inOrg = e => !!(e.target.closest && e.target.closest('.orgbody'));
$('#orgSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b){ orgView.sec = b.dataset.s; orgView.dlg = null; orgView.msg = null; renderOrg(); } });
document.addEventListener('change', e => {
  if (!inOrg(e)) return;
  if (e.target.id === 'paLogin'){ const on = e.target.checked, f = $('#pAdd'); orgView.noLogin = !on; f.classList.toggle('nologin', !on); $('#paSubmit').textContent = on ? 'Create login' : 'Add person';
    const cur = f.querySelector(`.og-sec[data-sec="${CSS.escape(orgView.dsec)}"]`); if (!on && cur && cur.hasAttribute('data-login')) ogSec('Details'); return; }
  const pk = e.target.closest('[data-plk]'); if (pk) return savePlanner('remOff', {[pk.dataset.plk]:!pk.checked});
  const pl = e.target.closest('[data-pl]'); if (pl) return savePlanner(pl.dataset.pl, pl.type === 'checkbox' ? pl.checked : pl.value);
});
/* switch the pop-up's section without redrawing it (what was typed stays) */
function ogSec(n){
  orgView.dsec = n;
  document.querySelectorAll('.og-dlg .og-sec').forEach(s => { s.hidden = s.dataset.sec !== n; });
  document.querySelectorAll('.og-dlg [data-psec]').forEach(b => b.setAttribute('aria-selected', b.dataset.psec === n));
}
document.addEventListener('submit', e => {                  // capture: the host page's own form handlers never see these forms
  if (!inOrg(e) || !['pAdd', 'pEdit'].includes(e.target.id)) return;
  e.preventDefault(); e.stopPropagation();
  return e.target.id === 'pAdd' ? addPerson() : saveEdit(e.target);
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && orgView.dlg && document.querySelector('.orgbody .og-dlg')){ e.stopPropagation(); ogDone(); } }, true);
document.addEventListener('click', async e => {
  if (!inOrg(e)) return;
  const {F} = cloud, t = e.target;
  if (t.closest('#paGen')){ $('#paPass').value = orgView.tmp = genPass(); return; }
  const ps = t.closest('[data-psec]'); if (ps) return ogSec(ps.dataset.psec);
  const pv = t.closest('[data-pv]'); if (pv){ orgView.pv = pv.dataset.pv; return orgRefresh(); }
  const ox = t.closest('[data-ogx]'); if (ox){ orgView[ox.dataset.ogx] = !orgView[ox.dataset.ogx]; return orgRefresh(); }
  if (t.closest('[data-2adm]')){ try { localStorage.setItem(adminNoteKey(), '1'); } catch(err){} return orgRefresh(); }
  const cx = t.closest('[data-ogclose]'); if (cx && t === cx) return ogDone();          // a click outside the pop-up closes it
  const pend = t.closest('[data-pend]');
  if (pend){ pend.disabled = true; try { await joinPending(pend.dataset.pend); info('Added to the team.'); } catch(err){ info('Could not add: ' + errText(err)); pend.disabled = false; } return; }
  const pa = t.closest('[data-pa]');
  if (pa){
    const a = pa.dataset.pa;
    if (a === 'add'){ Object.assign(orgView, {dlg:'add', dsec:'Details', noLogin:false, msg:null, share:'', tmp:genPass()}); orgRefresh(); const n = $('#paName'); if (n) n.focus(); return; }
    if (a === 'cancel') return ogDone();
    const uid = pa.closest('[data-uid]').dataset.uid, m = (orgView.members || []).find(x => x.uid === uid);
    if (a === 'edit'){ Object.assign(orgView, {dlg:uid, dsec:'Details', msg:null, share:''}); return orgRefresh(); }
    pa.disabled = true;
    try {
      if ((a === 'toggle' && m.active || a === 'remove') && m.role === 'owner' && lastOwner(uid)){ pa.disabled = false; return info('This is the only Owner: make someone else Owner first.'); }
      if (a === 'toggle'){ await F.updateDoc(orgDoc('members', uid), {active:!m.active}); info(noLogin(m) ? `${fullName(m)} is ${m.active ? 'disabled' : 'enabled'}.` : m.active ? `${m.email} can no longer sign in (signed out immediately).` : `${m.email} can sign in again.`);
        m.active = !m.active; pa.textContent = m.active ? 'Disable' : 'Enable'; pa.disabled = false; }
      if (a === 'reset'){ await F.sendPasswordResetEmail(cloud.auth, m.email); info(`Password-reset email sent to ${m.email}.`); pa.disabled = false; }
      if (a === 'remove'){
        if (!confirm(`Remove ${fullName(m)} from ${orgCtx().org.name}?\n\n${noLogin(m) ? 'Their attendance history is kept.' : 'They lose access immediately. Their attendance history is kept, and adding the same email again later restores it.'}`)){ pa.disabled = false; return; }
        await F.updateDoc(orgDoc('members', uid), {active:false, removed:true}); info(`${m.email || fullName(m)} has been removed.`); ogDone();
      }
    } catch(err){ info('That did not work: ' + errText(err)); pa.disabled = false; }
    return;
  }
  const sup = t.closest('[data-sup]');
  if (sup){
    const oc = orgCtx(), now = Date.now(), act = sup.dataset.sup, by = cloud.user.email || '';
    sup.disabled = true;
    try {
      if (act === 'revoke'){
        await F.updateDoc(F.doc(cloud.fs, 'orgs', oc.orgId), {supportUntil:0, supportBy:''});
        await Promise.all((orgView.reqs || []).filter(r => r.status === 'approved' && (r.until || 0) > now).map(r => F.updateDoc(orgDoc('accessRequests', r.id), {status:'revoked', decidedAt:now, decidedBy:by})));
        oc.org.supportUntil = 0; info('Support access revoked.');
      } else {
        const box = sup.closest('[data-req]'), r = orgView.reqs.find(x => x.id === box.dataset.req);
        if (act === 'approve'){
          const h = +box.querySelector('[data-h]').value || 1, until = now + h * 3600000;
          await F.updateDoc(F.doc(cloud.fs, 'orgs', oc.orgId), {supportUntil:until, supportBy:r.by || ADMIN_EMAIL});
          await F.updateDoc(orgDoc('accessRequests', r.id), {status:'approved', hours:h, until, decidedAt:now, decidedBy:by});
          oc.org.supportUntil = until; info(`Approved: Zenvora Loop support can view ${oc.org.name} (read-only) until ${fmt(until)}.`);
        }
        if (act === 'deny'){ await F.updateDoc(orgDoc('accessRequests', r.id), {status:'denied', decidedAt:now, decidedBy:by}); info('Request denied.'); }
      }
      orgRefresh();
    } catch(err){ info('That did not work: ' + errText(err)); sup.disabled = false; }
  }
});

/* the Account Manager is told the moment Zenvora Loop support asks for access */
function watchSupportRequests(){
  if (cloud.reqUnsub){ try { cloud.reqUnsub(); } catch(e){} cloud.reqUnsub = null; }
  $('#reqBell').hidden = true; orgView.reqs = [];
  if (!isOrgAdmin()) return;
  const {F} = cloud, seen = new Set();
  const u = F.onSnapshot(orgCol('accessRequests'), qs => {
    orgView.reqs = qs.docs.map(d => Object.assign({id:d.id}, d.data()));
    const pend = orgView.reqs.filter(r => r.status === 'pending');
    $('#reqBell').hidden = !pend.length;
    $('#reqBell').textContent = `🛟 Support request${pend.length > 1 ? 's (' + pend.length + ')' : ''}`;
    pend.forEach(r => {
      if (seen.has(r.id)) return; seen.add(r.id);
      const t = document.createElement('div'); t.className = 'toast supreq';
      t.innerHTML = `<div class="tt">🛟 Zenvora Loop support is asking for access</div><div class="tb">${esc(r.reason || '')} · read-only, for ${esc(durLabel(r.hours))}</div><div class="ta"><button class="primary" data-review>Review</button><button data-x>Later</button></div>`;
      t.querySelector('[data-review]').onclick = () => { t.remove(); orgOpen('org'); };
      t.querySelector('[data-x]').onclick = () => t.remove();
      $('#toasts').appendChild(t);
      try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Zenvora Loop support is asking for access', {body:(r.reason || '') + ' · open Organization to decide'}); } catch(e){}
    });
    if (!orgView.dlg) orgRefresh();
  }, () => {});
  cloud.reqUnsub = u; unsubs.push(u);
}

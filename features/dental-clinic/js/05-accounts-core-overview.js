/* ---------- Accounts ----------
   Four tabs (ACC_GROUPS), each with chips; a chip is a "page" (cl.acc.tab, also the address #/clinic/accounts/<page>).
   Income  = patient payments + any manual / past income entries.
   Clinic expenses = expenses (incl. lab & material bills) + consultant fees from treatments.
   Petty cash is a separate purse (24-petty-cash).
   Daily tally = checking the day's expected total of each payment mode and acknowledging it (09-accounts-daily-tally). */
const VENDOR_TYPES = ['Lab', 'Materials', 'Pharma', 'Other'];
const BILL_TYPES = ['Lab', 'Materials', 'Pharma'];      // vendor types with their own page: their bills count under that type
const defaultAMeta = () => ({cats:[], commitments:[{id:'rent', name:'Rent', amount:0}]});
const ameta = () => { const m = Object.assign(defaultAMeta(), cl.ameta || {}); m.commitments = (m.commitments || []).filter(c => c.id !== 'petty'); m.cats = m.cats || []; return m; };
const expCats = () => { const m = ameta(); return [...new Set(m.commitments.map(c => c.name).concat(m.cats, BILL_TYPES))]; };
/* ----- payment tracking: every obligation has a service month; it is due on day N (Commitments & categories, default 15) of the NEXT month ----- */
const MODULE_CATS = ['Lab', 'Materials', 'Pharma', 'Consultant fees', 'Staff salary'];        // these have their own pages; Clinic expenses only shows them
const OTHER_CATS = ['Rent', 'Electricity (EB)', 'Clinic loan', 'Internet & phone', 'Water & utilities', 'Maintenance & repairs', 'Miscellaneous'];
const otherCats = () => { const m = ameta(); return [...new Set(m.commitments.map(c => c.name).concat(OTHER_CATS, m.cats))].filter(c => !MODULE_CATS.includes(c)); };
const dueDayOf = () => Math.min(28, Math.max(1, Math.round(+ameta().dueDay || 15)));
const dueFor = mk => `${mShift(mk, 1)}-${pad2(dueDayOf())}`;
/* Accounts keeps what it loaded until the month / tab changes: every money write calls this so the next look reads again */
const accDirty = () => { cl.acc.key = ''; };
/* nothing is due or overdue for a month before the organization existed */
const orgFirstMonth = () => { const c = ((orgCtx() || {}).org || {}).createdAt; return c ? dayKey(tsMs(c)).slice(0, 7) : ''; };
const preOrg = mk => mk < orgFirstMonth();
const svcMonth = x => x.serviceMonth || (x.date || '').slice(0, 7);
const xDue = x => x.dueDate || dueFor(svcMonth(x));
const payState = x => x.paid !== false ? 'paid' : todayKey > xDue(x) ? 'overdue' : todayKey === xDue(x) ? 'today' : shiftDay(todayKey, 3) >= xDue(x) ? 'soon' : 'open';
const PAYST = {paid:['Paid', 'on'], overdue:['Overdue', 'gone'], today:['Due today', 'gone'], soon:['Due soon', 'pend'], open:['Unpaid', 'pend']};
const payPill = x => { const st = payState(x); return `<span class="upill ${PAYST[st][1]}">${PAYST[st][0]}</span>${st !== 'paid' ? `<span class="sub2">due ${esc(fmtDM(xDue(x)))}</span>` : x.paidDate ? `<span class="sub2">${esc(fmtDM(x.paidDate))}</span>` : ''}`; };
/* every change to a money record keeps what it was before: who, when and the old values */
const withHist = (x, change) => ({history:(x.history || []).concat([{at:Date.now(), by:cloud.user.email || '', change}]).slice(-30)});
/* a money record is deleted only together with its audit copy (one batch; the rules require it). The copy's id is fixed by the
   record (its `at` keeps a re-entered id apart; a change spend chg-<paymentId> is never re-used). Errors reach the caller. */
function auditInto(b, coll, id, data){
  const aid = `del-${coll}-${id}` + (/^chg-/.test(id) ? '' : '-' + (+(data || {}).at || 0));
  b.set(cDoc('auditLog', aid), {coll, docId:id, action:'delete', data:JSON.parse(JSON.stringify(data || {})), by:cloud.user.email || '', at:Date.now()});
}
async function auditDelete(coll, id, why){      // why: a last history line, kept in the audit copy
  const {F, fs} = cloud, s = await F.getDoc(cDoc(coll, id)); if (!s.exists()) return;      // the stored record, not a cached row
  const b = F.writeBatch(fs); auditInto(b, coll, id, why ? Object.assign({}, s.data(), withHist(s.data(), why)) : s.data()); b.delete(cDoc(coll, id));
  if (coll === 'ledger' && isSalary(s.data()) && (await F.getDoc(cDoc('ledger', 'co-' + id))).exists()) b.delete(cDoc('ledger', 'co-' + id));
  await b.commit(); accDirty();
}
/* A salary paid in cash also has a nameless cash-out entry (ledger co-<salary entry id>): the tally of people who may not see salaries
   counts the amount without knowing who was paid. It is always written and deleted together with its salary entry. */
const isSalary = x => !!x && x.kind === 'expense' && x.category === 'Staff salary';
const cashSalary = x => isSalary(x) && x.mode === 'cash' && x.paid !== false;
function mirrorInto(b, id, x){
  if (cashSalary(x)) b.set(cDoc('ledger', 'co-' + id), {kind:'cashout', category:'Salary (cash)', amount:x.amount, date:x.paidDate || x.date, mode:'cash', paid:true, link:id, at:+x.at || Date.now()});
}
/* once per visit to Accounts by the Owner / Account Manager: cash salaries recorded earlier get their cash-out entry */
async function salMirrorSync(){
  const oc = orgCtx(); if (!isOwner() || cl.coOrg === oc.orgId) return; cl.coOrg = oc.orgId;
  const {F, fs} = cloud, q = (...w) => F.getDocs(F.query(cCol('ledger'), ...w)).then(docsOf);
  try {
    const [exp, co, known] = await Promise.all([q(F.where('kind', '==', 'expense')), q(F.where('kind', '==', 'cashout')), loadCats()]);
    const sal = exp.filter(isSalary), extra = [...new Set(exp.map(x => x.category || ''))].filter(c => c !== 'Staff salary' && !known.includes(c));
    if (extra.length){ const m = ameta(); m.oldCats = (m.oldCats || []).concat(extra); await saveAMeta(m); cl.ameta = m; }     // so others' salary-free queries find them
    const want = new Map(sal.filter(cashSalary).map(x => [x.id, x]));
    for (const m of co) if (!want.has(m.link)) await F.deleteDoc(cDoc('ledger', m.id));
    const have = new Set(co.map(m => m.link));
    for (const [id, x] of want) if (!have.has(id)){ const b = F.writeBatch(fs); mirrorInto(b, id, x); await b.commit().catch(e => console.warn('cash salary entry', id, e.code || e.message)); }      // one bad record must not stop the rest
  } catch(e){ cl.coOrg = ''; console.warn('cash salary entries', e.code || e.message); }
}
const isOwner = () => { const oc = orgCtx(); return !!(oc && !oc.support && isAdminRole(oc.role)); };
/* salaries and consultant fees come from their own pages: a commitment typed for them is never "due" here */
const ownPageCommit = c => /^\s*((staff\s+)?salar(y|ies)|consultants?(\s+fees?)?)\s*$/i.test(c.name || '');
const catKey = s => String(s || '').trim().toLowerCase();
function commitStatus(mk, led, vens = (cl.acc.d || {}).vendors || []){
  const due = dueFor(mk);
  const cat = x => x.vendorId ? catOf(x, vens.find(v => v.id === x.vendorId) || {}) : x.category;     // a bill counts under its vendor's type
  return ameta().commitments.filter(c => !ownPageCommit(c)).map(c => {
    const xs = led.filter(x => svcMonth(x) === mk && x.kind === 'expense' && catKey(cat(x)) === catKey(c.name));
    const done = xs.length > 0, pre = preOrg(mk), late = !done && !pre && todayKey > due;
    return {c, done, late, pre, due, amt:paidSum(xs), unpaid:xs.filter(x => x.paid === false)};
  });
}
const ACC_TABS = [['overview', 'Overview', 'accounts'], ['tally', 'Daily tally', 'tally'], ['expenses', 'All', 'accounts'], ['clinic', 'Clinic', 'accounts'], ['petty', 'Petty cash', 'petty'],
  ['lab', 'Lab', 'accounts'], ['materials', 'Materials', 'accounts'], ['pharma', 'Pharma', 'accounts'], ['consultants', 'Consultants', 'accounts'], ['salary', 'Staff salary', 'accounts'], ['setup', 'Commitments & categories', 'accounts'], ['import', 'Past data & audit', 'accounts']];
// consultant fees and staff salary are expenses too: they sit in Expenses, after the bills
const ACC_GROUPS = [['overview', 'Overview', ['overview']], ['expenses', 'Expenses', ['expenses', 'clinic', 'lab', 'materials', 'pharma', 'consultants', 'salary']], ['cash', 'Cash', ['tally', 'petty']],
  ['setup', 'Setup', ['setup', 'import']]];
// the Chief doctor (not an admin) gets Consultants only when they can also read the treatments it is worked out from (rules)
const consultSee = () => !!(can('accounts') || (isOwnerLike() && ['treatments', 'billing', 'reports', 'doctorReports'].some(can)));
const accTabs = () => ACC_TABS.filter(t => !['tally', 'petty', 'lab', 'materials', 'pharma', 'consultants', 'salary'].includes(t[0]) || modOn(t[0] === 'pharma' ? 'materials' : t[0])).filter(t => t[0] !== 'salary' || (!!PAY() && feat('attendance') && PAY().canPayAtt())).filter(t => can(t[2]) || (t[2] !== 'accounts' && can('accounts')) || (t[0] === 'consultants' && consultSee()));
/* Salary payment rows (staff name + amount) are the Owner / Account Manager's only: the rules refuse anyone else a query that could
   return one. Everyone else asks by kind (expenses by category, never 'Staff salary') and filters dates here, so no composite index. */
const OTHER_KINDS = ['income', 'petty', 'pettyspend', 'cpayout', 'cadjust', 'cashout'];
const salaryFreeCats = () => [...new Set(otherCats().concat(expCats(), ameta().oldCats || [], ['Consultant fees', 'Other', '']))].filter(c => c !== 'Staff salary');
const loadCats = () => cloud.F.getDoc(cDoc('clinicMeta', 'accounts')).then(s => { if (s.exists()) cl.ameta = s.data(); return salaryFreeCats(); });
const getRows = (coll, conds) => cloud.F.getDocs(cloud.F.query(cCol(coll), ...conds.map(c => cloud.F.where(...c)))).then(docsOf);
/* conds: [field, op, value] on the ledger entry; in the audit log the entry sits under `data.` (pre), next to `fixed` conditions */
async function salaryFreeQ(coll, pre, conds, fixed = []){
  const eq = conds.filter(c => c[1] === '=='), rest = conds.filter(c => c[1] !== '=='), kind = (eq.find(c => c[0] === 'kind') || [])[2];
  const base = fixed.concat(eq.filter(c => c[0] !== 'kind').map(c => [pre + c[0], '==', c[2]])), jobs = [];
  if (kind !== 'expense') jobs.push(getRows(coll, base.concat([kind ? [pre + 'kind', '==', kind] : [pre + 'kind', 'in', OTHER_KINDS]])));
  if (!kind || kind === 'expense'){ const cs = await loadCats();
    for (let i = 0; i < cs.length; i += 30) jobs.push(getRows(coll, base.concat([[pre + 'kind', '==', 'expense'], [pre + 'category', 'in', cs.slice(i, i + 30)]]))); }     // 'in' takes 30 values at most
  const ok = (v, op, w) => op === '>=' ? v >= w : op === '<=' ? v <= w : v < w;
  return (await Promise.all(jobs)).flat().filter(x => rest.every(c => ok((pre ? x.data || {} : x)[c[0]], c[1], c[2])));
}
const ledQ = conds => isOwner() ? getRows('ledger', conds) : salaryFreeQ('ledger', '', conds);
const auditQ = () => isOwner() ? getRows('auditLog', []) :
  Promise.all([getRows('auditLog', [['coll', '==', 'tallies']]), salaryFreeQ('auditLog', 'data.', [], [['coll', '==', 'ledger']])]).then(r => r.flat());
const feeOwed = t => +t.consultantFee > 0 && t.status !== 'planned';        // a planned treatment owes the consultant nothing yet
/* a consultant's account, the one place the balance is worked out: treatment fees + visit costs and fees added by hand + "To pay" changes
   (ledger kind 'cadjust', signed; not an expense) − payments. A negative balance = paid ahead. */
function consTot(d, id){
  const mine = L => (L || []).filter(x => x.doctorId === id);
  const fees = r2(mine(d.cfeesAll).reduce((s, t) => s + (+t.consultantFee || 0), 0) + paidSum(mine(d.cfeeManual))), paid = paidSum(mine(d.cpay));
  return {fees, paid, bal:r2(fees + paidSum(mine(d.cadj)) - paid)};
}
function clAccLoad(){
  const {F} = cloud, a = cl.acc;
  if (!a.month) a.month = todayKey.slice(0, 7);
  const key = orgCtx().orgId + a.month + '|' + a.tab + '|' + (a.tab === 'tally' ? a.tday : '');
  if (a.key === key) return; a.key = key; a.d = null;
  salMirrorSync();
  const again = () => { if (a.key === key && state.settings.view === 'clinic' && cl.sec === 'accounts') renderClinic(); };
  const q = (c, ...w) => F.getDocs(F.query(cCol(c), ...w)).then(docsOf);
  const W = F.where, full = can('accounts') || (a.tab === 'consultants' && isOwnerLike());
  const from = mShift(a.month, -5) + '-01', to = mEnd(a.month), toN = mEnd(mShift(a.month, 1));
  const jobs = {};
  if (full){
    // payments and vendors need Accounts (rules): the Chief doctor on Consultants without it loads only what the consultant page needs
    jobs.pay = can('accounts') ? q('payments', W('date', '>=', from), W('date', '<=', to)) : Promise.resolve([]);
    jobs.led = ledQ([['date', '>=', from], ['date', '<=', toN]]);                   // + next month: bills for this month are often entered after it ends
    jobs.trM = inRange('treatments', from, to).catch(() => []); jobs.fees = jobs.trM.then(ts => ts.filter(feeOwed));   // trM: every treatment (Consultants: what was done, tooth numbers)
    jobs.vendors = can('accounts') ? q('vendors') : Promise.resolve([]);
    jobs.cpay = q('ledger', W('kind', '==', 'cpayout'));
    jobs.cadj = q('ledger', W('kind', '==', 'cadjust'));
    jobs.cfeesAll = q('treatments', W('consultantFee', '>', 0)).then(ts => ts.filter(feeOwed));
    jobs.expAll = ledQ([['kind', '==', 'expense']]);
  }
  if (a.tab === 'import' && can('accounts')) jobs.audit = auditQ().catch(() => []);
  if (['salary', 'expenses', 'clinic'].includes(a.tab) && !!PAY() && feat('attendance') && PAY().payOn() && PAY().canPayAtt()) jobs.staff = loadStaffPay(a.month).catch(() => null);
  if (full && a.tab === 'consultants') jobs.mAppts = q('appointments', W('date', '>=', a.month + '-01'), W('date', '<=', mEnd(a.month))).catch(() => []);   // Accounts-only users may not read appointments
  if (full || can('petty')){ jobs.pin = q('ledger', W('kind', '==', 'petty')); jobs.pout = q('ledger', W('kind', '==', 'pettyspend')); }
  if (a.tab === 'tally' && (full || can('tally'))){
    const d = a.tday || todayKey;
    jobs.tPay = q('payments', W('date', '==', d));
    const expQ = k => ledQ([['kind', '==', 'expense'], [k, '==', d]]);
    jobs.tExp = expQ('date').then(xs => expQ('paidDate').then(ys => xs.concat(ys.filter(y => !xs.some(z => z.id === y.id)))).catch(() => xs));
    jobs.tPin = q('ledger', W('kind', '==', 'petty'), W('date', '==', d));
    jobs.tCons = q('ledger', W('kind', '==', 'cpayout'), W('date', '==', d)).catch(() => []);      // consultants paid from the drawer
    jobs.tOut = isOwner() ? Promise.resolve([]) : q('ledger', W('kind', '==', 'cashout'), W('date', '==', d)).catch(() => []);   // cash salaries, no names
    const m0 = d.slice(0, 7) + '-01', lo = shiftDay(d, -40) < m0 ? shiftDay(d, -40) : m0;
    jobs.tallies = q('tallies', W('date', '>=', lo), W('date', '<=', mEnd(d.slice(0, 7))));
    jobs.mPay = q('payments', W('date', '>=', m0), W('date', '<=', mEnd(d.slice(0, 7))));
  }
  const ks = Object.keys(jobs);
  Promise.all(ks.map(k => jobs[k])).then(vals => {
    if (a.key !== key) return;
    const d = {}; ks.forEach((k, i) => d[k] = vals[i]);
    if (d.expAll && d.led){          // an expense counts in its service month however late it was entered or paid
      const have = new Set(d.led.map(x => x.id)); d.led = d.led.concat(d.expAll.filter(x => !have.has(x.id) && svcMonth(x) >= from.slice(0, 7) && svcMonth(x) <= a.month)); }
    d.pettyBal = pettyRun((d.pin || []).concat(d.pout || [])).bal;
    if (d.expAll){ d.billsAll = d.expAll.filter(x => x.vendorId); d.cfeeManual = d.expAll.filter(x => x.doctorId && !x.vendorId); }
    a.d = d; again();
  }).catch(e => { a.d = {err:/permission|insufficient/i.test((e && e.code || '') + ' ' + errText(e)) ? "You don't have access to this page. Ask the Account Manager for Accounts access." : errText(e)}; again(); });
}
/* Clinic expenses = every real expense, each from the page where it is recorded (its source of truth):
   Lab / Materials bills (vendors), Consultant fees (treatments + per-visit costs + manual fees), Staff salary (paid), Petty cash TOP-UPS
   (money handed to the petty box counts as spent; the individual petty spends are only on the Petty cash page, so nothing is counted twice),
   and Other expenses entered directly (rent, EB, loan …). NOT included: petty box openings / count corrections, consultant payouts (paying
   a fee already counted), patient payments and the daily tally (cash movement, not expenses). */
function expSource(x){
  if (x.src === 'fee') return 'consult';
  if (x.kind === 'petty' || x.kind === 'pettyspend') return 'petty';
  if (x.staffUid || x.category === 'Staff salary') return 'salary';
  if (x.vendorId){ const t = (vName(x.vendorId).type || x.category || ''); return BILL_TYPES.includes(t) ? t.toLowerCase() : 'other'; }
  if (x.doctorId) return 'consult';
  return 'other';
}
const EXP_SRC = {lab:['Lab', 'lab'], materials:['Materials', 'materials'], pharma:['Pharma', 'pharma'], consult:['Consultants', 'consultants'], salary:['Staff salary', 'salary'], petty:['Petty cash', 'petty'], other:['Clinic', 'clinic']};
/* a vendor bill counts under its vendor's type, so changing a vendor's type moves its old bills with it
   (a vendor moved to Other: its old Lab / Materials / Pharma bills are "Other") */
const catOf = (x, v = x.vendorId ? vName(x.vendorId) : {}) => BILL_TYPES.includes(v.type) ? v.type : v.type && BILL_TYPES.includes(x.category) ? 'Other' : x.category;
const pettyTopups = (led, mk) => led.filter(x => x.kind === 'petty' && !x.opening && svcMonth(x) === mk);
function expensesOf(led, fees, mk, opt = {}){
  const inM = x => svcMonth(x) === mk;
  const rows = led.filter(x => x.kind === 'expense' && inM(x)).map(x => Object.assign({src:'ledger'}, x))
    .concat(fees.filter(x => (x.date || '').slice(0, 7) === mk).map(t => ({src:'fee', id:t.id, date:t.date, category:'Consultant fees', amount:+t.consultantFee, doctorId:t.doctorId, patientName:t.patientName, note:t.typeName, by:t.by})));
  if (opt.petty) rows.push(...pettyTopups(led, mk).map(x => Object.assign({src:'ledger', category:'Petty cash top-up', paid:true, mode:x.mode || 'cash'}, x, {from:x.source})));
  rows.forEach(x => { x.source = expSource(x); if (x.vendorId) x.category = catOf(x); });
  return rows;
}
function monthNumbers(mk){
  const d = cl.acc.d, inM = x => (x.date || '').slice(0, 7) === mk;
  const income = paidSum(d.pay.filter(inM)) + paidSum(d.led.filter(x => x.kind === 'income' && inM(x))), exp = expensesOf(d.led, d.fees, mk), expense = paidSum(exp);
  const petty = paidSum(pettyTopups(d.led, mk));                                    // petty cash counts when the box is topped up
  return {income, expense, petty, net:income - expense - petty, exp};
}
function clAccounts(){
  const a = cl.acc, tabs = accTabs(), shown = tabs.map(t => t[0]);
  const G = ACC_GROUPS.map(([g, l, ks]) => [g, l, ks.filter(k => shown.includes(k))]).filter(g => g[2].length);
  // an address or tab may name a group (cash, people, setup): open its first page
  if (!shown.includes(a.tab)) a.tab = (G.find(g => g[0] === a.tab) || [0, 0, [shown[0]]])[2][0];
  clAccLoad();
  const d = a.d, monthly = !['tally', 'import'].includes(a.tab), cur = G.find(g => g[2].includes(a.tab));
  const head = `<div class="clhead"><h2>Accounts</h2>${monthly ? `<div class="mnav"><button data-am2="-1">‹</button><b>${esc(monthLabel(a.month))}</b><button data-am2="1"${a.month >= todayKey.slice(0, 7) ? ' disabled' : ''}>›</button></div>` : ''}</div>
    <div class="htabs" data-ord="accg" data-ordattr="at" title="Drag a tab to put it where you like">${ordered('accg', G).map(([g, l, ks]) => `<a draggable="true" data-at="${g}" href="#/clinic/accounts/${ks[0]}" class="${g === cur[0] ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  const chips = cur[2].length > 1 ? cur[2].map(k => `<a class="acc-chip${a.tab === k ? ' on' : ''}" data-at="${k}" href="#/clinic/accounts/${k}">${ACC_TABS.find(t => t[0] === k)[1]}</a>`).join('') : '';
  const acts = d && !d.err ? accActions(d) : '';
  const filt = d && !d.err && ['expenses', 'clinic'].includes(a.tab) ? filterChip() : '';
  const bar = chips || acts || filt ? `<div class="acc-bar">${chips}${filt}<span class="sp"></span>${acts}</div>` : '';
  if (!d) return head + bar + '<div class="empty">Loading…</div>';
  if (d.err) return head + bar + `<div class="auth-err">${esc(d.err)}</div>`;
  const salNote = !isOwner() && PAY() && feat('attendance') && ['overview', 'expenses', 'clinic', 'import'].includes(a.tab) ? '<p class="stat acc-i">ⓘ Staff salary is not included here: only the Account Manager and Owner see it.</p>' : '';
  const note = accNotice(d, monthly);
  return head + note + bar + (note ? '' : salNote) + ({overview:accOverview, tally:accTally, expenses:accExpenses, clinic:accExpenses, petty:accPetty, lab:() => accVendorTab('Lab'), materials:() => accVendorTab('Materials'), pharma:() => accVendorTab('Pharma'), consultants:accConsultants, salary:accSalary, setup:accSetup, import:accImport})[a.tab](d);
}
/* the page's own buttons, on the chip row */
function accActions(d){
  const a = cl.acc; if (!canW('accounts')) return '';
  // one filled button per area: while a form is open its own submit button is the filled one
  if (['expenses', 'clinic'].includes(a.tab)) return `<button class="${a.exAdd ? '' : 'primary'}" id="exAddBtn">${a.exAdd ? '✕ Close' : '+ Clinic expense'}</button>`;
  const type = BILL_TYPES.find(t => t.toLowerCase() === a.tab); if (!type) return '';
  const has = (d.vendors || []).some(v => v.type === type && v.active !== false);
  const open = a.billAdd || a.venAdd || a.venEdit;
  return `<button data-venadd>+ Vendor</button>${has ? `<button class="${open ? '' : 'primary'}" data-billadd>${a.billAdd ? '✕ Close' : `+ ${type} bill`}</button>` : ''}`;
}
/* one notice at a time, most urgent first: month not closed, commitments not entered, month closed */
function accNotice(d, monthly){
  const a = cl.acc, pm = mShift(todayKey.slice(0, 7), -1), cm = (ameta().closed || {})[pm];
  if (canW('accounts') && !cm && remKind('tally') && !preOrg(pm)){ const late = +todayKey.slice(8) > 5;
    return `<div class="acc-note${late ? ' late' : ''}"><span>${late ? '⚠ ' : ''}${esc(monthLabel(pm))} accounts aren't closed yet (due by the 5th). Check its expenses, bills and tallies first.</span><button data-closem="${pm}">Close ${esc(parseDay(pm + '-01').toLocaleDateString([], {month:'long'}))} accounts</button></div>`; }
  // a month's reminder shows from the 1st of the next month; the Expenses pages list them in their own card
  if (can('accounts') && d.led && monthly && !['expenses', 'clinic'].includes(a.tab) && remKind('money') && !preOrg(a.month) && todayKey.slice(0, 7) > a.month){
    const miss = commitStatus(a.month, d.led).filter(x => !x.done);
    if (miss.length){ const late = miss[0].late;
      return `<div class="acc-note${late ? ' late' : ''}"><span>${late ? '⚠ ' : ''}${esc(monthLabel(a.month))}: ${miss.map(x => esc(x.c.name)).join(', ')} not entered yet (${late ? 'overdue, was ' : ''}due by ${esc(fmtDM(dueFor(a.month)))})</span><button data-at="clinic">Open Expenses</button></div>`; }
  }
  return cm && a.month === pm ? `<div class="acc-note ok"><span>✓ ${esc(monthLabel(pm))} accounts closed by ${esc(cm.name || '')} on ${esc(fmtShort(dayKey(cm.at)))}</span></div>` : '';
}
/* Overview: view only. Where this month's expenses came from, one row per source; tapping a row opens its page */
function ovRows(N){
  const shown = accTabs().map(t => t[0]), R = {};
  const add = (key, name, group, page, v) => { const r = R[key] = R[key] || {name, from:`${group} · ${ACC_TABS.find(t => t[0] === page)[1]}`, at:shown.includes(page) ? page : 'expenses', v:0}; r.v += +v || 0; };
  N.exp.forEach(x => { const k = x.source;
    if (k === 'other') add('c:' + catKey(x.category), x.category || 'Other', 'Expenses', 'clinic', x.amount);
    else add(k, EXP_SRC[k][0], 'Expenses', EXP_SRC[k][1], x.amount); });
  if (N.petty) add('petty', 'Petty cash', 'Cash', 'petty', N.petty);
  return Object.values(R).filter(r => r.v).sort((x, y) => y.v - x.v);
}
function accOverview(d){
  const a = cl.acc, N = monthNumbers(a.month), spent = N.expense + N.petty;
  const months = [...Array(6)].map((_, i) => mShift(a.month, i - 5)), series = months.map(m => Object.assign({m}, monthNumbers(m)));
  const max = Math.max(1, ...series.map(s => Math.max(s.income, s.expense + s.petty)));
  const num = v => inr(Math.abs(v)).slice(1), mon = m => parseDay(m + '-01').toLocaleDateString([], {month:'short'});
  // lakhs and crores also get a short form (8.4L, 1.3Cr); CSS shows it when the full figure would not fit (title = exact)
  const short = v => { const n = Math.abs(v); return +(n / (n >= 1e7 ? 1e7 : 1e5)).toFixed(1) + (n >= 1e7 ? 'Cr' : 'L'); };
  const amt = (v, sign = '') => Math.abs(v) < 1e5 ? sign + num(v) : `<span class="am${Math.abs(v) >= 1e6 ? ' wide' : ''}"><em class="f">${sign}${num(v)}</em><em class="c">${sign}${short(v)}</em></span>`;
  const bar = (cls, label, v) => `<div class="ov-b ${cls}" style="--p:${(v / max).toFixed(4)}" title="${label} ${inr(v)}"><span>${v ? amt(v) : ''}</span><i></i></div>`;
  const bars = series.map(s => { const e = s.expense + s.petty;
    return `<div class="ov-m" data-m="${s.m}"><div class="ov-bars">${bar('inc', 'Income', s.income)}${bar('exp', 'Expenses', e)}</div><span class="ov-mn">${esc(mon(s.m))}</span><b class="ov-net${s.net < 0 ? ' neg' : ''}" title="Profit ${s.net < 0 ? '−' : ''}${inr(Math.abs(s.net))}">${s.income || e ? amt(s.net, s.net < 0 ? '−' : '+') : ''}</b></div>`; }).join('');
  const rows = ovRows(N), top = Math.max(1, ...rows.map(r => r.v));
  return `<div class="kpis ov-kpis">
      ${kpi('Income', inr(N.income), 'patient payments + other income')}
      ${kpi('Expenses', inr(spent), 'incl. petty cash ' + inr(N.petty), spent ? 'neg' : '')}
      ${kpi('Profit', (N.net < 0 ? '− ' : '') + inr(Math.abs(N.net)), N.net < 0 ? 'loss this month' : N.income ? `${Math.round(N.net / N.income * 100)}% margin` : 'no income yet', N.net < 0 ? 'neg' : 'pos')}</div>
    <div class="box ov-box">
      <div class="ov-left"><h3>Last 6 months <span class="sub"><i class="lg" style="background:var(--done)"></i>Income <i class="lg" style="background:var(--high)"></i>Expenses · profit under each month</span></h3>
        <div class="ov-chart">${bars}</div></div>
      <div class="ov-right"><h3>Expenses · ${esc(parseDay(a.month + '-01').toLocaleDateString([], {month:'long'}))}</h3>
        ${rows.map(r => `<button class="ov-row" data-at="${r.at}"><span>${esc(r.name)} <small>${esc(r.from)}</small><i><b style="width:${Math.max(0, r.v / top * 100)}%"></b></i></span><b>${inr(r.v)}</b></button>`).join('') || '<p class="stat">No expenses this month.</p>'}
        ${rows.length ? `<div class="ov-tot"><span>Total</span><b>${inr(spent)}</b></div>` : ''}</div>
    </div>`;
}

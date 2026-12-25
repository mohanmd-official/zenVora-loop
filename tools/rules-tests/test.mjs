// Firestore rules tests for Zenvora Loop. Runs only against the local emulator (see README.md).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, writeBatch, query, where, orderBy, limit,
  serverTimestamp, Timestamp, runTransaction, setLogLevel } from 'firebase/firestore';

setLogLevel('silent');
const here = dirname(fileURLToPath(import.meta.url));
const rulesPath = process.argv[2] ? resolve(process.argv[2]) : resolve(here, '../../firestore.rules');
if (!existsSync(rulesPath)) { console.error('firestore.rules not found at ' + rulesPath + '\nRun: node test.mjs <path to firestore.rules>'); process.exit(2); }
if (!process.env.FIRESTORE_EMULATOR_HOST) { console.error('Start this through the emulator (see README.md): FIRESTORE_EMULATOR_HOST is not set.'); process.exit(2); }

const env = await initializeTestEnvironment({ projectId: 'demo-zenvora', firestore: { rules: readFileSync(rulesPath, 'utf8') } });

/* ---------- users ---------- */
const SUPER_EMAIL = 'mohanmd.official@gmail.com';
const clients = {};
const email = u => u === 'super' ? SUPER_EMAIL : u + '@t.t';
const db = u => clients[u] || (clients[u] = env.authenticatedContext(u, { email: email(u) }).firestore());

/* ---------- operations, written the way the app writes them ---------- */
const O = p => 'orgs/abbi/' + p;
const R = (u, p) => doc(db(u), p);
const C = (u, p) => collection(db(u), p);
const get = (u, p) => getDoc(R(u, p));
const set = (u, p, d, o) => o ? setDoc(R(u, p), d, o) : setDoc(R(u, p), d);
const upd = (u, p, d) => updateDoc(R(u, p), d);
const del = (u, p) => deleteDoc(R(u, p));
const add = (u, p, d) => addDoc(C(u, p), d);
const list = (u, p, ...w) => getDocs(query(C(u, p), ...w));
const batch = (u, ops) => { const b = writeBatch(db(u)); for (const [t, p, d] of ops) t === 'set' ? b.set(R(u, p), d) : t === 'update' ? b.update(R(u, p), d) : b.delete(R(u, p)); return b.commit(); };

/* ---------- seed ---------- */
const D = '2026-12-10', NOW = Date.now();
const SHIFT = { shiftStart: '09:30', shiftEnd: '19:00', brkS: '15:00', brkE: '16:00', brk: 60 };
const member = (role, extra = {}) => ({ name: role, role, active: true, removed: false, reportsTo: '', att: { ...SHIFT }, perms: {}, ...extra });
const p = (...keys) => Object.fromEntries(keys.map(k => [k, true]));
const MEMBERS = {
  owner: member('owner'), am: member('orgadmin'), mgr: member('manager'), mgracc: member('manager', { perms: p('accounts', 'tally', 'petty') }),
  emp: member('employee', { reportsTo: 'mgr' }), emp2: member('employee'), noatt: { name: 'noatt', role: 'employee', active: true, removed: false },
  lead: member('employee'), emp4: member('employee', { reportsTo: 'lead' }), gone: member('manager', { removed: true, active: false }), emp3: member('employee', { reportsTo: 'gone' }),
  proxy: member('employee', { attProxy: true }),
  front: member('employee', { perms: p('patients', 'appointments', 'billing', 'tally') }),
  billonly: member('employee', { perms: p('billing', 'patients') }),
  editor: member('employee', { perms: p('billing', 'cancelBills', 'patients', 'appointments') }),
  acc: member('employee', { perms: p('accounts') }),
  tal: member('employee', { perms: p('tally') }),
  petty: member('employee', { perms: p('petty') }),
  rep: member('employee', { perms: p('reports') }),
  doc: member('employee', { perms: p('treatments', 'patients', 'appointments') }),
  chief: member('employee', { isChief: true, perms: p('treatments', 'patients', 'appointments') }),
  chiefbill: member('employee', { isChief: true, perms: p('billing', 'cancelBills', 'treatments', 'appointments', 'patients') }),
};
const item = (tid, cost) => ({ treatmentId: tid, name: 'RCT', tooth: '', doctorId: 'd1', cost, discount: 0, net: cost, med: false });
const bill = (o) => ({ billNo: 'B-00001', patientId: 'p1', patientName: 'Meena', appointmentId: '', date: D, doctorId: 'd1', items: [item('t0', 500)], subtotal: 500, discount: 0, total: 500,
  paid: 0, status: 'ack', ackBy: '', ackAt: 0, lastPay: '', replaces: '', replacedBy: '', createdBy: 'am@t.t', createdAt: 1, history: [], ...o });
const appt = (o) => ({ patientId: 'p1', patientName: 'Meena', doctorId: 'd1', date: D, time: '10:00', duration: 15, status: 'engaged', createdAt: 1, ...o });
const trt = (o) => ({ patientId: 'p1', patientName: 'Meena', appointmentId: '', date: D, typeId: 'ty', typeName: 'RCT', doctorId: 'd1', cost: 1000, discount: 0, status: 'completed', createdAt: 1, ...o });
const exp = (o) => ({ kind: 'expense', category: 'Rent', amount: 500, date: D, paidDate: D, paid: true, mode: 'cash', serviceMonth: '2026-12', at: 111, ...o });
const salary = (o) => exp({ category: 'Staff salary', staffUid: 'emp', staffName: 'Emp Name', amount: 7000, at: 222, ...o });
const mirror = (link, o = {}) => ({ kind: 'cashout', category: 'Salary (cash)', amount: 7000, date: D, mode: 'cash', paid: true, link, at: 222, ...o });
const evAt = h => Timestamp.fromDate(new Date(`${D}T${h}:00+05:30`));
const IN_AT = new Date(`${D}T09:30:00+05:30`).getTime(), OUT_AT = new Date(`${D}T19:00:00+05:30`).getTime();

function baseSeed() {
  const s = {
    'orgs/abbi': { name: 'Abbi', status: 'active', features: { attendance: true, payroll: true, clinic: true, agenda: true }, adminUid: 'am', adminEmail: 'am@t.t', supportUntil: 0, supportBy: '', hasOwner: true, seats: 10, link: 'abbisdentalcare', logo: '', color: '#0D7D72' },
    'orgs/other': { name: 'Other', status: 'active', features: { attendance: true, clinic: true }, adminUid: 'out', supportUntil: 0, logo: '' },
    'orgs/other/members/out': member('orgadmin'), 'accounts/out': { orgId: 'other' },
    [O('pay/emp')]: { salary: 9000, otMult: 1.5 }, [O('pay/mgr')]: { salary: 20000 },
    [O('dir/emp')]: { name: 'Emp', active: true }, [O('dir/gone')]: { name: 'Gone', active: false },
    [O('tasks/k1')]: { title: 'x', priority: 'med', status: 'todo', createdBy: 'emp', assigneeUid: 'mgr' },
    [O('patients/p1')]: { first: 'Meena', code: 'PT-1', keys: ['9840000001'] }, [O('patients/p2')]: { first: 'Ravi', code: 'PT-2' },
    [O('appointments/a1')]: appt({ billId: 'b1' }), [O('appointments/a2')]: appt({}), [O('appointments/a3')]: appt({ patientId: 'p2', patientName: 'Ravi' }),
    [O('appointments/a4')]: appt({ billId: 'bc' }), [O('appointments/a6')]: appt({ billId: 'nosuchbill' }),
    [O('treatments/t0')]: trt({ cost: 500, billId: 'b0' }), [O('treatments/t1')]: trt({ cost: 4500, billId: 'b1', appointmentId: 'a1' }),
    [O('treatments/t2')]: trt({ appointmentId: 'a2' }), [O('treatments/t3')]: trt({ appointmentId: 'a1', cost: 200 }),
    [O('treatments/t4')]: trt({ patientId: 'p2', cost: 200 }), [O('treatments/t5')]: trt({ appointmentId: 'a4', cost: 200 }),
    [O('bills/b0')]: bill({ history: [{ at: 1, change: 'created' }] }),
    [O('bills/b1')]: bill({ appointmentId: 'a1', items: [item('t1', 4500)], subtotal: 4500, total: 4500, paid: 1000, status: 'partly', lastPay: 'y1', history: [{ at: 1, change: 'created' }] }),
    [O('bills/bc')]: bill({ appointmentId: 'a4', status: 'cancelled' }),
    [O('payments/y1')]: { patientId: 'p1', patientName: 'Meena', billId: 'b1', billNo: 'B-00001', kind: 'payment', date: D, amount: 1000, mode: 'cash', receiptNo: 'R-1', createdAt: 1, cash: { petty: 500, change: 500 } },
    [O('ledger/chg-y1')]: { kind: 'pettyspend', change: true, paymentId: 'y1', date: D, mode: 'cash', amount: 500, at: 5 },
    [O('ledger/e1')]: exp({}), [O('ledger/old')]: exp({ category: 'OldCat', at: 112 }),
    [O('ledger/s1')]: salary({}), [O('ledger/co-s1')]: mirror('s1'),
    [O('ledger/s2')]: salary({ mode: 'upi', at: 223 }),
    [O('ledger/s3')]: salary({ at: 224 }),                                    // cash salary from before the change: no cash-out entry yet
    [O('ledger/s4')]: salary({ paid: false, mode: '', paidDate: '', at: 225 }),  // imported, unpaid
    [O('ledger/pt1')]: { kind: 'petty', amount: 2000, date: D, mode: 'cash', at: 7 },
    [O('ledger/ps1')]: { kind: 'pettyspend', amount: 50, date: D, mode: 'cash', at: 8 },
    [O('ledger/cp1')]: { kind: 'cpayout', doctorId: 'd1', amount: 900, date: D, mode: 'cash', at: 9 },
    [O('ledger/inc1')]: { kind: 'income', category: 'Past collections', amount: 10, date: D, mode: 'cash', at: 10 },
    [O('auditLog/del-ledger-z-1')]: { coll: 'ledger', docId: 'z', action: 'delete', data: salary({}), by: 'am@t.t', at: 1 },
    [O('auditLog/del-ledger-q-1')]: { coll: 'ledger', docId: 'q', action: 'delete', data: exp({}), by: 'am@t.t', at: 1 },
    [O('auditLog/del-tallies-x-1')]: { coll: 'tallies', docId: 'x', action: 'delete', data: { date: D, counted: 1 }, by: 'am@t.t', at: 1 },
    [O('tallies/2026-12-09')]: { date: '2026-12-09', opening: 0, counted: 100, at: 1, by: 'tal@t.t' },
    [O('clinicMeta/counter')]: { bill: 1, receipt: 1, patient: 2 }, [O('clinicMeta/accounts')]: { cats: [], commitments: [] }, [O('clinicMeta/settings')]: { clinicName: 'Abbi' },
    [O('vendors/v1')]: { name: 'Lab', type: 'Lab' }, [O('doctors/d1')]: { name: 'Dr', type: 'consultant' },
    [O('attendance/emp/events/e1')]: { type: 'in', at: evAt('09:31'), src: 'self' },
    [O('attendance/mgr/events/m1')]: { type: 'in', at: evAt('09:32'), src: 'self' },
    [O('attendance/am/events/am1')]: { type: 'in', at: evAt('09:33'), src: 'self' },
    [O('attRegs/r1')]: { uid: 'emp', by: 'emp', name: 'Emp', approver: 'mgr', status: 'pending', inAt: IN_AT, outAt: OUT_AT, reason: 'forgot', at: 1 },
    [O('attRegs/r4')]: { uid: 'emp4', by: 'emp4', name: 'Emp4', approver: 'lead', status: 'pending', inAt: IN_AT, outAt: OUT_AT, reason: 'forgot', at: 1 },
    [O('attLeaves/l1')]: { uid: 'emp', by: 'emp', name: 'Emp', approver: 'mgr', status: 'pending', from: D, to: D, reason: 'x', at: 1 },
  };
  for (const [u, m] of Object.entries(MEMBERS)) { s[O('members/' + u)] = m; s['accounts/' + u] = { orgId: 'abbi' }; }
  return s;
}

/* ---------- runner ---------- */
const T = [];
const allow = (group, name, fn, extra) => T.push({ group, name, fn, extra, want: 'allow' });
const deny = (group, name, fn, extra) => T.push({ group, name, fn, extra, want: 'deny' });
const known = (group, name, fn, extra) => T.push({ group, name, fn, extra, want: 'allow', known: true });
const supportOn = { 'orgs/abbi': { supportUntil: NOW + 3600e3, supportBy: 'am@t.t' } };      // merged into the org document

/* ---------- 1. injected markup (batch A, A1) ---------- */
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
let G = 'Logo and task values';
allow(G, 'admin saves a PNG logo', () => upd('am', 'orgs/abbi', { logo: PNG }));
allow(G, 'admin removes the logo (empty)', () => upd('am', 'orgs/abbi', { logo: '' }));
deny(G, 'logo with markup break-out', () => upd('am', 'orgs/abbi', { logo: 'x" onerror="alert(1)' }));
deny(G, 'SVG logo', () => upd('am', 'orgs/abbi', { logo: 'data:image/svg+xml;base64,PHN2Zz4=' }));
deny(G, 'logo over 400 KB', () => upd('am', 'orgs/abbi', { logo: 'data:image/png;base64,' + 'A'.repeat(410000) }));
allow(G, 'an old bad logo does not block other org changes', () => upd('am', 'orgs/abbi', { seats: 11 }), { 'orgs/abbi': { logo: 'legacy' } });
allow(G, 'admin writes own sign-in brand with PNG', () => set('am', 'brand/abbisdentalcare', { orgId: 'abbi', name: 'Abbi', color: '#000000', logo: PNG, active: true, at: 1 }));
deny(G, 'brand with bad logo', () => set('am', 'brand/abbisdentalcare', { orgId: 'abbi', name: 'Abbi', color: '#000000', logo: 'javascript:1', active: true, at: 1 }));
const newTask = o => ({ title: 'x', priority: 'high', status: 'todo', createdBy: 'emp', assigneeUid: 'mgr', shared: true, ...o });
allow(G, 'task with a valid priority and status', () => set('emp', O('tasks/n'), newTask({})));
deny(G, 'task with a crafted priority', () => set('emp', O('tasks/n'), newTask({ priority: '"><img src=x>' })));
deny(G, 'task with a crafted status', () => set('emp', O('tasks/n'), newTask({ status: '"><img src=x>' })));
allow(G, 'assignee moves a task to done', () => upd('mgr', O('tasks/k1'), { status: 'done' }));
deny(G, 'assignee sets a crafted status', () => upd('mgr', O('tasks/k1'), { status: 'zzz' }));

/* ---------- 2. salary and timing (A2, rounds 3-4) ---------- */
G = 'Salary and work timing';
for (const u of ['am', 'owner']) {
  allow(G, `${u} reads a pay record`, () => get(u, O('pay/emp')));
  allow(G, `${u} lists pay records`, () => list(u, O('pay')));
  allow(G, `${u} changes salary`, () => set(u, O('pay/emp'), { salary: 9500, otMult: 2 }));
}
allow(G, 'pay migration batch (copy to pay/, strip from member)', () => batch('am', [['set', O('pay/emp2'), { salary: 8000 }], ['update', O('members/emp2'), { att: { ...SHIFT } }]]),
  { [O('members/emp2')]: member('employee', { att: { ...SHIFT, salary: 8000 } }) });
for (const u of ['mgr', 'mgracc', 'proxy', 'emp', 'acc', 'chief']) deny(G, `${u} cannot read a pay record`, () => get(u, O('pay/emp')));
deny(G, 'manager cannot list pay records', () => list('mgr', O('pay')));
deny(G, 'manager cannot write pay', () => set('mgr', O('pay/emp'), { salary: 1 }));
deny(G, 'support cannot read pay', () => get('super', O('pay/emp')), supportOn);
deny(G, 'other organization admin cannot read pay', () => get('out', O('pay/emp')));
allow(G, 'proxy still reads member records (names, timing)', () => get('proxy', O('members/emp')));
allow(G, 'admin changes all of att', () => upd('am', O('members/emp'), { att: { ...SHIFT, shiftStart: '10:00', salary: 1 } }));
allow(G, "admin changes the Owner's att (as before)", () => upd('am', O('members/owner'), { att: { ...SHIFT, shiftStart: '10:00' } }));
allow(G, "manager changes another person's timing", () => upd('mgr', O('members/emp'), { att: { ...SHIFT, shiftStart: '10:00' } }));
allow(G, 'manager sets timing on a member with no att yet', () => upd('mgr', O('members/noatt'), { att: { ...SHIFT } }));
deny(G, "manager changes another person's salary inside att", () => upd('mgr', O('members/emp'), { att: { ...SHIFT, salary: 99999 } }));
deny(G, "manager changes another person's OT rate inside att", () => upd('mgr', O('members/emp'), { att: { ...SHIFT, otMult: 3 } }));
deny(G, 'manager changes own timing', () => upd('mgr', O('members/mgr'), { att: { ...SHIFT, shiftStart: '11:00' } }));
deny(G, 'manager changes a role', () => upd('mgr', O('members/emp'), { role: 'manager' }));
deny(G, 'employee changes own timing', () => upd('emp', O('members/emp'), { att: { ...SHIFT, shiftStart: '11:00' } }));
allow(G, 'employee finishes first password change', () => upd('emp', O('members/emp'), { mustChangePassword: false, lastLogin: NOW }));
allow(G, 'admin adds a person (login index + member + directory)', async () => {
  await set('am', 'accounts/newp', { orgId: 'abbi', email: 'newp@t.t', createdAt: NOW });
  await set('am', O('members/newp'), member('employee'));
  await set('am', O('dir/newp'), { name: 'New', title: '', active: true, at: NOW });
});

/* ---------- 3. attendance ---------- */
G = 'Attendance';
const ev = (o) => ({ type: 'in', at: serverTimestamp(), src: 'self', ...o });
allow(G, 'employee checks in (server time)', () => add('emp2', O('attendance/emp2/events'), ev({})));
allow(G, 'employee checks out (server time)', () => add('emp', O('attendance/emp/events'), ev({ type: 'out' })));
deny(G, 'employee check-in with a chosen time', () => add('emp', O('attendance/emp/events'), ev({ at: evAt('08:00') })));
deny(G, 'employee punches for someone else', () => add('emp', O('attendance/emp2/events'), ev({})));
allow(G, 'proxy checks someone in', () => add('proxy', O('attendance/emp2/events'), ev({ src: 'proxy', by: 'proxy' })));
allow(G, 'manager adds a punch for another person', () => add('mgr', O('attendance/emp/events'), { type: 'out', at: evAt('19:00'), src: 'manager', by: 'mgr@t.t' }));
deny(G, 'manager adds a chosen-time punch on own record', () => add('mgr', O('attendance/mgr/events'), { type: 'out', at: evAt('19:00'), src: 'manager', by: 'mgr@t.t' }));
deny(G, 'manager back-dates own punch labelled self', () => add('mgr', O('attendance/mgr/events'), ev({ at: evAt('08:00') })));
allow(G, 'manager self check-out (server time)', () => add('mgr', O('attendance/mgr/events'), ev({ type: 'out' })));
allow(G, 'admin adds a punch on own record', () => add('am', O('attendance/am/events'), { type: 'out', at: evAt('19:00'), src: 'manager', by: 'am@t.t' }));
allow(G, "manager edits another person's punch", () => upd('mgr', O('attendance/emp/events/e1'), { at: evAt('09:00') }));
allow(G, "manager deletes another person's punch", () => del('mgr', O('attendance/emp/events/e1')));
deny(G, 'manager edits own punch', () => upd('mgr', O('attendance/mgr/events/m1'), { at: evAt('09:00') }));
deny(G, 'manager deletes own punch', () => del('mgr', O('attendance/mgr/events/m1')));
allow(G, 'admin edits own punch', () => upd('am', O('attendance/am/events/am1'), { at: evAt('09:00') }));
deny(G, 'employee deletes own punch', () => del('emp', O('attendance/emp/events/e1')));
const editOps = (uid, evId, by) => [['delete', O(`attendance/${uid}/events/${evId}`)],
  ['set', O(`attendance/${uid}/events/n1`), { type: 'in', at: evAt('09:00'), src: 'manager', by }],
  ['set', O(`attendance/${uid}/edits/x1`), { date: D, at: NOW, by, byName: 'M', before: [], after: [] }]];
allow(G, 'manager "Edit times" save for another person (batch C)', () => batch('mgr', editOps('emp', 'e1', 'mgr@t.t')));
deny(G, 'manager "Edit times" save on own record', () => batch('mgr', editOps('mgr', 'm1', 'mgr@t.t')));
const EDIT = { [O('attendance/emp/edits/z')]: { date: D, at: 1, by: 'mgr@t.t', before: [], after: [] } };
allow(G, 'employee reads edits of own day', () => get('emp', O('attendance/emp/edits/z')), EDIT);
deny(G, "employee reads someone else's edits", () => get('emp2', O('attendance/emp/edits/z')), EDIT);
deny(G, 'edit record in another name', () => set('mgr', O('attendance/emp/edits/y'), { date: D, at: 1, by: 'am@t.t' }));
deny(G, 'edit record cannot be changed', () => upd('am', O('attendance/emp/edits/z'), { at: 2 }), EDIT);
deny(G, 'edit record cannot be deleted', () => del('am', O('attendance/emp/edits/z')), EDIT);
const reg = (uid, approver) => ({ uid, by: uid, name: uid, approver, approverName: '', status: 'pending', inAt: IN_AT, outAt: OUT_AT, reason: 'r', at: NOW });
const leave = (uid, approver, o) => ({ uid, by: uid, name: uid, approver, status: 'pending', from: D, to: D, reason: 'r', at: NOW, ...o });
allow(G, 'regularization request to reporting manager', () => add('emp', O('attRegs'), reg('emp', 'mgr')));
deny(G, 'regularization request to a wrong approver', () => add('emp', O('attRegs'), reg('emp', 'lead')));
allow(G, 'removed manager: request goes to Account Manager (approverOf)', () => add('emp3', O('attRegs'), reg('emp3', 'am')));
deny(G, 'removed manager cannot be named approver', () => add('emp3', O('attRegs'), reg('emp3', 'gone')));
allow(G, 'leave request to reporting manager', () => add('emp', O('attLeaves'), leave('emp', 'mgr')));
allow(G, 'leave request after manager removed goes to Account Manager', () => add('emp3', O('attLeaves'), leave('emp3', 'am')));
deny(G, 'leave ending before it starts', () => add('emp', O('attLeaves'), leave('emp', 'mgr', { to: '2026-12-01' })));
const approve = (u, rid, uid, t = OUT_AT) => batch(u, [['update', O('attRegs/' + rid), { status: 'approved', decidedBy: u, decidedName: u, decidedAt: NOW }],
  ['set', O(`attendance/${uid}/events/${rid}-in`), { type: 'in', at: Timestamp.fromMillis(IN_AT), src: 'reg', reg: rid, by: u }],
  ['set', O(`attendance/${uid}/events/${rid}-out`), { type: 'out', at: Timestamp.fromMillis(t), src: 'reg', reg: rid, by: u }]]);
allow(G, 'manager approves a regularization (writes punches)', () => approve('mgr', 'r1', 'emp'));
allow(G, 'non-manager reporting lead approves', () => approve('lead', 'r4', 'emp4'));
deny(G, 'lead approval with a different time than requested', () => approve('lead', 'r4', 'emp4', OUT_AT + 3600e3));
deny(G, 'requester approves own regularization', () => approve('emp4', 'r4', 'emp4'));
for (const u of ['mgr', 'am', 'proxy', 'emp']) allow(G, `${u} reads the leave request`, () => get(u, O('attLeaves/l1')));
allow(G, 'manager who is not the approver lists all leave (batch C)', () => list('mgracc', O('attLeaves')));
deny(G, "another employee cannot read someone's leave", () => get('emp2', O('attLeaves/l1')));
allow(G, 'approver approves leave', () => upd('mgr', O('attLeaves/l1'), { status: 'approved', decidedBy: 'mgr', decidedName: 'M', decidedAt: NOW }));
deny(G, 'other employee cannot approve leave', () => upd('emp2', O('attLeaves/l1'), { status: 'approved', decidedBy: 'emp2', decidedName: 'x', decidedAt: NOW }));

/* ---------- 4. Super Admin (Q11, rounds 3-4) ---------- */
G = 'Super Admin';
const newOrg = o => ({ name: 'New', color: '#000000', logo: PNG, status: 'active', features: {}, plan: {}, adminUid: 'nadm', adminEmail: 'n@t.t', seats: 1, supportUntil: 0, supportBy: '', createdAt: NOW, ...o });
allow(G, 'onboarding: org, Account Manager member, login index', async () => {
  await set('super', 'orgs/new', newOrg({}));
  await set('super', 'orgs/new/members/nadm', member('orgadmin'));
  await set('super', 'accounts/nadm', { orgId: 'new', email: 'n@t.t', createdAt: NOW });
});
deny(G, 'onboarding naming itself Account Manager', () => set('super', 'orgs/new', newOrg({ adminUid: 'super' })));
deny(G, 'onboarding with support already granted', () => set('super', 'orgs/new', newOrg({ supportUntil: NOW + 1e6 })));
deny(G, 'onboarding with a bad logo', () => set('super', 'orgs/new', newOrg({ logo: 'x" onerror="1' })));
for (const st of ['suspended', 'offboarded']) allow(G, `status -> ${st} without approval`, () => upd('super', 'orgs/abbi', { status: st, statusAt: NOW }));
allow(G, 'reactivate without approval', () => upd('super', 'orgs/abbi', { status: 'active', statusAt: NOW }), { 'orgs/abbi': { status: 'suspended' } });
allow(G, 'change plan and features without approval', () => upd('super', 'orgs/abbi', { name: 'Abbi 2', plan: { fee: 1 } }));
deny(G, 'change Account Manager without approval', () => upd('super', 'orgs/abbi', { adminUid: 'nadm', adminEmail: 'n@t.t' }));
deny(G, 'name itself Account Manager even with approval', () => upd('super', 'orgs/abbi', { adminUid: 'super', adminEmail: SUPER_EMAIL }), supportOn);
deny(G, 'grant itself support access', () => upd('super', 'orgs/abbi', { supportUntil: NOW + 3600e3, supportBy: 'x' }));
allow(G, 'Account Manager approves support access', () => upd('am', 'orgs/abbi', { supportUntil: NOW + 3600e3, supportBy: 'am@t.t' }));
allow(G, 'change Account Manager with approval, then create member', async () => {
  await upd('super', 'orgs/abbi', { adminUid: 'nadm', adminEmail: 'n@t.t' });
  await set('super', O('members/nadm'), member('orgadmin'));
  await set('super', 'accounts/nadm', { orgId: 'abbi', email: 'n@t.t', createdAt: NOW });
}, supportOn);
deny(G, 'create own member document (no approval)', () => set('super', O('members/super'), member('orgadmin')), { 'orgs/abbi': { adminUid: 'super' } });
deny(G, 'create own member document (with approval)', () => set('super', O('members/super'), member('orgadmin')), { 'orgs/abbi': { adminUid: 'super', supportUntil: NOW + 3600e3 } });
deny(G, 'read members without approval', () => get('super', O('members/emp')));
deny(G, 'read patients without approval', () => get('super', O('patients/p1')));
allow(G, 'support view reads members', () => get('super', O('members/emp')), supportOn);
allow(G, 'support view reads patients', () => get('super', O('patients/p1')), supportOn);
deny(G, 'support view cannot write a patient', () => upd('super', O('patients/p1'), { first: 'x' }), supportOn);
deny(G, 'support view cannot change a member', () => upd('super', O('members/emp'), { role: 'manager' }), supportOn);

/* ---------- 5. ledger, salary rows, audit log ---------- */
G = 'Ledger reading';
const W = where;
const OTHER_KINDS = ['income', 'petty', 'pettyspend', 'cpayout', 'cadjust', 'cashout'];
const CATS = ['Rent', 'Electricity (EB)', 'Clinic loan', 'Internet & phone', 'Water & utilities', 'Maintenance & repairs', 'Miscellaneous', 'Lab', 'Materials', 'Consultant fees', 'Other', '', 'OldCat'];
const L = (u, ...w) => list(u, O('ledger'), ...w);
allow(G, 'tally-only: expenses of the day by category', () => L('tal', W('kind', '==', 'expense'), W('category', 'in', CATS), W('date', '==', D)));
allow(G, 'tally-only: expenses paid that day by category', () => L('tal', W('kind', '==', 'expense'), W('category', 'in', CATS), W('paidDate', '==', D)));
for (const k of ['petty', 'cpayout', 'cashout']) allow(G, `tally-only: ${k} of the day`, () => L('tal', W('kind', '==', k), W('date', '==', D)));
allow(G, 'tally-only: today payments', () => list('tal', O('payments'), W('date', '==', D)));
allow(G, 'tally-only: month payments', () => list('tal', O('payments'), W('date', '>=', '2026-12-01'), W('date', '<=', '2026-12-31')));
allow(G, 'tally-only: previous tally', () => list('tal', O('tallies'), W('date', '<', D), orderBy('date', 'desc'), limit(1)));
allow(G, 'tally-only: month tallies', () => list('tal', O('tallies'), W('date', '>=', '2026-12-01'), W('date', '<=', '2026-12-31')));
allow(G, 'tally-only: category list', () => get('tal', O('clinicMeta/accounts')));
deny(G, 'tally-only: all expenses (could include salary)', () => L('tal', W('kind', '==', 'expense'), W('date', '==', D)));
deny(G, 'tally-only: query naming Staff salary', () => L('tal', W('kind', '==', 'expense'), W('category', 'in', ['Rent', 'Staff salary'])));
deny(G, 'tally-only: whole ledger', () => L('tal'));
deny(G, 'tally-only: a salary entry', () => get('tal', O('ledger/s1')));
deny(G, 'reports-only: a salary entry', () => get('rep', O('ledger/s1')));
allow(G, 'reports-only: an ordinary expense', () => get('rep', O('ledger/e1')));
/* every ledger / audit query of the Accounts tabs for people who may not see salaries */
const accountsQueries = u => [
  ['ledger: other kinds', () => L(u, W('kind', 'in', OTHER_KINDS))],
  ['ledger: expenses by category', () => L(u, W('kind', '==', 'expense'), W('category', 'in', CATS))],
  ['ledger: consultant payments', () => L(u, W('kind', '==', 'cpayout'))],
  ['ledger: consultant To pay changes', () => L(u, W('kind', '==', 'cadjust'))],
  ['ledger: petty top-ups', () => L(u, W('kind', '==', 'petty'))],
  ['ledger: petty spends', () => L(u, W('kind', '==', 'pettyspend'))],
  ['payments by date', () => list(u, O('payments'), W('date', '>=', '2026-07-01'), W('date', '<=', '2026-12-31'))],
  ['vendors', () => list(u, O('vendors'))],
  ['treatments by date', () => list(u, O('treatments'), W('date', '>=', '2026-07-01'), W('date', '<=', '2026-12-31'))],
  ['treatments with consultant fee', () => list(u, O('treatments'), W('consultantFee', '>', 0))],
  ['tallies by date', () => list(u, O('tallies'), W('date', '>=', '2026-04-01'), W('date', '<=', '2027-03-31'))],
  ['category list', () => get(u, O('clinicMeta/accounts'))],
  ['doctors', () => list(u, O('doctors'))],
  ['audit log: tallies', () => list(u, O('auditLog'), W('coll', '==', 'tallies'))],
  ['audit log: other ledger kinds', () => list(u, O('auditLog'), W('coll', '==', 'ledger'), W('data.kind', 'in', OTHER_KINDS))],
  ['audit log: expenses by category', () => list(u, O('auditLog'), W('coll', '==', 'ledger'), W('data.kind', '==', 'expense'), W('data.category', 'in', CATS))],
];
for (const [n, f] of accountsQueries('acc')) allow(G, 'Accounts-only user, ' + n, f);
for (const [n, f] of accountsQueries('mgracc')) if (n.startsWith('ledger') || n.startsWith('audit')) allow(G, 'Manager with Accounts, ' + n, f);
for (const [n, f] of accountsQueries('super')) allow(G, 'support-approved Super Admin, ' + n, f, supportOn);
known(G, 'Accounts-only user, appointments of the month (Consultants tab)', () => list('acc', O('appointments'), W('date', '>=', '2026-12-01'), W('date', '<=', '2026-12-31')));
for (const u of ['acc', 'mgracc', 'chief']) {
  deny(G, `${u} cannot read a salary entry`, () => get(u, O('ledger/s1')));
  deny(G, `${u} cannot query salary entries`, () => L(u, W('kind', '==', 'expense'), W('category', '==', 'Staff salary')));
}
deny(G, 'Accounts-only user cannot read the whole ledger', () => L('acc'));
deny(G, 'Accounts-only user cannot read a deleted salary copy', () => get('acc', O('auditLog/del-ledger-z-1')));
deny(G, 'Accounts-only user cannot list the whole audit log', () => list('acc', O('auditLog')));
deny(G, 'support cannot read a salary entry', () => get('super', O('ledger/s1')), supportOn);
deny(G, 'support cannot read a deleted salary copy', () => get('super', O('auditLog/del-ledger-z-1')), supportOn);
allow(G, 'chief (no Accounts): consultant payments', () => L('chief', W('kind', '==', 'cpayout')));
allow(G, 'chief (no Accounts): expenses by category', () => L('chief', W('kind', '==', 'expense'), W('category', 'in', CATS)));
allow(G, 'a missing ledger id may be read by ledger readers', () => get('acc', O('ledger/cf-none')));
for (const u of ['am', 'owner']) {
  allow(G, `${u} reads the whole ledger`, () => L(u));
  allow(G, `${u} reads the whole audit log`, () => list(u, O('auditLog')));
  allow(G, `${u} reads a salary entry`, () => get(u, O('ledger/s1')));
}

G = 'Ledger writing';
const delWithAudit = (u, id, data, aid) => batch(u, [['set', O('auditLog/' + (aid || `del-ledger-${id}-${data.at || 0}`)), { coll: 'ledger', docId: id, action: 'delete', data, by: email(u), at: NOW }], ['delete', O('ledger/' + id)]]);
allow(G, 'Accounts adds an expense', () => add('acc', O('ledger'), exp({ at: NOW })));
allow(G, 'Accounts edits an expense', () => upd('acc', O('ledger/e1'), { paid: true, mode: 'upi' }));
deny(G, 'Accounts cannot add a salary entry', () => add('acc', O('ledger'), salary({ at: NOW })));
deny(G, 'Accounts cannot turn an expense into salary', () => upd('acc', O('ledger/e1'), { category: 'Staff salary' }));
deny(G, 'Accounts cannot edit a salary entry', () => upd('acc', O('ledger/s1'), { amount: 1 }));
deny(G, 'tally-only cannot add an expense', () => add('tal', O('ledger'), exp({})));
allow(G, 'expense delete with its audit copy', () => delWithAudit('acc', 'e1', exp({})));
deny(G, 'expense delete without audit copy', () => del('acc', O('ledger/e1')));
deny(G, 'expense delete with audit copy under another id', () => delWithAudit('acc', 'e1', exp({}), 'del-ledger-e1'));
deny(G, 'audit copy written in another name', () => set('acc', O('auditLog/n1'), { coll: 'ledger', data: exp({}), by: 'am@t.t', at: 1 }));
deny(G, 'audit log cannot be changed', () => upd('am', O('auditLog/del-ledger-q-1'), { at: 2 }));
deny(G, 'audit log cannot be deleted', () => del('am', O('auditLog/del-ledger-q-1')));
for (const u of ['am', 'owner']) {
  allow(G, `${u} pays a cash salary (entry + cash copy)`, () => batch(u, [['set', O('ledger/s9'), salary({ at: 222 })], ['set', O('ledger/co-s9'), mirror('s9')]]));
  allow(G, `${u} pays a UPI salary (no copy)`, () => set(u, O('ledger/s8'), salary({ mode: 'upi' })));
}
allow(G, 'bulk-imported cash salary (no paidDate) with copy', () => { const x = { kind: 'expense', category: 'Staff salary', amount: 7000, date: D, note: '', mode: 'cash', paid: true, at: 222, by: 'am@t.t', imported: true };
  return batch('am', [['set', O('ledger/imp'), x], ['set', O('ledger/co-imp'), mirror('imp')]]); });
allow(G, 'mark an imported salary paid in cash (with copy)', () => batch('am', [['update', O('ledger/s4'), { paid: true, mode: 'cash', paidDate: D, paidAt: NOW }], ['set', O('ledger/co-s4'), mirror('s4', { at: 225 })]]));
allow(G, 'backfill: copy for an old cash salary', () => set('am', O('ledger/co-s3'), mirror('s3', { at: 224 })));
deny(G, 'copy with a different amount', () => batch('am', [['set', O('ledger/s9'), salary({})], ['set', O('ledger/co-s9'), mirror('s9', { amount: 1 })]]));
deny(G, 'copy carrying a staff name', () => set('am', O('ledger/co-s3'), mirror('s3', { staffName: 'x' })));
deny(G, 'copy under the wrong id', () => set('am', O('ledger/co-zz'), mirror('s3')));
deny(G, 'copy for a UPI salary', () => set('am', O('ledger/co-s2'), mirror('s2')));
deny(G, 'copy with no salary entry', () => set('am', O('ledger/co-none'), mirror('none')));
deny(G, 'Accounts user cannot write a cash copy', () => set('acc', O('ledger/co-s3'), mirror('s3', { at: 224 })));
allow(G, 'salary delete with copy and audit (admin)', () => batch('am', [['set', O('auditLog/del-ledger-s1-222'), { coll: 'ledger', docId: 's1', action: 'delete', data: salary({}), by: 'am@t.t', at: NOW }], ['delete', O('ledger/s1')], ['delete', O('ledger/co-s1')]]));
deny(G, 'salary delete leaving its cash copy', () => delWithAudit('am', 's1', salary({})));
deny(G, 'cash copy deleted on its own', () => del('am', O('ledger/co-s1')));
allow(G, 'orphan cash copy may be removed', () => del('am', O('ledger/co-gone')), { [O('ledger/co-gone')]: mirror('gone') });
deny(G, 'Accounts cannot delete a salary entry', () => delWithAudit('acc', 's2', salary({ mode: 'upi', at: 223 })));
const spend = o => ({ kind: 'pettyspend', amount: 10, date: D, mode: 'cash', at: NOW, ...o });
allow(G, 'petty user records a spend', () => add('petty', O('ledger'), spend({})));
deny(G, 'petty user cannot edit a petty entry', () => upd('petty', O('ledger/ps1'), { amount: 1 }));
deny(G, 'petty user cannot delete a petty entry', () => delWithAudit('petty', 'ps1', { kind: 'pettyspend', amount: 50, date: D, mode: 'cash', at: 8 }));
allow(G, 'admin deletes a petty entry with audit', () => delWithAudit('am', 'ps1', { kind: 'pettyspend', amount: 50, date: D, mode: 'cash', at: 8 }));
const CF = exp({ category: 'Consultant fees', appointmentId: 'a2', doctorId: 'd1', mode: '', at: 5 });
allow(G, 'chief records a consultant cost cf-<visit>', () => set('chief', O('ledger/cf-a2'), CF));
allow(G, 'chief clears the consultant cost (with audit)', () => delWithAudit('chief', 'cf-a2', CF), { [O('ledger/cf-a2')]: CF });
deny(G, 'billing-only cannot take petty money without a payment', () => set('billonly', O('ledger/chg-none'), { kind: 'pettyspend', change: true, paymentId: 'none', date: D, mode: 'cash', amount: 5, at: 1 }));

G = 'Daily tally';
const tally = (o, u = 'tal') => ({ date: D, lines: [{ mode: 'cash', expected: 100, checked: true }], cashIn: 100, ackBy: u, ackName: u, ackAt: NOW, at: NOW, by: u + '@t.t', ...o });
for (const u of ['tal', 'front', 'acc']) allow(G, `${u} saves a new tally`, () => set(u, O('tallies/' + D), tally({}, u)));
deny(G, 'a tally cannot be acknowledged in another name', () => set('tal', O('tallies/' + D), tally({}, 'front')));
deny(G, 'a tally without an acknowledgement is refused', () => set('tal', O('tallies/' + D), { date: D, counted: 100, at: NOW, by: 'tal@t.t' }));
deny(G, 're-save acknowledged in another name', () => set('tal', O('tallies/2026-12-09'), tally({ date: '2026-12-09', history: [{ at: NOW, by: 'tal@t.t', prev: {} }] }, 'acc')));
allow(G, 're-save keeps what it was before (history grows)', () => set('tal', O('tallies/2026-12-09'), tally({ date: '2026-12-09', history: [{ at: NOW, by: 'tal@t.t', prev: { counted: 100 } }] })));
deny(G, 're-save without growing history', () => set('tal', O('tallies/2026-12-09'), tally({ date: '2026-12-09' })));
deny(G, 'tally-only cannot delete a tally', () => del('tal', O('tallies/2026-12-09')));
allow(G, 'Accounts deletes a tally with audit copy', () => batch('acc', [['set', O('auditLog/del-tallies-2026-12-09-1'), { coll: 'tallies', docId: '2026-12-09', action: 'delete', data: { date: '2026-12-09' }, by: 'acc@t.t', at: NOW }], ['delete', O('tallies/2026-12-09')]]));
deny(G, 'employee without rights cannot save a tally', () => set('emp', O('tallies/' + D), tally({})));

/* ---------- 6. clinic flows: booking -> chair -> summary -> bill -> payment -> cancel ---------- */
G = 'Visit flow';
const counter = (u, f) => runTransaction(db(u), async tx => { const r = R(u, O('clinicMeta/counter')), s = await tx.get(r); tx.set(r, { [f]: ((s.data() || {})[f] || 0) + 1 }, { merge: true }); });
allow(G, 'front desk registers a patient', async () => { await counter('front', 'patient'); await add('front', O('patients'), { first: 'New', code: 'PT-3', keys: [], createdAt: NOW }); });
allow(G, 'front desk books a visit', () => add('front', O('appointments'), appt({ status: 'scheduled', reason: '' })));
allow(G, 'check in (waiting)', () => upd('front', O('appointments/a2'), { status: 'waiting', checkedInAt: NOW }));
allow(G, 'call in to chair', () => upd('front', O('appointments/a2'), { status: 'engaged', engagedAt: NOW }));
allow(G, 'doctor adds a treatment', () => add('doc', O('treatments'), trt({ appointmentId: 'a2' })));
allow(G, 'doctor sends the visit to billing', () => upd('doc', O('appointments/a2'), { status: 'billing', summarizedAt: NOW, summaryPending: false, summary: { notes: 'n', by: 'doc@t.t', at: NOW } }));
const newBill = o => bill({ billNo: 'B-00002', appointmentId: 'a2', items: [item('t2', 1000)], subtotal: 1000, total: 1000, createdBy: 'front@t.t', ...o });
for (const status of ['ack', 'draft']) allow(G, `generate a ${status} bill for the visit`, async () => {
  await counter('front', 'bill');
  await batch('front', [['set', O('bills/b2'), newBill({ status })]].concat(status === 'ack' ? [['update', O('treatments/t2'), { billId: 'b2' }]] : [], [['update', O('appointments/a2'), { billId: 'b2' }]]));
});
deny(G, 'new bill with money already "paid" on it', () => batch('front', [['set', O('bills/b2'), newBill({ paid: 100 })], ['update', O('appointments/a2'), { billId: 'b2' }]]));
deny(G, 'new bill whose total does not add up', () => batch('front', [['set', O('bills/b2'), newBill({ total: 1 })], ['update', O('appointments/a2'), { billId: 'b2' }]]));
deny(G, 'new bill that already names a payment (lastPay)', () => batch('front', [['set', O('bills/b2'), newBill({ lastPay: 'y1' })], ['update', O('appointments/a2'), { billId: 'b2' }]]));
deny(G, 'editing a draft may not change lastPay', () => upd('front', O('bills/bd'), { lastPay: 'zz' }), { [O('bills/bd')]: bill({ status: 'draft' }) });
allow(G, 'editing a draft is fine', () => upd('front', O('bills/bd'), { items: [item('t0', 300)], subtotal: 300, total: 300 }), { [O('bills/bd')]: bill({ status: 'draft' }) });
deny(G, 'new bill for a visit without linking the visit', () => set('front', O('bills/b2'), newBill({})));
allow(G, 'complete the visit', () => upd('front', O('appointments/a1'), { status: 'completed', completedAt: NOW, billed: true }));

G = 'Additional bill for a visit (batch B round 3)';
const second = o => newBill({ appointmentId: 'a1', items: [item('t3', 200)], subtotal: 200, total: 200, ...o });
for (const status of ['ack', 'draft']) allow(G, `second ${status} bill: same patient, first bill live, visit unchanged`, () => batch('front',
  [['set', O('bills/b2'), second({ status })]].concat(status === 'ack' ? [['update', O('treatments/t3'), { billId: 'b2' }]] : [])));
deny(G, 'second bill for a different patient', () => batch('front', [['set', O('bills/b2'), second({ patientId: 'p2', items: [item('t4', 200)] })], ['update', O('treatments/t4'), { billId: 'b2' }]]));
deny(G, "second bill on another patient's visit", () => set('front', O('bills/b2'), second({ status: 'draft' })), { [O('appointments/a1')]: appt({ billId: 'b1', patientId: 'p2' }) });
deny(G, 'second bill when the first bill is cancelled', () => set('front', O('bills/b2'), second({ appointmentId: 'a4', status: 'draft' })));
deny(G, 'second bill when the first bill is missing', () => set('front', O('bills/b2'), second({ appointmentId: 'a6', status: 'draft' })));
deny(G, 'second bill that moves the visit off its live bill', () => batch('front', [['set', O('bills/b2'), second({ status: 'draft' })], ['update', O('appointments/a1'), { billId: 'b2' }]]));
allow(G, 'replacement bill after the first is cancelled (visit moves to it)', () => batch('front', [['set', O('bills/b2'), second({ appointmentId: 'a4', items: [item('t5', 200)] })], ['update', O('treatments/t5'), { billId: 'b2' }], ['update', O('appointments/a4'), { billId: 'b2' }]]));

G = 'Payments';
const pay = (billId, amount, o) => ({ patientId: 'p1', patientName: 'Meena', billId, billNo: 'B-00001', kind: 'payment', date: D, amount, mode: 'upi', receiptNo: 'R-2', createdAt: NOW, by: 'front@t.t', ...o });
const payOps = (billId, amount, paid, status, extra = {}, pid = 'y2') => [['set', O('payments/' + pid), pay(billId, amount, extra)], ['update', O('bills/' + billId), { paid, status, lastPay: pid }]];
allow(G, 'part payment', async () => { await counter('front', 'receipt'); await batch('front', payOps('b0', 200, 200, 'partly')); });
allow(G, 'full payment', () => batch('front', payOps('b0', 500, 500, 'paid')));
allow(G, 'second payment on a part-paid bill', () => batch('front', payOps('b1', 3500, 4500, 'paid')));
deny(G, 'billing can no longer book a change spend in petty cash', () => batch('billonly', [...payOps('b0', 500, 500, 'paid', { mode: 'cash', cash: { petty: 500 } }),
  ['set', O('ledger/chg-y2'), { kind: 'pettyspend', change: true, paymentId: 'y2', date: D, mode: 'cash', amount: 500, note: '', by: 'billonly@t.t', at: NOW }]]));
deny(G, 'chief with billing cannot book a change spend either', () => batch('chiefbill', [...payOps('b0', 500, 500, 'paid', { mode: 'cash' }),
  ['set', O('ledger/chg-y2'), { kind: 'pettyspend', change: true, paymentId: 'y2', date: D, mode: 'cash', amount: 500, by: 'chiefbill@t.t', at: NOW }]]));
const TOT = 10.1 * 3;    // 30.299999999999997
const paise = (paid, status) => ({ [O('bills/bp')]: bill({ items: [item('tp', TOT)], subtotal: TOT, total: TOT, paid, status }) });
allow(G, 'paise: part payment 10.10', () => batch('front', payOps('bp', 10.1, 10.1, 'partly')), paise(0, 'ack'));
allow(G, 'paise: settling payment lands exactly on the total', () => batch('front', payOps('bp', 20.2, TOT, 'paid')), paise(10.1, 'partly'));
allow(G, 'paise: float residue within a paisa is accepted', () => batch('front', payOps('bp', 0.2, 0.3, 'partly')), paise(0.1, 'partly'));
deny(G, 'payment whose bill paid does not move', () => batch('front', payOps('b0', 200, 0, 'partly')));
deny(G, 'payment whose bill paid moves by another amount', () => batch('front', payOps('b0', 200, 500, 'paid')));
deny(G, 'payment above the total', () => batch('front', payOps('b0', 600, 600, 'paid')));
deny(G, 'payment without updating the bill', () => set('front', O('payments/y2'), pay('b0', 100)));
deny(G, 'bill paid raised without a payment', () => upd('front', O('bills/b0'), { paid: 500, status: 'paid', lastPay: 'none' }));
deny(G, 'lastPay changed outside a payment', () => upd('front', O('bills/b0'), { lastPay: 'zz' }));
deny(G, 'payment by someone without Billing', () => batch('doc', payOps('b0', 500, 500, 'paid')));
deny(G, 'payment cannot be deleted', () => del('am', O('payments/y1')));
deny(G, 'bill cannot be deleted', () => del('am', O('bills/b0')));

G = 'Cancel payment / bill, reopen, edit';
const h = (change, reason) => ({ at: NOW, by: 'x', change, ...(reason === undefined ? {} : { reason }) });
const cancelPay = (u, { reason = 'wrong', audit = true } = {}) => batch(u, [
  ['set', O('payments/rv'), { patientId: 'p1', patientName: 'Meena', appointmentId: 'a1', billId: 'b1', billNo: 'B-00001', kind: 'reversal', reverses: 'y1', date: D, amount: -1000, mode: 'cash', receiptNo: 'R-1-C', createdAt: NOW, by: email(u) }],
  ['update', O('payments/y1'), { reversedBy: 'rv', history: [h('cancelled', reason)] }],
  ['update', O('bills/b1'), { paid: 0, status: 'ack', lastPay: 'rv', history: [{ at: 1, change: 'created' }, h('payment cancelled', reason)] }],
  ...(audit ? [['set', O('auditLog/del-ledger-chg-y1'), { coll: 'ledger', docId: 'chg-y1', action: 'delete', data: { kind: 'pettyspend', change: true, paymentId: 'y1', amount: 500 }, by: email(u), at: NOW }]] : []),
  ['delete', O('ledger/chg-y1')]]);
for (const u of ['editor', 'am', 'chiefbill']) allow(G, `${u} cancels a payment (reversal + petty change returned)`, () => cancelPay(u));
deny(G, 'billing without "Edit / cancel bills" cannot cancel a payment', () => cancelPay('billonly'));
deny(G, 'cancel payment without a reason', () => cancelPay('editor', { reason: '' }));
deny(G, 'cancel payment removing petty change without audit copy', () => cancelPay('editor', { audit: false }));
allow(G, 'money audit note', () => add('editor', O('audit'), { at: NOW, by: 'editor@t.t', type: 'payment', reason: 'x' }));
const cancel = (reason) => ({ status: 'cancelled', cancel: { reason, by: 'x', at: NOW, payments: 'none' }, history: [{ at: 1, change: 'created' }, h('cancelled', reason)] });
allow(G, 'money editor cancels an unpaid bill with a reason', () => upd('editor', O('bills/b0'), cancel('mistake')));
deny(G, 'cancel a bill without a reason', () => upd('editor', O('bills/b0'), cancel('')));
deny(G, 'billing-only cannot cancel a part-paid bill', () => upd('billonly', O('bills/b1'), cancel('x')));
const reopen = (reason) => ({ status: 'draft', history: [{ at: 1, change: 'created' }, h('reopened', reason)] });
allow(G, 'money editor reopens with a reason', () => upd('editor', O('bills/b0'), reopen('fix')));
deny(G, 'reopen without a reason', () => upd('editor', O('bills/b0'), reopen()));
deny(G, 'billing-only cannot reopen', () => upd('billonly', O('bills/b0'), reopen('fix')));
deny(G, 'history cannot be shortened', () => upd('editor', O('bills/b0'), { history: [] }));
const editOps2 = u => [['update', O('bills/b0'), { items: [item('t0', 400)], date: D, status: 'ack', subtotal: 400, discount: 0, total: 400, history: [{ at: 1, change: 'created' }, h('edited', 'price')] }],
  ['update', O('treatments/t0'), { cost: 400, discount: 0 }]];
allow(G, 'money editor edits an unpaid bill (bill + treatment together)', () => batch('editor', editOps2('editor')));
deny(G, 'billing-only cannot edit an issued bill', () => batch('billonly', editOps2('billonly')));
deny(G, 'billing-only cannot change a treatment charge (Doctors only)', () => upd('billonly', O('treatments/t2'), { cost: 1 }), { 'orgs/abbi': { trtByFront: false } });
deny(G, 'charge of a billed treatment is locked', () => upd('doc', O('treatments/t1'), { cost: 1 }));

G = 'Appointments';
allow(G, 'billed visit: status changes are fine', () => upd('front', O('appointments/a1'), { status: 'completed' }));
deny(G, 'clear the billId of a live bill', () => upd('front', O('appointments/a1'), { billId: '' }));
deny(G, 'point the visit at another bill', () => upd('am', O('appointments/a1'), { billId: 'b0' }));
allow(G, 'after the bill is cancelled the billId may change', () => upd('front', O('appointments/a4'), { billId: '' }));
deny(G, 'front desk cannot delete a visit', () => del('front', O('appointments/a2')));
allow(G, 'admin deletes a visit', () => del('am', O('appointments/a2')));

G = 'Chief doctor without Accounts: what the Consultants page reads';
for (const [n, fn] of [['category list', () => get('chief', O('clinicMeta/accounts'))], ['consultant payments', () => list('chief', O('ledger'), where('kind', '==', 'cpayout'))],
  ['petty top-ups', () => list('chief', O('ledger'), where('kind', '==', 'petty'))], ['petty spends', () => list('chief', O('ledger'), where('kind', '==', 'pettyspend'))],
  ['other ledger kinds', () => list('chief', O('ledger'), where('kind', 'in', OTHER_KINDS))], ['expenses by category', () => list('chief', O('ledger'), where('kind', '==', 'expense'), where('category', 'in', CATS))],
  ['fee treatments', () => list('chief', O('treatments'), where('consultantFee', '>', 0))], ['month appointments', () => list('chief', O('appointments'), where('date', '>=', '2026-12-01'))]]) allow(G, 'chief: ' + n, fn);

G = 'Petty-only and reception (no Daily tally)';
for (const k of ['petty', 'pettyspend']) allow(G, `petty-only reads ${k} entries of the day`, () => list('petty', O('ledger'), where('kind', '==', k), where('date', '==', D)));
allow(G, 'petty-only tops up', () => add('petty', O('ledger'), { kind: 'petty', amount: 100, date: D, mode: 'cash', at: NOW }));
allow(G, 'petty-only records a spend', () => add('petty', O('ledger'), { kind: 'pettyspend', amount: 10, date: D, mode: 'cash', at: NOW }));
deny(G, 'petty-only cannot read today\'s payments', () => list('petty', O('payments'), where('date', '==', D)));
deny(G, 'petty-only cannot read tallies', () => list('petty', O('tallies'), where('date', '<=', D)));
deny(G, 'petty-only cannot read one tally', () => get('petty', O('tallies/2026-12-09')));
deny(G, 'petty-only cannot save a tally', () => set('petty', O('tallies/' + D), { date: D, counted: 1, at: NOW, by: 'petty@t.t' }));
deny(G, 'front desk without Daily tally cannot read tallies', () => list('billonly', O('tallies'), where('date', '<=', D)));
deny(G, 'front desk without Daily tally cannot save a tally', () => set('billonly', O('tallies/' + D), { date: D, counted: 1, at: NOW, by: 'billonly@t.t' }));

/* ---------- tally passwords and the petty cash tally ---------- */
G = 'Tally password';
const pin = (o) => ({ salt: 'c2FsdA==', hash: 'aGFzaA==', iter: 100000, at: NOW, ...o });
const PIN = u => ({ [O('tallyPins/' + u)]: pin() });
for (const u of ['tal', 'acc', 'petty', 'am']) allow(G, `${u} sets their own tally password`, () => set(u, O('tallyPins/' + u), pin()));
allow(G, 'reads their own (none yet)', () => get('tal', O('tallyPins/tal')));
allow(G, 'reads their own', () => get('tal', O('tallyPins/tal')), PIN('tal'));
allow(G, 'changes their own', () => set('tal', O('tallyPins/tal'), pin({ hash: 'bmV3' })), PIN('tal'));
deny(G, 'cannot read another\'s', () => get('front', O('tallyPins/tal')), PIN('tal'));
deny(G, 'the Account Manager cannot read another\'s', () => get('am', O('tallyPins/tal')), PIN('tal'));
deny(G, 'nobody lists them', () => list('am', O('tallyPins')), PIN('tal'));
deny(G, 'cannot set another\'s', () => set('front', O('tallyPins/tal'), pin()));
deny(G, 'the Account Manager cannot set another\'s', () => set('am', O('tallyPins/tal'), pin()), PIN('tal'));
deny(G, 'no extra fields (never the password itself)', () => set('tal', O('tallyPins/tal'), pin({ password: 'secret1' })));
deny(G, 'someone without tally, accounts or petty cannot set one', () => set('emp', O('tallyPins/emp'), pin()));
allow(G, 'the Account Manager resets (deletes) one', () => del('am', O('tallyPins/tal')), PIN('tal'));
allow(G, 'the Owner resets one', () => del('owner', O('tallyPins/tal')), PIN('tal'));
deny(G, 'the person cannot delete their own', () => del('tal', O('tallyPins/tal')), PIN('tal'));
deny(G, 'accounts cannot delete another\'s', () => del('acc', O('tallyPins/tal')), PIN('tal'));

G = 'Petty cash tally and entries';
const ptAck = (u, o) => ({ kind: 'petty', opening: true, amount: 0, tally: true, date: D, mode: 'cash', counted: 370, open: 0, topups: 500, spent: 130, ackBy: u, ackName: u, ackAt: NOW, at: NOW, by: u + '@t.t', ...o });
allow(G, 'petty-only tops up', () => add('petty', O('ledger'), { kind: 'petty', amount: 500, date: D, mode: 'cash', source: 'drawer', note: '', at: NOW }));
allow(G, 'petty-only spends, with what and a note', () => add('petty', O('ledger'), { kind: 'pettyspend', amount: 130, date: D, mode: 'cash', note: 'Milk', memo: 'two packets', at: NOW }));
allow(G, 'petty-only acknowledges the petty tally', () => add('petty', O('ledger'), ptAck('petty')));
deny(G, 'petty tally in another name', () => add('petty', O('ledger'), ptAck('front')));
deny(G, 'the Account Manager cannot acknowledge in another name', () => add('am', O('ledger'), ptAck('petty')));
deny(G, 'petty tally without an acknowledgement', () => add('petty', O('ledger'), { kind: 'petty', amount: 0, tally: true, date: D, mode: 'cash', counted: 370, at: NOW }));
deny(G, 'petty-only cannot correct the cash in purse', () => add('petty', O('ledger'), { kind: 'petty', amount: 100, fix: true, counted: 100, date: D, mode: 'cash', at: NOW }));
allow(G, 'the Account Manager corrects the cash in purse', () => add('am', O('ledger'), { kind: 'petty', opening: true, amount: 100, fix: true, counted: 100, date: D, mode: 'cash', at: NOW }));
deny(G, 'an acknowledgement cannot be re-signed', () => upd('am', O('ledger/pa1'), { ackBy: 'am' }), { [O('ledger/pa1')]: ptAck('petty') });
allow(G, 'the Account Manager still edits a petty entry', () => upd('am', O('ledger/ps1'), { amount: 40 }));
deny(G, 'petty-only cannot edit their tally', () => upd('petty', O('ledger/pa1'), { counted: 1 }), { [O('ledger/pa1')]: ptAck('petty') });

/* ---------- consultants: "To pay" changes and fee edits ---------- */
G = 'Consultant To pay and fees';
{
  const adj = { kind: 'cadjust', doctorId: 'd1', amount: -2400, from: 2400, to: 0, note: 'settled earlier', date: D, at: 31, by: 'acc@t.t' };
  const seeded = { [O('ledger/ad1')]: adj };
  const hist = (from, to) => ({ at: NOW, by: 'acc@t.t', from, to, why: 'agreed' });
  const fee = { consultantFee: 1400, billId: 'b1', appointmentId: 'a1', cost: 4500 };
  const billed = { [O('treatments/t1')]: trt(fee) };
  const had = { [O('treatments/t1')]: trt({ ...fee, feeHist: [hist(2000, 1400)] }) };
  const change = (u, to, extra = {}, h = [hist(1400, to)]) => () => upd(u, O('treatments/t1'), { consultantFee: to, feeHist: h, ...extra });
  for (const u of ['acc', 'mgracc', 'am', 'owner']) {
    allow(G, `${u} records a To pay change`, () => add(u, O('ledger'), adj));
    allow(G, `${u} undoes a To pay change (with audit)`, () => delWithAudit(u, 'ad1', adj), seeded);
    allow(G, `${u} changes the fee on a billed treatment`, change(u, 900), billed);
  }
  for (const u of ['petty', 'front', 'chief', 'doc', 'tal', 'rep', 'emp', 'billonly', 'out']) {
    deny(G, `${u} cannot record a To pay change`, () => add(u, O('ledger'), adj));
    deny(G, `${u} cannot undo a To pay change`, () => delWithAudit(u, 'ad1', adj), seeded);
    deny(G, `${u} cannot change the fee on a billed treatment`, change(u, 900), billed);
  }
  allow(G, 'chief (no Accounts) reads the To pay changes', () => L('chief', W('kind', '==', 'cadjust')));
  deny(G, 'front desk cannot read the To pay changes', () => L('front', W('kind', '==', 'cadjust')));
  deny(G, 'a To pay change is not undone without its audit copy', () => del('acc', O('ledger/ad1')), seeded);
  allow(G, 'Accounts removes a fee (0)', change('acc', 0), billed);
  allow(G, 'Accounts changes a fee that already has history (arrayUnion adds one)', change('acc', 900, {}, [hist(2000, 1400), hist(1400, 900)]), had);
  deny(G, 'the fee history cannot be replaced', change('acc', 900, {}, [hist(1, 2), hist(1400, 900)]), had);
  deny(G, 'the fee history must grow', change('acc', 900, {}, [hist(1400, 900)]), had);
  deny(G, 'a history line without a fee change', () => upd('acc', O('treatments/t1'), { feeHist: [hist(1400, 900)] }), billed);
  deny(G, 'a second history line without a fee change', () => upd('acc', O('treatments/t1'), { feeHist: [hist(2000, 1400), hist(1400, 900)] }), had);
  deny(G, 'a history line with the fee written unchanged', change('acc', 1400), billed);
  deny(G, 'two history lines in one fee change', change('acc', 900, {}, [hist(1400, 1000), hist(1000, 900)]), billed);
  deny(G, 'a fee change without history', () => upd('acc', O('treatments/t1'), { consultantFee: 900 }), billed);
  deny(G, 'a fee cannot be negative', change('acc', -1), billed);
  deny(G, 'a fee must be a number', change('acc', '900'), billed);
  deny(G, 'Accounts cannot change the charge in the same write', change('acc', 900, { cost: 1 }), billed);
  deny(G, 'Accounts cannot change the status in the same write', change('acc', 900, { status: 'planned' }), billed);
  deny(G, 'Accounts cannot take the treatment off its bill', change('acc', 900, { billId: '' }), billed);
  deny(G, 'Accounts cannot change a charge at all', () => upd('acc', O('treatments/t2'), { cost: 1 }));
  allow(G, 'Accounts edits a visit cost', () => upd('acc', O('ledger/cf-a2'), { amount: 100, history: [{ at: NOW }] }), { [O('ledger/cf-a2')]: CF });
}

/* ---------- run ---------- */
/* ---------- who adds treatments & medicines (orgs/{o}.trtByFront) ---------- */
G = 'Who adds treatments and medicines';
{
  const DOCS_ONLY = { 'orgs/abbi': { trtByFront: false } }, FRONT = { 'orgs/abbi': { trtByFront: true } };
  const med = trt({ appointmentId: 'a2', kind: 'medicine', typeName: 'Amox', qty: 6, unitPrice: 8, cost: 48 });
  const as = (by) => ({ uid: 'emp', name: 'Emp', date: D, patientId: 'p1', patientName: 'Meena', appointmentId: 'a2', treatmentId: 't2', typeId: 'ty', typeName: 'RCT', doctorId: 'd1', approverUid: '', note: '', status: 'pending', addedBy: by + '@t.t', addedByName: by, at: NOW, history: [] });
  const note = { summaryPending: false, summary: { notes: 'n', by: 'billonly@t.t', at: NOW }, noTr: false, noMed: false, noCost: false };
  for (const [label, x] of [['default', {}], ['front allowed', FRONT]]) {
    for (const u of ['front', 'billonly']) {
      allow(G, `${label}: ${u} adds a treatment`, () => add(u, O('treatments'), trt({ appointmentId: 'a2' })), x);
      allow(G, `${label}: ${u} adds a medicine`, () => add(u, O('treatments'), med), x);
      allow(G, `${label}: ${u} edits a treatment`, () => upd(u, O('treatments/t2'), { cost: 900, tooth: '16', status: 'progress' }), x);
      allow(G, `${label}: ${u} deletes an unbilled treatment`, () => del(u, O('treatments/t2')), x);
      allow(G, `${label}: ${u} records an assistant`, () => set(u, O('assists/t-t2-emp'), as(u)), x);
      allow(G, `${label}: ${u} lists a visit's assists`, () => list(u, O('assists'), where('appointmentId', '==', 'a2')), x);
      deny(G, `${label}: ${u} cannot change a billed charge`, () => upd(u, O('treatments/t1'), { cost: 1 }), x);
      deny(G, `${label}: ${u} cannot delete a billed treatment`, () => del(u, O('treatments/t1')), x);
    }
    allow(G, `${label}: billing-only saves the visit summary`, () => upd('billonly', O('appointments/a2'), note), x);
    deny(G, `${label}: billing-only cannot move a visit`, () => upd('billonly', O('appointments/a2'), { time: '11:00' }), x);
  }
  for (const u of ['front', 'billonly']) {
    deny(G, `doctors only: ${u} cannot add a treatment`, () => add(u, O('treatments'), trt({ appointmentId: 'a2' })), DOCS_ONLY);
    deny(G, `doctors only: ${u} cannot add a medicine`, () => add(u, O('treatments'), med), DOCS_ONLY);
    deny(G, `doctors only: ${u} cannot edit a treatment`, () => upd(u, O('treatments/t2'), { cost: 900 }), DOCS_ONLY);
    deny(G, `doctors only: ${u} cannot delete a treatment`, () => del(u, O('treatments/t2')), DOCS_ONLY);
    deny(G, `doctors only: ${u} cannot record someone's assist`, () => set(u, O('assists/t-t2-emp'), as(u)), DOCS_ONLY);
  }
  deny(G, 'doctors only: billing cannot change a medicine quantity', () => upd('billonly', O('treatments/t2'), { qty: 2, unitPrice: 8, cost: 16 }), { ...DOCS_ONLY, [O('treatments/t2')]: med });
  deny(G, 'doctors only: billing-only cannot save the visit summary', () => upd('billonly', O('appointments/a2'), note), DOCS_ONLY);
  allow(G, 'doctors only: front desk closes the appointment', () => upd('front', O('appointments/a2'), { status: 'billing', summarizedAt: NOW }), DOCS_ONLY);
  allow(G, 'doctors only: front desk bills an existing treatment', () => batch('front', [['set', O('bills/b2'), bill({ appointmentId: 'a2', items: [item('t2', 1000)], subtotal: 1000, total: 1000, createdBy: 'front@t.t', createdAt: NOW })], ['update', O('treatments/t2'), { billId: 'b2' }], ['update', O('appointments/a2'), { billId: 'b2' }]]), DOCS_ONLY);
  for (const [label, x] of [['default', {}], ['doctors only', DOCS_ONLY]]) {
    allow(G, `${label}: doctor adds a treatment`, () => add('doc', O('treatments'), trt({ appointmentId: 'a2' })), x);
    allow(G, `${label}: doctor adds a medicine`, () => add('doc', O('treatments'), med), x);
    allow(G, `${label}: doctor edits a treatment`, () => upd('doc', O('treatments/t2'), { cost: 900 }), x);
    deny(G, `${label}: doctor cannot change a billed charge`, () => upd('doc', O('treatments/t1'), { cost: 1 }), x);
    for (const u of ['emp', 'acc', 'tal', 'rep', 'petty', 'out']) {
      deny(G, `${label}: ${u} (no billing, no treatments) cannot add a treatment`, () => add(u, O('treatments'), trt({})), x);
      deny(G, `${label}: ${u} cannot edit a treatment`, () => upd(u, O('treatments/t2'), { cost: 1 }), x);
    }
  }
  allow(G, 'Account Manager chooses Doctors only', () => upd('am', 'orgs/abbi', { trtByFront: false }));
  allow(G, 'Owner switches it back', () => upd('owner', 'orgs/abbi', { trtByFront: true }), DOCS_ONLY);
  deny(G, 'front desk cannot change it', () => upd('front', 'orgs/abbi', { trtByFront: true }), DOCS_ONLY);
  deny(G, 'doctor cannot change it', () => upd('doc', 'orgs/abbi', { trtByFront: false }));
  deny(G, 'Chief doctor cannot change it', () => upd('chief', 'orgs/abbi', { trtByFront: false }));
  deny(G, 'it must be true or false', () => upd('am', 'orgs/abbi', { trtByFront: 'no' }));
}

const results = [];
for (const t of T) {
  await env.clearFirestore();
  const seed = baseSeed();
  for (const [k, v] of Object.entries(t.extra || {})) seed[k] = k === 'orgs/abbi' ? { ...seed[k], ...v } : v;
  await env.withSecurityRulesDisabled(async ctx => {
    const s = ctx.firestore(), b = writeBatch(s);
    for (const [k, v] of Object.entries(seed)) b.set(doc(s, k), v);
    await b.commit();
  });
  let error = null;
  try { await (t.want === 'allow' ? assertSucceeds(t.fn()) : assertFails(t.fn())); }
  catch (e) { error = String((e && (e.message || e.code)) || e).split('\n').slice(0, 3).join(' ').slice(0, 400); }
  results.push({ ...t, error });
  process.stdout.write(error ? (t.known ? 'k' : 'F') : '.');
}
await env.cleanup();

console.log('\n\n=== Zenvora Loop rules tests ===\nrules: ' + rulesPath);
const groups = [...new Set(results.map(r => r.group))];
for (const g of groups) {
  const rs = results.filter(r => r.group === g && !r.known);
  console.log(`${rs.every(r => !r.error) ? 'PASS' : 'FAIL'}  ${g}: ${rs.filter(r => !r.error).length}/${rs.length}`);
}
const real = results.filter(r => !r.known), failed = real.filter(r => r.error);
if (failed.length) {
  console.log('\nFailures:');
  failed.forEach((r, i) => console.log(`${i + 1}. [${r.group}] ${r.name}\n   expected: ${r.want === 'allow' ? 'ALLOWED' : 'DENIED'}\n   got: ${r.error}`));
}
results.filter(r => r.known).forEach(r => console.log(`\nKNOWN ISSUE (older than this change, not counted): ${r.name}: ${r.error ? 'still refused' : 'now allowed'}`));
console.log(`\n${real.length - failed.length} passed, ${failed.length} failed, ${real.length} tests (${real.filter(r => r.want === 'allow').length} allow, ${real.filter(r => r.want === 'deny').length} deny)`);
process.exit(failed.length ? 1 : 0);

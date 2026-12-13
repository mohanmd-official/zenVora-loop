/* ================= Dental Clinic: how this feature plugs into core (see core/js/03-feature-registry.js) ================= */
ZL.add({
  id:'dental-clinic',
  flags:[['clinic', 'Clinic', 'patients, appointments, billing, accounts, reports']],
  api:{loadIncentives},                               // Payroll adds patient-assist incentives to pay
  views:{clinic:{render:renderClinic, tab:'#clinicTab', on:() => feat('clinic')}},     // every clinic member at least logs their Patient assists there
  // the Clinic entry in the left "Features" menu, with its pages
  menu:{view:'clinic', ordKey:'csec', on:() => feat('clinic'), href:k => '#/clinic/' + k, go:clGoSec,
    subs:() => CSECS.filter(x => x[2]()).map(([k, l]) => [k, l, CI[k]]),
    cur(){ const s = CSECS.filter(x => x[2]()); if (!s.some(x => x[0] === cl.sec)) cl.sec = s.length ? s[0][0] : ''; return cl.sec; }},
  // addresses: #/clinic/<page>[/<patient id>[/<tab>]] · #/clinic/reports/<kind> · #/clinic/accounts/<tab>
  route:{
    hash(v){
      if (v !== 'clinic') return null;
      let h = '#/clinic/' + (cl.sec || 'patients');
      if (cl.sec === 'patients' && cl.pid) h += '/' + cl.pid + (cl.ptab && cl.ptab !== 'profile' ? '/' + cl.ptab : '');
      if (cl.sec === 'reports') h += '/' + cl.rep.kind;
      if (cl.sec === 'accounts') h += '/' + cl.acc.tab;
      return h;
    },
    apply(p){
      if (p[0] !== 'clinic') return false;
      if (p[1] === 'attendance' && viewAllowed('attendance')){ setView('attendance'); return true; }    // old link: Attendance is its own tab now
      if (!viewAllowed('clinic')) return false;
      const sec = p[1] || 'patients'; cl.sec = sec;
      if (sec === 'reports' && p[2]) cl.rep.kind = p[2];
      if (sec === 'accounts' && p[2]) cl.acc.tab = p[2];
      setView('clinic');
      if (sec === 'patients'){ if (p[2]){ cl.ptab = p[3] || 'profile'; clOpenPatient(p[2]); } else if (cl.pid){ cl.pUnsub.forEach(u => { try { u(); } catch(_){} }); cl.pUnsub = []; cl.pid = null; cl.newP = false; renderClinic(); } }
      return true;
    },
  },
  onView(v, from){ if (v === 'home' && from !== 'home' && Date.now() - (window.__lastSync || 0) > 600000) clinicSync(true); },
  reset(){ cl.reset(); },
  start(){ setTimeout(() => clinicSync(), 1500); },
  // the Planning Board: organization reminders panel, and tasks that open a patient / an account page
  boardPanel:renderOrgRem,
  remHint:'Clinic reminders (follow-ups, documents, payments due, tallies)',
  // the kinds of clinic reminders the Account Manager can switch on / off one by one (Organization → Planning Board)
  remKinds:[['review', "Review calls · yesterday's patients", 'Each day, yesterday\'s patients are added to the Review calls column for a follow-up call', 'Patient reminders'],
    ['calls', 'Call-backs & older follow-ups', 'Missed visits to reschedule, follow-ups not yet called', 'Patient reminders'],
    ['notes', 'Notes to update', 'Visits still missing their treatment plan description', 'Patient reminders'],
    ['docs', 'Documents to upload', 'X-rays / OPGs not uploaded for treatments that need them', 'Patient reminders'],
    ['billing', 'Billing pending', "Visits waiting for payment, on the biller's own board", 'Patient reminders'],
    ['tally', 'Tally & month close', 'Daily tally not done, cash differences, close last month\'s accounts (also the banner on Accounts)', 'Accounts reminders'],
    ['money', 'Expenses & payments due', 'Rent, salaries, consultants, vendors and other commitments due (also the banner on Accounts)', 'Accounts reminders']],
  link:{ok:link => !!(link && orgCtx() && feat('clinic')), open:clOpenLink, label:'Open in Clinic →'},
  home:{
    load:clHomeLoad, reset:clHomeReset, quick:clQuick, click:clHomeClick,
    defaults:() => ['reminders', 'appts', 'clinicToday'],
    widgets:{
      reminders:{t:'Reminders', ic:'🔔', d:'Everything the clinic needs from you: summaries, documents, follow-ups, tallies', ok:() => isClinicUser() && remOn(), r:wReminders, size:'full'},
      appts:{t:"Today's appointments", ic:'📅', d:'Who is coming today and where they are in the queue', ok:() => isClinicUser() && !!(can('appointments') || can('treatments')), r:wAppts, size:'full'},
      clinicToday:{t:'Clinic today', ic:'💰', d:"Today's collections by mode and patients seen", ok:() => isClinicUser() && !!(can('billing') || can('reports')), r:wClinicToday},
    },
  },
  // Organization → People: what each person may do in the clinic
  // Clinic setup shows the Organization and People pages (for the Account Manager), instead of the top-bar Organization tab
  orgHost:{on:() => feat('clinic') && isOwner(), planner:true, render:() => renderClinic(),
    active:() => state.settings.view === 'clinic' && cl.sec === 'setup' && csOrgTab(cs.tab),
    open(sec){ Object.assign(cs, {tab:sec === 'people' ? 'people' : 'org', d:{}, q:'', dlg:null}); clGoSec('setup'); }},
  person:{order:10, sec:'Clinic access', loginOnly:true,   // its own section in the Add / Edit person pop-up, before Attendance
    addHtml:() => feat('clinic') ? clinicAccessHtml({role:'employee', perms:permsFromPreset('receptionist')}) : '',
    editHtml:m => noLogin(m) ? '' : clinicAccessHtml(m),
    read(where){
      const C = [...document.querySelectorAll((where === 'add' ? '#pAdd' : '#pEdit') + ' [data-cp]')];
      return C.length ? {perms:Object.fromEntries(C.map(c => [c.dataset.cp, c.checked]))} : {};
    },
    summary:m => feat('clinic') && !noLogin(m) ? (isAdminRole(m.role) ? 'Full access' : presetOf(m.perms).replace(' clinic', '')) : '',
    roleTags:m => feat('clinic') && !noLogin(m) ? `<span class="sub2">Clinic: ${esc(isAdminRole(m.role) ? 'full access' : presetOf(m.perms))}</span>` : '',
  },
});
// People → Add / Edit person → Clinic access: a preset ticks its areas; ticking an area by hand shows which preset (or Custom) it now is
document.addEventListener('click', e => { const b = e.target.closest('[data-cpre]'); if (!b) return; const f = b.closest('form'), p = permsFromPreset(b.dataset.cpre);
  f.querySelectorAll('[data-cp]').forEach(c => { if (!c.disabled) c.checked = !!p[c.dataset.cp]; }); cpSync(f); });
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-cp]')) cpSync(e.target.closest('form')); });

/* ================= Payroll: how this feature plugs into core (see core/js/03-feature-registry.js) ================= */
ZL.add({
  id:'payroll',
  flags:[['attendance', 'Attendance', 'check-in / check-out'], ['payroll', 'Payroll', 'salary & payable (needs Attendance)', 'attendance']],
  views:{attendance:{render:renderAttendance, tab:'#attTab', on:() => feat('attendance'), key:'5'}},
  onView(v, from){ if (v === 'attendance' && from !== 'attendance') { att.key = ''; att.acctsOrg = ''; att.wk = null; } },
  reset(){ attReset(); payBook.org = ''; payBook.map = {}; },
  start(){ payLoad(); },                          // Owner / Account Manager: moves old pay keys out of member documents
  roleChanged(){ attReset(); },
  supportView(){ if (!feat('attendance')) return null; att.mode = 'team'; return 'attendance'; },
  expose(z){ Object.defineProperty(z, 'att', {get:() => att}); Object.assign(z, {attSummary, sessionsOf}); },
  // what other features may use (Clinic → Accounts → Staff salary works from attendance)
  api:{attSummary, sessionsOf, attCol, attCfg, canManageAtt, canPayAtt, payLoad, payOn, titleOf, OFFS_PER_MONTH, SHORT_GRACE_MIN},
  home:{
    load:attHomeLoad, reset:attHomeReset, after(){ attTick(); },
    defaults:() => ['checkin', 'mark'],
    widgets:{
      checkin:{t:'Check in / out', ic:'⏱', d:'Your attendance timer and Check in / Check out button', ok:() => !!(attSelf() && feat('attendance')), r:wCheckin},
      regs:{t:'Attendance approvals', ic:'🗂', d:'Leave and regularization requests waiting for you', ok:() => !!(orgCtx() && !orgCtx().support && feat('attendance') && reqPendingN()), r:wRegs, size:'full', pin:true},
      mark:{t:'Mark attendance', ic:'🕘', d:'Check other staff in and out (attendance proxy)', ok:() => !!(orgCtx() && feat('attendance') && canMarkAtt()), r:wMark, size:'full', ensure:1},
    },
    click(e){ const pb = e.target.closest('#punchBtn'); if (pb){ punch(pb.dataset.t, pb); return true; } },
  },
  // Organization → People: work timing, Proxy attendance
  person:{sec:'Attendance',                          // its own section in the Add / Edit person pop-up
    addHtml:() => feat('attendance') ? `<div class="og-two">${wtFields('paW', attCfg(null))}</div>` : '',
    editHtml:m => feat('attendance') ? `<label class="og-sw"><span><b>Attendance required</b><span class="stat">Off: they don't check in and are never marked absent</span></span><input type="checkbox" id="peAttReq"${attRequired(m) ? ' checked' : ''}></label>
      ${noLogin(m) ? '' : `<label class="og-sw"><span><b>Proxy attendance</b><span class="stat">Can check others in and out, and raise their requests</span></span><input type="checkbox" id="peProxy"${m.attProxy ? ' checked' : ''}></label>`}
      <div class="og-two">${wtFields('peW', attCfg(m))}</div>` : '',
    read(where, role, m){
      if (where === 'add') return $('#paWS') && !isAdminRole(role) ? {att:wtRead('paW')} : {};
      const o = {}; if ($('#peAttReq')) o.attRequired = $('#peAttReq').checked; if ($('#peProxy')) o.attProxy = $('#peProxy').checked; if ($('#peWS')) o.att = wtRead('peW', (m || {}).att); return o;
    },
    titleTags:m => (m.attProxy && feat('attendance') ? ' <em class="rtag">Proxy attendance</em>' : '') + (feat('attendance') ? attRequired(m) ? `<span class="sub2">⏰ ${esc(shiftTxt(attCfg(m)))}</span>` : '<span class="sub2">Attendance not required</span>' : ''),
    managerHint:() => feat('attendance') ? "sees and corrects everyone's attendance" : '',
    employeeHint:() => feat('attendance') ? 'check-in' : '',
  },
});

/* daily tally: the day's expected total per payment mode. Each is checked against the purse / app / slip and ticked, then the day is
   acknowledged with the person's tally password (25-tally-password). Cash = cash received − cash expenses and payouts − cash moved
   to petty cash. Tallies saved before this (note counts and app amounts) keep showing their totals. */
const modeName = m => (PMODES.find(x => x[0] === m) || [0, 'Other'])[1];
// cash received as per an older, counted tally = closing count − opening − change brought in − cash added − patients' change paid from elsewhere + what was paid out
const tCollected = t => (+t.counted || 0) - (+t.opening || 0) - (+t.change || 0) - (+t.added || 0) - (+t.chPetty || 0) - (+t.chOther || 0) + (+t.cashExp || 0) + (+t.toPetty || 0) + (+t.out || 0);
/* a saved tally checked against the payments as they are NOW (payments added or changed later turn a "Tallied" day into a mismatch) */
function tFig(t, ps){
  const sum = f => r2(paidSum(ps.filter(f))), rc = Math.round(sum(x => x.mode === 'cash')), ru = sum(x => x.mode === 'upi'), ro = sum(x => x.mode !== 'cash' && x.mode !== 'upi');
  let tc = 0, tu = 0, to = 0;
  if (t && t.lines){ const got = f => r2(t.lines.filter(f).reduce((s, l) => s + (+l.expected || 0), 0)); tc = +t.cashIn || 0; tu = got(l => l.mode === 'upi'); to = got(l => l.mode !== 'cash' && l.mode !== 'upi'); }
  else if (t){ const g = t.digital || {}, ap = k => +(g[k] || {}).app || 0; tc = tCollected(t); tu = ap('upi'); to = ap('card') + ap('ccard') + ap('other') + ap('bank'); }
  return {rc, ru, ro, tc, tu, to, dc:tc - rc, dd:r2((tu - ru) + (to - ro)), ok:!!t && tc === rc && tu === ru && to === ro && (!!t.lines || t.manual !== false)};
}
function tallyBase(){
  const a = cl.acc, d = a.d, day = a.tday || todayKey, all = (d.tallies || []).slice().sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const done = all.find(t => t.date === day), tPay = d.tPay || [], cash = tPay.filter(x => x.mode === 'cash');
  // an old counted tally of a past day keeps what was paid out as saved, while it still fits; acknowledged ones are compared with today's records
  const kept = done && !done.lines && day < todayKey && tFig(done, tPay).ok ? done : null;
  const toPetty = kept ? +kept.toPetty || 0 : Math.round(paidSum((d.tPin || []).filter(x => x.source === 'drawer' && !x.opening)));   // petty cash top-ups taken out of the drawer
  const cashExp = kept ? +kept.cashExp || 0 : Math.round(paidSum((d.tExp || []).filter(x => x.mode === 'cash' && x.paid !== false && (x.paidDate || x.date) === day && !(x.doctorId && !x.vendorId))   // a consultant fee is owed, not paid out
    .concat((d.tCons || []).concat(d.tOut || []).filter(x => x.mode === 'cash'))));
  const cashIn = Math.round(paidSum(cash)), known = PMODES.map(m => m[0]);
  const lines = known.concat('other').map(mode => { const ps = tPay.filter(x => mode === 'other' ? !known.includes(x.mode) : x.mode === mode);
    return {mode, ps, expected:mode === 'cash' ? cashIn - cashExp - toPetty : r2(paidSum(ps))}; })
    .filter(l => l.mode === 'cash' ? l.expected || cashIn || cashExp || toPetty : l.expected);
  // does the acknowledgement still fit the day's figures?
  const same = !!done && !!done.lines && cashIn === (+done.cashIn || 0) && lines.length === done.lines.length && lines.every(l => done.lines.some(s => s.mode === l.mode && r2(s.expected) === l.expected));
  return {day, tallies:all, done, tPay, lines, cashIn, cashExp, toPetty, same};
}
function accTally(){
  const B = tallyBase(), {day, done, lines} = B, w = canW('tally') || canW('accounts');
  const old = !!done && !done.lines, ok = !!done && (old ? tFig(Object.assign({}, done, {cashExp:B.cashExp, toPetty:B.toPetty}), B.tPay).ok : B.same);
  const who = t => String(t.by || '').split('@')[0];
  const status = (!done ? '<span class="upill pend">Not tallied yet</span>' : ok ? '<span class="upill on">Tallied ✓</span>' : '<span class="upill gone wraps">Not tallied · the figures changed after it was saved</span>')
    + (done && canW('accounts') ? ` <button class="linkb danger" data-tldel="${esc(day)}" title="Delete this saved tally (e.g. test entries), then check again">🗑 Delete this tally</button>` : '');
  const past = h => { const t = h.prev || {}; return `<div>${esc(fmt(h.at))} · ${esc(String(h.by || '').split('@')[0])}: before, ${t.lines ? esc(t.lines.map(l => modeName(l.mode) + ' ' + inr2(l.expected)).join(', ') + ' · ' + ackText(t)) : `counted ${inr(t.counted)} · opening ${inr(t.opening)}`}</div>`; };
  const tick = !!lines.length && w && !ok;
  const parts = [inr(B.cashIn) + ' received', B.cashExp ? '− ' + inr(B.cashExp) + ' expenses & payouts' : '', B.toPetty ? '− ' + inr(B.toPetty) + ' to petty cash' : ''].filter(Boolean).join(' ');
  const line = l => { const was = done && done.lines && !B.same ? done.lines.find(s => s.mode === l.mode) : null;
    const inner = `<span class="tl-m"><b>${esc(modeName(l.mode))}</b>${l.mode === 'cash' ? `<small>${esc(parts)}</small>` : ''}${was && r2(was.expected) !== l.expected ? `<small class="neg">was ${inr2(was.expected)} when it was acknowledged</small>` : ''}</span><b class="tl-a">${inr2(l.expected)}</b>`;
    return `<div class="tl">${tick ? `<label class="tl-r"><input type="checkbox" data-tlc="${l.mode}" id="tlc_${day}_${l.mode}_${Math.round(l.expected * 100)}">${inner}</label>` : `<div class="tl-r">${ok && !old ? '<span class="tl-ok">✓</span>' : ''}${inner}</div>`}
      ${l.ps.length ? `<details class="stat"><summary>${plural(l.ps.length, 'payment')}</summary>${l.ps.map(x => `<div>${esc(x.patientName || '')} · ${esc(x.receiptNo || '')} · ${inr2(x.amount)}${cashLine(x) ? ' · ' + esc(cashLine(x)) : ''}</div>`).join('')}</details>` : ''}</div>`; };
  const g = (done && done.digital) || {}, app = (...ks) => ks.reduce((s, k) => s + (+(g[k] || {}).app || 0), 0);
  return `<div class="vbar" style="padding:0 0 10px"><div class="daynav"><button data-td="-1">‹</button><button data-td="0"${day === todayKey ? ' disabled' : ''}>Today</button><button data-td="1"${day >= todayKey ? ' disabled' : ''}>›</button></div>
      <strong>${esc(fmtLong(day))}</strong>${status}</div>
    <div class="box tlbox">
      ${done ? `<p class="tl-ack">${done.lines ? esc(ackText(done)) : `Saved by ${esc(who(done))}: cash counted ${inr(done.counted)} · GPay / UPI ${inr(app('upi'))} · cards &amp; others ${inr(app('card', 'ccard', 'other', 'bank'))}`}${done.note ? `<span class="stat">${esc(done.note)}</span>` : ''}</p>` : ''}
      ${done && done.history && done.history.length ? `<details class="stat thist"><summary>Changed ${plural(done.history.length, 'time')}</summary>${done.history.slice().reverse().map(past).join('')}</details>` : ''}
      ${tick ? '<p class="stat">Check each amount (cash in the purse, the UPI app, the card slips) and tick it.</p>' : ''}
      ${lines.map(line).join('') || '<p class="stat">No payments or cash paid out on this day: nothing to tally.</p>'}
      ${w && !ok && (lines.length || done) ? `<input id="tlNote_${day}" class="tl-note" placeholder="Note (optional)" value="${esc(done ? done.note || '' : '')}"><button class="primary tl-go" id="tlSave" hidden>Acknowledge</button>` : ''}
    </div>
    ${tallyMonth(B)}`;
}
function tallyMonth(B){
  const d = cl.acc.d, mk = B.day.slice(0, 7), mp = d.mPay || [], last = mEnd(mk) < todayKey ? mEnd(mk) : todayKey, byT = Object.fromEntries(B.tallies.map(t => [t.date, t]));
  const T = {rc:0, tc:0, ru:0, tu:0, ro:0, to:0, xc:0, xu:0, xo:0}, rows = [];
  for (let k = last; k >= mk + '-01'; k = shiftDay(k, -1)){
    const ps = mp.filter(x => x.date === k), t = k === B.day && B.done && !B.done.lines ? Object.assign({}, B.done, {cashExp:B.cashExp, toPetty:B.toPetty}) : byT[k];
    if (!ps.length && !t) continue;
    const F = tFig(t, ps), {rc, ru, ro, tc, tu, to} = F, tok = F.ok && !(k === B.day && t && t.lines && !B.same);
    T.rc += rc; T.ru += ru; T.ro += ro; if (t){ T.tc += tc; T.tu += tu; T.to += to; T.xc += rc; T.xu += ru; T.xo += ro; }
    const cell = (r, v) => t ? `<td class="num${v !== r ? ' neg' : ''}">${inr(v)}</td>` : '<td class="num stat">—</td>';
    rows.push(`<tr class="clk${k === B.day ? ' sel' : ''}" data-tday="${k}"><td>${esc(fmtShort(k))}</td><td class="num">${inr(rc)}</td>${cell(rc, tc)}<td class="num">${inr(ru)}</td>${cell(ru, tu)}<td class="num">${inr(ro)}</td>${cell(ro, to)}
      <td>${t ? tok ? '<span class="upill on">Tallied</span>' : '<span class="upill gone">Mismatch</span>' : '<span class="upill pend">Not done</span>'}${t && t.ackAt ? `<span class="sub2">${esc(ackText(t))}</span>` : ''}</td></tr>`);
  }
  const dd = (r, v) => `<td class="num${r !== v ? ' neg' : ''}"><b>${inr(v)}</b></td>`;
  return `<h3 style="font-size:13px;margin:18px 0 6px">${esc(monthLabel(mk))} · report vs tally</h3>
    <div class="awrap"><table class="atbl"><thead><tr><th>Date</th><th class="num">Cash · report</th><th class="num">Cash · tally</th><th class="num">GPay/UPI · report</th><th class="num">GPay/UPI · tally</th><th class="num">Cards &amp; others · report</th><th class="num">Cards &amp; others · tally</th><th></th></tr></thead>
    <tbody>${rows.join('') || '<tr><td colspan="8" class="stat">No collections or tallies this month yet.</td></tr>'}
    ${rows.length ? `<tr class="tot"><td>Month total</td><td class="num"><b>${inr(T.rc)}</b></td>${dd(T.xc, T.tc)}<td class="num"><b>${inr(T.ru)}</b></td>${dd(T.xu, T.tu)}<td class="num"><b>${inr(T.ro)}</b></td>${dd(T.xo, T.to)}<td></td></tr>` : ''}</tbody></table></div>`;
}
// Acknowledge shows once every amount is ticked
function tallyCalc(){
  const go = $('#tlSave'); if (go) go.hidden = ![...document.querySelectorAll('#clBody [data-tlc]')].every(c => c.checked);
}
async function saveTally(){
  const B = tallyBase(), ticks = [...document.querySelectorAll('#clBody [data-tlc]')];
  if (ticks.length !== B.lines.length || !ticks.every(c => c.checked)) return info('Tick every amount after checking it.');
  // each tick must be for the amount on screen now: a payment that arrived after ticking changes the figure, so check again
  const seen = ticks.map(c => c.id.split('_').slice(-2).join('_')).sort().join(), now = B.lines.map(l => l.mode + '_' + Math.round(l.expected * 100)).sort().join();
  if (seen !== now){ info('The figures changed while you were checking. Please check and tick again.'); return renderClinic(); }
  const D0 = B.done, note = (($('#tlNote_' + B.day) || {}).value || '').trim();
  try {
    if (!await tallyAuth()) return;
    const by = cloud.user.email || '', now = Date.now();
    const x = {date:B.day, lines:B.lines.map(l => ({mode:l.mode, expected:l.expected, checked:true})), cashIn:B.cashIn, cashExp:B.cashExp, toPetty:B.toPetty, note,
      ackBy:cloud.uid, ackName:fullName(orgCtx().me) || by, ackAt:now, by, at:now, createdBy:(D0 && (D0.createdBy || D0.by)) || by, createdAt:(D0 && (D0.createdAt || D0.at)) || now};
    if (D0){ const {history, id, ...prev} = D0; x.history = (history || []).concat([{at:now, by, prev}]); }      // keep what it was before this change
    await cloud.F.setDoc(cDoc('tallies', B.day), x);
  } catch(e){ return info('Could not save: ' + errText(e)); }
  cl.acc.key = ''; cl.clear = true; info('Tally acknowledged ✓'); renderClinic(); clinicSync(true);
}

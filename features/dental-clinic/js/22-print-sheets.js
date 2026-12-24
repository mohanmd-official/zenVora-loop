/* ---------- Printed Bill, Estimate and Payment receipt (half A4, or full A4 when the content is long) ----------
   One document: clinic header, patient block, items (treatments, then medicines), totals with the amount in words, seal and signature.
   printBill(bill, p, P, kind): the bill (or an ESTIMATE). printReceipt(x, ctx): the same items with what was paid now / so far / due.
   The print window measures the sheet and picks Full A4 when it doesn't fit half; its Half A4 / Full A4 buttons change it. */
const SHEET_HISTORY = 6;                                  // payments without a bill (older records): the last few are listed
const sheetDate = (d, y = true) => d ? parseDay(d).toLocaleDateString('en-GB', y ? {day:'2-digit', month:'short', year:'numeric'} : {day:'2-digit', month:'short'}) : '—';
const sheetMode = m => (PMODES.find(x => x[0] === m) || [0, m || ''])[1];
// Indian numbering: 1,23,45,678 → "One Lakh Twenty-Three Thousand ..."
function inWords(n){
  n = Math.round(Math.abs(+n || 0)); if (!n) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => x < 20 ? a[x] : t[Math.floor(x / 10)] + (x % 10 ? '-' + a[x % 10] : '');
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
  const parts = [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']], out = [];
  for (const [d, w] of parts){ const q = Math.floor(n / d); if (q){ out.push((q >= 100 && d === 10000000 ? inWords(q) : three(q)) + ' ' + w); n %= d; } }
  if (n) out.push(three(n));
  return out.join(' ');
}
const rupeesWords = n => { const v = r2(Math.abs(+n || 0)), ps = Math.round(v * 100) % 100; return `Rupees ${inWords(Math.floor(v))}${ps ? ` and ${inWords(ps)} Paise` : ''} only`; };
// the visit an item list belongs to (for "Visit:" on the bill)
const sheetVisit = id => id ? [].concat(cl.pA || [], cl.bill && cl.bill.appt ? [cl.bill.appt] : []).find(a => a.id === id) : null;
// the clinic's colour (organization theme) for the few accents on paper
const sheetAccent = () => { const c = (orgCtx().org || {}).color || ''; return /^#[0-9a-f]{6}$/i.test(c) ? c : '#0D7D72'; };
function sheetHead(kind, no, date, note){
  const s = cl.settings || {}, org = orgCtx().org || {}, name = s.clinicName || org.name || '';
  const reg = [s.regNo && 'Reg. No. ' + s.regNo, s.gstin && 'GSTIN ' + s.gstin].filter(Boolean).join('  ·  ');
  return `<header class="hd">${safeSrc(org.logo) ? `<img class="logo" src="${esc(safeSrc(org.logo))}" alt="">` : `<div class="logo ini">${esc((name || '?').trim().charAt(0).toUpperCase())}</div>`}
    <div class="cl"><div class="cn">${esc(name)}</div>${s.address ? `<div>${esc(s.address)}</div>` : ''}${s.phone ? `<div>Phone ${esc(s.phone)}</div>` : ''}${reg ? `<div>${esc(reg)}</div>` : ''}</div>
    <div class="doc"><h1>${esc(kind)}</h1>${no ? `<div class="no">${esc(no)}</div>` : ''}<div>${esc(sheetDate(date))}</div>${note ? `<div class="flag">${esc(note)}</div>` : ''}</div></header>`;
}
// patient block; more = further [label, value] pairs (empty values are left out)
function sheetPatient(p, more){
  const F = [['Patient', pName(p), 'who'], ['Patient ID', p.code], ['Age / Gender', [ageOf(p), p.gender].filter(Boolean).join(' / ')], ['Phone', p.phone]].concat(more);
  return `<section class="pt">${F.filter(f => f[1]).map(([l, v, c]) => `<div${c ? ` class="${c}"` : ''}><span>${l}</span><b>${esc(v)}</b></div>`).join('')}</section>`;
}
const sheetDoctorVisit = bill => { const v = sheetVisit(bill.appointmentId), d = bill.doctorId || (v && v.doctorId) || (((bill.items || []).find(i => !i.med)) || {}).doctorId || '';
  return [['Doctor', d ? dName(d) : ''], ['Visit date', sheetDate((v && v.date) || bill.date)]]; };
const amt = v => inr2(v);
// treatments, then medicines, one numbered table
function sheetItems(I){
  let n = 0;
  const row = i => { const qty = i.med ? +i.qty || 0 : 1, rate = i.med ? +i.unitPrice || (qty ? r2((+i.cost || 0) / qty) : 0) : +i.cost || 0;
    return `<tr><td class="i">${++n}</td><td>${esc(i.name || 'Earlier balance')}${i.tooth ? ` <small>Tooth ${esc(i.tooth)}</small>` : ''}</td><td class="n">${qty || '—'}</td><td class="n">${rate ? amt(rate) : '—'}</td><td class="n">${+i.discount ? amt(i.discount) : '—'}</td><td class="n">${amt(i.net)}</td></tr>`; };
  const TR = I.filter(i => !i.med), MD = I.filter(i => i.med);
  return `<table class="items"><thead><tr><th class="i">#</th><th>Treatment</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Discount</th><th class="n">Amount</th></tr></thead>
    <tbody>${TR.map(row).join('')}${MD.length ? `<tr class="grp"><td></td><td colspan="5">Medicines</td></tr>${MD.map(row).join('')}` : ''}</tbody></table>`;
}
// Subtotal and discount of a bill (its saved sums, else added up from the items)
const sheetSums = bill => { const I = bill.items || [], sum = k => r2(I.reduce((a, i) => a + (+i[k] || 0), 0));
  const subtotal = bill.subtotal != null ? +bill.subtotal : sum('cost'), discount = bill.discount != null ? +bill.discount : sum('discount');
  return [['Subtotal', amt(subtotal)], ['Discount', discount ? '− ' + amt(discount) : amt(0)], ['Total', amt(bill.total != null ? +bill.total : sum('net')), 'sum']]; };
const sheetTotals = rows => `<dl class="tot">${rows.map(([l, v, c]) => `<div${c ? ` class="${c}"` : ''}><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
const sheetWords = (label, text) => `<div class="words"><span>${label}</span>${esc(text)}</div>`;
// below the items: words (and payment history) on the left, totals on the right; then thank you, seal and signature
function sheetEnd(left, rows, small){
  const s = cl.settings || {}, name = s.clinicName || (orgCtx().org || {}).name || '';
  return `<section class="end"><div class="l">${left}</div>${sheetTotals(rows)}</section>
    <footer><div class="ty"><b>Thank you for visiting ${esc(name)}</b><span>${esc(small)}</span></div><div class="seal">Clinic seal</div><div class="sign"><i></i>Authorised signature</div></footer>`;
}
function sheetWindow(title, body, voided){
  const w = window.open('', '_blank', 'width=900,height=900'); if (!w) return info('Allow pop-ups to print.');
  const A = sheetAccent();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style id="pg">@page{size:210mm 148.5mm;margin:0}</style><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#e8e8e6;font:10.5px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:#1c1c1e;font-variant-numeric:tabular-nums}
    .bar{position:sticky;top:0;display:flex;gap:8px;align-items:center;justify-content:center;padding:10px;background:#fff;border-bottom:1px solid #ddd;font-size:13px;z-index:2}
    .bar button{font:inherit;padding:6px 14px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer}.bar button.on{border-color:#1c1c1e;font-weight:600}.bar .pr{background:#1c1c1e;color:#fff;border-color:#1c1c1e}
    .page{position:relative;background:#fff;box-shadow:0 2px 14px rgba(0,0,0,.14);margin:20px auto;width:210mm;min-height:297mm;padding:6mm 12mm 5mm;display:flex;flex-direction:column;border-top:1.6mm solid ${A}}
    body.half .page{min-height:148.5mm}
    .hd{display:flex;gap:12px;align-items:flex-start;padding-bottom:6px;border-bottom:1px solid #1c1c1e}
    .logo{width:46px;height:46px;border-radius:10px;object-fit:contain;flex:none}.logo.ini{background:${A};color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700}
    .cl{flex:1;min-width:0;color:#55555a;font-size:9.5px;line-height:1.5}.cn{color:#1c1c1e;font-size:17px;font-weight:700;line-height:1.3}
    .doc{text-align:right;color:#55555a;font-size:10px}.doc h1{font-size:14px;letter-spacing:.22em;margin-right:-.22em;font-weight:700;color:color-mix(in srgb,${A} 80%,#000)}
    .doc .no{color:#1c1c1e;font-size:12px;font-weight:700;margin-top:2px}.doc .flag{display:inline-block;margin-top:3px;padding:1px 7px;border:1px solid #b42318;border-radius:4px;color:#b42318;font-weight:700;font-size:9px}
    .pt{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr;gap:4px 16px;padding:6px 0 7px}
    .pt div{display:flex;flex-direction:column;min-width:0}.pt span,.words span,.hist caption{font-size:8px;text-transform:uppercase;letter-spacing:.09em;color:#86868b}.pt b{font-weight:600;font-size:10.5px}.pt .who b{font-size:12px}
    table{width:100%;border-collapse:collapse}
    th{text-align:left;font-size:8.5px;text-transform:uppercase;letter-spacing:.07em;font-weight:600;color:#55555a;padding:4px 6px}
    .items th{background:#f4f4f2}.items td{padding:3px 6px;border-bottom:1px solid #e6e6e3;vertical-align:top}
    .items .i{width:22px;color:#86868b}td.n,th.n{text-align:right;white-space:nowrap;width:1%;padding-left:12px}
    td.nw{white-space:nowrap}td small{color:#86868b;font-size:9px;margin-left:4px}
    tr{break-inside:avoid}.grp td{font-size:8.5px;text-transform:uppercase;letter-spacing:.09em;color:#86868b;font-weight:600;padding-top:4px}
    .end{display:flex;justify-content:space-between;align-items:flex-start;gap:22px;margin-top:5px;break-inside:avoid}
    .end .l{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
    .words{display:flex;flex-direction:column;gap:1px;font-size:10px}
    .hist{font-size:9.5px}.hist caption{text-align:left;padding-bottom:2px}.hist td{padding:2px 6px 2px 0;border-bottom:1px solid #eee}.hist tr.now td{font-weight:700}.hist tr.gone td{color:#999}
    .tot{width:68mm;flex:none}.tot div{display:flex;justify-content:space-between;gap:12px;padding:0 8px;line-height:1.55}.tot dt{color:#55555a}
    .tot .sum{border-top:1px solid #1c1c1e;margin-top:2px;padding-top:3px;font-weight:700}.tot .sum dt{color:#1c1c1e}
    .tot .due{background:#f4f4f2;border-radius:5px;margin-top:2px;padding:3px 8px;font-size:12px;font-weight:700}.tot .due dt{color:#1c1c1e}
    footer{margin-top:auto;padding-top:6px;display:flex;align-items:flex-end;gap:18px;break-inside:avoid}
    .ty{flex:1;display:flex;flex-direction:column;gap:2px}.ty b{font-size:10.5px}.ty span{font-size:8.5px;color:#86868b}
    .seal{width:36mm;height:15mm;border:1px dashed #c4c4c0;border-radius:6px;display:flex;align-items:flex-end;justify-content:center;color:#a5a5a0;font-size:8.5px;padding-bottom:2px}
    .sign{width:46mm;text-align:center;font-size:9px;color:#55555a}.sign i{display:block;border-top:1px solid #77777a;margin-bottom:3px}
    .page.voided::after{content:'CANCELLED';position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-22deg);font-size:72px;font-weight:800;letter-spacing:10px;color:rgba(180,35,24,.11);border:4px solid rgba(180,35,24,.11);border-radius:14px;padding:0 14px 0 24px;pointer-events:none;white-space:nowrap}
    @media print{body{background:#fff}.bar{display:none}.page{margin:0;box-shadow:none;min-height:296mm}body.half .page{min-height:148mm}
      *{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body class="half"><div class="bar"><span>Paper:</span><button data-sz="half" class="on">Half A4</button><button data-sz="full">Full A4</button><button class="pr" onclick="print()">🖨 Print</button></div>
  <main class="page${voided ? ' voided' : ''}">${body}</main>
  <script>const size=h=>{document.body.classList.toggle('half',h);document.getElementById('pg').textContent='@page{size:210mm '+(h?'148.5mm':'297mm')+';margin:0}';document.querySelectorAll('[data-sz]').forEach(x=>x.classList.toggle('on',(x.dataset.sz==='half')===h));};
    document.querySelectorAll('[data-sz]').forEach(b=>b.onclick=()=>size(b.dataset.sz==='half'));
    if(document.querySelector('.page').offsetHeight>148.5*96/25.4+1)size(false);<\/script></body></html>`);
  w.document.close(); return w;
}
// the bill (or, before a bill exists, an estimate built from the same items)
function printBill(bill, p, P, kind){
  const est = kind === 'ESTIMATE', total = bill.total != null ? +bill.total : r2((bill.items || []).reduce((a, i) => a + (+i.net || 0), 0)), paid = est ? 0 : +bill.paid || 0;
  const rows = sheetSums(bill).concat(paid > 0 ? [['Paid so far', amt(paid)], ['Balance due', amt(Math.max(0, r2(total - paid))), 'due']] : []);
  const body = sheetHead(kind || 'BILL', bill.billNo, bill.date, bill.status === 'cancelled' ? 'CANCELLED' : '')
    + sheetPatient(p, sheetDoctorVisit(bill)) + sheetItems(bill.items || [])
    + sheetEnd(sheetWords('Amount in words', rupeesWords(total)), rows, est ? 'This is an estimate, not a bill. Charges may change with the treatment.' : 'This is a computer-generated bill.');
  return sheetWindow((est ? 'Estimate ' : 'Bill ') + (bill.billNo || pName(p)), body, bill.status === 'cancelled');
}
// payment receipt: ctx {p, T, P, B} (defaults: the open patient card, or the visit being billed)
function printReceipt(x, c){
  if (!x) return;
  const vb = cl.bill && cl.bill.p && cl.bill.p.id === x.patientId ? cl.bill : null;
  const p = (c && c.p) || (vb && vb.p) || cl.p, T = (c && c.T) || (vb && vb.T) || cl.pT || [], P0 = (c && c.P) || (vb && vb.P) || cl.pP || [], B = (c && c.B) || (vb && vb.B) || cl.pB || [];
  const P = P0.some(y => y.id === x.id) ? P0 : P0.concat([x]), bill = x.billId ? B.find(b => b.id === x.billId) : null;
  const ord = y => String(y.date || '') + String(y.createdAt || 0).padStart(15, '0');
  // a payment over several bills prints as one receipt listing each bill
  const cancelled = !!(x.reversedBy || x.kind === 'reversal');
  if (x.batch && !cancelled){ const xs = P.filter(y => y.batch === x.batch && !y.reversedBy && (y.kind || 'payment') === 'payment'); if (xs.length > 1) return printCombined(xs, p, P, B); }
  const rev = x.kind === 'reversal' ? x : x.reversedBy ? P.find(y => y.id === x.reversedBy) : null;
  const revNo = cancelled ? (rev && rev.receiptNo) || (x.receiptNo || '') + '-C' : '';
  const pair = y => y.id === x.id || y.id === x.reversedBy || y.id === x.reverses || y.reverses === x.id;   // this payment and its own cancellation
  const counts = y => pair(y) || !(y.reversedBy || y.kind === 'reversal');                               // other cancelled payments are left off
  const upto = y => counts(y) && (ord(y) <= ord(x) || (cancelled && pair(y)));
  const list = (bill ? P.filter(y => y.billId === bill.id && upto(y)) : P.filter(y => !y.billId && upto(y))).sort((a, b) => ord(a).localeCompare(ord(b)));
  const total = bill ? +bill.total || 0 : billed(T), soFar = bill ? r2(list.reduce((s, y) => s + (+y.amount || 0), 0)) : paidSum(P.filter(upto));
  const bal = Math.max(0, r2(total - soFar));
  // what the patient still owes on other bills / from before bills (as of today)
  const other = bill ? r2(B.filter(b => billLive(b) && b.id !== bill.id).reduce((s, b) => s + billDue(b), 0)) : 0;
  const mode = sheetMode(x.mode) + (x.txnRef ? ' · ' + x.txnRef : '');
  const rows = (bill ? sheetSums(bill) : [['Treatment cost to date', amt(total), 'sum']])
    .concat([[cancelled ? 'Cancelled amount' : `Paid now · ${sheetMode(x.mode)}`, amt(x.amount)], ['Paid so far', amt(soFar)], ['Balance due', amt(bal), 'due']],
      other > 0 ? [['Other bills due', amt(other)], ['Total to pay', amt(r2(bal + other)), 'due']] : []);
  const hist = list.length > 1 || cancelled ? `<table class="hist"><caption>Payments${bill ? ' on this bill' : ''}</caption><tbody>${list.slice(-SHEET_HISTORY).map(y => `<tr class="${y.id === x.id ? 'now' : ''}${y.reversedBy || y.kind === 'reversal' ? ' gone' : ''}"><td>${esc(sheetDate(y.date, false))}</td><td>${esc(y.receiptNo || '')}</td><td>${esc(y.kind === 'reversal' ? 'Cancelled' : y.kind === 'refund' ? 'Refund' : sheetMode(y.mode))}</td><td class="n">${amt(y.amount)}</td></tr>`).join('')}</tbody></table>` : '';
  const words = cancelled ? sheetWords('Cancelled', `This payment was cancelled (reversal ${revNo}). Not a valid receipt.`) : sheetWords('Received with thanks', `${rupeesWords(x.amount)} (${mode})`);
  const items = bill ? sheetItems(bill.items || []) : sheetItems([{name:x.note || 'Dental treatment', cost:x.amount, net:x.amount}]);
  const body = sheetHead('RECEIPT', x.receiptNo, x.date, cancelled ? `CANCELLED · reversal ${revNo}` : '')
    + sheetPatient(p, (bill ? sheetDoctorVisit(bill).concat([['Against bill', bill.billNo]]) : [['Doctor', x.doctorId ? dName(x.doctorId) : '']])) + items
    + sheetEnd(words + hist, rows, 'This is a computer-generated receipt.');
  return sheetWindow((cancelled ? 'CANCELLED receipt ' : 'Receipt ') + (x.receiptNo || ''), body, cancelled);
}
// one payment that covered several bills: one receipt, a line per bill
function printCombined(xs, p, P, B){
  const rows = xs.slice().sort((a, b) => String(a.receiptNo).localeCompare(String(b.receiptNo))).map(x => {
    const b = B.find(y => y.id === x.billId) || {}, soFar = paidSum(P.filter(y => y.billId === x.billId && (y.createdAt || 0) <= (x.createdAt || 0) && !y.reversedBy && y.kind !== 'reversal'));
    return {x, b, bal:Math.max(0, r2((+b.total || 0) - soFar))}; });
  const x0 = rows[0].x, total = paidSum(xs), bal = r2(rows.reduce((s, r) => s + r.bal, 0)), ids = new Set(xs.map(x => x.billId));
  const other = r2(B.filter(b => billLive(b) && !ids.has(b.id)).reduce((s, b) => s + billDue(b), 0));
  const mode = sheetMode(x0.mode) + (x0.txnRef ? ' · ' + x0.txnRef : '');
  const table = `<table class="items"><thead><tr><th class="i">#</th><th>Treatment</th><th>Receipt / Bill</th><th class="n">Bill total</th><th class="n">Balance</th><th class="n">Paid now</th></tr></thead><tbody>
    ${rows.map((r, n) => `<tr><td class="i">${n + 1}</td><td>${esc(itemsLine(r.b))}</td><td class="nw">${esc([r.x.receiptNo, r.x.billNo].filter(Boolean).join(' / '))}</td><td class="n">${amt(r.b.total)}</td><td class="n">${amt(r.bal)}</td><td class="n">${amt(r.x.amount)}</td></tr>`).join('')}</tbody></table>`;
  const tot = [[`Paid now · ${sheetMode(x0.mode)}`, amt(total), 'sum'], ['Balance due', amt(bal), 'due']].concat(other > 0 ? [['Other bills due', amt(other)], ['Total to pay', amt(r2(bal + other)), 'due']] : []);
  const body = sheetHead('RECEIPT', rows.map(r => r.x.receiptNo).join(', '), x0.date) + sheetPatient(p, []) + table
    + sheetEnd(sheetWords('Received with thanks', `${rupeesWords(total)} (${mode})`), tot, 'This is a computer-generated receipt.');
  return sheetWindow('Receipt ' + rows.map(r => r.x.receiptNo).join(', '), body);
}

/* ================= shared helpers =================
   Small helpers every part of the app uses (money, names, times, tables). Features may use anything in core. */
const hm12 = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${(h + 11) % 12 + 1}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}`; };
const kpi = (l, v, s, c = '') => `<div class="kpi"><div class="kl">${l}</div><div class="kv ${c}">${v}</div><div class="ks">${s}</div></div>`;
const monthLabel = mk => parseDay(mk + '-01').toLocaleDateString([], {month:'long', year:'numeric'});
const mShift = (mk, n) => { const d = parseDay(mk + '-01'); d.setMonth(d.getMonth() + n); return dayKey(d).slice(0, 7); };
const mEnd = mk => monthBounds(mk).e;
const days = (a, b) => { const o = []; for (let k = a; k <= b && o.length < 400; k = shiftDay(k, 1)) o.push(k); return o; };
function tbl(head, rows, foot, cls = ''){
  return `<div class="awrap" style="margin-top:0"><table class="atbl ${cls}"><thead><tr>${head.map(h => `<th${/^#|₹/.test(h) ? ' class="num"' : ''}>${esc(h.replace(/^#/, ''))}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr${r.attr || ''}>${r.c.map((c, i) => `<td${/^#|₹/.test(head[i]) ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="stat">Nothing in this period.</td></tr>`}${foot ? `<tr class="tot">${foot.map((c, i) => `<td${/^#|₹/.test(head[i]) ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>` : ''}</tbody></table></div>`;
}
const docsOf = qs => qs.docs.map(d => Object.assign({id:d.id}, d.data()));
const paidSum = ps => Math.round((ps || []).reduce((a, x) => a + (+x.amount || 0), 0) * 100) / 100;
// serial numbers (No. column) in every table
function numberTables(root){
  (root || document).querySelectorAll('table.atbl:not([data-num])').forEach(t => {
    t.dataset.num = '1';
    // only this table's own rows, never those of a table nested inside it
    const hr = t.querySelector(':scope > thead > tr'); if (hr){ const th = document.createElement('th'); th.className = 'rn'; th.textContent = 'No.'; hr.prepend(th); }
    let n = 0;
    t.querySelectorAll(':scope > tbody > tr').forEach(r => {
      if (r.cells.length === 1){ r.cells[0].colSpan = (r.cells[0].colSpan || 1) + 1; return; }
      const td = document.createElement('td'); td.className = 'rn';
      if (!r.classList.contains('wk') && !r.classList.contains('tot')) td.textContent = ++n;
      r.prepend(td);
    });
  });
}
// an image / file source from stored data: only a base64 data: image or PDF is ever put into a page (else '')
const safeSrc = v => typeof v === 'string' && /^data:(image\/(png|jpe?g|gif|webp|svg\+xml)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : '';
// one CSV cell: quoted; text starting = + - @ gets a ' so a spreadsheet never runs it as a formula (numbers are left alone)
const csvCell = v => { let s = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const csvText = rows => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\n');   // BOM: Excel reads ₹ and Tamil correctly
const tsMs = v => v == null ? null : typeof v === 'number' ? v : v.toMillis ? v.toMillis() : v.seconds != null ? v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6) : +new Date(v);
const hm = ms => { const m = Math.round((ms || 0) / 60000); return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`; };
const hms = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`; };
const inr = n => { const v = Math.round(n || 0); return (v < 0 ? '− ' : '') + '₹' + Math.abs(v).toLocaleString('en-IN'); };
const r2 = n => Math.round((+n || 0) * 100) / 100;                  // money is compared and saved in paise
const inr2 = n => { const v = r2(n); return Number.isInteger(v) ? inr(v) : (v < 0 ? '− ' : '') + '₹' + Math.abs(v).toLocaleString('en-IN', {minimumFractionDigits:2, maximumFractionDigits:2}); };   // shows paise only when there are some
// what someone typed as money: "6,000", "₹ 4500.50" → number; empty → 0; anything else → NaN
const parseAmt = v => { const s = String(v ?? '').replace(/₹|,|\s/g, ''); if (s === '') return 0; return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? r2(s) : NaN; };
/* one in-app question box: the browser's prompt() / confirm() do nothing in some browsers and app shells.
   With `input` (the field's label): resolves the typed text (required), or null when dismissed. Without: true / false. */
function askDlg({title, text = '', input = '', ok = 'OK', no = 'Cancel', danger = false}){
  return new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'paydlg askdlg';
    d.innerHTML = `<form novalidate><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${input ? `<label>${esc(input)}<input name="tx" autocomplete="off"></label>` : ''}
      <p class="paydlg-e" role="alert"></p><div class="paydlg-f"><button type="button" data-x>${esc(no)}</button><button class="primary${danger ? ' danger' : ''}" type="submit">${esc(ok)}</button></div></form>`;
    const end = v => { if (!d.isConnected) return; d.close(); d.remove(); done(v); }, dismiss = () => end(input ? null : false);
    d.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('[data-x]')) dismiss(); });
    d.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    d.addEventListener('close', () => dismiss());
    d.addEventListener('keydown', e => e.stopPropagation());
    d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation();
      if (!input) return end(true);
      const v = d.querySelector('[name="tx"]').value.trim(); if (!v){ d.querySelector('.paydlg-e').textContent = 'Enter the reason.'; return; }
      end(v); });
    document.body.appendChild(d); d.showModal();
  });
}
// a save that is running ignores further taps (its button is disabled until it ends, also after an error)
const BUSY = new Set();
async function once(key, fn, btn){ if (BUSY.has(key)) return; BUSY.add(key); if (btn) btn.disabled = true; try { return await fn(); } finally { BUSY.delete(key); if (btn && btn.isConnected) btn.disabled = false; } }
const monthBounds = mk => { const [y, m] = mk.split('-').map(Number); return {s:dayKey(new Date(y, m - 1, 1)), e:dayKey(new Date(y, m, 0)), days:new Date(y, m, 0).getDate()}; };
const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + m; };
const titleOf = a => a && a.title && a.title !== ROLE_LABEL[a.role] ? a.title : '';
const firstName = n => { const w = String(n || '').trim().split(/\s+/); return /\.$/.test(w[0] || '') && w[1] ? w[0] + ' ' + w[1] : w[0] || ''; };   // "Dr. Ravi" stays "Dr. Ravi"
const fullName = a => (a && (a.name || (a.email || '').split('@')[0])) || '';
function greet(){ const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

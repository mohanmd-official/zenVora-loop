/* ---------- tally password ----------
   Each person's own password, asked to acknowledge a daily tally or a petty cash tally. Only a salted PBKDF2-SHA-256 hash is
   stored (tallyPins/{uid}, readable by that person alone); the Owner / Account Manager can delete it to reset. */
const TPW_ITER = 100000, TPW_MIN = 6;
const tpwB64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const tpwBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function tpwHash(pw, salt, iter){
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return tpwB64(await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt, iterations:iter}, k, 256));
}
let tpwFails = 0, tpwUntil = 0;                      // 5 wrong tries: wait 30 seconds
// asks for the password (the first time: sets it). Resolves true when it was right or has just been set, false when closed
async function tallyAuth(){
  const {F} = cloud, ref = cDoc('tallyPins', cloud.uid), s = await F.getDoc(ref), pin = s.exists() ? s.data() : null;
  return new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'paydlg askdlg tpwdlg';
    const field = (n, l) => `<label>${l}<input type="password" name="${n}" autocomplete="new-password"></label>`;       // never filled in by the browser
    d.innerHTML = `<form novalidate><h3>${pin ? 'Enter your tally password' : 'Set your tally password'}</h3>
      <p>${pin ? 'Your name and the time are recorded with this tally.' : `Only you should know it (not your sign-in password). At least ${TPW_MIN} characters.`}</p>
      ${field('pw', pin ? 'Tally password' : 'New tally password')}${pin ? '' : field('pw2', 'Type it again')}
      <p class="paydlg-e" role="alert"></p>${pin ? '<p class="stat">Forgot it? The Account Manager can reset it: Clinic setup → People.</p>' : ''}
      <div class="paydlg-f"><button type="button" data-x>Cancel</button><button class="primary" type="submit">${pin ? 'Acknowledge' : 'Set and acknowledge'}</button></div></form>`;
    let busy = false;
    const end = v => { if (!d.isConnected) return; d.close(); d.remove(); done(v); }, err = t => { d.querySelector('.paydlg-e').textContent = t; }, val = n => (d.querySelector(`[name="${n}"]`) || {}).value || '';
    d.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('[data-x]')) end(false); });
    d.addEventListener('cancel', e => { e.preventDefault(); end(false); });
    d.addEventListener('keydown', e => e.stopPropagation());
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); e.stopPropagation(); if (busy) return;
      const pw = val('pw');
      if (!pin && pw.length < TPW_MIN) return err(`Use at least ${TPW_MIN} characters.`);
      if (!pin && pw !== val('pw2')) return err("The two don't match.");
      if (pin && Date.now() < tpwUntil) return err(`Too many wrong tries: wait ${Math.ceil((tpwUntil - Date.now()) / 1000)} seconds.`);
      busy = true;
      try {
        if (!pin){
          const salt = crypto.getRandomValues(new Uint8Array(16));
          await F.setDoc(ref, {salt:tpwB64(salt), hash:await tpwHash(pw, salt, TPW_ITER), iter:TPW_ITER, at:Date.now()});
        } else if (await tpwHash(pw, tpwBytes(pin.salt), pin.iter) !== pin.hash){
          busy = false;
          if (++tpwFails >= 5){ tpwFails = 0; tpwUntil = Date.now() + 30000; }
          return err('Wrong tally password');
        }
        tpwFails = 0; end(true);
      } catch(x){ busy = false; err('Could not check: ' + errText(x)); }
    });
    document.body.appendChild(d); d.showModal();
  });
}
// who acknowledged a tally, and when: "Acknowledged by Kavitha · 24 Dec 9:41 pm"
const ackText = t => `Acknowledged by ${((cl.dir || []).find(p => p.uid === t.ackBy) || {}).name || t.ackName || '—'} · ${new Date(t.ackAt).toLocaleString('en-GB', {day:'numeric', month:'short', hour:'numeric', minute:'2-digit', hour12:true}).replace(',', '')}`;
// People → Edit person → Clinic access: the Owner / Account Manager clears a forgotten tally password
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-tpreset]'); if (!b) return;
  if (!await askDlg({title:`Reset ${b.dataset.tpname}'s tally password?`, text:'They choose a new one the next time they acknowledge a tally.', ok:'Reset', no:'Back'})) return;
  try { await cloud.F.deleteDoc(cDoc('tallyPins', b.dataset.tpreset)); info('Tally password reset.'); } catch(x){ info('Could not reset: ' + errText(x)); }
});

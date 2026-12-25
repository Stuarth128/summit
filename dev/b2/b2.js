/* Gate B2 in a browser: ONE sign-in by six-digit email code against the development project, through the app's
   own adapter and account code. See dev/SYNC-GATE-B.md. This page is not the planner and is not installable.

   - It runs only on the one address written into config.js when the package was built, and never inside a frame.
   - It talks only to the one project address in config.js (the page's policy forbids anything else).
   - At most TWO codes can ever be requested from this page at this address, counting requests that failed.
     The count is the one thing kept in storage (`summit-b2.sends`: times only), so a reload cannot reset it.
   - The email address, the code, the public key and the session exist only in this page's memory.
   - While a run is in progress, a few made-up records sit in two databases with fixed names. They are deleted at
     the end and the deletion is checked. If the page is closed or reloaded part-way they remain until the page
     is opened again, which deletes them first and says so. Nothing is promised that is not then verified.
   - The result contains no address, no code, no key and no token. It says PASS only if all six checks passed
     AND the clean-up was verified; anything unknown counts against it.
   - Everything on screen is written as text, never as HTML. */
'use strict';
(function () {
  const app = document.getElementById('app'), cfg = window.B2_CONFIG || {};
  const el = (tag, props, kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); (kids || []).forEach(k => n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k)); return n; };
  const refuse = why => app.replaceChildren(el('h1', { textContent: 'This page will not run here' }), el('p', { id: 'refused', textContent: why }));
  if (window.top !== window.self) return refuse('It was opened inside another page.');
  if (!cfg.origin || !cfg.endpoint) return refuse('It was not built correctly: no address is set.');
  if (location.origin !== cfg.origin) return refuse('It was built for ' + cfg.origin + ' and this is ' + location.origin + '.');
  if (cfg.plannerHost && location.host === cfg.plannerHost) return refuse('This is the planner\'s own address. The test page must be on a different one.');

  const PLANNER = ['summit.kv.v1', 'summit.sync', 'summit.theme', 'summit.device', 'summit.lvl'];
  const K_SENDS = 'summit-b2.sends', MAX_SENDS = 2, MAX_TRIES = 5, DBS = ['summit-b2-main', 'summit-b2-second'];
  const ui = { step: 'start', msg: '', bad: false, busy: false, lines: [], attempts: [], tries: 0, sentAt: 0, seen: null, cleanup: null, leftover: null, signedOut: null };
  let key = '', email = '', provider = null, account = null;
  /* the session lives here and nowhere else */
  const memory = (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })();
  /* how many codes have been asked for from this page at this address, ever. Unreadable storage counts as "all used". */
  function sends() { try { const a = JSON.parse(localStorage.getItem(K_SENDS) || '[]'); return Array.isArray(a) ? a.length : MAX_SENDS; } catch (e) { return MAX_SENDS; } }
  function countSend() { const a = JSON.parse(localStorage.getItem(K_SENDS) || '[]'); a.push(Date.now()); localStorage.setItem(K_SENDS, JSON.stringify(a)); if (sends() !== a.length) throw new Error('count not saved'); }
  const say = (m, bad) => { ui.msg = m || ''; ui.bad = !!bad; };
  const WORDS = { invalid_code: 'That code is wrong, expired or already used.', rate_limited: 'The project says too many requests. Do not try again now.', offline: 'No connection to the project.', unauthorized: 'The project refused the request.' };
  const word = e => (e && e.code ? WORDS[e.code] || (e.code === 'bad_request' ? e.message : 'Something went wrong (' + e.code + ').') : 'Something went wrong.');
  const codeWord = e => (e && e.code ? e.code : 'error');
  async function run(fn) { if (ui.busy) return; ui.busy = true; draw(); try { await fn(); } catch (e) { say(word(e), true); } ui.busy = false; draw(); }

  /* delete one database and report what actually happened */
  /* "blocked" only means another connection has not closed yet; wait for the real outcome, and call it blocked if none comes */
  const drop = name => new Promise(res => { let r, blocked = false; try { r = indexedDB.deleteDatabase(name); } catch (e) { return res('failed'); } r.onsuccess = () => res('deleted'); r.onerror = () => res('failed'); r.onblocked = () => { blocked = true; }; setTimeout(() => res(blocked ? 'blocked' : 'timeout'), 5000); });
  /* Remove this page's databases and then LOOK: storage keys other than the send counter, session storage, cookies,
     and any database still present. "verified" is true only if every one of those could be checked and is empty. */
  async function cleanUp() {
    const dropped = []; for (const n of DBS) dropped.push(await drop(n));
    const keys = []; try { for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (e) { keys.push('?'); }
    let names = null; try { names = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : null; } catch (e) { names = null; }
    const other = keys.filter(k => k !== K_SENDS), still = names ? names.filter(n => DBS.includes(n)) : null;
    const planner = keys.filter(k => PLANNER.includes(k)).concat((names || []).filter(n => n === 'summit-photos'));
    const verified = dropped.every(d => d === 'deleted') && other.length === 0 && sessionStorage.length === 0 && document.cookie === '' && (still === null ? true : still.length === 0);
    ui.seen = { other: other.length, dbs: names ? names.length : 'not listable', planner };
    return { verified, dropped, other: other.length, session: sessionStorage.length, cookies: document.cookie === '' ? 0 : 1, still: still === null ? 'not listable, each deletion confirmed individually' : still.length };
  }
  const line = (pass, name, note) => ui.lines.push((pass ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));

  const act = {
    useKey: value => run(async () => {
      provider = SyncSupabase.Provider({ url: cfg.endpoint, anonKey: value.trim(), allowLocal: !!cfg.local }); key = value.trim();
      account = SyncAccount.Account({ provider, storage: memory, dbFor: () => SyncIdb.IdbDb(DBS[0]) });
      ui.step = 'email'; say('');
    }),
    /* One deliberate request. It is counted before it is sent, so a request that fails still uses one of the two.
       Nothing here ever sends again by itself. */
    send: (value, again) => run(async () => {
      const used = sends();
      if (used >= MAX_SENDS) return say('No more codes can be requested from this page. Two have been asked for. Stop here and report.', true);
      if (used >= 1 && !again) return say('One code has already been requested. Only one more is possible. Tick the box to use it.', true);
      const typed = SyncAccount.cleanEmail(value);
      if (email && typed !== email) return say('The second request must go to the same address as the first.', true);
      if (!/^[^\s@<>"']{1,64}@[^\s@<>"']{1,255}$/.test(typed)) return say('That does not look like an email address.', true);
      countSend(); const n = sends(); email = typed; let err = null;
      try { await account.requestCode(typed); } catch (e) { err = e; }
      ui.attempts.push('request ' + n + ' of ' + MAX_SENDS + ': ' + (err ? 'FAILED (' + codeWord(err) + ')' : 'accepted by the project (that is not proof of delivery)'));
      if (err) return say(word(err) + ' That request counted. ' + (n < MAX_SENDS ? 'One more is possible.' : 'No more are possible: stop here and report.'), true);
      ui.sentAt = Date.now(); ui.step = 'code'; say('The project accepted the request. Check your own mailbox for the code and type it below. Do not open any link in the email.');
    }),
    verify: code => run(async () => {
      if (ui.tries >= MAX_TRIES) return say('Too many wrong codes. Stop here and report.', true);
      ui.tries++; const waited = Math.round((Date.now() - ui.sentAt) / 1000); ui.lines = []; ui.signedOut = null;
      await account.verify(email, code);                                  /* a wrong code throws here and nothing has been written */
      line(true, 'signed in with the six-digit code', 'entered ' + waited + ' s after the request was accepted');
      let first = null, renewed = null;
      try {
        first = await account.token(); const o = account.open(), k = 'gateb2:' + new Date().toISOString().slice(0, 10);
        await o.engine.pull(); const had = await o.store.size(); await o.store.set(k, { text: 'made-up record for the sign-in test' }); const r = await o.engine.sync();
        line(r.sent === 1 && (await o.store.outboxSize()) === 0, 'one made-up record was uploaded', 'the account held ' + had + ' record(s) before');
        const fresh = SyncCore.AccountStore({ account: account.state.user.id, device: 'dev-b2-fresh', db: SyncIdb.IdbDb(DBS[1]) });
        await SyncCore.Engine({ store: fresh, transport: account.transport, token: null }).sync();
        /* the second store must end up holding exactly what the first holds, whatever the account held before */
        line(!!(await fresh.get(k)) && (await fresh.digest()) === (await o.store.digest()), 'an empty second store restored the record', (await fresh.size()) + ' record(s), identical to the first store');
        try { renewed = await account.token(true); } catch (e) { renewed = null; }
        line(!!renewed && renewed !== first && await provider.pull(renewed, 0, 1).then(() => true, () => false), 'the session renews, and the renewed token works');
      } catch (e) { line(false, 'the run stopped part-way', codeWord(e)); }
      /* whatever happened above, sign out, and ask the project directly whether that session is now refused */
      let outErr = null; try { await account.signOut({ keepLocal: true, discardPending: true }); } catch (e) { outErr = e; }
      line(!outErr && account.state.status === 'signed-out', 'signed out on this device', outErr ? codeWord(outErr) : '');
      const old = renewed || first; let refused = false, detail = 'could not be asked';
      if (old) { try {
        const res = await fetch(cfg.endpoint + '/rest/v1/rpc/sync_pull', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + old }, body: JSON.stringify({ after: 0, max_rows: 1 }), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        let body = null; try { body = await res.json(); } catch (e) { body = null; }
        refused = !res.ok && !!body && body.code === '28000'; detail = 'HTTP ' + res.status + (body && body.code ? ', code ' + body.code : '');
      } catch (e) { detail = 'no answer'; } }
      line(refused, 'the signed-out session is refused by the project at once', detail); ui.signedOut = refused;
      await finish('done');
    }),
    copy: () => run(async () => { await navigator.clipboard.writeText(report()); say('Copied. It holds no address, code, key or token.'); }),
    abandon: () => run(async () => { await finish('stopped'); })
  };
  /* forget everything, then verify that nothing is left */
  async function finish(step) {
    if (account && account.state.user) { try { await account.signOut({ keepLocal: true, discardPending: true }); } catch (e) { /* reported through ui.signedOut and the clean-up below */ } }
    key = ''; email = ''; provider = null; account = null; ui.step = step; ui.cleanup = await cleanUp();
    const ok = verdict() === 'PASS'; say(ok ? 'All checks passed and the clean-up was verified.' : step === 'stopped' ? 'Stopped. See below for what is left.' : 'This run did not pass. Copy the result and report it. Do not start again.', !ok);
  }
  function verdict() {
    const six = ui.lines.length === 6 && ui.lines.every(l => l.startsWith('PASS'));
    if (!ui.cleanup || !ui.cleanup.verified) return six ? 'INCOMPLETE (checks passed, clean-up not verified)' : 'FAIL';
    return six ? 'PASS' : 'FAIL';
  }
  const report = () => { const c = ui.cleanup || {}; return ['Summit Gate B2 browser check', 'page address: ' + location.origin, 'project host: ' + new URL(cfg.endpoint).host.replace(/^[a-z0-9]+/, '<project>'), 'built from: ' + (cfg.commit || 'unknown'),
    'codes requested from this page so far: ' + sends() + ' of ' + MAX_SENDS].concat(ui.attempts, ui.leftover ? ['on opening: ' + ui.leftover] : [], ui.lines, [
    'CLEAN-UP on this device: ' + (c.verified ? 'VERIFIED' : 'NOT VERIFIED') + ' — databases ' + (c.dropped || []).join(', ') + '; still present: ' + c.still + '; storage keys other than the send counter: ' + c.other + '; session storage: ' + c.session + '; cookies: ' + c.cookies,
    'SESSION on the service: ' + (ui.signedOut === true ? 'this page signed out and the project refused the old session' : ui.signedOut === false ? 'NOT CONFIRMED ENDED: the administrator must end it' : 'no session was created by a completed sign-in') + '. The administrator confirms in the dashboard that the user has no session.',
    'RESULT: ' + verdict()]).join('\n'); };

  function draw() {
    const btn = (label, fn, cls) => el('button', { textContent: label, className: cls || '', disabled: ui.busy, onclick: fn }), kids = [], used = sends();
    kids.push(el('div', {}, [el('span', { className: 'tag', textContent: 'DEVELOPMENT TEST · NOT THE PLANNER' })]), el('h1', { textContent: 'Summit sign-in test' }),
      el('p', { textContent: 'One sign-in by email code against the development project. It adds one made-up record, checks it, signs out, deletes what it stored on this device and checks that too. Nothing here touches the planner or its data.' }));
    const seen = ui.seen || { other: '…', dbs: '…', planner: [] };
    kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Where this page is' }), el('dl', {}, [el('dt', { textContent: 'This address' }), el('dd', { id: 'origin', textContent: location.origin }),
      el('dt', { textContent: 'Talks only to' }), el('dd', { id: 'endpoint', textContent: new URL(cfg.endpoint).host }), el('dt', { textContent: 'Planner data visible here' }), el('dd', { id: 'isolation', textContent: seen.planner.length ? 'YES: ' + seen.planner.join(', ') : 'none' }),
      el('dt', { textContent: 'Codes requested so far' }), el('dd', { id: 'sends', textContent: used + ' of ' + MAX_SENDS })])]));
    if (ui.leftover) kids.push(el('p', { id: 'leftover', className: 'msg ' + (/could not/.test(ui.leftover) ? 'bad' : ''), textContent: ui.leftover }));
    if (seen.planner.length) { kids.push(el('p', { className: 'msg bad', id: 'msg', textContent: 'The planner\'s storage is visible at this address, so this is not a separate place. Stop: do not sign in here.' })); return app.replaceChildren(...kids); }
    if (ui.step === 'blocked') { kids.push(el('p', { className: 'msg bad', id: 'msg', textContent: ui.msg })); return app.replaceChildren(...kids); }
    if (ui.step === 'start') {
      const k = el('input', { type: 'password', id: 'key', autocomplete: 'off', spellcheck: false, placeholder: 'sb_publishable_…' }); k.setAttribute('aria-label', 'Public key');
      kids.push(el('section', { className: 'card' }, [el('h2', { textContent: '1. The project\'s public key' }), el('p', { textContent: 'The publishable (public) key of the development project. A secret key is refused. It is kept in this page\'s memory only.' }), el('label', {}, ['Public key', k]), btn('Continue', () => act.useKey(k.value), 'primary')]));
    } else if (ui.step === 'email' || ui.step === 'code') {
      const e = el('input', { type: 'email', id: 'email', autocomplete: 'off', spellcheck: false, value: email, readOnly: !!email }), again = el('input', { type: 'checkbox', id: 'again' });
      const card = [el('h2', { textContent: '2. Your email address' }), el('p', { textContent: 'The address that already has an account on the development project. It is sent only to that project and is not kept or shown in the result. At most two codes can be requested from this page, and a request that fails counts.' }), el('label', {}, ['Email', e])];
      if (used >= MAX_SENDS) card.push(el('p', { id: 'nomore', textContent: 'No more codes can be requested from this page.' }));
      else { if (used >= 1) card.push(el('label', {}, [el('span', {}, [again, ' Use the one remaining request'])])); card.push(btn(used ? 'Send the second and last code' : 'Send one code', () => act.send(e.value, again.checked), used ? '' : 'primary')); }
      kids.push(el('section', { className: 'card' }, card));
      if (ui.step === 'code') {
        const c = el('input', { type: 'text', id: 'code', className: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, placeholder: '······' }); c.setAttribute('aria-label', 'Six-digit code');
        kids.push(el('section', { className: 'card' }, [el('h2', { textContent: '3. The six-digit code' }), el('p', { textContent: 'Type the code from the email in your own mailbox. Do not open a link in it. The code is used once and is not kept.' }), el('label', {}, ['Code', c]), btn('Sign in and run the checks', () => act.verify(c.value), 'primary')]));
      }
      kids.push(btn('Stop and clear everything', act.abandon));
    } else kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Result' }), el('pre', { id: 'report', textContent: report() }), btn('Copy the result', act.copy, 'primary'),
      el('p', { textContent: 'This text holds no address, code, key or token. Send it as it is. Any made-up record stays in that account until the administrator deletes the user. Do not start another run from this page.' })]));
    const msg = el('p', { className: 'msg ' + (ui.msg ? (ui.bad ? 'bad' : 'good') : ''), id: 'msg', textContent: ui.msg }); msg.setAttribute('role', 'status'); kids.push(msg);
    app.replaceChildren(...kids);
  }
  /* On opening: anything a previous, interrupted run left on this device is deleted first, and the outcome is shown. */
  (async () => {
    let before = null; try { before = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name).filter(n => DBS.includes(n)) : null; } catch (e) { before = null; }
    const c = await cleanUp(); ui.cleanup = null;
    if (!c.verified) { ui.step = 'blocked'; ui.leftover = 'Data from an earlier run could not be removed or checked (' + c.dropped.join(', ') + ').'; say('This device could not be confirmed clean. Close every other tab of this page and open it again. If this message stays, stop and report it.', true); }
    else if (before && before.length) ui.leftover = 'Data left by an interrupted run was found and removed (' + before.length + ' database(s)); checked.';
    draw(); window.b2Ready = true;
  })();
})();

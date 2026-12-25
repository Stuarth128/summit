/* Gate B2 in a browser: ONE sign-in by six-digit email code against the development project, through the app's
   own adapter and account code. See dev/SYNC-GATE-B.md. This page is not the planner and is not installable.

   - It runs only on the one address written into config.js when the package was built, and never inside a frame.
   - It talks only to the one project address in config.js (the page's policy forbids anything else).
   - The email address, the code, the public key and the session exist only in this page's memory. Nothing is
     written to localStorage or sessionStorage. The few made-up records go into a database that is deleted at the
     end. Reloading the page forgets everything.
   - The result it shows, and offers to copy, contains no address, no code, no key and no token.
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
  const ui = { step: 'start', msg: '', bad: false, busy: false, lines: [], sentAt: 0, requests: 0, seen: null };
  let key = '', email = '', provider = null, account = null; const dbs = [];
  /* the session lives here and nowhere else */
  const memory = (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })();
  const say = (m, bad) => { ui.msg = m || ''; ui.bad = !!bad; };
  const word = e => (e && e.code ? { invalid_code: 'That code is wrong, expired or already used.', rate_limited: 'Too many tries. Wait before asking for another code.', offline: 'No connection to the project.', unauthorized: 'The project refused the request.', bad_request: e.message }[e.code] || 'Something went wrong (' + e.code + ').' : 'Something went wrong.');
  async function run(fn) { if (ui.busy) return; ui.busy = true; draw(); try { await fn(); } catch (e) { say(word(e), true); } ui.busy = false; draw(); }

  /* what of the planner's storage this address can see. It must be nothing, or the page stops. */
  async function look() {
    const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    let names = null; try { names = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : null; } catch (e) { names = null; }
    const hit = keys.filter(k => PLANNER.includes(k)).concat((names || []).filter(n => n === 'summit-photos'));
    ui.seen = { keys: keys.length, dbs: names ? names.length : 'unknown', planner: hit };
  }
  const line = (pass, name, note) => ui.lines.push((pass ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : ''));

  const act = {
    useKey: value => run(async () => {
      provider = SyncSupabase.Provider({ url: cfg.endpoint, anonKey: value.trim(), allowLocal: !!cfg.local }); key = value.trim();
      account = SyncAccount.Account({ provider, storage: memory, dbFor: id => { const d = SyncIdb.IdbDb('summit-b2-' + id); dbs.push(d); return d; } });
      ui.step = 'email'; say('');
    }),
    send: (value, again) => run(async () => {
      if (ui.requests >= 1 && !again) return say('A code was already requested. The project\'s mailer allows very few an hour. Tick the box to ask for one more.', true);
      email = await account.requestCode(value); ui.requests++; ui.sentAt = Date.now(); ui.step = 'code'; say('Asked for a code. Read it in your mailbox and type it below. Do not open any link in the email.');
    }),
    verify: code => run(async () => {
      const waited = Math.round((Date.now() - ui.sentAt) / 1000); ui.lines = []; await account.verify(email, code);
      line(true, 'signed in with the six-digit code', 'entered ' + waited + ' s after the request');
      const first = await account.token(), o = account.open(), k = 'gateb2:' + new Date().toISOString().slice(0, 10);
      await o.engine.pull(); const had = await o.store.size(); await o.store.set(k, { text: 'made-up record for the sign-in test' }); const r = await o.engine.sync();
      line(r.sent === 1 && (await o.store.outboxSize()) === 0, 'one made-up record was uploaded', 'the account held ' + had + ' record(s) before');
      const db2 = SyncIdb.IdbDb('summit-b2-second-' + account.state.user.id); dbs.push(db2);
      const fresh = SyncCore.AccountStore({ account: account.state.user.id, device: 'dev-b2-fresh', db: db2 }); await fresh.wipe();
      await SyncCore.Engine({ store: fresh, transport: account.transport, token: null }).sync();
      line(!!(await fresh.get(k)) && (await fresh.size()) === had + 1, 'an empty second store restored the record', (await fresh.size()) + ' record(s)');
      let renewed = null; try { renewed = await account.token(true); } catch (e) { renewed = null; }
      line(!!renewed && renewed !== first && await provider.pull(renewed, 0, 1).then(() => true, () => false), 'the session renews, and the renewed token works');
      await account.signOut({ keepLocal: true }); line(account.state.status === 'signed-out', 'signed out on this device');
      /* asked directly, so that the project's own answer can be shown: it must be the session refusal, code 28000 */
      const h = { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + (renewed || first) };
      const res = await fetch(cfg.endpoint + '/rest/v1/rpc/sync_pull', { method: 'POST', headers: h, body: JSON.stringify({ after: 0, max_rows: 1 }), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      let body = null; try { body = await res.json(); } catch (e) { body = null; }
      line(!res.ok && !!body && body.code === '28000', 'the signed-out session is refused by the project at once', 'HTTP ' + res.status + (body && body.code ? ', code ' + body.code : ''));
      await finish('done');
    }),
    copy: () => run(async () => { await navigator.clipboard.writeText(report()); say('Copied. It holds no address, code, key or token.'); }),
    abandon: () => run(async () => { await finish('start'); say('Cleared. Nothing was kept on this device.'); })
  };
  /* forget everything: the databases are deleted, the key, the address and the session are dropped */
  async function finish(step) {
    for (const d of dbs.splice(0)) { try { await d.destroy(); } catch (e) { /* already gone */ } }
    if (account && account.state.user) { try { await account.signOut({ discardPending: true }); } catch (e) { /* nothing left to clear */ } }
    key = ''; email = ''; provider = null; account = null; ui.step = step; await look();
    if (step === 'done') say(ui.lines.every(l => l.startsWith('PASS')) ? 'All checks passed.' : 'A check failed. Copy the result and report it.', !ui.lines.every(l => l.startsWith('PASS')));
  }
  const report = () => ['Summit Gate B2 browser check', 'page address: ' + location.origin, 'project host: ' + new URL(cfg.endpoint).host.replace(/^[a-z0-9]+/, '<project>'), 'built from: ' + (cfg.commit || 'unknown'),
    'codes requested: ' + ui.requests].concat(ui.lines, ['left on this device afterwards: ' + ui.seen.keys + ' storage key(s), ' + ui.seen.dbs + ' database(s)', 'RESULT: ' + (ui.lines.length === 6 && ui.lines.every(l => l.startsWith('PASS')) ? 'PASS' : 'FAIL')]).join('\n');

  function draw() {
    const btn = (label, fn, cls) => el('button', { textContent: label, className: cls || '', disabled: ui.busy, onclick: fn }), kids = [];
    kids.push(el('div', {}, [el('span', { className: 'tag', textContent: 'DEVELOPMENT TEST · NOT THE PLANNER' })]), el('h1', { textContent: 'Summit sign-in test' }),
      el('p', { textContent: 'One sign-in by email code against the development project. It adds one made-up record, checks it, signs out, and forgets everything. Nothing here touches the planner or its data.' }));
    const seen = ui.seen || { keys: '…', dbs: '…', planner: [] };
    kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Where this page is' }), el('dl', {}, [el('dt', { textContent: 'This address' }), el('dd', { id: 'origin', textContent: location.origin }),
      el('dt', { textContent: 'Talks only to' }), el('dd', { id: 'endpoint', textContent: new URL(cfg.endpoint).host }), el('dt', { textContent: 'Planner data visible here' }), el('dd', { id: 'isolation', textContent: seen.planner.length ? 'YES: ' + seen.planner.join(', ') : 'none (' + seen.keys + ' storage keys, ' + seen.dbs + ' databases at this address)' })])]));
    if (seen.planner.length) { kids.push(el('p', { className: 'msg bad', id: 'msg', textContent: 'The planner\'s storage is visible at this address, so this is not a separate place. Stop: do not sign in here.' })); return app.replaceChildren(...kids); }
    if (ui.step === 'start') {
      const k = el('input', { type: 'password', id: 'key', autocomplete: 'off', spellcheck: false, placeholder: 'sb_publishable_…' }); k.setAttribute('aria-label', 'Public key');
      kids.push(el('section', { className: 'card' }, [el('h2', { textContent: '1. The project\'s public key' }), el('p', { textContent: 'The publishable (public) key of the development project. A secret key is refused. It is kept in this page\'s memory only.' }), el('label', {}, ['Public key', k]), btn('Continue', () => act.useKey(k.value), 'primary')]));
    } else if (ui.step === 'email' || ui.step === 'code') {
      const e = el('input', { type: 'email', id: 'email', autocomplete: 'off', spellcheck: false, value: email }), again = el('input', { type: 'checkbox', id: 'again' });
      const card = [el('h2', { textContent: '2. Your email address' }), el('p', { textContent: 'The address that already has an account on the development project. It is sent only to that project and is not kept or shown in the result.' }), el('label', {}, ['Email', e])];
      if (ui.requests) card.push(el('label', {}, [el('span', {}, [again, ' Ask for one more code (the mailer allows very few an hour)'])]));
      card.push(btn(ui.requests ? 'Send another code' : 'Send one code', () => act.send(e.value, again.checked), ui.requests ? '' : 'primary')); kids.push(el('section', { className: 'card' }, card));
      if (ui.step === 'code') {
        const c = el('input', { type: 'text', id: 'code', className: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, placeholder: '······' }); c.setAttribute('aria-label', 'Six-digit code');
        kids.push(el('section', { className: 'card' }, [el('h2', { textContent: '3. The six-digit code' }), el('p', { textContent: 'Type the code from the email. Do not open a link in it. The code is used once and is not kept.' }), el('label', {}, ['Code', c]), btn('Sign in and run the checks', () => act.verify(c.value), 'primary')]));
      }
      kids.push(btn('Stop and clear everything', act.abandon));
    } else kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Result' }), el('pre', { id: 'report', textContent: report() }), btn('Copy the result', act.copy, 'primary'), el('p', { textContent: 'This text holds no address, code, key or token. The made-up record stays in that account until the administrator deletes the user. You can close this page.' })]));
    const msg = el('p', { className: 'msg ' + (ui.msg ? (ui.bad ? 'bad' : 'good') : ''), id: 'msg', textContent: ui.msg }); msg.setAttribute('role', 'status'); kids.push(msg);
    app.replaceChildren(...kids);
  }
  look().then(() => { draw(); window.b2Ready = true; });
})();

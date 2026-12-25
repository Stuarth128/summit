/* The opt-in development page for sign-in and restore. Localhost only. See dev/SYNC-M3.md.
   Everything on screen is written with textContent, never as HTML, so a record or an address cannot run code.
   Default mode is SIMULATED: a pretend sign-in service that lives in this browser; no email, no real account. */
'use strict';
(function () {
  const app = document.getElementById('app');
  const el = (tag, props, kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); (kids || []).forEach(k => n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k)); return n; };
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) { app.replaceChildren(el('p', { textContent: 'This page only runs on a development machine (localhost).' })); return; }

  const P = 'summit.dev.account.', K_BACKEND = P + 'backend', K_HOSTED = P + 'hosted', TEST_USERS = ['ana@example.test', 'ben@example.test'];
  const ui = { email: '', sent: false, msg: '', bad: false, busy: false, records: [], status: null };
  let mode = 'simulated', provider, fake = null, account;

  function buildSimulated() {
    let state = null; try { state = JSON.parse(localStorage.getItem(K_BACKEND) || 'null'); } catch (e) { state = null; }
    fake = SyncFake.FakeAuth({ state, settings: { minInterval: 5000 } }); TEST_USERS.forEach(u => fake.createUser(u));
    /* the pretend service lives in this browser's storage so that it outlives a reload, as a real one would */
    const keep = () => { try { localStorage.setItem(K_BACKEND, JSON.stringify(fake.dump())); } catch (e) { /* too large for the demo: ignore */ } };
    const wrap = {}; ['requestCode', 'verifyCode', 'refresh', 'signOut', 'push', 'pull'].forEach(m => { wrap[m] = (...a) => fake[m](...a).finally(keep); });
    keep(); return wrap;
  }
  function start() {
    let hosted = null; try { hosted = JSON.parse(sessionStorage.getItem(K_HOSTED) || 'null'); } catch (e) { hosted = null; }
    if (hosted) { try { provider = SyncSupabase.Provider({ url: hosted.url, anonKey: hosted.key }); mode = 'hosted'; fake = null; } catch (e) { sessionStorage.removeItem(K_HOSTED); hosted = null; } }
    if (!hosted) { provider = buildSimulated(); mode = 'simulated'; }
    account = SyncAccount.Account({ provider, storage: localStorage, prefix: P + mode + '.', dbFor: id => SyncIdb.IdbDb('summit-dev-account-' + mode + '-' + id),
      lock: fn => (navigator.locks ? navigator.locks.request('summit-dev-account-session', fn) : fn()), syncLock: id => SyncIdb.webLock('summit-dev-account-' + id) });
    account.on(() => { refresh(); });
  }
  const say = (m, bad) => { ui.msg = m || ''; ui.bad = !!bad; };
  const words = e => (e && e.code === 'pending' ? e.message + ' Sync first, or sign out and discard them.' : (e && e.message) || 'Something went wrong.');
  async function run(fn) { if (ui.busy) return; ui.busy = true; draw(); try { await fn(); } catch (e) { say(words(e), true); } ui.busy = false; await refresh(); }
  async function refresh() {
    if (account.state.status === 'signed-in') { const o = account.open(); ui.status = await o.store.status(); const snap = await o.store.snapshot(); ui.records = Object.keys(snap).sort().map(k => k + '  =  ' + JSON.stringify(snap[k][1])); }
    else { ui.status = null; ui.records = []; }
    draw();
  }
  async function sync() { const r = await account.open().engine.sync(); say('Synced: sent ' + r.sent + ', received ' + r.changed + '.'); }

  const act = {
    send: () => run(async () => { ui.email = await account.requestCode(ui.email); ui.sent = true; say(mode === 'simulated' ? 'Code made. Look in the pretend inbox below.' : 'If that address has an account, a code is on its way.'); }),
    verify: code => run(async () => { await account.verify(ui.email, code); ui.sent = false; say('Signed in. Restoring…'); await sync(); const s = await account.open().store.status(); say('Restored ' + s.records + (s.records === 1 ? ' record.' : ' records.')); }),
    sync: () => run(sync),
    check: () => run(async () => { const d = new Date().toISOString().slice(0, 10), s = account.open().store; await s.set('h:' + d + ':h-demo', (await s.get('h:' + d + ':h-demo')) ? null : 1); say(''); }),
    note: text => run(async () => { await account.open().store.set('j:' + new Date().toISOString().slice(0, 10), { text: String(text || 'A made-up line').slice(0, 500) }); say(''); }),
    /* an independent copy of the account as a file, and bringing one back; see dev/SYNC-GATE-B.md */
    exportFile: () => run(async () => {
      const file = await SyncBackup.make(account.open().store), a = el('a', { download: 'summit-backup-' + new Date().toISOString().slice(0, 10) + '.json' });
      a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' })); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      say('Backup made: ' + file.count + (file.count === 1 ? ' record' : ' records') + ', fingerprint ' + file.sha256.slice(0, 12) + '.');
    }),
    restoreFile: input => run(async () => {
      const f = input.files && input.files[0]; if (!f) return; let file = null; try { file = JSON.parse(await f.text()); } catch (e) { file = null; }
      const store = account.open().store, empty = (await store.status()).records === 0, r = await SyncBackup.restore(store, file, { exact: empty });
      await sync(); const now = await SyncBackup.fingerprint(await SyncBackup.recordsOf(store));
      say('Restored ' + r.imported + ' of ' + r.count + (r.kept ? ' (' + r.kept + ' were already here or newer)' : '') + '. ' + (now === r.sha256 ? 'The account matches the file exactly.' : 'The account also holds newer records than the file.'));
    }),
    out: discard => run(async () => { await account.signOut({ discardPending: !!discard }); ui.sent = false; ui.email = ''; say('Signed out. This device no longer holds that account\'s records.'); }),
    offline: () => run(async () => { fake.online = !fake.online; say(fake.online ? 'Back online.' : 'Offline (simulated).'); }),
    revoke: () => run(async () => { fake.revokeAll(account.state.user.email); localStorage.setItem(K_BACKEND, JSON.stringify(fake.dump())); say('The pretend service ended this session. Sync to see what happens.'); }),
    reset: () => run(async () => { if (account.state.user) await account.signOut({ discardPending: true }); localStorage.removeItem(K_BACKEND); start(); say('The pretend service was emptied.'); }),
    hosted: (url, key) => run(async () => { SyncSupabase.Provider({ url, anonKey: key }); if (account.state.user) await account.signOut({ discardPending: true }); sessionStorage.setItem(K_HOSTED, JSON.stringify({ url: url.replace(/\/+$/, ''), key })); start(); say('Hosted development project set for this tab only.'); }),
    simulated: () => run(async () => { if (account.state.user) await account.signOut({ discardPending: true }); sessionStorage.removeItem(K_HOSTED); start(); say('Back to the simulated service.'); })
  };

  function draw() {
    const st = account.state, kids = [];
    const btn = (label, fn, cls) => el('button', { textContent: label, className: cls || '', disabled: ui.busy, onclick: fn });
    kids.push(el('div', {}, [el('span', { className: 'tag', textContent: mode === 'simulated' ? 'SIMULATED SIGN-IN' : 'HOSTED DEV PROJECT · UNVERIFIED' })]), el('h1', { textContent: 'Summit account' }),
      el('p', { textContent: mode === 'simulated' ? 'A pretend sign-in service that lives in this browser. No email is sent and no real account exists. It never touches the planner\'s own data.' : 'Talking to the project address typed below, with its public key, for this tab only. Development project and test users only.' }));
    const msg = el('p', { className: 'msg ' + (ui.msg ? (ui.bad ? 'bad' : 'good') : ''), id: 'msg', textContent: ui.msg }); msg.setAttribute('role', 'status');
    if (st.status !== 'signed-in') {
      const email = el('input', { type: 'email', id: 'email', value: ui.email || (st.user && st.user.email) || '', autocomplete: 'email', oninput: e => { ui.email = e.target.value; } }); ui.email = email.value;
      const card = [el('h2', { textContent: st.status === 'expired' ? 'Your session ended. Sign in again to continue.' : 'Sign in' })];
      if (st.status === 'expired') card.push(el('p', { textContent: 'Your records and anything not yet uploaded are still on this device.' }));
      card.push(el('label', {}, ['Email', email]), el('div', { className: 'row' }, [btn(ui.sent ? 'Send a new code' : 'Send code', act.send, ui.sent ? '' : 'primary')]));
      if (ui.sent) {
        const code = el('input', { type: 'text', id: 'code', className: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, placeholder: '······' });
        code.setAttribute('aria-label', 'Six-digit code');
        card.push(el('label', {}, ['Six-digit code', code]), el('div', { className: 'row' }, [btn('Sign in', () => act.verify(code.value), 'primary')]));
        if (mode === 'simulated') { const c = fake.inbox(ui.email); card.push(el('p', { id: 'inbox', textContent: c ? 'Pretend inbox for ' + ui.email + ': ' + c : 'Pretend inbox: nothing arrived. That address has no account.' })); }
      }
      if (mode === 'simulated') card.push(el('p', { textContent: 'Made-up test users: ' + TEST_USERS.join(', ') }));
      kids.push(el('section', { className: 'card' }, card));
    } else {
      const s = ui.status || { records: 0, pending: 0, cursor: 0 }, eng = account.open().engine.state;
      const note = el('input', { type: 'text', id: 'note', placeholder: 'A made-up journal line', maxLength: 500 });
      kids.push(el('section', { className: 'card' }, [
        el('h2', { id: 'who', textContent: 'Signed in as ' + st.user.email }),
        el('p', { id: 'status', textContent: s.records + ' records · ' + s.pending + ' waiting to upload · ' + (eng.status === 'error' ? 'last sync failed: ' + eng.error : eng.last ? 'synced' : 'not synced yet') }),
        el('div', { className: 'row' }, [btn('Sync now', act.sync, 'primary'), btn('Made-up check-in', act.check)]),
        el('label', {}, ['Journal line', note]), el('div', { className: 'row' }, [btn('Save line', () => act.note(note.value))]),
        (() => { const pick = el('input', { type: 'file', id: 'restore', accept: 'application/json,.json', onchange: e => act.restoreFile(e.target) }); pick.setAttribute('aria-label', 'Backup file to restore'); return el('div', { className: 'row' }, [btn('Export a backup', act.exportFile), el('label', {}, ['Restore from a backup file', pick])]); })(),
        el('div', { className: 'row' }, [btn('Sign out', () => act.out(false)), btn('Sign out and discard unsent', () => act.out(true), 'danger')]),
        el('ul', { id: 'records' }, ui.records.map(r => el('li', { textContent: r })))]));
    }
    kids.push(msg);
    if (mode === 'simulated') kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Simulate' }), el('div', { className: 'row' }, [btn(fake.online ? 'Go offline' : 'Go online', act.offline), st.status === 'signed-in' ? btn('End my session on the server', act.revoke) : el('span'), btn('Empty the pretend service', act.reset, 'danger')])]));
    const url = el('input', { type: 'url', id: 'hurl', placeholder: 'https://<project>.supabase.co', autocomplete: 'off' }), key = el('input', { type: 'password', id: 'hkey', placeholder: 'public anon key', autocomplete: 'off' });
    kids.push(el('section', { className: 'card' }, [el('h2', { textContent: 'Hosted development project' }),
      el('p', { textContent: 'Not verified yet. Only for the development project and test users, and only when the checklist in dev/SYNC-M3.md says so. The address and the public key are kept for this tab only and are never written to the repository. A secret key is refused.' }),
      el('label', {}, ['Project address', url]), el('label', {}, ['Public anon key', key]),
      el('div', { className: 'row' }, [btn('Use this project', () => act.hosted(url.value.trim(), key.value.trim())), mode === 'hosted' ? btn('Back to simulated', act.simulated) : el('span')])]));
    app.replaceChildren(...kids);
  }
  window.addEventListener('storage', e => { if (e.key && e.key.startsWith(P)) { account.reload(); refresh(); } });
  start(); refresh().then(() => { window.accountReady = true; });
})();

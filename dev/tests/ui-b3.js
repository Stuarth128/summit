/* Summit Preview (Gate B3), built and served locally, against the LOCAL stand-in for the project's API.
   SIMULATED: a made-up address, codes read from the test database, no real mail, no phone, Chromium only.
   Separate browser profiles stand in for the phone's separate stores (Safari, the installed app, a reinstall).
   Run by dev/tests/db/b3-page.sh. */
const { chromium } = require('playwright'), { execFileSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const PAGE = process.env.B3_PAGE, OTHER = process.env.B3_OTHER, DB = process.env.SUMMIT_TEST_DB, KEY = process.env.MOCK_KEY, API = process.env.B3_API, SITE = process.env.B3_SITE, EMAIL = 'drill-owner@example.test';
const sql = q => execFileSync('psql', ['-X', '-q', '-At', '-d', DB, '-c', q], { encoding: 'utf8' }).trim();
const code = () => sql("select code from auth.mock_otp where email = '" + EMAIL + "'"), sessions = () => Number(sql('select count(*) from auth.sessions'));
(async () => {
  const b = await chromium.launch(), all = [];
  async function profile(opts) {
    const ctx = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 390, height: 844 } }); if (opts && opts.installed) await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); });
    const s = { ctx, errs: [], logs: [], reqs: [] }; all.push(s);
    s.open = async url => { const p = await ctx.newPage(); p.on('pageerror', e => s.errs.push(e.message)); p.on('console', m => s.logs.push(m.text())); p.on('request', r => s.reqs.push(r.method() + ' ' + r.url())); await p.goto(url || PAGE); return p; };
    s.ready = async () => { const p = await s.open(); await p.waitForFunction(() => window.b3Ready); return p; };
    return s;
  }
  const idle = p => p.waitForFunction(() => window.b3Ready && !document.querySelector('button[disabled]'));
  const click = async (p, label) => { await p.getByRole('button', { name: label, exact: true }).first().click(); await idle(p); };
  const txt = (p, sel) => p.textContent(sel), num = async (p, sel) => parseInt(await p.textContent(sel), 10);
  const signIn = async p => { await p.fill('#key', KEY); await click(p, 'Continue'); await p.fill('#email', EMAIL); await click(p, 'Send one code'); const c = code(); await p.fill('#code', c); await click(p, 'Sign in'); await p.waitForSelector('#count'); return c; };
  const evidence = async p => { if (!(await p.$('#evidence'))) await click(p, 'Show the evidence'); return txt(p, '#evidence'); };
  const secrets = (text, extra) => [EMAIL, 'drill-owner', KEY, 'mock.', 'r.'].concat(extra || []).filter(x => x && (x === 'r.' ? /\br\.[0-9a-f-]{36}/.test(text) : text.includes(x)));
  const local = p => p.evaluate(async () => ({ keys: Object.keys(localStorage).sort(), dbs: (await indexedDB.databases()).map(d => d.name), caches: await caches.keys(), regs: (await navigator.serviceWorker.getRegistrations()).length }));
  const reload = async p => { await p.reload(); await p.waitForFunction(() => window.b3Ready); await idle(p); };

  /* ---- A. where it refuses to run ---- */
  { const s = await profile(), wrong = await s.open(OTHER);
    ok('on any other address it refuses to run', /was built for/.test(await txt(wrong, '#refused')) && !(await wrong.$('input'))); await wrong.close();
    const outer = await s.ctx.newPage(); await outer.setContent('<iframe src="' + PAGE + '" id="f" width="400" height="400"></iframe>'); await outer.waitForTimeout(800);
    ok('inside a frame it refuses to run', /inside another page/.test(await outer.frameLocator('#f').locator('#refused').textContent().catch(() => ''))); await outer.close();
    for (const [name, plant, want] of [['the planner\'s storage', () => localStorage.setItem('summit.kv.v1', '{}'), /planner's storage is visible/], ['an unknown storage key', () => localStorage.setItem('something-else', '1'), /did not create/],
      ['an unknown database', () => new Promise(r => { const q = indexedDB.open('someone-elses-db'); q.onsuccess = () => { q.result.close(); r(); }; }), /did not create/], ['the planner\'s photo database', () => new Promise(r => { const q = indexedDB.open('summit-photos'); q.onsuccess = () => { q.result.close(); r(); }; }), /planner's storage is visible/]]) {
      const c = await profile(), t = await c.ready(); await t.evaluate(plant); await reload(t).catch(() => {}); await t.waitForSelector('#msg');
      ok('it stops if ' + name + ' is visible at its address', want.test(await txt(t, '#msg')) && !(await t.$('input')) && !(await t.$('#key')), await txt(t, '#isolation')); await c.ctx.close(); }
    await s.ctx.close(); }

  /* ---- B. first copy (stands in for Safari): install, sign in, edit, offline, restart ---- */
  const S = await profile(), p = await S.ready();
  ok('it shows its own address, the one project host, "browser tab", no other storage, 0 of 3', (await txt(p, '#origin')) === new URL(PAGE).origin && (await txt(p, '#endpoint')) === new URL(API).host && /^browser tab/.test(await txt(p, '#mode')) && (await txt(p, '#isolation')) === 'none' && (await txt(p, '#sends')) === '0 of 3');
  const csp = await p.$eval('meta[http-equiv=Content-Security-Policy]', m => m.content);
  ok('the policy allows its own files, manifest and worker, and the one project address', csp.includes('connect-src ' + API + ';') && /manifest-src 'self'/.test(csp) && /worker-src 'self'/.test(csp) && /img-src 'self'/.test(csp) && /default-src 'none'/.test(csp) && !/unsafe|\*/.test(csp));
  const manifest = JSON.parse(fs.readFileSync(path.join(SITE, 'manifest.webmanifest'), 'utf8'));
  ok('it links its own manifest ("Summit Preview", root scope and start) and its own icon', manifest.name === 'Summit Preview' && manifest.scope === '/' && manifest.start_url === '/' && (await p.$eval('link[rel=manifest]', l => l.getAttribute('href'))) === 'manifest.webmanifest' && (await p.$eval('link[rel=apple-touch-icon]', l => l.getAttribute('href'))) === 'icon-180.png' && (await p.evaluate(() => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = 'icon-180.png'; }))) === 180);
  await p.waitForFunction(() => /in control; offline copy [0-9a-f]{12}$/.test(document.getElementById('sw').textContent) || (document.dispatchEvent(new Event('visibilitychange')), false), null, { timeout: 15000 });
  const version = (await txt(p, '#sw')).slice(-12); ok('its service worker takes control and stores an offline copy named for the package version', fs.readFileSync(path.join(SITE, 'config.js'), 'utf8').includes(version));
  ok('the offline copy holds exactly the package\'s files', (await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length)) === 12);
  await p.fill('#key', 'sb_secret_abcdefghijklmnop'); await click(p, 'Continue'); ok('a secret key is refused', /secret/.test(await txt(p, '#msg')) && !!(await p.$('#key')));
  await p.fill('#key', KEY); await click(p, 'Continue'); await p.fill('#email', EMAIL); await click(p, 'Send one code'); const c1 = code();
  ok('one code requested and counted', /^\d{6}$/.test(c1) && (await txt(p, '#sends')) === '1 of 3' && /accepted the request/.test(await txt(p, '#msg')));
  await p.check('#again'); await click(p, 'Send another code'); ok('a second request inside a minute is refused and not sent', /Wait a minute/.test(await txt(p, '#msg')) && (await txt(p, '#sends')) === '1 of 3' && S.reqs.filter(u => u.includes('/auth/v1/otp')).length === 1);
  ok('a pressed button clears the tick', !(await p.isChecked('#again'))); await p.check('#again');
  await p.fill('#code', '12'); await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('offline')); }); await p.waitForTimeout(300);
  ok('a redraw while typing does not wipe the fields', (await p.inputValue('#code')) === '12' && (await p.inputValue('#email')) === EMAIL && (await p.isChecked('#again')));
  await p.fill('#code', c1 === '000000' ? '111111' : '000000'); await click(p, 'Sign in'); ok('a wrong code does not sign in', /wrong, expired or already used/.test(await txt(p, '#msg')) && sessions() === 0);
  await p.fill('#code', c1); await click(p, 'Sign in'); await p.waitForSelector('#count'); ok('the right code signs in', sessions() === 1 && /^signed in, account [0-9a-f]{6}$/.test(await txt(p, '#who')));
  await click(p, 'Add a note'); await click(p, 'Add a note');
  ok('two notes are made, uploaded, and are made-up text', (await num(p, '#count')) === 2 && (await num(p, '#pending')) === 0 && sql("select count(*) from public.sync_records where v is not null") === '2' && /^made-up, browser tab/.test(await p.textContent('#notes li span')));
  if (process.env.B3_SHOT) await p.screenshot({ path: process.env.B3_SHOT, fullPage: true });
  ok('there is nowhere to type a record', (await p.$$('input:not([type=checkbox]), textarea, [contenteditable]')).length === 0);
  await S.ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); await click(p, 'Add a note'); await click(p, 'Change');
  ok('offline: edits are saved on the device and wait', (await num(p, '#count')) === 3 && (await num(p, '#pending')) === 2 && /Saved on this device/.test(await txt(p, '#msg')) && sql("select count(*) from public.sync_records where v is not null") === '2');
  await reload(p); ok('offline: the app opens from its own offline copy, still signed in, nothing lost', (await num(p, '#count')) === 3 && (await num(p, '#pending')) === 2 && (await txt(p, '#net')) === 'offline');
  await p.close(); const p2 = await S.ready();
  ok('offline: closed and opened again, the same', (await num(p2, '#count')) === 3 && (await num(p2, '#pending')) === 2);
  await S.ctx.setOffline(false); await click(p2, 'Sync now');
  ok('back online: the waiting edits upload', (await num(p2, '#pending')) === 0 && sql("select count(*) from public.sync_records where v is not null") === '3' && /In step/.test(await txt(p2, '#msg')));
  ok('no code was needed to come back', (await txt(p2, '#sends')) === '1 of 3' && sessions() === 1);

  /* ---- C. second copy (stands in for the installed app): its own store, its own sign-in ---- */
  const I = await profile({ installed: true }), q = await I.ready();
  ok('a second store starts empty and signed out, and reports "installed app"', /^installed app/.test(await txt(q, '#mode')) && !!(await q.$('#key')) && (await txt(q, '#sends')) === '0 of 3');
  const c2 = await signIn(q); await click(q, 'Sync now');
  ok('it signs in with its own code and has its own session', sessions() === 2 && (await txt(q, '#sends')) === '1 of 3' && c2 !== '');
  ok('it restores the same records: fingerprints match', (await num(q, '#count')) === 3 && (await txt(q, '#print')) === (await txt(p2, '#print')) && (await txt(q, '#who')) === (await txt(p2, '#who')), await txt(q, '#print'));
  ok('the two copies have different device names', (await txt(q, '#mode')).slice(-6) !== (await txt(p2, '#mode')).slice(-6));
  /* a conflict: both offline, both set the shared value, each makes another change; then both come back */
  await S.ctx.setOffline(true); await I.ctx.setOffline(true);
  await click(p2, 'Set it from this copy'); await click(p2, 'Delete'); await q.waitForTimeout(30); await click(q, 'Set it from this copy'); await click(q, 'Add a note');
  const mine = await txt(q, '#shared'); ok('offline in both: each holds its own version', (await txt(p2, '#shared')) !== mine && (await num(p2, '#pending')) === 2 && (await num(q, '#pending')) === 2);
  await S.ctx.setOffline(false); await I.ctx.setOffline(false); await click(p2, 'Sync now'); await click(q, 'Sync now'); await click(p2, 'Sync now');
  ok('online again: both show the same shared value (the later one), nothing waiting', (await txt(p2, '#shared')) === mine && (await txt(q, '#shared')) === mine && (await num(p2, '#pending')) === 0 && (await num(q, '#pending')) === 0);
  ok('and the same records: the delete and the new note both arrived, fingerprints match', (await num(p2, '#count')) === 4 && (await num(q, '#count')) === 4 && (await txt(q, '#print')) === (await txt(p2, '#print')));
  /* two tabs of the same store */
  const p3 = await S.ready(); await click(p3, 'Add a note'); await p2.waitForFunction(() => parseInt(document.getElementById('count').textContent, 10) === 5, null, { timeout: 8000 }).catch(() => {});
  ok('two tabs of one store: a change in one appears in the other without a reload', (await num(p2, '#count')) === 5 && (await num(p3, '#pending')) === 0); await p3.close();
  /* sign-out in the second copy */
  await I.ctx.setOffline(true); await click(q, 'Add a note'); await click(q, 'Sign out');
  ok('sign-out refuses while a change has not uploaded', /has not been uploaded/.test(await txt(q, '#msg')) && !!(await q.$('#count')) && sessions() === 2);
  await I.ctx.setOffline(false); await click(q, 'Sync now'); await click(q, 'Sign out');
  const evQ = await evidence(q), leftQ = await local(q);
  ok('sign-out: the project refuses the old session at once', /signed out: old session refused by the project at once \(HTTP 403, code 28000\)/.test(evQ) && sessions() === 1 && /Nothing is left here/.test(await txt(q, '#msg')));
  ok('sign-out: no session, key or records left in that store, and checked', /this device holds no session, key or records: VERIFIED/.test(evQ) && leftQ.dbs.length === 0 && JSON.stringify(leftQ.keys) === JSON.stringify(['summit-b3.acct.device', 'summit-b3.log', 'summit-b3.sends']), JSON.stringify(leftQ.keys));
  await click(p2, 'Sync now'); ok('the other copy is still signed in and still works', (await num(p2, '#count')) === 6 && /In step/.test(await txt(p2, '#msg')) && sessions() === 1);

  /* ---- D. a third store (stands in for delete and reinstall): everything comes back ---- */
  const N = await profile({ installed: true }), n = await N.ready(); await signIn(n); await click(n, 'Sync now');
  ok('a fresh store signs in and recovers everything: fingerprints match', (await num(n, '#count')) === 6 && (await txt(n, '#print')) === (await txt(p2, '#print')) && (await txt(n, '#sends')) === '1 of 3');
  await click(n, 'Renew the session now'); ok('the session renews on request', /was renewed/.test(await txt(n, '#msg')) && sessions() === 2);

  /* ---- E. evidence ---- */
  const ev = await evidence(p2);
  ok('the evidence names the address, mode, version, counts, fingerprint and a log with times', ev.includes('address: ' + new URL(PAGE).origin) && /running as: browser tab, device \w{6}/.test(ev) && ev.includes('package ' + version) && /records: 6 \(and 1 deleted\), waiting to upload: 0, fingerprint: [0-9a-f]{12}/.test(ev) && /\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ  opened as browser tab, \d+ min after the last entry; offline; session signed-in/.test(ev) && /signed in with a six-digit code/.test(ev) && /\(offline\)/.test(ev), ev.split('\n').slice(4, 10).join(' | ').slice(0, 260));
  ok('the evidence holds no address, key, code or token', secrets(ev, [c1, c2]).length === 0 && secrets(evQ, [c1, c2]).length === 0, secrets(ev, [c1, c2]).join(','));
  await click(p2, 'Copy the evidence'); ok('the copied text is the evidence', (await p2.evaluate(() => navigator.clipboard.readText())).split('\n')[0] === 'Summit Preview (Gate B3) evidence');
  ok('nothing private is drawn on the page', secrets(await p2.evaluate(() => document.getElementById('app').innerText), [c1]).length === 0);

  /* ---- F. the limit on code requests, per store ---- */
  { const L = await profile(), t = await L.ready(); let cut = 1; await t.route('**/auth/v1/otp', r => (cut-- > 0 ? r.abort() : r.continue()));
    await t.fill('#key', KEY); await click(t, 'Continue'); await t.fill('#email', EMAIL); await click(t, 'Send one code');
    ok('a request that fails still counts', /That request counted/.test(await txt(t, '#msg')) && (await txt(t, '#sends')) === '1 of 3' && !(await t.$('#code')));
    const old = () => t.evaluate(() => localStorage.setItem('summit-b3.sends', JSON.stringify(JSON.parse(localStorage.getItem('summit-b3.sends')).map(x => x - 120000))));
    await old(); await reload(t); await t.fill('#email', EMAIL); await click(t, 'Send another code'); ok('another request needs a deliberate tick', /Tick the box/.test(await txt(t, '#msg')) && (await txt(t, '#sends')) === '1 of 3');
    await t.check('#again'); await click(t, 'Send another code'); await old(); await reload(t); await t.fill('#email', EMAIL); await t.check('#again'); await click(t, 'Send another code');
    ok('after three there is no way to ask again, and a reload does not give them back', (await txt(t, '#sends')) === '3 of 3' && !!(await t.$('#nomore')) && (await t.getByRole('button', { name: /Send/ }).count()) === 0 && L.reqs.filter(u => u.includes('/auth/v1/otp')).length === 3, (await txt(t, '#sends')) + ' | ' + (await txt(t, '#msg')) + ' | ' + L.reqs.filter(u => u.includes('/auth/v1/otp')).length);
    await t.evaluate(() => localStorage.setItem('summit-b3.sends', 'garbage')); await reload(t); ok('a damaged count is treated as all used', (await txt(t, '#sends')) === '3 of 3'); await L.ctx.close(); }

  /* ---- G. a new version of the package: offered, never forced ---- */
  const cssBefore = fs.readFileSync(path.join(SITE, 'b3.css'), 'utf8'), swBefore = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8');
  fs.writeFileSync(path.join(SITE, 'b3.css'), cssBefore + '\n/* a later build */\n'); fs.writeFileSync(path.join(SITE, 'sw.js'), swBefore.replace(version, 'aaaaaaaaaaaa'));
  await p2.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); }); await p2.waitForSelector('#update', { timeout: 15000 });
  ok('a newer package is downloaded and waits; the running app is unchanged', /in control; offline copy/.test(await txt(p2, '#sw')) && (await txt(p2, '#sw')).includes(version) && (await num(p2, '#count')) === 6 && (await p2.evaluate(() => window.B3_CONFIG.version)) === version);
  await click(p2, 'Add a note'); ok('editing still works while an update waits', (await num(p2, '#count')) === 7 && (await num(p2, '#pending')) === 0);
  await Promise.all([p2.waitForEvent('load'), p2.getByRole('button', { name: 'Apply the update' }).click()]); await p2.waitForFunction(() => window.b3Ready); await idle(p2);
  const after = await local(p2); ok('applying it reloads once, keeps the session and records, and removes the old offline copy', JSON.stringify(after.caches) === '["summit-b3-aaaaaaaaaaaa"]' && (await num(p2, '#count')) === 7 && !(await p2.$('#update')) && /update applied by hand/.test(await evidence(p2)), JSON.stringify(after.caches));
  fs.writeFileSync(path.join(SITE, 'b3.css'), cssBefore); fs.writeFileSync(path.join(SITE, 'sw.js'), swBefore);

  /* ---- H. clear ---- */
  await click(p2, 'Clear this preview'); ok('clearing needs a deliberate tick', /Tick the box first/.test(await txt(p2, '#msg')) && !!(await p2.$('#count')));
  await p2.check('#sure'); await click(p2, 'Clear this preview'); const cl = await txt(p2, '#cleared'), leftS = await local(p2);
  ok('clear: everything of the preview is removed from the device and checked', /^CLEARED: VERIFIED — databases left: 0; storage keys left other than the code count: 0; offline copies left: 0; service workers: 0; codes requested from this copy: 1 of 3$/.test(cl) && JSON.stringify(leftS) === JSON.stringify({ keys: ['summit-b3.sends'], dbs: [], caches: [], regs: 0 }), cl);
  ok('clear also ended that copy\'s session on the service', sessions() === 1);
  await reload(p2); ok('after clearing, opening it again starts from nothing but the code count', !!(await p2.$('#key')) && (await txt(p2, '#sends')) === '1 of 3');

  /* ---- everywhere ---- */
  const live = all.filter(s => s !== undefined), hosts = [...new Set([].concat(...live.map(s => s.reqs)).map(u => new URL(u.split(' ')[1]).origin))].filter(h => h !== 'null');
  ok('requests went only to the app\'s own address and the one project address', hosts.every(h => h === new URL(PAGE).origin || h === API || h === new URL(OTHER).origin), hosts.join(' '));
  ok('the address and the codes never travelled in a web address', !live.some(s => s.reqs.some(u => u.includes('drill-owner') || u.includes(c1))));
  const errs = [].concat(...live.map(s => s.errs)), blocked = [].concat(...live.map(s => s.logs)).filter(l => /Content Security Policy|Refused to/.test(l));
  ok('no script errors, nothing blocked by the policy', !errs.length && !blocked.length, errs.concat(blocked).join(' | ').slice(0, 300));

  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { console.log(R.join('\n')); console.error('STOPPED: ' + e.message.split('\n').slice(0, 3).join(' / ')); process.exit(1); });

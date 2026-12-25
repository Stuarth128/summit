/* The Gate B2 browser page, built and served locally, against the LOCAL stand-in for the project's API.
   SIMULATED: a made-up address, codes read from the test database, no real mail. Run by dev/tests/db/b2-page.sh.
   Each scenario uses its own browser profile, because the page's two-request limit is kept per profile. */
const { chromium } = require('playwright'), { execFileSync } = require('node:child_process');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const PAGE = process.env.B2_PAGE, OTHER = process.env.B2_OTHER, DB = process.env.SUMMIT_TEST_DB, KEY = process.env.MOCK_KEY, API = process.env.B2_API, EMAIL = 'drill-owner@example.test';
const sql = q => execFileSync('psql', ['-X', '-q', '-At', '-d', DB, '-c', q], { encoding: 'utf8' }).trim();
const code = () => sql("select code from auth.mock_otp where email = '" + EMAIL + "'");
(async () => {
  const b = await chromium.launch();
  async function profile(init) {
    const ctx = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' }); if (init) await ctx.addInitScript(init);
    const s = { ctx, errs: [], logs: [], reqs: [] };
    s.open = async url => { const p = await ctx.newPage(); p.on('pageerror', e => s.errs.push(e.message)); p.on('console', m => s.logs.push(m.text())); p.on('request', r => s.reqs.push(r.method() + ' ' + r.url())); await p.goto(url); return p; };
    s.ready = async () => { const p = await s.open(PAGE); await p.waitForFunction(() => window.b2Ready); return p; };
    return s;
  }
  const idle = p => p.waitForFunction(() => !document.querySelector('button[disabled]'));
  const click = async (p, label) => { await p.getByRole('button', { name: label, exact: true }).click(); await idle(p); };
  const start = async p => { await p.fill('#key', KEY); await click(p, 'Continue'); };
  const otps = s => s.reqs.filter(u => u.startsWith('POST') && u.includes('/auth/v1/otp')).length;
  const secrets = (text, extra) => [EMAIL, 'drill-owner', KEY, 'mock.'].concat(extra || []).filter(x => x && text.includes(x));
  const local = p => p.evaluate(async () => ({ keys: Object.keys(localStorage), ss: sessionStorage.length, dbs: (await indexedDB.databases()).map(d => d.name), cookies: document.cookie }));

  /* ---- A. where it refuses to run ---- */
  { const s = await profile(), wrong = await s.open(OTHER);
    ok('on any other address the page refuses to run', /was built for/.test(await wrong.textContent('#refused')) && !(await wrong.$('input'))); await wrong.close();
    const outer = await s.ctx.newPage(); await outer.setContent('<iframe src="' + PAGE + '" id="f" width="600" height="400"></iframe>'); await outer.waitForTimeout(800);
    ok('inside a frame it refuses to run', /inside another page/.test(await outer.frameLocator('#f').locator('#refused').textContent().catch(() => '')) && (await outer.frameLocator('#f').locator('input').count()) === 0); await outer.close();
    const t = await s.ready(); await t.evaluate(() => localStorage.setItem('summit.kv.v1', '{}')); await t.reload(); await t.waitForFunction(() => window.b2Ready);
    ok('if the planner\'s storage is visible the page stops', /YES: summit\.kv\.v1/.test(await t.textContent('#isolation')) && !(await t.$('input'))); await s.ctx.close(); }

  /* ---- B. the whole run ---- */
  { const s = await profile(), p = await s.ready();
    ok('it shows its own address, the one project host, no planner data, and 0 of 2 requests', (await p.textContent('#origin')) === new URL(PAGE).origin && (await p.textContent('#endpoint')) === new URL(API).host && (await p.textContent('#isolation')) === 'none' && (await p.textContent('#sends')) === '0 of 2');
    const csp = await p.$eval('meta[http-equiv=Content-Security-Policy]', m => m.content);
    ok('the policy allows only this page\'s files and the one project address', /default-src 'none'/.test(csp) && /script-src 'self';/.test(csp) && /style-src 'self';/.test(csp) && csp.includes('connect-src ' + API + ';') && /manifest-src 'none'/.test(csp) && /worker-src 'none'/.test(csp) && !/unsafe|\*/.test(csp));
    ok('no manifest, no service worker, no inline script or style', (await p.$$('link[rel=manifest], script:not([src]), style, [style], [onclick]')).length === 0 && (await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);
    await p.fill('#key', 'sb_secret_abcdefghijklmnop'); await click(p, 'Continue'); ok('a secret key is refused', /secret/.test(await p.textContent('#msg')) && !!(await p.$('#key')));
    await start(p); await p.fill('#email', 'not-an-address'); await click(p, 'Send one code');
    ok('a malformed address is refused, nothing is sent, and it does not use a request', /does not look like/.test(await p.textContent('#msg')) && otps(s) === 0 && (await p.textContent('#sends')) === '0 of 2');
    await p.fill('#email', EMAIL); await click(p, 'Send one code'); const first = code();
    ok('one code was requested and counted', /^\d{6}$/.test(first) && otps(s) === 1 && (await p.textContent('#sends')) === '1 of 2' && /accepted the request/.test(await p.textContent('#msg')));
    ok('the address is then fixed', await p.$eval('#email', e => e.readOnly));
    await click(p, 'Send the second and last code'); ok('the second request needs a deliberate tick', /Tick the box/.test(await p.textContent('#msg')) && otps(s) === 1);
    await p.fill('#code', first === '000000' ? '111111' : '000000'); await click(p, 'Sign in and run the checks'); ok('a wrong code does not sign in and writes nothing', /wrong, expired or already used/.test(await p.textContent('#msg')) && !(await p.$('#report')) && sql('select count(*) from auth.sessions') === '0');
    await p.fill('#code', first); await click(p, 'Sign in and run the checks'); await p.waitForSelector('#report'); const report = await p.textContent('#report');
    ok('all six checks pass', (report.match(/^PASS /gm) || []).length === 6 && !/^FAIL /m.test(report) && /code 28000/.test(report));
    ok('the clean-up is reported separately and was verified', /CLEAN-UP on this device: VERIFIED — databases deleted, deleted; still present: 0; storage keys other than the send counter: 0; session storage: 0; cookies: 0/.test(report), (report.match(/^CLEAN-UP.*/m) || [''])[0]);
    ok('the session is reported separately, with the administrator\'s check named', /SESSION on the service: this page signed out and the project refused the old session\. The administrator confirms/.test(report) && sql('select count(*) from auth.sessions') === '0');
    ok('the result is PASS only with all of that', /RESULT: PASS$/.test(report) && /request 1 of 2: accepted by the project \(that is not proof of delivery\)/.test(report));
    ok('the result holds no address, code, key or token', secrets(report, [first]).length === 0, secrets(report, [first]).join(','));
    await click(p, 'Copy the result'); ok('the copied text is the same result', (await p.evaluate(() => navigator.clipboard.readText())) === report);
    const left = await local(p); ok('on the device afterwards: only the send counter, no database, no session storage, no cookie', JSON.stringify(left.keys) === '["summit-b2.sends"]' && left.dbs.length === 0 && left.ss === 0 && left.cookies === '', JSON.stringify(left));
    ok('the send counter holds times only', /^\[\d{13}\]$/.test(await p.evaluate(() => localStorage.getItem('summit-b2.sends'))));
    const shown = (await p.evaluate(() => document.documentElement.outerHTML)) + s.logs.join('\n'); ok('no address, code, key or token on the page or in the console', secrets(shown, [first]).length === 0);
    const hosts = [...new Set(s.reqs.map(u => new URL(u.split(' ')[1]).origin))]; ok('requests went only to the page\'s own address and the one project address', hosts.every(h => h === new URL(PAGE).origin || h === API), hosts.join(' '));
    ok('the address and the code never travelled in a web address', !s.reqs.some(u => u.includes('drill-owner') || u.includes(first)));
    ok('no script errors, nothing blocked by the policy', !s.errs.length && !s.logs.some(l => /Content Security Policy|Refused to/.test(l)), s.errs.join(' | '));
    await p.reload(); await p.waitForFunction(() => window.b2Ready); ok('after a reload the count is still 1 of 2', (await p.textContent('#sends')) === '1 of 2' && !!(await p.$('#key')));
    await s.ctx.close(); }

  /* ---- C. the limit of two requests, failures included, across a reload ---- */
  { const s = await profile(), p = await s.ready(); let cut = 1;
    await p.route('**/auth/v1/otp', r => (cut-- > 0 ? r.abort() : r.continue()));
    await start(p); await p.fill('#email', EMAIL); await click(p, 'Send one code');
    ok('a request that fails still counts', /No connection.*That request counted\. One more is possible/.test(await p.textContent('#msg')) && (await p.textContent('#sends')) === '1 of 2' && !(await p.$('#code')), await p.textContent('#msg'));
    ok('and nothing was sent again by itself', otps(s) === 1);
    await p.evaluate(() => { const e = document.getElementById('email'); e.readOnly = false; e.value = 'someone-else@example.test'; document.getElementById('again').checked = true; }); await click(p, 'Send the second and last code');
    ok('the second request cannot go to a different address', /same address as the first/.test(await p.textContent('#msg')) && otps(s) === 1 && (await p.textContent('#sends')) === '1 of 2');
    await p.check('#again'); await click(p, 'Send the second and last code');
    ok('the second request goes out and the count is 2 of 2', otps(s) === 2 && (await p.textContent('#sends')) === '2 of 2' && !!(await p.$('#code')));
    ok('there is no way to ask for a third', !!(await p.$('#nomore')) && (await p.getByRole('button', { name: /Send/ }).count()) === 0);
    const forced = await p.evaluate(() => { const b = Array.from(document.querySelectorAll('button')).find(x => /Sign in/.test(x.textContent)); return !!b; });
    await p.reload(); await p.waitForFunction(() => window.b2Ready); await start(p);
    ok('a reload does not give the requests back', forced && (await p.textContent('#sends')) === '2 of 2' && !!(await p.$('#nomore')) && (await p.getByRole('button', { name: /Send/ }).count()) === 0);
    await p.evaluate(() => localStorage.setItem('summit-b2.sends', 'garbage')); await p.reload(); await p.waitForFunction(() => window.b2Ready);
    ok('a damaged counter counts as all used', (await p.textContent('#sends')) === '2 of 2');
    await start(p); await click(p, 'Stop and clear everything'); const rep = await p.textContent('#report');
    ok('"Stop and clear everything" shows a result that is not a pass, with the clean-up verified', /RESULT: FAIL/.test(rep) && /CLEAN-UP on this device: VERIFIED/.test(rep) && /no session was created/.test(rep) && secrets(rep).length === 0);
    ok('three requests were never made', otps(s) === 2); await s.ctx.close(); }

  /* ---- D. something breaks after sign-in: the run stops safely ---- */
  { const s = await profile(), p = await s.ready(); await p.route('**/rest/v1/rpc/sync_push', r => r.abort());
    await start(p); await p.fill('#email', EMAIL); await click(p, 'Send one code'); const c = code(); await p.fill('#code', c); await click(p, 'Sign in and run the checks'); await p.waitForSelector('#report'); const rep = await p.textContent('#report');
    ok('a failure part-way is reported as a failed run, not left hanging', /FAIL the run stopped part-way — offline/.test(rep) && /RESULT: FAIL/.test(rep), (rep.match(/^(PASS|FAIL) .*/gm) || []).join(' | ').slice(0, 220));
    ok('it still signed out and the project refused the session', /PASS signed out on this device/.test(rep) && /PASS the signed-out session is refused by the project at once/.test(rep) && sql('select count(*) from auth.sessions') === '0');
    ok('and the device was cleaned and checked', /CLEAN-UP on this device: VERIFIED/.test(rep) && (await local(p)).dbs.length === 0 && secrets(rep, [c]).length === 0);
    ok('the page says not to start again', /did not pass.*Do not start again/.test(await p.textContent('#msg'))); await s.ctx.close(); }

  /* ---- E. the clean-up itself fails, then a later visit finds what was left ---- */
  { const s = await profile(() => { const real = indexedDB.deleteDatabase.bind(indexedDB); indexedDB.deleteDatabase = name => { if (window.name !== 'test-break-delete') return real(name); const r = {}; setTimeout(() => r.onerror && r.onerror(), 0); return r; }; });
    const p = await s.ready(); await start(p); await p.fill('#email', EMAIL); await click(p, 'Send one code'); const c = code();
    await p.evaluate(() => { window.name = 'test-break-delete'; }); await p.fill('#code', c); await click(p, 'Sign in and run the checks'); await p.waitForSelector('#report'); const rep = await p.textContent('#report');
    ok('when the databases cannot be deleted the result is not a pass', (rep.match(/^PASS /gm) || []).length === 6 && /CLEAN-UP on this device: NOT VERIFIED — databases failed, failed/.test(rep) && /RESULT: INCOMPLETE \(checks passed, clean-up not verified\)/.test(rep), (rep.match(/^(CLEAN-UP|RESULT).*/gm) || []).join(' | ').slice(0, 200));
    ok('and the data really is still there', (await local(p)).dbs.length === 2);
    await p.reload(); await p.waitForFunction(() => window.b2Ready);
    ok('opening the page while it still cannot clean up blocks it', /could not be confirmed clean/.test(await p.textContent('#msg')) && !(await p.$('input')) && /could not be removed/.test(await p.textContent('#leftover')));
    await p.evaluate(() => { window.name = ''; }); await p.reload(); await p.waitForFunction(() => window.b2Ready);
    ok('the next visit finds what an interrupted run left, removes it, and says so', /found and removed \(2 database\(s\)\); checked/.test(await p.textContent('#leftover')) && (await local(p)).dbs.length === 0 && !!(await p.$('#key')));
    await s.ctx.close(); }

  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { console.log(R.join('\n')); console.error('STOPPED: ' + e.message.split('\n')[0]); process.exit(1); });

/* The Gate B2 browser page, built and served locally, against the LOCAL stand-in for the project's API.
   SIMULATED: a made-up address, a code read from the test database, no real mail. Run by dev/tests/db/b2-page.sh. */
const { chromium } = require('playwright'), { execFileSync } = require('node:child_process');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const PAGE = process.env.B2_PAGE, OTHER = process.env.B2_OTHER, DB = process.env.SUMMIT_TEST_DB, KEY = process.env.MOCK_KEY, API = process.env.B2_API, EMAIL = 'drill-owner@example.test';
const code = () => execFileSync('psql', ['-X', '-q', '-At', '-d', DB, '-c', "select code from auth.mock_otp where email = '" + EMAIL + "'"], { encoding: 'utf8' }).trim();
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' }); const errs = [], logs = [], reqs = [];
  const open = async url => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => logs.push(m.text())); p.on('request', r => reqs.push(r.url())); await p.goto(url); return p; };
  const idle = p => p.waitForFunction(() => !document.querySelector('button[disabled]'));
  const click = async (p, label) => { await p.getByRole('button', { name: label, exact: true }).click(); await idle(p); };

  const wrong = await open(OTHER); ok('on any other address the page refuses to run', /was built for/.test(await wrong.textContent('#refused')) && !(await wrong.$('input')));
  await wrong.close();
  /* a plain page with no policy of its own tries to show the test page inside a frame */
  const outer = await ctx.newPage(); await outer.setContent('<iframe src="' + PAGE + '" id="f" width="600" height="400"></iframe>'); await outer.waitForTimeout(800);
  ok('inside a frame it refuses to run', /inside another page/.test(await outer.frameLocator('#f').locator('#refused').textContent().catch(() => '')) && (await outer.frameLocator('#f').locator('input').count()) === 0);
  await outer.close();

  /* the planner's storage visible at this address: the page must stop before any sign-in */
  const tainted = await open(PAGE); await tainted.evaluate(() => localStorage.setItem('summit.kv.v1', '{}')); await tainted.reload(); await tainted.waitForFunction(() => window.b2Ready);
  ok('if the planner\'s storage is visible the page stops', /YES: summit\.kv\.v1/.test(await tainted.textContent('#isolation')) && !(await tainted.$('input')));
  await tainted.evaluate(() => localStorage.clear()); await tainted.close();

  const p = await open(PAGE); await p.waitForFunction(() => window.b2Ready);
  ok('it shows its own address, the one project host, and that no planner data is visible', (await p.textContent('#origin')) === new URL(PAGE).origin && (await p.textContent('#endpoint')) === new URL(API).host && /^none/.test(await p.textContent('#isolation')));
  const csp = await p.$eval('meta[http-equiv=Content-Security-Policy]', m => m.content);
  ok('the policy allows only this page\'s files and the one project address', /default-src 'none'/.test(csp) && /script-src 'self';/.test(csp) && /style-src 'self';/.test(csp) && csp.includes("connect-src " + API + ';') && /manifest-src 'none'/.test(csp) && /worker-src 'none'/.test(csp) && !/unsafe|\*/.test(csp), csp.slice(0, 60) + '…');
  ok('no manifest, no service worker, no inline script or style', (await p.$$('link[rel=manifest], script:not([src]), style, [style], [onclick]')).length === 0 && (await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);
  await p.fill('#key', 'sb_secret_abcdefghijklmnop'); await click(p, 'Continue'); ok('a secret key is refused', /secret/.test(await p.textContent('#msg')) && !!(await p.$('#key')));
  await p.fill('#key', KEY); await click(p, 'Continue');
  await p.fill('#email', 'not-an-address'); await click(p, 'Send one code'); ok('a malformed address is refused before anything is sent', /does not look like/.test(await p.textContent('#msg')) && !reqs.some(u => u.includes('/auth/v1/otp')));
  await p.fill('#email', EMAIL); await click(p, 'Send one code'); const first = code();
  ok('one code was requested', /^\d{6}$/.test(first) && reqs.filter(u => u.includes('/auth/v1/otp')).length === 1);
  await click(p, 'Send another code'); ok('a second request needs a deliberate tick', /already requested/.test(await p.textContent('#msg')) && reqs.filter(u => u.includes('/auth/v1/otp')).length === 1);
  await p.fill('#code', first === '000000' ? '111111' : '000000'); await click(p, 'Sign in and run the checks'); ok('a wrong code does not sign in', /wrong, expired or already used/.test(await p.textContent('#msg')) && !(await p.$('#report')));
  await p.fill('#code', first); await click(p, 'Sign in and run the checks'); await p.waitForSelector('#report');
  const report = await p.textContent('#report');
  ok('all six checks pass and the result says so', (report.match(/^PASS /gm) || []).length === 6 && /RESULT: PASS/.test(report) && /code 28000/.test(report), (report.match(/^(PASS|FAIL) .*/gm) || []).join(' | ').slice(0, 300));
  ok('the result holds no address, code, key or token', ![EMAIL, first, KEY, 'mock.', 'drill-owner'].some(x => report.includes(x)) && /<project>|127\.0\.0\.1/.test(report));
  await click(p, 'Copy the result'); ok('the copied text is the same result', (await p.evaluate(() => navigator.clipboard.readText())) === report);
  const left = await p.evaluate(async () => ({ ls: localStorage.length, ss: sessionStorage.length, dbs: (await indexedDB.databases()).map(d => d.name), cookies: document.cookie, inputs: Array.from(document.querySelectorAll('input')).length }));
  ok('nothing is left on the device: no storage, no database, no cookie, no field', left.ls === 0 && left.ss === 0 && left.dbs.length === 0 && left.cookies === '' && left.inputs === 0, JSON.stringify(left));
  const shown = (await p.evaluate(() => document.documentElement.outerHTML)) + logs.join('\n');
  ok('no address, code, key or token on the page or in the console afterwards', ![EMAIL, first, KEY, 'mock.'].some(x => shown.includes(x)));
  const hosts = [...new Set(reqs.map(u => new URL(u).origin))].sort();
  ok('requests went only to the page\'s own address and the one project address', hosts.every(h => h === new URL(PAGE).origin || h === API || h === new URL(OTHER).origin), hosts.join(' '));
  ok('the address and the code never travelled in a web address', !reqs.some(u => u.includes('drill-owner') || u.includes(first)));
  ok('no script errors, nothing blocked by the policy', !errs.length && !logs.some(l => /Content Security Policy|Refused to/.test(l)), errs.concat(logs.filter(l => /Content Security|Refused/.test(l))).join(' | ').slice(0, 200));
  await p.reload(); await p.waitForFunction(() => window.b2Ready); ok('reloading starts again from nothing', !!(await p.$('#key')) && !(await p.$('#report')));
  ok('the code used does not work again', await (async () => { await p.fill('#key', KEY); await click(p, 'Continue'); await p.fill('#email', EMAIL); await click(p, 'Send one code'); const c2 = code(); await p.fill('#code', first === c2 ? '999999' : first); await click(p, 'Sign in and run the checks'); return /wrong, expired or already used/.test(await p.textContent('#msg')); })());
  await click(p, 'Stop and clear everything'); ok('"Stop and clear everything" returns to the start with nothing kept', !!(await p.$('#key')) && (await p.evaluate(async () => (await indexedDB.databases()).length)) === 0);
  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { console.log(R.join('\n')); console.error('STOPPED: ' + e.message.split('\n')[0]); process.exit(1); });

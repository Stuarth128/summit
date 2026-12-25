/* A --local-hosted Gate B2 package, served by dev/b2/serve.sh on the loopback address, opened in a real browser.
   Every request towards the (made-up) project address is intercepted and dropped, so nothing real is contacted.
   Run by dev/tests/db/b2-page.sh. */
const { chromium } = require('playwright');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const PORT = process.env.B2_LOCAL_PORT, EP = process.env.B2_LOCAL_ENDPOINT, PAGE = 'http://127.0.0.1:' + PORT + '/', KEY = 'sb_publishable_localmock';
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ serviceWorkers: 'block' }), seen = [], errs = [], logs = [];
  await ctx.route(EP + '/**', r => { seen.push({ url: r.request().url(), method: r.request().method(), headers: r.request().headers(), body: r.request().postData() }); return r.abort(); });
  const open = async url => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => logs.push(m.text())); await p.goto(url); return p; };
  const idle = p => p.waitForFunction(() => !document.querySelector('button[disabled]'));
  const click = async (p, label) => { await p.getByRole('button', { name: label, exact: true }).click(); await idle(p); };

  const named = await open('http://localhost:' + PORT + '/');
  ok('the same server under the name "localhost" is a different address, and the page refuses it', /was built for http:\/\/127\.0\.0\.1:/.test(await named.textContent('#refused')) && !(await named.$('input'))); await named.close();
  const p = await open(PAGE); await p.waitForFunction(() => window.b2Ready);
  ok('at http://127.0.0.1:<port> the page runs and shows that address', (await p.textContent('#origin')) === 'http://127.0.0.1:' + PORT && (await p.textContent('#endpoint')) === new URL(EP).host && (await p.textContent('#sends')) === '0 of 2' && (await p.textContent('#isolation')) === 'none');
  ok('the browser treats it as a secure place, with no certificate involved', await p.evaluate(() => window.isSecureContext && location.protocol === 'http:'));
  const csp = await p.$eval('meta[http-equiv=Content-Security-Policy]', m => m.content);
  ok('the same policy, naming only the https project address', csp.includes("connect-src " + EP + ";") && /default-src 'none'/.test(csp) && /manifest-src 'none'/.test(csp) && /worker-src 'none'/.test(csp) && !/unsafe|\*|127\.0\.0\.1|localhost/.test(csp));
  const cfg = await p.evaluate(() => window.B2_CONFIG); ok('built as local-hosted, without the plain-http switch', cfg.mode === 'local-hosted' && !('local' in cfg));
  await p.fill('#key', 'sb_secret_abcdefghijklmnop'); await click(p, 'Continue'); ok('a secret key is refused', /secret/.test(await p.textContent('#msg')));
  await p.fill('#key', KEY); await click(p, 'Continue'); await p.fill('#email', 'drill-owner@example.test'); await click(p, 'Send one code');
  const otp = seen.filter(x => x.url === EP + '/auth/v1/otp');
  ok('a request goes to the https project address, with the key as apikey only and no bearer token', otp.length === 1 && otp[0].method === 'POST' && otp[0].headers.apikey === KEY && !('authorization' in otp[0].headers) && /"create_user":false/.test(otp[0].body));
  ok('it was not answered (dropped by the test), and still counted as one of the two', /That request counted/.test(await p.textContent('#msg')) && (await p.textContent('#sends')) === '1 of 2');
  ok('nothing was sent anywhere else', seen.every(x => x.url.startsWith(EP + '/')) && seen.length === 1, seen.map(x => x.url).join(' '));
  await click(p, 'Stop and clear everything'); const rep = await p.textContent('#report');
  ok('stopping gives a result with the clean-up verified and no secrets', /CLEAN-UP on this device: VERIFIED/.test(rep) && /RESULT: FAIL/.test(rep) && !/drill-owner|sb_publishable_localmock/.test(rep) && /page address: http:\/\/127\.0\.0\.1:/.test(rep));
  ok('no script errors, nothing blocked by the policy', !errs.length && !logs.some(l => /Content Security Policy|Refused to/.test(l)), errs.join(' | '));
  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { console.log(R.join('\n')); console.error('STOPPED: ' + e.message.split('\n')[0]); process.exit(1); });

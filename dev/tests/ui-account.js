/* The development sign-in page in a real browser. SIMULATED sign-in only: nothing here reaches a real service.
   Needs Playwright with Chromium and the server on port 8765. Made-up users only. */
const { chromium } = require('playwright');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const URL = 'http://localhost:8765/dev/account.html', ANA = 'ana@example.test', BEN = 'ben@example.test', XSS = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ serviceWorkers: 'block' }); const errs = [], logs = [], outside = [];
  const page = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => logs.push(m.text())); p.on('request', r => { if (!r.url().startsWith('http://localhost:8765/')) outside.push(r.url()); }); await p.goto(URL); await p.waitForFunction(() => window.accountReady); return p; };
  const idle = p => p.waitForFunction(() => !document.querySelector('button[disabled]'));
  const click = async (p, label) => { await p.getByRole('button', { name: label, exact: true }).click(); await idle(p); };
  const signIn = async (p, email) => { await p.fill('#email', email); await p.getByRole('button', { name: /^Send (a new )?code$/ }).click(); await idle(p); const code = (await p.textContent('#inbox')).match(/(\d{6})$/)[1]; await p.fill('#code', code); await click(p, 'Sign in'); return code; };
  const records = p => p.$$eval('#records li', els => els.map(e => e.textContent));
  const app0 = await (async () => { const p = await ctx.newPage(); await p.goto('http://localhost:8765/'); await p.waitForSelector('.xpline'); const v = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(k => !k.startsWith('summit.dev.')).sort().map(k => [k, localStorage.getItem(k).length]))); await p.close(); return v; })();

  const p = await page();
  ok('the page says plainly that sign-in is simulated', /SIMULATED SIGN-IN/.test(await p.textContent('.tag')));
  await p.fill('#email', ANA); await click(p, 'Send code'); await p.fill('#code', '12345'); await click(p, 'Sign in');
  ok('a five-digit code is refused before anything is sent', /six digits/.test(await p.textContent('#msg')) && !(await p.$('#who')));
  await p.waitForTimeout(5200); await p.reload(); await p.waitForFunction(() => window.accountReady);
  const code = await signIn(p, ANA);
  ok('signing in with the six-digit code works', (await p.textContent('#who')) === 'Signed in as ' + ANA);
  await click(p, 'Made-up check-in'); await p.fill('#note', XSS); await click(p, 'Save line');
  ok('changes show as waiting to upload', /2 records · 2 waiting/.test(await p.textContent('#status')), await p.textContent('#status'));
  await click(p, 'Sign out'); ok('sign-out is refused while changes are waiting', /not been uploaded/.test(await p.textContent('#msg')) && !!(await p.$('#who')));
  await click(p, 'Sync now'); const before = await records(p);
  ok('after syncing nothing is waiting', /2 records · 0 waiting/.test(await p.textContent('#status')));
  ok('a record holding HTML is shown as text and runs nothing', (await p.evaluate(() => window.__xss)) === undefined && (await p.$$('#records img, #records script')).length === 0 && before.some(r => r.includes('<img src=x')));
  const sess = await p.evaluate(() => JSON.parse(localStorage.getItem('summit.dev.account.simulated.session')));
  await p.reload(); await p.waitForFunction(() => window.accountReady);
  ok('reloading stays signed in with the same records', (await p.textContent('#who')) === 'Signed in as ' + ANA && JSON.stringify(await records(p)) === JSON.stringify(before));

  /* delete the app: every database and every key of the account layer goes; only the pretend service remains */
  await p.evaluate(async () => { for (const d of await indexedDB.databases()) if (d.name.startsWith('summit-dev-account-')) await new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); }); Object.keys(localStorage).filter(k => k.startsWith('summit.dev.account.') && k !== 'summit.dev.account.backend').forEach(k => localStorage.removeItem(k)); });
  await p.reload(); await p.waitForFunction(() => window.accountReady);
  ok('after deleting the app the device is signed out and empty', !(await p.$('#who')) && (await p.evaluate(async () => (await indexedDB.databases()).filter(d => d.name.startsWith('summit-dev-account-')).length)) === 0);
  await p.waitForTimeout(5200); await p.fill('#email', ANA); await click(p, 'Send code'); await p.fill('#code', code); await click(p, 'Sign in');
  ok('the code used before does not work again', !(await p.$('#who')));
  await p.waitForTimeout(5200); await signIn(p, ANA);
  ok('fresh reinstall: signing in restores the same records', JSON.stringify(await records(p)) === JSON.stringify(before) && /Restored 2 records/.test(await p.textContent('#msg')), await p.textContent('#msg'));

  /* the session ends on the server */
  await click(p, 'Made-up check-in'); await click(p, 'End my session on the server'); await click(p, 'Sync now');
  ok('a dead session shows "sign in again" and says the records are kept', /session ended/i.test(await p.textContent('h2')) && (await p.inputValue('#email')) === ANA);
  ok('the dead tokens are removed from storage', (await p.evaluate(() => localStorage.getItem('summit.dev.account.simulated.session'))) === null);
  await p.waitForTimeout(5200); await signIn(p, ANA);
  ok('signing in again as the same person sends what was waiting', /2 records · 0 waiting/.test(await p.textContent('#status')), await p.textContent('#status'));

  const latest = await records(p);            /* the check-in was switched off again above, so this differs from the first list */
  /* a second open page follows sign-out; then another person on the same device */
  const p2 = await page(); ok('a second page is signed in too', (await p2.textContent('#who')) === 'Signed in as ' + ANA);
  await click(p, 'Sign out'); await p2.waitForFunction(() => !document.querySelector('#who'), null, { timeout: 5000 }).catch(() => {});
  ok('signing out in one page signs the other out', !(await p2.$('#who')));
  ok('her cached records are gone from the device', (await p.evaluate(async () => (await indexedDB.databases()).filter(d => d.name.startsWith('summit-dev-account-')).length)) === 0);
  await p2.close(); await signIn(p, BEN);
  ok('another person on the same device sees none of her records', (await p.textContent('#who')) === 'Signed in as ' + BEN && (await records(p)).length === 0);
  await click(p, 'Sign out'); await p.waitForTimeout(5200); await signIn(p, ANA);
  ok('and she gets hers back, including the last change', JSON.stringify(await records(p)) === JSON.stringify(latest) && latest.length === 2 && JSON.stringify(latest) !== JSON.stringify(before));

  /* nothing secret on screen or in the console; no request left the machine; the planner's storage untouched */
  const sess2 = await p.evaluate(() => JSON.parse(localStorage.getItem('summit.dev.account.simulated.session'))), shown = await p.evaluate(() => document.documentElement.outerHTML) + '\n' + logs.join('\n') + '\n' + p.url();
  ok('no token appears on the page, in the address or in the console', ![sess.access, sess.refresh, sess2.access, sess2.refresh].some(t => shown.includes(t)));
  await p.fill('#hurl', 'https://abcdefghijklmnopqrst.supabase.co'); await p.fill('#hkey', 'hdr.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.sig'); await click(p, 'Use this project');
  ok('a secret key typed into the hosted form is refused', /secret/.test(await p.textContent('#msg')) && /SIMULATED/.test(await p.textContent('.tag')));
  ok('no request left this machine', outside.length === 0, outside.join(' '));
  const app1 = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(k => !k.startsWith('summit.dev.')).sort().map(k => [k, localStorage.getItem(k).length])));
  ok('the planner\'s own storage was not touched', app0 === app1);
  ok('no script errors and no blocked inline script', !errs.length && !logs.some(l => /Content Security Policy/.test(l)), errs.concat(logs.filter(l => /Content Security/.test(l))).join(' | '));
  /* the recovery drill on screen: export, lose the server and the device copy, restore from the file */
  const [dl] = await Promise.all([p.waitForEvent('download'), click(p, 'Export a backup')]); const saved = await dl.path(), file = JSON.parse(require('fs').readFileSync(saved, 'utf8'));
  ok('export gives a file with every record and a fingerprint', file.format === 'summit-backup' && file.count === 2 && /^[0-9a-f]{64}$/.test(file.sha256), 'count ' + file.count);
  await click(p, 'Empty the pretend service'); await signIn(p, ANA);
  ok('after the service and the device are emptied the account holds nothing', (await records(p)).length === 0);
  const bent = JSON.parse(JSON.stringify(file)); bent.kv[Object.keys(bent.kv)[0]][0] += 1; require('fs').writeFileSync(saved + '.bent.json', JSON.stringify(bent));
  await p.setInputFiles('#restore', saved + '.bent.json'); await idle(p);
  ok('an altered file is refused and nothing is restored', /changed since it was made/.test(await p.textContent('#msg')) && (await records(p)).length === 0, await p.textContent('#msg'));
  await p.setInputFiles('#restore', saved); await idle(p);
  ok('restoring the real file brings back exactly the same records', /Restored 2 of 2\. The account matches the file exactly\./.test(await p.textContent('#msg')) && JSON.stringify(await records(p)) === JSON.stringify(latest) && /2 records · 0 waiting/.test(await p.textContent('#status')), await p.textContent('#msg'));
  await click(p, 'Sign out'); await p.waitForTimeout(5200); await signIn(p, ANA);
  ok('and a fresh sign-in gets them from the service', JSON.stringify(await records(p)) === JSON.stringify(latest));
  await click(p, 'Empty the pretend service');
  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { console.log(R.join('\n')); console.error('STOPPED: ' + e.message.split('\n')[0]); process.exit(1); });

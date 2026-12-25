/* The M3 gate in a real browser: two open pages on one account sharing one IndexedDB database.
   Needs Playwright with Chromium and the server on port 8765 (see ui-regression.js). Made-up data only. */
const { chromium } = require('playwright');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
const URL = 'http://localhost:8765/dev/sync-harness.html';
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ serviceWorkers: 'block' }); const errs = [];
  const NAME = 'summit-dev-gate-' + Date.now(), ACCT = 'acct-1-ana';
  const page = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(URL); await p.waitForFunction(() => window.harnessReady); await p.evaluate(([n, a]) => { window.S = SyncCore.AccountStore({ account: a, device: 'dev-phone', db: SyncIdb.IdbDb(n) }); }, [NAME, ACCT]); return p; };
  const app0 = await (async () => { const p = await ctx.newPage(); await p.goto('http://localhost:8765/'); await p.waitForSelector('.xpline'); const v = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k).length]))); await p.close(); return v; })();

  const p1 = await page(), p2 = await page();                                   /* both open before either writes */
  await p1.evaluate(() => S.set('h:2027-01-06:h-food', 1));
  await p2.evaluate(() => S.set('j:2027-01-06', { text: 'made-up line' }));
  await p1.evaluate(() => S.set('done:2027-01-06:t1', 1));
  const [t1, t2] = await Promise.all([p1.evaluate(() => S.set('h:2027-01-06:h-study', 1)), p2.evaluate(() => S.set('h:2027-01-06:h-study', 2))]);
  ok('two pages changing one record at once get different times', t1 !== t2, t1 + ' / ' + t2);
  /* a burst from both pages at once, different keys and one shared counter */
  await Promise.all([p1.evaluate(async () => { for (let i = 0; i < 40; i++) await S.set('box:a' + i, 1); }), p2.evaluate(async () => { for (let i = 0; i < 40; i++) await S.set('box:b' + i, 1); })]);
  ok('one page sees the other\'s change without reloading', (await p2.evaluate(() => S.get('h:2027-01-06:h-food'))) === 1);
  /* a change that throws part-way leaves nothing */
  const rolled = await p1.evaluate(async n => { const db = SyncIdb.IdbDb(n); try { await db.tx('rw', async t => { t.put('rec', 'half', [1, 1, 'd']); t.put('out', 'half', 1); throw new Error('stop'); }); } catch (e) { /* expected */ } return (await S.record('half')) === null; }, NAME);
  ok('a change that fails part-way saves nothing', rolled);
  /* cross-page notification */
  await p2.evaluate(() => { window.told = 0; S.onChange(() => { window.told++; }); });
  await p1.evaluate(() => S.set('energy:2027-01-06', 'low')); await p2.waitForTimeout(300);
  ok('the other page is told about a change', (await p2.evaluate(() => window.told)) >= 1);
  await p1.close(); await p2.close();

  const p3 = await page();                                                      /* everything closed, the app opened again */
  const st = await p3.evaluate(async () => ({ food: await S.get('h:2027-01-06:h-food'), line: await S.get('j:2027-01-06'), done: await S.get('done:2027-01-06:t1'), study: await S.get('h:2027-01-06:h-study'), status: await S.status() }));
  ok('after reopening, the first page\'s edits are there', st.food === 1 && st.done === 1);
  ok('after reopening, the second page\'s edit is there', !!st.line && st.line.text === 'made-up line');
  ok('the later of the two simultaneous changes stands', st.study === (t1 > t2 ? 1 : 2), 'value ' + st.study);
  ok('every record is still waiting to upload', st.status.records === 85 && st.status.pending === 85, JSON.stringify(st.status));
  /* reconcile: this page and a second page sync at the same moment to one pretend server (kept in this page) */
  const p4 = await page();
  const rec = await p3.evaluate(async ([n, a]) => {
    const server = SyncFake.FakeServer(), acct = server.createAccount('ana');
    const eng = () => SyncCore.Engine({ store: S, transport: SyncFake.FakeTransport(server), token: server.signIn(acct), lock: SyncIdb.webLock(n), batch: 20 });
    await Promise.all([eng().sync(), eng().sync()]);
    const other = SyncCore.AccountStore({ account: a, device: 'dev-mac', db: SyncIdb.IdbDb(n + '-mac') });
    await SyncCore.Engine({ store: other, transport: SyncFake.FakeTransport(server), token: server.signIn(acct), page: 30 }).sync();
    const out = { pending: (await S.status()).pending, server: server.inspect(acct), same: (await other.digest()) === (await S.digest()), serverSame: server.inspect(acct).digest === (await S.digest()) };
    await other.wipe(); return out;
  }, [NAME, ACCT]);
  ok('after syncing, nothing is waiting and the server has every record once', rec.pending === 0 && rec.server.count === 85 && rec.server.rev === 85, 'server versions ' + rec.server.rev);
  ok('another device receives exactly the same records', rec.same && rec.serverSame);
  ok('the other open page shows nothing waiting either', (await p4.evaluate(async () => (await S.status()).pending)) === 0);
  /* data written by a newer version of the app is refused and left alone */
  const newer = await p3.evaluate(async n => { await new Promise((res, rej) => { const r = indexedDB.open(n + '-v2', 99); r.onupgradeneeded = () => { r.result.createObjectStore('rec').put([1, 'keep', 'd'], 'k'); }; r.onsuccess = () => { r.result.close(); res(); }; r.onerror = () => rej(r.error); });
    let msg = ''; try { await SyncCore.AccountStore({ account: 'a', device: 'd', db: SyncIdb.IdbDb(n + '-v2') }).status(); } catch (e) { msg = e.message; }
    const kept = await new Promise(res => { const r = indexedDB.open(n + '-v2'); r.onsuccess = () => { const q = r.result.transaction('rec').objectStore('rec').get('k'); q.onsuccess = () => { r.result.close(); res(q.result); }; }; });
    indexedDB.deleteDatabase(n + '-v2'); return { msg, kept }; }, NAME);
  ok('data from a newer app version is refused and left untouched', /newer version/.test(newer.msg) && newer.kept && newer.kept[1] === 'keep', newer.msg);
  /* wipe, and the planner's own storage */
  await p4.close(); await p3.evaluate(() => S.wipe()); ok('wiping the account removes its database', (await p3.evaluate(async () => (await S.status()).records)) === 0);
  const app1 = await p3.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k).length])));
  ok('the planner\'s own storage was not touched', app0 === app1);
  await p3.evaluate(n => { indexedDB.deleteDatabase(n); }, NAME);
  ok('no script errors', !errs.length, errs.join(' | '));
  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})();

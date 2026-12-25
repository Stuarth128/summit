/* The recovery drill, on made-up records only:  node --test dev/tests/backup.test.js
   Export an account, lose everything, restore into an empty account, and compare record by record and by XP.
   SIMULATED service (dev/sync-fake.js). No real account, no real records, no network. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../../js/sync-core.js');
const Backup = require('../../js/sync-backup.js');
const { Account } = require('../../js/sync-account.js');
const { FakeAuth, MemoryDb, MemoryStorage } = require('../sync-fake.js');

const T0 = Date.UTC(2027, 0, 6, 16, 0, 0), ANA = 'ana@example.test', NEW = 'ana-restored@example.test';
function world() {
  const clock = { t: T0 }, auth = FakeAuth({ now: () => clock.t }); auth.createUser(ANA); auth.createUser(NEW);
  const browser = () => { const dbs = {}; return { storage: MemoryStorage(), dbs, dbFor: id => dbs[id] || (dbs[id] = MemoryDb()) }; };
  const app = b => Account({ provider: auth, storage: b.storage, dbFor: b.dbFor, now: () => clock.t });
  async function signIn(b, email) { const a = app(b); await a.requestCode(email); await a.verify(email, auth.inbox(email)); clock.t += 61000; return a; }
  return { clock, auth, browser, app, signIn };
}
/* the app as it is today, untouched, in a sandbox: its own Store and its own XP code */
function appSandbox() {
  const mem = {}, ctx = { localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } }, console, Date, Math, JSON, Object, Array, String, Number, isFinite };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../js/core.js'), 'utf8') + '\n;this.__api = { Store, G };', ctx); return ctx.__api;
}
const xpOf = kv => { const a = appSandbox(); a.Store.replaceAll(JSON.parse(JSON.stringify(kv))); return a.G.tally().total; };
/* a made-up year of use: habits, tasks done, check-ins, study hours, journal lines, money, and deletions */
async function fill(store, days) {
  await store.seed({ 'habit:h-food': { name: 'Meals', kind: 'check' }, 'habit:h-study': { name: 'Study', kind: 'num', unit: 'h' }, 'meta:profile': { name: 'Made-up Person', year: 2027 }, 'task:t1': { title: 'Made-up task', rule: { daily: true } } });
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    await store.importRecords([{ k: 'done:' + d + ':t1', t: T0 + i * 10 + 1, d: 'dev-a', v: i % 5 ? 1 : 0.5 }, { k: 'h:' + d + ':h-food', t: T0 + i * 10 + 2, d: 'dev-a', v: i % 3 ? 1 : null },
      { k: 'h:' + d + ':h-study', t: T0 + i * 10 + 3, d: 'dev-a', v: (i % 4) * 0.5 }, { k: 'j:' + d, t: T0 + i * 10 + 4, d: i % 2 ? 'dev-a' : 'dev-b', v: i % 7 ? { text: 'Made-up line ' + i + ' ñ é 😀 "quoted" <b>' } : null },
      { k: 'box:' + (i + 1), t: T0 + i * 10 + 5, d: 'dev-a', v: d }]);
  }
}

test('recovery drill: export, lose everything, restore into an empty account, same records and same XP', async () => {
  const w = world(), phone = w.browser(), a = await w.signIn(phone, ANA), store = a.open().store;
  await fill(store, 300); await a.open().engine.sync();
  const original = await Backup.recordsOf(store), originalXp = xpOf(await store.snapshot()), file = await Backup.make(store, () => w.clock.t);
  assert.equal(file.count, 4 + 300 * 5); assert.equal(file.count, original.length); assert.match(file.sha256, /^[0-9a-f]{64}$/);
  const text = JSON.stringify(file);                                   /* the file as it would sit on disk */
  assert.ok(original.some(r => r.v === null), 'the drill includes deletions');
  /* everything is lost: the device, and the account is replaced by an empty one */
  await a.signOut(); const fresh = w.browser(), b = await w.signIn(fresh, NEW);
  assert.equal(await b.open().store.size(), 0); await b.open().engine.sync(); assert.equal(await b.open().store.size(), 0, 'the new account really is empty');
  const report = await Backup.restore(b.open().store, JSON.parse(text), { exact: true });
  assert.deepEqual({ imported: report.imported, kept: report.kept, count: report.count }, { imported: 1504, kept: 0, count: 1504 });
  const r = await b.open().engine.sync(); assert.equal(r.sent, 1504); assert.equal(await b.open().store.outboxSize(), 0);
  /* a third device signs in to the restored account and receives everything from the server */
  const other = w.browser(), c = await w.signIn(other, NEW); await c.open().engine.sync();
  const restored = await Backup.recordsOf(c.open().store), d = Backup.diff(original, restored);
  assert.deepEqual({ missing: d.missing.length, extra: d.extra.length, different: d.different.length, same: d.same }, { missing: 0, extra: 0, different: 0, same: true }, 'record by record');
  assert.equal(await Backup.fingerprint(restored), file.sha256, 'the same fingerprint as the backup');
  assert.equal(xpOf(await c.open().store.snapshot()), originalXp, 'the same XP total'); assert.ok(originalXp > 10000);
  assert.equal(w.auth.server.inspect(w.auth.accountOf(NEW)).count, 1504); assert.equal(w.auth.server.inspect(w.auth.accountOf(NEW)).rev, 1504, 'each record uploaded exactly once');
});

test('independent route: the same file opens in the app as it is today, with the same XP', async () => {
  const w = world(), a = await w.signIn(w.browser(), ANA); await fill(a.open().store, 40);
  const file = await Backup.make(a.open().store), app = appSandbox();
  assert.equal(file.format, 'summit-backup'); app.Store.replaceAll(JSON.parse(JSON.stringify(file)).kv);          /* what "Load a plan or backup" does */
  assert.equal(app.G.tally().total, xpOf(await a.open().store.snapshot())); assert.equal(app.Store.get('j:2027-01-02').text.startsWith('Made-up line 1'), true);
});

test('a damaged, cut-short, altered or foreign file is refused and nothing is written', async () => {
  const w = world(), a = await w.signIn(w.browser(), ANA); await fill(a.open().store, 10); const file = await Backup.make(a.open().store);
  const b = await w.signIn(w.browser(), NEW), target = b.open().store, clone = () => JSON.parse(JSON.stringify(file));
  const bad = { 'not an object': 'hello', 'another format': { format: 'summit-plan', items: {} }, 'old backup without a fingerprint': { format: 'summit-backup', saved: 'x', kv: file.kv },
    'a record removed': (() => { const f = clone(); delete f.kv[Object.keys(f.kv)[3]]; return f; })(), 'a value changed': (() => { const f = clone(); f.kv['box:1'][1] = '2027-12-31'; return f; })(),
    'a time changed': (() => { const f = clone(); f.kv['box:1'][0] += 1; return f; })(), 'a record added': (() => { const f = clone(); f.kv['box:999'] = [1, 'x', 'dev-a']; f.count++; return f; })(),
    'a key out of bounds': (() => { const f = clone(); f.kv[''] = [1, 1, '']; return f; })(), 'a device id out of bounds': (() => { const f = clone(); f.kv['box:1'][2] = 'bad id!'; return f; })(), 'null': null };
  for (const name in bad) { const c = await Backup.check(bad[name]); assert.equal(c.ok, false, name); assert.ok(c.reason.length > 10); await assert.rejects(Backup.restore(target, bad[name], { exact: true }), e => e.code === 'bad_backup', name); }
  assert.deepEqual(await target.status(), { records: 0, pending: 0, cursor: 0 });
  assert.equal((await Backup.check(clone())).ok, true);
});

test('restore is safe to repeat, never replaces something newer, and refuses "exact" on an account that is not empty', async () => {
  const w = world(), a = await w.signIn(w.browser(), ANA); await fill(a.open().store, 10); const file = await Backup.make(a.open().store);
  const b = await w.signIn(w.browser(), NEW), s = b.open().store;
  assert.equal((await Backup.restore(s, file, { exact: true })).imported, 54); await assert.rejects(Backup.restore(s, file, { exact: true }), e => e.code === 'not_empty');
  const again = await Backup.restore(s, file); assert.deepEqual({ imported: again.imported, kept: again.kept }, { imported: 0, kept: 54 });
  w.clock.t += 5000; await s.set('box:1', 'changed after the backup'); const third = await Backup.restore(s, file);
  assert.equal(third.imported, 0); assert.equal(await s.get('box:1'), 'changed after the backup', 'the newer record stayed');
});

test('failures part-way: a failed save imports nothing; a broken upload finishes on retry with nothing doubled', async () => {
  const w = world(), a = await w.signIn(w.browser(), ANA); await fill(a.open().store, 120); const file = await Backup.make(a.open().store), want = file.count;
  const fresh = w.browser(), b = await w.signIn(fresh, NEW), s = b.open().store, db = fresh.dbFor(w.auth.accountOf(NEW));
  db.failCommits = 1; await assert.rejects(Backup.restore(s, file, { exact: true }), /storage full/); assert.deepEqual(await s.status(), { records: 0, pending: 0, cursor: 0 }, 'all or nothing');
  await Backup.restore(s, file, { exact: true }); assert.equal(await s.outboxSize(), want);
  /* the connection drops after some batches, an answer is lost, the app is closed and opened */
  const real = w.auth.push; let n = 0; w.auth.push = async (t, r) => { n++; if (n === 2) { const e = new Error('No connection.'); e.code = 'offline'; throw e; } const res = await real(t, r); if (n === 4) { const e = new Error('No connection.'); e.code = 'offline'; throw e; } return res; };
  await assert.rejects(b.open().engine.sync(), /No connection/); const left1 = await s.outboxSize(); assert.ok(left1 > 0 && left1 < want);
  await assert.rejects(b.open().engine.sync(), /No connection/);
  const reopened = w.app(fresh); await reopened.open().engine.sync(); w.auth.push = real; await reopened.open().engine.sync();
  assert.equal(await reopened.open().store.outboxSize(), 0); const inspect = w.auth.server.inspect(w.auth.accountOf(NEW));
  assert.equal(inspect.count, want); assert.equal(inspect.rev, want, 'the lost answer and the retries added no versions');
  const c = await w.signIn(w.browser(), NEW); await c.open().engine.sync(); assert.equal(await Backup.fingerprint(await Backup.recordsOf(c.open().store)), file.sha256);
});

test('if the restored records do not match the file, the device is put back exactly as it was', async () => {
  const w = world(), a = await w.signIn(w.browser(), ANA); await fill(a.open().store, 10); const file = await Backup.make(a.open().store);
  const b = await w.signIn(w.browser(), NEW), s = b.open().store; await s.set('meta:prefs', { theme: 'dark' }); await s.set('box:500', 'made-up, not in the backup');
  const before = await s.dumpState();
  /* a store that quietly drops half of what it is given, standing in for any fault between write and readback */
  const faulty = Object.assign({}, s, { importRecords: async recs => { await s.importRecords(recs.filter((_, i) => i % 2)); return recs.length; } });
  await assert.rejects(Backup.restore(faulty, file), e => e.code === 'verify_failed' && e.diff.missing.length === 27);
  assert.deepEqual(await s.dumpState(), before, 'records, outbox, cursor and clock are all back'); assert.equal(await s.outboxSize(), 2);
  assert.equal((await Backup.restore(s, file)).imported, 54, 'and a clean restore then works');
  /* exact mode: one record altered on the way in is caught, and the empty account is left empty */
  const c = await w.signIn(w.browser(), ANA); await c.signOut({ discardPending: true }); const d = await w.signIn(w.browser(), ANA), e2 = d.open().store; await e2.restoreState({ rec: [], out: [], cursor: 0, clock: 0 });
  const bent = Object.assign({}, e2, { importRecords: async recs => { const n = await e2.importRecords(recs); await e2.merge([{ k: 'box:2', t: Core.MAX_TIME - 1, d: 'zz', v: 'corrupted' }]); return n; } });
  await assert.rejects(Backup.restore(bent, file, { exact: true }), e => e.code === 'verify_failed' && e.diff.different.includes('box:2')); assert.equal((await e2.status()).records, 0);
});

test('the backup code has no way to reach the network, the app\'s storage or the old sync', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../js/sync-backup.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');   /* the code, without its comments */
  assert.equal(/fetch\(|XMLHttpRequest|localStorage|indexedDB|github|summit\.kv|console\./i.test(src), false);
  const read = f => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8'); assert.equal(/sync-backup/.test(read('index.html') + read('sw.js')), false);
});

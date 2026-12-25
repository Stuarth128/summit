/* Tests for the account sync foundation. Run from the repository root:  node --test dev/tests/sync.test.js
   Everything here is made up: two pretend accounts (Ana, Ben), pretend devices, a pretend server in memory. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../../js/sync-core.js');
const { FakeServer, FakeTransport, MemoryDb } = require('../sync-fake.js');

const T0 = Date.UTC(2027, 0, 6, 16, 0, 0);
function world() {
  const clock = { t: T0 };
  const server = FakeServer({ now: () => clock.t });
  /* a device: its own database, its own clock offset, its own line to the server */
  function device(account, id, opts) {
    const o = opts || {}, db = o.db || MemoryDb(), dev = { skew: o.skew || 0, db, id, account };
    dev.transport = FakeTransport(server);
    /* open() again stands for closing the app and starting it: a new store over what was saved */
    dev.open = () => { dev.store = Core.AccountStore({ account, device: id, db, now: () => clock.t + dev.skew }); dev.engine = Core.Engine({ store: dev.store, transport: dev.transport, token: dev.token, batch: o.batch, page: o.page }); return dev; };
    dev.token = server.signIn(account);
    return dev.open();
  }
  return { clock, server, device, tick: ms => { clock.t += ms || 1000; } };
}
/* the app's own XP code, loaded untouched into a sandbox with pretend storage */
function appXp(snapshot) {
  const mem = {}, ctx = { localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } }, console, Date, Math, JSON, Object, Array, String, Number, isFinite };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../js/core.js'), 'utf8') + '\n;this.__api = { Store, G };', ctx);
  ctx.__api.Store.replaceAll(JSON.parse(JSON.stringify(snapshot)));
  return ctx.__api.G.tally().total;
}
const xp = async store => appXp(await store.snapshot());
const HABITS = { 'habit:h-food': { name: 'Meals', kind: 'check' }, 'habit:h-study': { name: 'Study', kind: 'num', unit: 'h' } };
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const plain = () => Core.AccountStore({ account: 'a', device: 'x', db: MemoryDb(), now: () => 9e9 });

test('merge: any order of the same changes ends in the same state', async () => {
  const r = rng(7), recs = [];
  for (let i = 0; i < 300; i++) recs.push({ k: 'k' + Math.floor(r() * 12), t: 1000 + Math.floor(r() * 8), d: 'dev-' + Math.floor(r() * 3), v: r() < 0.25 ? null : { n: Math.floor(r() * 4) } });
  const run = async order => { const s = plain(); for (const x of order) await s.merge([x]); await s.merge(order); return s.digest(); };
  const base = await run(recs);
  for (let i = 0; i < 12; i++) assert.equal(await run(recs.slice().sort(() => r() - 0.5)), base);
  assert.equal(await run(recs.concat(recs).reverse()), base, 'repeats change nothing');
});

test('merge: with different times the result is the app\'s current rule (newest wins)', async () => {
  const r = rng(11), recs = [];
  for (let i = 0; i < 200; i++) recs.push({ k: 'k' + Math.floor(r() * 10), t: 1 + i, d: 'dev-' + Math.floor(r() * 3), v: r() < 0.2 ? null : i });
  const legacy = {}; recs.slice().sort(() => r() - 0.5).forEach(x => { if (!legacy[x.k] || x.t > legacy[x.k][0]) legacy[x.k] = [x.t, x.v]; });
  const s = plain(); await s.merge(recs.slice().sort(() => r() - 0.5));
  assert.deepEqual(await s.snapshot(), legacy);
});

test('equal timestamps: the larger device id wins everywhere; same device, a deletion wins', async () => {
  assert.ok(Core.compare({ t: 5, d: 'b', v: 1 }, { t: 5, d: 'a', v: 2 }) > 0);
  assert.ok(Core.compare({ t: 5, d: 'a', v: null }, { t: 5, d: 'a', v: 2 }) > 0);
  assert.ok(Core.compare({ t: 5, d: 'a', v: 2 }, { t: 5, d: 'a', v: 10 }) > 0, 'last resort: canonical text, "2" after "10"');
  assert.equal(Core.compare({ t: 5, d: 'a', v: { x: 1, y: 2 } }, { t: 5, d: 'a', v: { y: 2, x: 1 } }), 0, 'key order in a value does not matter');
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  await a.store.set('done:2027-01-06:t1', 1); await b.store.set('done:2027-01-06:t1', 0.5);          /* same millisecond */
  assert.equal((await a.store.record('done:2027-01-06:t1')).t, (await b.store.record('done:2027-01-06:t1')).t);
  await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
  assert.equal(await a.store.digest(), await b.store.digest()); assert.equal(await a.store.get('done:2027-01-06:t1'), 0.5);
});

test('bounds: keys, device ids, times, value size and batch size are limited, the same way everywhere', async () => {
  const s = plain(), big = 'x'.repeat(Core.MAX_VALUE);
  await assert.rejects(s.set('', 1), /bad key/); await assert.rejects(s.set('k'.repeat(Core.MAX_KEY + 1), 1), /bad key/);
  await assert.rejects(s.set('big', big), /too large/); await s.set('fits', 'x'.repeat(Core.MAX_VALUE - 2));
  assert.equal(Core.bytes('aé€😀'), 1 + 2 + 3 + 4, 'size is counted in bytes, not characters');
  assert.throws(() => Core.AccountStore({ account: 'a', device: 'bad id!', db: MemoryDb() }), /device id/);
  assert.throws(() => Core.AccountStore({ account: 'a', device: 'd'.repeat(65), db: MemoryDb() }), /device id/);
  for (const bad of [{ k: '', t: 1 }, { k: 'a', t: -1 }, { k: 'a', t: 1.5 }, { k: 'a', t: Core.MAX_TIME + 1 }, { k: 'a', t: '1' }, { k: 'a', t: 1, d: 'ñ' }, { k: 'a', t: 1, v: big }, null, 5])
    assert.equal(Core.valid(bad), false, JSON.stringify(bad).slice(0, 40));
  assert.equal(await s.merge([{ k: 'a', t: 1, v: big }, { k: '', t: 1, v: 1 }]), 0, 'out-of-bounds records from a server are ignored');
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  assert.deepEqual(w.server.push(a.token, [{ k: '', t: 1, v: 1 }, { k: 'x', t: -1, v: 1 }, { k: 'y', t: 1.5, v: 1 }, { k: 'z', t: 1, v: big }, { k: 'ok', t: 1, d: 'dev-a', v: 1 }]).results.map(r => r.status), ['invalid', 'invalid', 'invalid', 'invalid', 'accepted']);
  assert.throws(() => w.server.push(a.token, new Array(Core.MAX_BATCH + 1).fill({ k: 'n', t: 1 })), /too many/);
  for (let i = 0; i < 1203; i++) await a.store.importRecords([{ k: 'n' + i, t: 5, d: 'dev-a', v: i }]);
  await a.engine.sync(); assert.equal(w.server.inspect(ana).count, 1204, 'a large outbox goes out in batches within the limit');
});

test('deletes: a deletion is a record; newer delete wins, newer value brings the record back', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  await a.store.set('j:2027-01-05', { text: 'made-up line' }); await a.engine.sync(); await b.engine.sync();
  w.tick(); await b.store.del('j:2027-01-05'); await b.engine.sync(); await a.engine.sync();
  assert.equal(await a.store.get('j:2027-01-05', 'gone'), 'gone'); assert.equal((await a.store.record('j:2027-01-05')).v, null, 'the tombstone is kept');
  w.tick(); await a.store.set('j:2027-01-05', { text: 'written again' }); await a.engine.sync(); await b.engine.sync();
  assert.deepEqual(await b.store.get('j:2027-01-05'), { text: 'written again' });
  /* an old value arriving late must not undo a newer deletion */
  w.tick(); await b.store.del('j:2027-01-05'); await b.engine.sync();
  await a.store.merge([{ k: 'j:2027-01-05', t: T0 - 5000, d: 'dev-z', v: { text: 'stale' } }]);
  await a.engine.sync(); assert.equal(await a.store.get('j:2027-01-05', 'gone'), 'gone'); assert.equal(await a.store.digest(), await b.store.digest());
});

test('fresh reinstall: a new device signs in and gets the same records and the same XP', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  await a.store.seed(HABITS);
  await a.store.set('done:2027-01-06:t1', 1); await a.store.set('h:2027-01-06:h-food', 1); await a.store.set('h:2027-01-06:h-study', 1.5);
  await a.store.set('j:2027-01-06', { text: 'made-up line' }); await a.store.set('box:120', '2027-01-06'); await a.store.set('meta:prefs', { theme: 'dark' });
  await a.engine.sync();
  const before = { digest: await a.store.digest(), xp: await xp(a.store) };
  await a.store.wipe(); assert.equal(a.db.isEmpty(), true, 'the app was deleted: nothing local is left');
  const again = w.device(ana, 'dev-a2'); assert.equal(await again.store.size(), 0); await again.engine.sync();
  assert.equal(await again.store.digest(), before.digest); assert.equal(await xp(again.store), before.xp);
  assert.equal(before.xp, 20 + 5 + 45 + 10 + 24, 'task 20, check-in 5, study 45, journal 10, money 24');
  assert.equal(await again.store.outboxSize(), 0); assert.deepEqual(await again.store.get('meta:prefs'), { theme: 'dark' });
});

test('two accounts: neither can read or write the other (in the pretend server and on one shared device)', async () => {
  const w = world(), ana = w.server.createAccount('ana'), ben = w.server.createAccount('ben');
  const a = w.device(ana, 'dev-a'), b = w.device(ben, 'dev-b');
  await a.store.set('j:2027-01-06', { text: 'only for Ana' }); await a.store.set('done:2027-01-06:t1', 1); await a.engine.sync();
  await b.engine.sync(); assert.equal(await b.store.size(), 0, 'Ben pulls nothing of Ana\'s');
  /* Ben writes the same keys, and tries to name Ana's account in the request */
  await b.store.set('j:2027-01-06', { text: 'Ben\'s own' }); await b.engine.sync();
  w.server.push(b.token, [{ k: 'done:2027-01-06:t1', t: T0 + 9e5, d: 'dev-b', v: null, account: ana, user_id: ana }]);
  await a.engine.sync(); assert.deepEqual(await a.store.get('j:2027-01-06'), { text: 'only for Ana' }); assert.equal(await a.store.get('done:2027-01-06:t1'), 1);
  assert.equal(w.server.inspect(ana).count, 2); assert.equal(w.server.inspect(ben).count, 2);
  /* no token, a made-up token, a signed-out token */
  for (const bad of [undefined, 'fake-token-999', '']) { assert.throws(() => w.server.pull(bad, 0), /not signed in/); assert.throws(() => w.server.push(bad, []), /not signed in/); }
  w.server.signOut(b.token); await assert.rejects(b.engine.sync(), /not signed in/);
  /* Ana signs in on the device Ben used: one database per account, so nothing of Ben's shows up */
  const a2 = w.device(ana, 'dev-shared');
  assert.notEqual(a2.db, b.db); assert.equal(await a2.store.size(), 0);
  await a2.engine.sync(); assert.equal((await a2.store.digest()).includes('Ben'), false); assert.equal((await a2.store.get('j:2027-01-06')).text, 'only for Ana');
});

test('offline: changes wait in the outbox, survive a restart, and go out once', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'); const seen = [];
  a.engine.on(s => seen.push(s.status + ':' + s.pending));
  a.transport.online = false;
  await a.store.set('h:2027-01-06:h-food', 1); await a.store.set('done:2027-01-06:t1', 1);
  for (let i = 0; i < 5; i++) { w.tick(); await a.store.set('h:2027-01-06:h-study', 0.5 * (i + 1)); }    /* five edits of one record */
  assert.deepEqual(await a.store.status(), { records: 3, pending: 3, cursor: 0 }, 'what is waiting can be shown');
  await assert.rejects(a.engine.sync(), /offline/); await new Promise(r => setTimeout(r, 5));
  assert.equal(a.engine.state.status, 'error'); assert.equal(a.engine.state.error, 'offline'); assert.equal(a.engine.state.pending, 3);
  a.open();                                                                                              /* the app is closed and opened again */
  assert.equal(await a.store.outboxSize(), 3, 'the outbox was saved'); assert.equal(await a.store.get('h:2027-01-06:h-study'), 2.5);
  a.transport.online = true; const r = await a.engine.sync();
  assert.equal(r.sent, 3, 'one record per key, not one per edit'); assert.equal(await a.store.outboxSize(), 0);
  assert.equal(w.server.inspect(ana).rev, 3);
  await a.engine.sync(); assert.equal(w.server.inspect(ana).rev, 3, 'a second sync sends nothing');
  assert.ok(seen.includes('syncing:0') && seen.includes('error:3'), 'listeners hear about it: ' + seen.join(' '));
});

for (const order of [['a', 'b'], ['b', 'a']]) {
  test('offline conflict, reconnect order ' + order.join(' then ') + ': both devices end identical', async () => {
    const w = world(), ana = w.server.createAccount('ana'), dev = { a: w.device(ana, 'dev-a'), b: w.device(ana, 'dev-b') };
    await dev.a.store.seed(HABITS); await dev.a.store.set('h:2027-01-06:h-study', 1); await dev.a.engine.sync(); await dev.b.engine.sync();
    dev.a.transport.online = dev.b.transport.online = false;
    w.tick(); await dev.a.store.set('h:2027-01-06:h-study', 2); await dev.a.store.set('done:2027-01-06:t1', 1); await dev.a.store.set('j:2027-01-06', { text: 'from A' });
    w.tick(); await dev.b.store.set('h:2027-01-06:h-study', 3); await dev.b.store.set('h:2027-01-06:h-food', 1); await dev.b.store.del('j:2027-01-06');
    dev.a.transport.online = dev.b.transport.online = true;
    await dev[order[0]].engine.sync(); await dev[order[1]].engine.sync(); await dev[order[0]].engine.sync();
    assert.equal(await dev.a.store.digest(), await dev.b.store.digest()); assert.equal(await dev.a.store.digest(), w.server.inspect(ana).digest);
    assert.equal(await dev.a.store.get('h:2027-01-06:h-study'), 3, 'the later change wins'); assert.equal(await dev.a.store.get('j:2027-01-06', 'gone'), 'gone');
    assert.equal(await dev.a.store.get('done:2027-01-06:t1'), 1, 'a change to another record is kept'); assert.equal(await dev.a.store.get('h:2027-01-06:h-food'), 1);
    assert.equal(await xp(dev.a.store), await xp(dev.b.store));
  });
}

test('retries and lost answers: the same batch sent again adds nothing, and XP is not counted twice', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  await a.store.seed(HABITS); await a.store.set('done:2027-01-06:t1', 1); await a.store.set('h:2027-01-06:h-food', 1); await a.store.set('h:2027-01-06:h-study', 2);
  const want = await xp(a.store); assert.equal(want, 20 + 5 + 60);
  a.transport.loseAnswers = 2;                                  /* the server saved it; the phone never heard back, twice */
  await assert.rejects(a.engine.sync(), /answer lost/); assert.equal(await a.store.outboxSize(), 5, 'nothing was assumed delivered');
  await assert.rejects(a.engine.sync(), /answer lost/);
  const revAfterFirst = w.server.inspect(ana).rev; assert.equal(revAfterFirst, 5);
  a.transport.failRequests = 1; await assert.rejects(a.engine.sync(), /request failed/);
  await a.engine.sync(); await a.engine.sync(); await a.engine.sync();
  assert.equal(w.server.inspect(ana).rev, revAfterFirst, 'no new versions from the repeats'); assert.equal(w.server.inspect(ana).count, 5);
  assert.equal(await a.store.outboxSize(), 0);
  b.transport.loseAnswers = 1; await assert.rejects(b.engine.sync(), /answer lost/); assert.equal(await b.store.cursor(), 0, 'a lost page is asked for again');
  await b.engine.sync(); await b.engine.sync();
  assert.equal(await xp(b.store), want); assert.equal(await xp(a.store), want); assert.equal(await a.store.digest(), await b.store.digest());
});

test('a change made while a push is on its way stays in the outbox', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  await a.store.set('h:2027-01-06:h-study', 1);
  const real = a.transport.push; a.transport.push = async (t, recs) => { const res = await real(t, recs); w.tick(); await a.store.set('h:2027-01-06:h-study', 2); a.transport.push = real; return res; };
  await a.engine.sync();
  assert.equal(await a.store.outboxSize(), 0); assert.equal(await a.store.get('h:2027-01-06:h-study'), 2);
  assert.equal(w.server.pull(a.token, 0).records[0].v, 2, 'the later value was sent in the same sync, not lost');
});

test('clock skew: a clock far ahead is pulled back by the server; a clock behind can still change what it has seen', async () => {
  const w = world(), ana = w.server.createAccount('ana'), fast = w.device(ana, 'dev-fast', { skew: 86400000 }), slow = w.device(ana, 'dev-slow', { skew: -86400000 }), ok = w.device(ana, 'dev-ok');
  await fast.store.set('h:2027-01-06:h-study', 1); await fast.engine.sync();
  const stored = w.server.pull(ok.token, 0).records[0]; assert.equal(stored.t, T0 + Core.MAX_SKEW, 'not a day ahead');
  assert.equal((await fast.store.record('h:2027-01-06:h-study')).t, stored.t, 'the device took the server\'s time');
  await ok.engine.sync(); w.tick(60000); await ok.store.set('h:2027-01-06:h-study', 2);          /* a normal device edits it a minute later */
  await ok.engine.sync(); await fast.engine.sync(); assert.equal(await fast.store.get('h:2027-01-06:h-study'), 2, 'the fast clock does not win for a day');
  /* the fast device edits twice more; the last edit must still be the one that stands */
  w.tick(); await fast.store.set('h:2027-01-06:h-study', 3); await fast.engine.sync(); w.tick(); await fast.store.set('h:2027-01-06:h-study', 4); await fast.engine.sync();
  await ok.engine.sync(); assert.equal(await ok.store.get('h:2027-01-06:h-study'), 4);
  /* the slow device has seen the record, so its change lands after it */
  await slow.engine.sync(); w.tick(); await slow.store.set('h:2027-01-06:h-study', 5); await slow.engine.sync(); await ok.engine.sync(); await fast.engine.sync();
  assert.equal(await ok.store.get('h:2027-01-06:h-study'), 5); assert.equal(await fast.store.digest(), await ok.store.digest()); assert.equal(await slow.store.digest(), await ok.store.digest());
  /* known limit: a slow device that has NOT seen a newer record loses to it */
  const slow2 = w.device(ana, 'dev-slow2', { skew: -86400000 }); await slow2.store.set('h:2027-01-06:h-study', 9); await slow2.engine.sync();
  assert.equal(await slow2.store.get('h:2027-01-06:h-study'), 5);
});

test('interrupted work: a failed save changes nothing, and a sync cut off part-way finishes later', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a', { batch: 4, page: 3 }), b = w.device(ana, 'dev-b', { page: 3 });
  for (let i = 0; i < 10; i++) await a.store.set('box:' + (i + 1), '2027-01-06');
  const snap = await a.store.digest(); a.db.failCommits = 1;
  await assert.rejects(a.store.set('box:99', '2027-01-06'), /storage full/); assert.equal(await a.store.digest(), snap, 'nothing of the failed change was kept');
  assert.equal(await a.store.outboxSize(), 10);
  /* the connection dies after the first batch of 4 */
  const real = a.transport.push; let n = 0; a.transport.push = async (t, r) => { if (++n === 2) throw new Error('cut off'); return real(t, r); };
  await assert.rejects(a.engine.sync(), /cut off/); assert.equal(await a.store.outboxSize(), 6); assert.equal(w.server.inspect(ana).count, 4);
  a.transport.push = real; a.open(); await a.engine.sync(); assert.equal(w.server.inspect(ana).count, 10); assert.equal(w.server.inspect(ana).rev, 10);
  /* the other device: saving the second page fails; the cursor must not run ahead of the data */
  const realPull = b.transport.pull; let p = 0; b.transport.pull = async (t, after, lim) => { const res = await realPull(t, after, lim); if (++p === 2) b.db.failCommits = 1; return res; };
  await assert.rejects(b.engine.sync(), /storage full/); assert.equal(await b.store.cursor(), 3); assert.equal(await b.store.size(), 3);
  b.transport.pull = realPull; b.open(); await b.engine.sync(); assert.equal(await b.store.digest(), await a.store.digest());
});

/* ---------- the M3 gate: two open copies of the app on one account, sharing one database ---------- */
test('M3 gate: two open copies sharing storage keep both offline edits and both outbox entries, then reconcile', async () => {
  const w = world(), ana = w.server.createAccount('ana'), shared = MemoryDb();
  const tab1 = w.device(ana, 'dev-phone', { db: shared }), tab2 = w.device(ana, 'dev-phone', { db: shared });   /* both opened before either wrote */
  tab1.transport.online = tab2.transport.online = false;
  await tab1.store.set('h:2027-01-06:h-food', 1);
  await tab2.store.set('j:2027-01-06', { text: 'made-up line' });               /* tab 2 never saw tab 1's change in memory */
  await tab1.store.set('done:2027-01-06:t1', 1);
  /* both change the same record, at the same moment */
  const [t1, t2] = await Promise.all([tab1.store.set('h:2027-01-06:h-study', 1), tab2.store.set('h:2027-01-06:h-study', 2)]);
  assert.notEqual(t1, t2, 'two changes of one record never share a time on one device'); assert.equal(await tab1.store.get('h:2027-01-06:h-study'), t1 > t2 ? 1 : 2);
  const fresh = w.device(ana, 'dev-phone', { db: shared });                     /* everything is closed and the app is opened again */
  assert.equal(await fresh.store.get('h:2027-01-06:h-food'), 1, 'the first copy\'s edit survived');
  assert.deepEqual(await fresh.store.get('j:2027-01-06'), { text: 'made-up line' }, 'the second copy\'s edit survived');
  assert.equal(await fresh.store.outboxSize(), 4, 'all four records are still waiting to upload');
  /* reconcile: both old copies and the fresh one sync at once; another device then receives everything */
  tab1.transport.online = tab2.transport.online = true;
  await Promise.all([tab1.engine.sync(), tab2.engine.sync(), fresh.engine.sync()]); await fresh.engine.sync();
  assert.equal(await fresh.store.outboxSize(), 0); assert.equal(w.server.inspect(ana).count, 4); assert.equal(w.server.inspect(ana).rev, 4, 'overlapping syncs added no extra versions');
  const other = w.device(ana, 'dev-mac'); await other.engine.sync();
  assert.equal(await other.store.digest(), await fresh.store.digest()); assert.equal(await other.store.digest(), w.server.inspect(ana).digest);
  /* a change in one copy is seen by the other at once, and each is told so it can redraw */
  let told = 0; tab2.store.onChange(() => { told++; }); await tab1.store.set('energy:2027-01-06', 'low');
  assert.equal(await tab2.store.get('energy:2027-01-06'), 'low'); assert.equal(told, 1);
});

test('bringing existing records into an account is safe to repeat and never replaces something newer', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  /* the shape the app's own Store holds: key -> [time, value] */
  const legacy = { 'habit:h-food': [0, HABITS['habit:h-food']], 'h:2027-01-05:h-food': [T0 - 86400000, 1], 'done:2027-01-05:t1': [T0 - 86000000, 1], 'j:2027-01-04': [T0 - 2 * 86400000, null] };
  const asRecords = Object.keys(legacy).map(k => ({ k, t: legacy[k][0], d: '', v: legacy[k][1] }));
  await a.store.set('done:2027-01-05:t1', 0.5);                                  /* something newer already exists in the account */
  assert.equal(await a.store.importRecords(asRecords), 3); assert.equal(await a.store.importRecords(asRecords), 0, 'a second run changes nothing');
  assert.equal(await a.store.get('done:2027-01-05:t1'), 0.5, 'the newer record was kept'); assert.equal((await a.store.record('j:2027-01-04')).v, null, 'an old deletion comes along');
  const before = await a.store.digest(); a.db.failCommits = 1;
  await assert.rejects(a.store.importRecords([{ k: 'x1', t: 5, v: 1 }, { k: 'x2', t: 5, v: 2 }]), /storage full/); assert.equal(await a.store.digest(), before, 'an interrupted import leaves nothing half-done');
  await a.engine.sync(); const b = w.device(ana, 'dev-b'); await b.engine.sync(); assert.equal(await b.store.digest(), await a.store.digest());
  assert.equal(await xp(b.store), 5 + 10, 'one check-in and the half task');
});

test('the two applied migration files are frozen: their fingerprints have not changed', () => {
  const sha = f => require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../../supabase/migrations', f))).digest('hex');
  assert.equal(sha('20261225000000_summit_sync.sql'), '0141886b8c1b093834d24687b46bc3c2e8a1ef166f7712ec47bf41b910e8e057');
  assert.equal(sha('20261226000000_summit_sync_sessions.sql'), '9e5143e797f79c549ea4fb6b18405fd52820e5bb9b48b59f19975690251b5bf2');
});

test('the foundation is not part of the installed app', () => {
  const index = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8'), sw = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');
  assert.equal(/sync-core|sync-idb|sync-fake|sync-account|sync-supabase|sync-backup/.test(index + sw), false, 'the installed app does not load it');
  const src = fs.readFileSync(path.join(__dirname, '../../js/sync-core.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '../../js/sync-idb.js'), 'utf8');
  assert.equal(/localStorage|summit\.kv|summit\.sync'|fetch\(|supabase/i.test(src), false, 'no use of the app\'s storage, no network, no provider');
});

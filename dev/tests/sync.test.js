/* Tests for the account sync foundation. Run from the repository root:  node --test dev/tests/
   Everything here is made up: two pretend accounts (Ana, Ben), pretend devices, a pretend server in memory. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../../js/sync-core.js');
const { FakeServer, FakeTransport, MemoryStorage } = require('../sync-fake.js');

const T0 = Date.UTC(2027, 0, 6, 16, 0, 0);
function world() {
  const clock = { t: T0 };
  const server = FakeServer({ now: () => clock.t });
  /* a device: its own storage, its own clock offset, its own line to the server */
  function device(account, id, opts) {
    const o = opts || {}, storage = o.storage || MemoryStorage(), dev = { skew: o.skew || 0, storage, id, account };
    dev.transport = FakeTransport(server);
    dev.open = () => { dev.store = Core.LocalStore({ account, device: id, storage, now: () => clock.t + dev.skew }); dev.engine = Core.Engine({ store: dev.store, transport: dev.transport, token: dev.token, batch: o.batch, page: o.page }); return dev; };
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
const HABITS = { 'habit:h-food': { name: 'Meals', kind: 'check' }, 'habit:h-study': { name: 'Study', kind: 'num', unit: 'h' } };
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

test('merge: any order of the same changes ends in the same state', () => {
  const r = rng(7), recs = [];
  for (let i = 0; i < 300; i++) recs.push({ k: 'k' + Math.floor(r() * 12), t: 1000 + Math.floor(r() * 8), d: 'dev-' + Math.floor(r() * 3), v: r() < 0.25 ? null : { n: Math.floor(r() * 4) } });
  const run = order => { const s = Core.LocalStore({ account: 'a', device: 'x', storage: MemoryStorage(), now: () => 5000 }); order.forEach(x => s.merge([x])); s.merge(order); return s.digest(); };
  const base = run(recs);
  for (let i = 0; i < 25; i++) { const sh = recs.slice().sort(() => r() - 0.5); assert.equal(run(sh), base); }
  assert.equal(run(recs.concat(recs).reverse()), base, 'repeats change nothing');
});

test('merge: with different times the result is the app\'s current rule (newest wins)', () => {
  const r = rng(11), recs = [];
  for (let i = 0; i < 200; i++) recs.push({ k: 'k' + Math.floor(r() * 10), t: 1 + i, d: 'dev-' + Math.floor(r() * 3), v: r() < 0.2 ? null : i });
  const legacy = {}; recs.slice().sort(() => r() - 0.5).forEach(x => { if (!legacy[x.k] || x.t > legacy[x.k][0]) legacy[x.k] = [x.t, x.v]; });
  const s = Core.LocalStore({ account: 'a', device: 'x', storage: MemoryStorage(), now: () => 9e9 }); s.merge(recs.slice().sort(() => r() - 0.5));
  assert.deepEqual(s.snapshot(), legacy);
});

test('equal timestamps: the larger device id wins everywhere; same device, a deletion wins', () => {
  assert.ok(Core.compare({ t: 5, d: 'b', v: 1 }, { t: 5, d: 'a', v: 2 }) > 0);
  assert.ok(Core.compare({ t: 5, d: 'a', v: null }, { t: 5, d: 'a', v: 2 }) > 0);
  assert.equal(Core.compare({ t: 5, d: 'a', v: { x: 1, y: 2 } }, { t: 5, d: 'a', v: { y: 2, x: 1 } }), 0, 'key order in a value does not matter');
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  a.store.set('done:2027-01-06:t1', 1); b.store.set('done:2027-01-06:t1', 0.5);          /* same millisecond */
  assert.equal(a.store.record('done:2027-01-06:t1').t, b.store.record('done:2027-01-06:t1').t);
  return (async () => { await a.engine.sync(); await b.engine.sync(); await a.engine.sync();
    assert.equal(a.store.digest(), b.store.digest()); assert.equal(a.store.get('done:2027-01-06:t1'), 0.5); })();
});

test('deletes: a deletion is a record; newer delete wins, newer value brings the record back', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  a.store.set('j:2027-01-05', { text: 'made-up line' }); await a.engine.sync(); await b.engine.sync();
  w.tick(); b.store.del('j:2027-01-05'); await b.engine.sync(); await a.engine.sync();
  assert.equal(a.store.get('j:2027-01-05', 'gone'), 'gone'); assert.equal(a.store.record('j:2027-01-05').v, null, 'the tombstone is kept');
  w.tick(); a.store.set('j:2027-01-05', { text: 'written again' }); await a.engine.sync(); await b.engine.sync();
  assert.deepEqual(b.store.get('j:2027-01-05'), { text: 'written again' });
  /* an old value arriving late must not undo a newer deletion */
  w.tick(); b.store.del('j:2027-01-05'); await b.engine.sync();
  a.store.merge([{ k: 'j:2027-01-05', t: T0 - 5000, d: 'dev-z', v: { text: 'stale' } }]);
  await a.engine.sync(); assert.equal(a.store.get('j:2027-01-05', 'gone'), 'gone'); assert.equal(a.store.digest(), b.store.digest());
});

test('fresh reinstall: a new device signs in and gets the same records and the same XP', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  a.store.seed(HABITS);
  a.store.set('done:2027-01-06:t1', 1); a.store.set('h:2027-01-06:h-food', 1); a.store.set('h:2027-01-06:h-study', 1.5);
  a.store.set('j:2027-01-06', { text: 'made-up line' }); a.store.set('box:120', '2027-01-06'); a.store.set('meta:prefs', { theme: 'dark' });
  await a.engine.sync();
  const before = { digest: a.store.digest(), xp: appXp(a.store.snapshot()) };
  a.store.wipe(); assert.equal(a.storage.keys().length, 0, 'the app was deleted: nothing local is left');
  const again = w.device(ana, 'dev-a2'); assert.equal(again.store.size(), 0); await again.engine.sync();
  assert.equal(again.store.digest(), before.digest); assert.equal(appXp(again.store.snapshot()), before.xp);
  assert.equal(before.xp, 20 + 5 + 45 + 10 + 24, 'task 20, check-in 5, study 45, journal 10, money 24');
  assert.equal(again.store.outboxSize(), 0); assert.deepEqual(again.store.get('meta:prefs'), { theme: 'dark' });
});

test('two accounts: neither can read or write the other (in the pretend server and on one shared device)', async () => {
  const w = world(), ana = w.server.createAccount('ana'), ben = w.server.createAccount('ben');
  const a = w.device(ana, 'dev-a'), shared = MemoryStorage(), b = w.device(ben, 'dev-b', { storage: shared });
  a.store.set('j:2027-01-06', { text: 'only for Ana' }); a.store.set('done:2027-01-06:t1', 1); await a.engine.sync();
  await b.engine.sync(); assert.equal(b.store.size(), 0, 'Ben pulls nothing of Ana\'s');
  /* Ben writes the same keys, and tries to name Ana's account in the request */
  b.store.set('j:2027-01-06', { text: 'Ben\'s own' }); await b.engine.sync();
  w.server.push(b.token, [{ k: 'done:2027-01-06:t1', t: T0 + 9e5, d: 'dev-b', v: null, account: ana, user_id: ana }]);
  await a.engine.sync(); assert.deepEqual(a.store.get('j:2027-01-06'), { text: 'only for Ana' }); assert.equal(a.store.get('done:2027-01-06:t1'), 1);
  assert.equal(w.server.inspect(ana).count, 2); assert.equal(w.server.inspect(ben).count, 2);
  /* no token, a made-up token, a signed-out token */
  for (const bad of [undefined, 'fake-token-999', '']) { assert.throws(() => w.server.pull(bad, 0), /not signed in/); assert.throws(() => w.server.push(bad, []), /not signed in/); }
  w.server.signOut(b.token); await assert.rejects(b.engine.sync(), /not signed in/);
  /* Ana signs in on the device Ben used: separate storage keys, nothing of Ben's shows up */
  const a2 = w.device(ana, 'dev-shared', { storage: shared });
  assert.notEqual(a2.store.storageKey, b.store.storageKey); assert.equal(a2.store.size(), 0);
  await a2.engine.sync(); assert.equal(a2.store.digest().includes('Ben'), false); assert.equal(a2.store.get('j:2027-01-06').text, 'only for Ana');
});

test('offline: changes wait in the outbox, survive a restart, and go out once', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  a.transport.online = false;
  a.store.set('h:2027-01-06:h-food', 1); a.store.set('done:2027-01-06:t1', 1);
  for (let i = 0; i < 5; i++) { w.tick(); a.store.set('h:2027-01-06:h-study', 0.5 * (i + 1)); }    /* five edits of one record */
  await assert.rejects(a.engine.sync(), /offline/); assert.equal(a.store.outboxSize(), 3);
  a.open();                                                                                        /* the app is closed and opened again */
  assert.equal(a.store.outboxSize(), 3, 'the outbox was saved'); assert.equal(a.store.get('h:2027-01-06:h-study'), 2.5);
  a.transport.online = true; const r = await a.engine.sync();
  assert.equal(r.sent, 3, 'one record per key, not one per edit'); assert.equal(a.store.outboxSize(), 0);
  assert.equal(w.server.inspect(ana).rev, 3);
  await a.engine.sync(); assert.equal(w.server.inspect(ana).rev, 3, 'a second sync sends nothing');
});

for (const order of [['a', 'b'], ['b', 'a']]) {
  test('offline conflict, reconnect order ' + order.join(' then ') + ': both devices end identical', async () => {
    const w = world(), ana = w.server.createAccount('ana'), dev = { a: w.device(ana, 'dev-a'), b: w.device(ana, 'dev-b') };
    dev.a.store.seed(HABITS); dev.a.store.set('h:2027-01-06:h-study', 1); await dev.a.engine.sync(); await dev.b.engine.sync();
    dev.a.transport.online = dev.b.transport.online = false;
    w.tick(); dev.a.store.set('h:2027-01-06:h-study', 2); dev.a.store.set('done:2027-01-06:t1', 1); dev.a.store.set('j:2027-01-06', { text: 'from A' });
    w.tick(); dev.b.store.set('h:2027-01-06:h-study', 3); dev.b.store.set('h:2027-01-06:h-food', 1); dev.b.store.del('j:2027-01-06');
    dev.a.transport.online = dev.b.transport.online = true;
    await dev[order[0]].engine.sync(); await dev[order[1]].engine.sync(); await dev[order[0]].engine.sync();
    assert.equal(dev.a.store.digest(), dev.b.store.digest()); assert.equal(dev.a.store.digest(), w.server.inspect(ana).digest);
    assert.equal(dev.a.store.get('h:2027-01-06:h-study'), 3, 'the later change wins'); assert.equal(dev.a.store.get('j:2027-01-06', 'gone'), 'gone');
    assert.equal(dev.a.store.get('done:2027-01-06:t1'), 1, 'a change to another record is kept'); assert.equal(dev.a.store.get('h:2027-01-06:h-food'), 1);
    assert.equal(appXp(dev.a.store.snapshot()), appXp(dev.b.store.snapshot()));
  });
}

test('retries and lost answers: the same batch sent again adds nothing, and XP is not counted twice', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a'), b = w.device(ana, 'dev-b');
  a.store.seed(HABITS); a.store.set('done:2027-01-06:t1', 1); a.store.set('h:2027-01-06:h-food', 1); a.store.set('h:2027-01-06:h-study', 2);
  const want = appXp(a.store.snapshot()); assert.equal(want, 20 + 5 + 60);
  a.transport.loseAnswers = 2;                                  /* the server saved it; the phone never heard back, twice */
  await assert.rejects(a.engine.sync(), /answer lost/); assert.equal(a.store.outboxSize(), 5, 'nothing was assumed delivered');
  await assert.rejects(a.engine.sync(), /answer lost/);
  const revAfterFirst = w.server.inspect(ana).rev; assert.equal(revAfterFirst, 5);
  a.transport.failRequests = 1; await assert.rejects(a.engine.sync(), /request failed/);
  await a.engine.sync(); await a.engine.sync(); await a.engine.sync();
  assert.equal(w.server.inspect(ana).rev, revAfterFirst, 'no new versions from the repeats'); assert.equal(w.server.inspect(ana).count, 5);
  assert.equal(a.store.outboxSize(), 0);
  b.transport.loseAnswers = 1; await assert.rejects(b.engine.sync(), /answer lost/); assert.equal(b.store.cursor(), 0, 'a lost page is asked for again');
  await b.engine.sync(); await b.engine.sync();
  assert.equal(appXp(b.store.snapshot()), want); assert.equal(appXp(a.store.snapshot()), want); assert.equal(a.store.digest(), b.store.digest());
});

test('a change made while a push is on its way stays in the outbox', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  a.store.set('h:2027-01-06:h-study', 1);
  const real = a.transport.push; a.transport.push = async (t, recs) => { const res = await real(t, recs); w.tick(); a.store.set('h:2027-01-06:h-study', 2); a.transport.push = real; return res; };
  await a.engine.sync();
  assert.equal(a.store.outboxSize(), 0); assert.equal(a.store.get('h:2027-01-06:h-study'), 2);
  assert.equal(w.server.pull(a.token, 0).records[0].v, 2, 'the later value was sent in the same sync, not lost');
});

test('clock skew: a clock far ahead is pulled back by the server; a clock behind can still change what it has seen', async () => {
  const w = world(), ana = w.server.createAccount('ana'), fast = w.device(ana, 'dev-fast', { skew: 86400000 }), slow = w.device(ana, 'dev-slow', { skew: -86400000 }), ok = w.device(ana, 'dev-ok');
  fast.store.set('h:2027-01-06:h-study', 1); await fast.engine.sync();
  const stored = w.server.pull(ok.token, 0).records[0]; assert.equal(stored.t, T0 + Core.MAX_SKEW, 'not a day ahead');
  assert.equal(fast.store.record('h:2027-01-06:h-study').t, stored.t, 'the device took the server\'s time');
  await ok.engine.sync(); w.tick(60000); ok.store.set('h:2027-01-06:h-study', 2);          /* a normal device edits it a minute later */
  await ok.engine.sync(); await fast.engine.sync(); assert.equal(fast.store.get('h:2027-01-06:h-study'), 2, 'the fast clock does not win for a day');
  /* the fast device edits twice more; the last edit must still be the one that stands */
  w.tick(); fast.store.set('h:2027-01-06:h-study', 3); await fast.engine.sync(); w.tick(); fast.store.set('h:2027-01-06:h-study', 4); await fast.engine.sync();
  await ok.engine.sync(); assert.equal(ok.store.get('h:2027-01-06:h-study'), 4);
  /* the slow device has seen the record, so its change lands after it */
  await slow.engine.sync(); w.tick(); slow.store.set('h:2027-01-06:h-study', 5); await slow.engine.sync(); await ok.engine.sync(); await fast.engine.sync();
  assert.equal(ok.store.get('h:2027-01-06:h-study'), 5); assert.equal(fast.store.digest(), ok.store.digest()); assert.equal(slow.store.digest(), ok.store.digest());
  /* known limit: a slow device that has NOT seen a newer record loses to it */
  const slow2 = w.device(ana, 'dev-slow2', { skew: -86400000 }); slow2.store.set('h:2027-01-06:h-study', 9); await slow2.engine.sync();
  assert.equal(slow2.store.get('h:2027-01-06:h-study'), 5);
});

test('interrupted work: a failed save changes nothing, and a sync cut off part-way finishes later', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a', { batch: 4, page: 3 }), b = w.device(ana, 'dev-b', { page: 3 });
  for (let i = 0; i < 10; i++) a.store.set('box:' + (i + 1), '2027-01-06');
  const snap = a.store.digest(); a.storage.failWrites = 1;
  assert.throws(() => a.store.set('box:99', '2027-01-06'), /storage full/); assert.equal(a.store.digest(), snap, 'memory still matches what was saved');
  a.open(); assert.equal(a.store.digest(), snap);
  /* the connection dies after the first batch of 4 */
  const real = a.transport.push; let n = 0; a.transport.push = async (t, r) => { if (++n === 2) throw new Error('cut off'); return real(t, r); };
  await assert.rejects(a.engine.sync(), /cut off/); assert.equal(a.store.outboxSize(), 6); assert.equal(w.server.inspect(ana).count, 4);
  a.transport.push = real; a.open(); await a.engine.sync(); assert.equal(w.server.inspect(ana).count, 10); assert.equal(w.server.inspect(ana).rev, 10);
  /* the other device: storage fails while saving the second page; the cursor must not run ahead of the data */
  const realPull = b.transport.pull; let p = 0; b.transport.pull = async (t, after, lim) => { const res = await realPull(t, after, lim); if (++p === 2) b.storage.failWrites = 1; return res; };
  await assert.rejects(b.engine.sync(), /storage full/); assert.equal(b.store.cursor(), 3); assert.equal(b.store.size(), 3);
  b.transport.pull = realPull; b.open(); await b.engine.sync(); assert.equal(b.store.digest(), a.store.digest());
});

test('bad input: an invalid record is refused and does not block the rest; unreadable saved data is not wiped', async () => {
  const w = world(), ana = w.server.createAccount('ana'), a = w.device(ana, 'dev-a');
  const res = w.server.push(a.token, [{ k: '', t: 1, v: 1 }, { k: 'x', t: -1, v: 1 }, { k: 'y', t: 1.5, v: 1 }, { k: 'ok', t: 1, d: 'dev-a', v: 1 }]);
  assert.deepEqual(res.results.map(r => r.status), ['invalid', 'invalid', 'invalid', 'accepted']);
  assert.throws(() => a.store.set('', 1), /bad key/);
  const st = MemoryStorage(); st.setItem('summit.acct.v1.' + ana, '{not json');
  assert.throws(() => Core.LocalStore({ account: ana, device: 'd', storage: st }), /cannot be read/); assert.equal(st.getItem('summit.acct.v1.' + ana), '{not json');
});

test('the foundation never touches the app\'s own storage keys', () => {
  const st = MemoryStorage(), s = Core.LocalStore({ account: 'acct-1-ana', device: 'd', storage: st }); s.set('a', 1);
  assert.deepEqual(st.keys(), ['summit.acct.v1.acct-1-ana']);
  for (const k of ['summit.kv.v1', 'summit.sync', 'summit.theme', 'summit.device', 'summit.lvl']) assert.equal(st.getItem(k), null);
  const index = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8'), sw = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8');
  assert.equal(/sync-core|sync-fake/.test(index + sw), false, 'the installed app does not load it');
});

/* ---------- M3 integration gate (expected to fail today; see dev/SYNC.md) ----------
   Two copies of the app open on the same account in one browser (two tabs, or the installed app and Safari) share
   one storage area. Each LocalStore keeps its own copy in memory and writes the whole state back, so the second
   writer silently removes the first one's change and its outbox entry. This must pass before the engine is wired
   into the real app: either every change is a read-modify-write inside one IndexedDB transaction, or one tab is
   the only writer and the others send their changes to it. */
test('M3 gate: two open copies sharing storage keep both offline edits and both outbox entries', { todo: 'fails until M3: LocalStore caches and rewrites the whole state' }, () => {
  const shared = MemoryStorage(), mk = id => Core.LocalStore({ account: 'acct-1-ana', device: id, storage: shared, now: () => T0 });
  const tab1 = mk('dev-tab'), tab2 = mk('dev-tab');                 /* both opened before either wrote */
  tab1.set('h:2027-01-06:h-food', 1);
  tab2.set('j:2027-01-06', { text: 'made-up line' });               /* written from tab 2's stale copy */
  const fresh = mk('dev-tab');                                       /* the app is closed and opened again */
  assert.equal(fresh.get('h:2027-01-06:h-food'), 1, 'the first tab\'s edit survived');
  assert.deepEqual(fresh.get('j:2027-01-06'), { text: 'made-up line' }, 'the second tab\'s edit survived');
  assert.equal(fresh.outboxSize(), 2, 'both are still waiting to upload');
});

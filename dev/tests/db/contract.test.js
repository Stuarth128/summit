/* The M1 engine talking to the real SQL functions on a LOCAL PostgreSQL (through psql), to check that the database
   keeps the same contract as the pretend server. Run by dev/tests/db/run.sh, which sets SUMMIT_TEST_DB.
   Made-up users only. This is not a test of a hosted project. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const Core = require('../../../js/sync-core.js');
const { MemoryStorage } = require('../../sync-fake.js');
const DB = process.env.SUMMIT_TEST_DB;
const ANA = '00000000-0000-4000-8000-00000000000a', BEN = '00000000-0000-4000-8000-00000000000b';

function sql(script, vars) {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', DB];
  Object.keys(vars || {}).forEach(k => args.push('-v', k + '=' + vars[k]));
  const out = execFileSync('psql', args, { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim().split('\n');
  return out[out.length - 1];
}
const asUser = (uid, call, vars) => JSON.parse(sql("begin;\nselect set_config('request.jwt.claims', :'claims', true) \\gset x_\nset local role authenticated;\n" + call + '\ncommit;\n',
  Object.assign({ claims: JSON.stringify({ sub: uid, role: 'authenticated' }) }, vars)));
/* the same shape as the pretend connection, with the same switch for a lost answer */
function PgTransport() {
  const t = { loseAnswers: 0,
    async push(uid, records) { const r = asUser(uid, "select public.sync_push(:'payload'::jsonb);", { payload: JSON.stringify(records) }); if (t.loseAnswers > 0) { t.loseAnswers--; throw new Error('answer lost'); } return r; },
    async pull(uid, after, limit) { const r = asUser(uid, 'select public.sync_pull(' + Number(after || 0) + ', ' + Number(limit || 500) + ');'); if (t.loseAnswers > 0) { t.loseAnswers--; throw new Error('answer lost'); } return r; } };
  return t;
}
let tick = 0;
function device(uid, id, opts) {
  const o = opts || {}, d = { transport: PgTransport(), storage: MemoryStorage() };
  d.store = Core.LocalStore({ account: uid, device: id, storage: d.storage, now: () => Date.now() - 60000 + (tick++) + (o.skew || 0) });
  d.engine = Core.Engine({ store: d.store, transport: d.transport, token: uid, batch: o.batch, page: o.page });
  return d;
}
const reset = () => sql('delete from public.sync_records; delete from public.sync_accounts;');
const serverDigest = uid => sql("select coalesce(jsonb_agg(jsonb_build_array(k, t, d, v) order by k collate \"C\"), '[]')::text from public.sync_records where user_id = :'u'", { u: uid });
const localDigest = s => JSON.stringify(JSON.parse(s.digest()));
const opt = { skip: !DB && 'set SUMMIT_TEST_DB (use dev/tests/db/run.sh)' };

test('database: canonical text and the merge order are the same in SQL and in the app', opt, () => {
  const values = [1, 0, -2.5, 1.5, true, false, 'a', '', 'q"x\\y', 'línea ñ', 'tab\there', 'nl\nx', [], {}, [1, [2, { b: 1, a: [] }]], { b: 1, a: 2, aa: 3, B: 4, '': 5 }, { text: 'made-up', n: { z: null, y: [true, 'x'] } }, 1000000, 0.001, 'é', { 'k"ey': 1 }];
  values.forEach(v => assert.equal(sql("select public.sync_canon(:'j'::jsonb)", { j: JSON.stringify(v) }), Core.canon(v), 'canon of ' + JSON.stringify(v)));
  const recs = []; values.concat([null]).forEach((v, i) => { recs.push({ t: 5, d: 'dev-a', v }); if (i % 3 === 0) recs.push({ t: 5, d: 'dev-b', v }); if (i % 5 === 0) recs.push({ t: 6, d: '', v }); });
  const pairs = []; for (let i = 0; i < recs.length; i += 2) for (let j = 0; j < recs.length; j += 3) pairs.push([recs[i], recs[j]]);
  const got = JSON.parse(sql("select jsonb_agg(public.sync_compare((p->0->>'t')::bigint, p->0->>'d', nullif(p->0->'v', 'null'), (p->1->>'t')::bigint, p->1->>'d', nullif(p->1->'v', 'null')) order by o) from jsonb_array_elements(:'j'::jsonb) with ordinality as e(p, o)", { j: JSON.stringify(pairs) }));
  pairs.forEach((p, i) => assert.equal(got[i], Math.sign(Core.compare(p[0], p[1])), JSON.stringify(p)));
  assert.ok(pairs.length > 100);
});

test('database: fresh reinstall gets the same records back, across pages', opt, async () => {
  reset(); const a = device(ANA, 'dev-a', { batch: 7 });
  for (let i = 0; i < 23; i++) a.store.set('box:' + i, '2027-01-06');
  a.store.set('j:2027-01-06', { text: 'made-up line', n: [1, 2] }); a.store.set('meta:prefs', { theme: 'dark' }); a.store.del('box:3');
  await a.engine.sync(); const before = a.store.digest();
  const again = device(ANA, 'dev-a2', { page: 5 }); await again.engine.sync();
  assert.equal(again.store.digest(), before); assert.equal(localDigest(again.store), JSON.stringify(JSON.parse(serverDigest(ANA))));
  assert.equal(again.store.get('box:3', 'gone'), 'gone');
});

test('database: two users through the engine stay apart', opt, async () => {
  reset(); const a = device(ANA, 'dev-a'), b = device(BEN, 'dev-b');
  a.store.set('j:2027-01-06', { text: 'only for Ana' }); await a.engine.sync();
  await b.engine.sync(); assert.equal(b.store.size(), 0);
  b.store.set('j:2027-01-06', { text: 'Ben own' }); await b.engine.sync(); await a.engine.sync();
  assert.equal(a.store.get('j:2027-01-06').text, 'only for Ana'); assert.equal(b.store.get('j:2027-01-06').text, 'Ben own');
});

test('database: a lost answer and repeated syncs add no versions', opt, async () => {
  reset(); const a = device(ANA, 'dev-a'), b = device(ANA, 'dev-b');
  a.store.set('done:2027-01-06:t1', 1); a.store.set('h:2027-01-06:h-study', 2);
  a.transport.loseAnswers = 1; await assert.rejects(a.engine.sync(), /answer lost/); assert.equal(a.store.outboxSize(), 2);
  await a.engine.sync(); await a.engine.sync();
  assert.equal(sql("select rev from public.sync_accounts where user_id = :'u'", { u: ANA }), '2'); assert.equal(a.store.outboxSize(), 0);
  b.transport.loseAnswers = 1; await assert.rejects(b.engine.sync(), /answer lost/); await b.engine.sync(); assert.equal(b.store.digest(), a.store.digest());
});

for (const order of [['a', 'b'], ['b', 'a']]) test('database: offline conflict with a deletion, reconnect ' + order.join(' then '), opt, async () => {
  reset(); const dev = { a: device(ANA, 'dev-a'), b: device(ANA, 'dev-b') };
  dev.a.store.set('h:2027-01-06:h-study', 1); dev.a.store.set('j:2027-01-06', { text: 'first' }); await dev.a.engine.sync(); await dev.b.engine.sync();
  dev.a.store.set('h:2027-01-06:h-study', 2); dev.a.store.set('j:2027-01-06', { text: 'from A' }); dev.a.store.set('done:2027-01-06:t1', 1);
  dev.b.store.set('h:2027-01-06:h-study', 3); dev.b.store.del('j:2027-01-06');
  await dev[order[0]].engine.sync(); await dev[order[1]].engine.sync(); await dev[order[0]].engine.sync();
  assert.equal(dev.a.store.digest(), dev.b.store.digest()); assert.equal(localDigest(dev.a.store), JSON.stringify(JSON.parse(serverDigest(ANA))));
  assert.equal(dev.a.store.get('h:2027-01-06:h-study'), 3); assert.equal(dev.a.store.get('j:2027-01-06', 'gone'), 'gone'); assert.equal(dev.b.store.get('done:2027-01-06:t1'), 1);
});

test('database: a clock a day ahead is pulled back and the device adopts the stored time', opt, async () => {
  reset(); const fast = device(ANA, 'dev-fast', { skew: 86400000 }), ok = device(ANA, 'dev-ok');
  fast.store.set('h:2027-01-06:h-study', 1); await fast.engine.sync();
  const t = Number(sql("select t from public.sync_records where user_id = :'u'", { u: ANA })); assert.ok(t < Date.now() + Core.MAX_SKEW + 5000);
  assert.equal(fast.store.record('h:2027-01-06:h-study').t, t);
  fast.store.set('h:2027-01-06:h-study', 2); await fast.engine.sync(); await ok.engine.sync();
  assert.equal(ok.store.get('h:2027-01-06:h-study'), 2); assert.equal(ok.store.digest(), fast.store.digest());
});

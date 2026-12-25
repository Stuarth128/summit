/* Gate B1: the recovery drill against the DEVELOPMENT project, with two disposable made-up test users.
   It uses the app's own sync and backup code (js/sync-core.js, js/sync-supabase.js, js/sync-backup.js) and the
   app's own XP code (js/core.js). Because Node has no IndexedDB, each "device" keeps its records in the
   in-memory database driver that the engine tests use; every stage starts from wholly empty storage.

   Stages, in this order (each is one command; the administrator's dashboard steps are in between):
     seed            sign in as A, create made-up records, upload, read back from the project, write the reference
     clean-device    a new device signs in as A with no backup and must receive exactly the same
     export          another new device signs in as A and writes an independent backup file
        >>> administrator deletes user A in the dashboard <<<
     verify-gone     A can no longer sign in
     restore         sign in as B (must be empty), check and restore the file, upload
     verify-restore  another new device signs in as B and must hold exactly the file's records
        >>> administrator deletes user B, runs dev/hosted/readback2.sql <<<
     cleanup-check   neither A nor B can sign in

     SUPABASE_URL=https://<ref>.supabase.co  SUPABASE_ANON_KEY=...  (or SUPABASE_PUBLISHABLE_KEY=...) \
     TEST_A_EMAIL=... TEST_A_PASSWORD=... TEST_B_EMAIL=... TEST_B_PASSWORD=... \
     node dev/hosted/recovery-check.js <stage> --dir <a folder outside the repository>

   It never deletes anything on the project and never prints a key, password, token or address. It stops, changing
   nothing further, if a stage is run out of order, if an account that must be empty is not, or if any check fails.
   Exit 0 the stage passed, 1 a check failed, 2 it could not run. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.join(__dirname, '../..');
const Core = require(path.join(ROOT, 'js/sync-core.js')), Backup = require(path.join(ROOT, 'js/sync-backup.js')), Supa = require(path.join(ROOT, 'js/sync-supabase.js'));
const { MemoryDb } = require(path.join(ROOT, 'dev/sync-fake.js'));
const { setup } = require('./lib.js');

const STAGES = ['seed', 'clean-device', 'export', 'verify-gone', 'restore', 'verify-restore', 'cleanup-check'];
const stage = process.argv[2], di = process.argv.indexOf('--dir'), DIR = di > 0 ? process.argv[di + 1] : '';
const stop = (msg, code) => { console.error('STOPPED: ' + msg); process.exit(code || 2); };
if (!STAGES.includes(stage)) stop('give one stage: ' + STAGES.join(', '));
if (!DIR) stop('give --dir <folder> for the evidence and the backup file (outside the repository).');
for (const n of ['TEST_A_EMAIL', 'TEST_A_PASSWORD', 'TEST_B_EMAIL', 'TEST_B_PASSWORD']) if (!process.env[n]) stop('set ' + n + '.');
fs.mkdirSync(DIR, { recursive: true });
const F_STATE = path.join(DIR, 'state.json'), F_BACKUP = path.join(DIR, 'backup-A.json');
const state = fs.existsSync(F_STATE) ? JSON.parse(fs.readFileSync(F_STATE, 'utf8')) : { done: [] };
const need = STAGES[STAGES.indexOf(stage) - 1];
if (need && !state.done.includes(need)) stop('"' + stage + '" comes after "' + need + '", which has not passed in this folder.');
if (state.done.includes(stage) && stage !== 'cleanup-check') stop('"' + stage + '" already passed in this folder. Use a new folder for a new run.');

const { req, style } = setup();
const url = process.env.SUPABASE_URL.replace(/\/+$/, ''), key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
const provider = Supa.Provider({ url, anonKey: key, allowLocal: process.env.SUMMIT_LOCAL_MOCK === '1' });
let bad = 0; const lines = [];
const check = (name, pass, note) => { const l = (pass ? 'PASS ' : 'FAIL ') + name + (note !== undefined ? ' — ' + note : ''); lines.push(l); console.log(l); if (!pass) bad++; };
const info = (name, value) => { const l = 'INFO ' + name + ': ' + value; lines.push(l); console.log(l); };

/* the app's own XP code, untouched, in a sandbox */
function xpOf(kv) {
  const mem = {}, ctx = { localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } }, console, Date, Math, JSON, Object, Array, String, Number, isFinite };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8') + '\n;this.__api = { Store, G };', ctx);
  ctx.__api.Store.replaceAll(JSON.parse(JSON.stringify(kv))); return ctx.__api.G.tally().total;
}
/* Made-up records only. 4 plan seeds and 5 records for each of 320 days: 1,604 in all, with deletions.
   Every time is at least 20 days before `base`, which is itself in the past, so the project never has to pull one back. */
function fixture(base) {
  const out = [{ k: 'habit:h-food', t: 0, d: '', v: { name: 'Meals', kind: 'check' } }, { k: 'habit:h-study', t: 0, d: '', v: { name: 'Study', kind: 'num', unit: 'h' } },
    { k: 'meta:profile', t: 0, d: '', v: { name: 'Made-up Person', year: 2027 } }, { k: 'task:t1', t: 0, d: '', v: { title: 'Made-up task', rule: { daily: true } } }];
  for (let i = 0; i < 320; i++) {
    const d = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), t = base - 40 * 86400000 + i * 3600000;
    out.push({ k: 'done:' + d + ':t1', t: t + 1, d: 'dev-seed-a', v: i % 5 ? 1 : 0.5 }, { k: 'h:' + d + ':h-food', t: t + 2, d: 'dev-seed-a', v: i % 3 ? 1 : null },
      { k: 'h:' + d + ':h-study', t: t + 3, d: 'dev-seed-a', v: (i % 4) * 0.5 }, { k: 'j:' + d, t: t + 4, d: i % 2 ? 'dev-seed-a' : 'dev-seed-b', v: i % 7 ? { text: 'Made-up line ' + i + ' ñ é 😀 "quoted" <b>' } : null },
      { k: 'box:' + (i + 1), t: t + 5, d: 'dev-seed-a', v: d });
  }
  return out;
}
async function signIn(who) {
  const r = await req('/auth/v1/token?grant_type=password', { email: process.env['TEST_' + who + '_EMAIL'], password: process.env['TEST_' + who + '_PASSWORD'] });
  return r.ok && r.body && r.body.access_token ? { token: r.body.access_token, id: r.body.user.id } : null;
}
const signOut = u => req('/auth/v1/logout?scope=local', {}, u.token).catch(() => {});
/* a device with wholly empty storage, talking to the project through the app's adapter and engine */
function device(user, name) {
  const tally = { accepted: 0, same: 0, stale: 0, adjusted: 0, invalid: 0, pushes: 0, pulls: 0 };
  const transport = { push: async (_, recs) => { const r = await provider.push(user.token, recs); tally.pushes++; (r.results || []).forEach(x => { tally[x.status] = (tally[x.status] || 0) + 1; }); return r; },
    pull: async (_, after, limit) => { tally.pulls++; return provider.pull(user.token, after, limit); } };
  const store = Core.AccountStore({ account: user.id, device: name, db: MemoryDb() });
  return { store, tally, engine: Core.Engine({ store, transport, token: null, batch: 200, page: 500 }) };
}
const summary = async store => { const recs = await Backup.recordsOf(store); return { count: recs.length, deletions: recs.filter(r => r.v === null).length, sha256: await Backup.fingerprint(recs), xp: xpOf(await store.snapshot()), recs }; };
const finish = () => {
  const pass = bad === 0; console.log('---\nSTAGE ' + stage + ': ' + (pass ? 'PASS' : 'FAIL') + '   (key style: ' + style + ')');
  if (pass) { if (!state.done.includes(stage)) state.done.push(stage); state.log = (state.log || []).concat([{ stage, at: new Date().toISOString(), lines }]); fs.writeFileSync(F_STATE, JSON.stringify(state, null, 1)); }
  process.exit(pass ? 0 : 1);
};

const run = {
  async seed() {
    const A = await signIn('A'); if (!A) stop('test user A could not sign in.');
    const head = await fetch(url + '/auth/v1/settings', { headers: { apikey: key } }), serverNow = Date.parse(head.headers.get('date') || '') || Date.now();
    info('difference between this computer\'s clock and the project\'s, seconds', Math.round((Date.now() - serverNow) / 1000));
    const dev1 = device(A, 'dev-seed-a'); await dev1.engine.pull();
    if (await dev1.store.size()) { await signOut(A); stop('account A already holds records. Use a new, empty test user.'); }
    const base = serverNow - 86400000, recs = fixture(base); await dev1.store.importRecords(recs);
    check('made-up records created locally', (await dev1.store.size()) === 1604 && (await dev1.store.outboxSize()) === 1604, '1,604 records, newest is ' + Math.round((serverNow - Math.max(...recs.map(r => r.t))) / 86400000) + ' days old');
    const r = await dev1.engine.sync(); const t = dev1.tally;
    check('uploaded in several batches', r.sent === 1604 && t.pushes >= 9, t.pushes + ' batches');
    check('every record accepted as sent: none pulled back in time, none refused, none stale', t.accepted === 1604 && !t.adjusted && !t.invalid && !t.stale && !t.same, JSON.stringify({ accepted: t.accepted, adjusted: t.adjusted, invalid: t.invalid, stale: t.stale }));
    check('nothing left waiting to upload', (await dev1.store.outboxSize()) === 0);
    /* the reference is what the project gives back to a second, empty device */
    const dev2 = device(A, 'dev-readback'); await dev2.engine.sync(); const ref = await summary(dev2.store), d = Backup.diff(recs, ref.recs);
    check('readback from the project crossed several pages', dev2.tally.pulls >= 4, dev2.tally.pulls + ' pages');
    check('readback equals what was sent, record by record', d.same, JSON.stringify({ missing: d.missing.length, extra: d.extra.length, different: d.different.length }));
    /* a third empty device sends the very same records: the project must answer "same" for each and issue no new version */
    const c0 = await dev2.store.cursor(), dev3 = device(A, 'dev-seed-a'); await dev3.store.importRecords(recs); await dev3.engine.push(); const changed = (await dev2.engine.pull()).changed;
    check('uploading the same records again changes nothing', dev3.tally.same === 1604 && !dev3.tally.accepted && changed === 0 && (await dev2.store.cursor()) === c0, JSON.stringify({ same: dev3.tally.same, accepted: dev3.tally.accepted, newVersions: (await dev2.store.cursor()) - c0 }));
    state.reference = { base, count: ref.count, deletions: ref.deletions, sha256: ref.sha256, xp: ref.xp }; state.userA = A.id;
    info('reference', JSON.stringify(state.reference)); await signOut(A);
  },
  async 'clean-device'() {
    const A = await signIn('A'); if (!A) stop('test user A could not sign in.');
    const dev = device(A, 'dev-clean'); check('the new device starts with nothing', (await dev.store.size()) === 0);
    await dev.engine.sync(); const got = await summary(dev.store), ref = state.reference, d = Backup.diff(fixture(ref.base), got.recs);
    check('same number of records', got.count === ref.count, got.count + ' of ' + ref.count);
    check('same deletions', got.deletions === ref.deletions && got.deletions > 0, got.deletions + ' of ' + ref.deletions);
    check('same records, one by one', d.same, JSON.stringify({ missing: d.missing.length, extra: d.extra.length, different: d.different.length }));
    check('same fingerprint', got.sha256 === ref.sha256, got.sha256.slice(0, 16));
    check('same XP', got.xp === ref.xp, got.xp + ' of ' + ref.xp);
    check('nothing waiting to upload, and nothing was uploaded', (await dev.store.outboxSize()) === 0 && dev.tally.pushes === 0);
    await signOut(A);
  },
  async export() {
    const A = await signIn('A'); if (!A) stop('test user A could not sign in.');
    const dev = device(A, 'dev-export'); await dev.engine.sync(); const file = await Backup.make(dev.store), ref = state.reference;
    check('the backup holds every record', file.count === ref.count && file.sha256 === ref.sha256, file.count + ' records, fingerprint ' + file.sha256.slice(0, 16));
    fs.writeFileSync(F_BACKUP, JSON.stringify(file)); const back = await Backup.check(JSON.parse(fs.readFileSync(F_BACKUP, 'utf8')));
    check('the file on disk is complete and unaltered', back.ok && back.records.length === ref.count, Math.round(fs.statSync(F_BACKUP).size / 1024) + ' KB');
    check('the file opens in the app as it is today, with the same XP', xpOf(JSON.parse(fs.readFileSync(F_BACKUP, 'utf8')).kv) === ref.xp);
    await signOut(A); console.log('NEXT: the administrator deletes test user A in the dashboard, then run: verify-gone');
  },
  async 'verify-gone'() {
    const A = await signIn('A'); if (A) await signOut(A);
    check('test user A can no longer sign in', !A);
    check('the backup file is still here and intact', (await Backup.check(JSON.parse(fs.readFileSync(F_BACKUP, 'utf8')))).ok);
  },
  async restore() {
    const B = await signIn('B'); if (!B) stop('test user B could not sign in.');
    if (B.id === state.userA) { await signOut(B); stop('test user B is the same account as A. Use a different user.'); }
    const file = JSON.parse(fs.readFileSync(F_BACKUP, 'utf8')), ref = state.reference, dev = device(B, 'dev-restore'); await dev.engine.pull();
    if (await dev.store.size()) { await signOut(B); stop('account B already holds records. Use a new, empty test user. Nothing was written.'); }
    check('account B is empty before the restore', (await dev.store.size()) === 0);
    /* local safety exercises, on throwaway stores, before anything is sent */
    const bent = JSON.parse(JSON.stringify(file)); bent.kv[Object.keys(bent.kv)[10]][0] += 1; const scratch = device(B, 'dev-scratch').store;
    check('an altered copy of the file is refused and writes nothing', await Backup.restore(scratch, bent, { exact: true }).then(() => false, e => e.code === 'bad_backup') && (await scratch.size()) === 0);
    await scratch.set('meta:prefs', { theme: 'dark' }); const before = await scratch.dumpState();
    const faulty = Object.assign({}, scratch, { importRecords: async recs => { await scratch.importRecords(recs.filter((_, i) => i % 2)); return recs.length; } });
    check('a restore that does not read back correctly is undone exactly', await Backup.restore(faulty, file).then(() => false, e => e.code === 'verify_failed') && JSON.stringify(await scratch.dumpState()) === JSON.stringify(before));
    /* the real restore */
    const rep = await Backup.restore(dev.store, file, { exact: true });
    check('the file was restored into the empty account', rep.imported === ref.count && rep.kept === 0, rep.imported + ' records');
    const again = await Backup.restore(dev.store, file); check('restoring the same file again changes nothing', again.imported === 0 && again.kept === ref.count);
    const r = await dev.engine.sync(), t = dev.tally;
    check('uploaded to account B, every record accepted as it is', r.sent === ref.count && t.accepted === ref.count && !t.adjusted && !t.invalid && !t.stale, JSON.stringify({ accepted: t.accepted, adjusted: t.adjusted, invalid: t.invalid, stale: t.stale, batches: t.pushes }));
    check('nothing left waiting to upload', (await dev.store.outboxSize()) === 0);
    state.userB = B.id; await signOut(B);
  },
  async 'verify-restore'() {
    const B = await signIn('B'); if (!B) stop('test user B could not sign in.');
    const file = JSON.parse(fs.readFileSync(F_BACKUP, 'utf8')), fileRecs = (await Backup.check(file)).records, ref = state.reference, dev = device(B, 'dev-verify');
    await dev.engine.sync(); const got = await summary(dev.store), d = Backup.diff(fileRecs, got.recs);
    check('a new device on account B received several pages', dev.tally.pulls >= 4 && dev.tally.pushes === 0, dev.tally.pulls + ' pages');
    check('same number of records as the file', got.count === file.count, got.count + ' of ' + file.count);
    check('same records as the file, one by one', d.same, JSON.stringify({ missing: d.missing.length, extra: d.extra.length, different: d.different.length }));
    check('same fingerprint as the file and as the original account', got.sha256 === file.sha256 && got.sha256 === ref.sha256, got.sha256.slice(0, 16));
    check('same deletions', got.deletions === ref.deletions, String(got.deletions));
    check('same XP as the original account', got.xp === ref.xp, got.xp + ' of ' + ref.xp);
    check('nothing waiting to upload', (await dev.store.outboxSize()) === 0);
    const A = await signIn('A'); if (A) await signOut(A); check('the original account A is still gone', !A);
    await signOut(B); console.log('NEXT: the administrator deletes test user B, runs dev/hosted/readback2.sql (rows must be 0 and 0), then run: cleanup-check');
  },
  async 'cleanup-check'() {
    const A = await signIn('A'), B = await signIn('B'); if (A) await signOut(A); if (B) await signOut(B);
    check('test user A cannot sign in', !A); check('test user B cannot sign in', !B);
    console.log('Also required: the readback value from dev/hosted/readback2.sql, with rows 0 and 0. Then delete the evidence folder\'s backup file if it is no longer wanted; it holds only made-up records.');
  }
};
run[stage]().then(finish).catch(e => stop((e && e.code ? e.code + ': ' : '') + (e && e.message ? e.message : 'unexpected error'), 2));

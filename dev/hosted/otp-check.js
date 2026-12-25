/* Gate B2: one sign-in by six-digit email code against the DEVELOPMENT project, using the app's own adapter and
   account code (js/sync-supabase.js, js/sync-account.js). This is the first and only step that sends a real email,
   so it needs its own approval, and the address is the owner's: it comes from the environment and is never printed,
   stored or written to the evidence.

     SUPABASE_URL=https://<ref>.supabase.co  SUPABASE_PUBLISHABLE_KEY=...  (or SUPABASE_ANON_KEY=...)  OWNER_EMAIL=...
     node dev/hosted/otp-check.js request                 asks the project to send ONE code. Run it once.
     OTP_CODE=<the six digits> node dev/hosted/otp-check.js verify
                                                          signs in with the code, adds one made-up record, syncs,
                                                          restores it on a second empty device, renews the session,
                                                          signs out, and confirms the signed-out session is refused.

   The code is read from the environment so that it does not appear on the command line; it is never printed.
   Exit 0 passed, 1 a check failed, 2 could not run. Nothing here deletes anything on the project. */
'use strict';
const path = require('node:path'), ROOT = path.join(__dirname, '../..');
const Core = require(path.join(ROOT, 'js/sync-core.js')), Supa = require(path.join(ROOT, 'js/sync-supabase.js')), { Account } = require(path.join(ROOT, 'js/sync-account.js'));
const { MemoryDb, MemoryStorage } = require(path.join(ROOT, 'dev/sync-fake.js')), { setup, verdict } = require('./lib.js');
const stage = process.argv[2], stop = (m, c) => { console.error('STOPPED: ' + m); process.exit(c || 2); };
if (!['request', 'verify'].includes(stage)) stop('give one stage: request, verify');
const email = process.env.OWNER_EMAIL || ''; if (!email) stop('set OWNER_EMAIL (it is not printed or stored).');
const { req, style } = setup(), url = process.env.SUPABASE_URL.replace(/\/+$/, ''), key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
const provider = Supa.Provider({ url, anonKey: key, allowLocal: process.env.SUMMIT_LOCAL_MOCK === '1' });
let bad = 0; const check = (name, pass, note) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + (note !== undefined ? ' — ' + note : '')); if (!pass) bad++; };
const device = () => { const dbs = {}; return Account({ provider, storage: MemoryStorage(), dbFor: id => dbs[id] || (dbs[id] = MemoryDb()) }); };
const done = () => { console.log('---\nSTAGE ' + stage + ': ' + (bad ? 'FAIL' : 'PASS') + '   (key style: ' + style + ')'); process.exit(bad ? 1 : 0); };
const plain = e => (e && e.code ? e.code : 'error');          /* a code word only: an error's text is never printed */

(async () => {
  if (stage === 'request') {
    const t0 = Date.now(); let err = null; try { await device().requestCode(email); } catch (e) { err = e; }
    check('the project accepted the request for a code', !err, err ? plain(err) : Math.round((Date.now() - t0) / 100) / 10 + ' s');
    console.log('NEXT: read the six-digit code in the mailbox. Note how long it took to arrive and whether the email shows a code, a link, or both. Do not write the code down anywhere. Then run the verify stage within the code\'s lifetime.');
    return done();
  }
  const code = process.env.OTP_CODE || ''; if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) stop('set OTP_CODE to the six digits (it is not printed).');
  const a = device(); let err = null;
  try { await a.verify(email, code); } catch (e) { err = e; }
  check('signed in with the six-digit code', !err && a.state.status === 'signed-in', err ? plain(err) : 'a session was issued');
  if (err) return done();
  const token = await a.token(), k = 'gateb2:' + new Date().toISOString().slice(0, 10), store = a.open().store;
  await a.open().engine.pull(); const had = await store.size();
  await store.set(k, { text: 'made-up record for the sign-in test' }); const r = await a.open().engine.sync();
  check('one made-up record was uploaded', r.sent === 1 && (await store.outboxSize()) === 0, 'the account held ' + had + ' record(s) before');
  /* a second, empty device. A code works once, so it uses the same session, as a second open copy of the app would */
  const fresh = Core.AccountStore({ account: a.state.user.id, device: 'dev-b2-fresh', db: MemoryDb() });
  const eng = Core.Engine({ store: fresh, transport: a.transport, token: null }); await eng.sync();
  check('an empty device on the same session restores the record', !!(await fresh.get(k)) && (await fresh.digest()) === (await store.digest()), (await fresh.size()) + ' record(s), identical to the first device');
  let renewed = null; try { renewed = await a.token(true); } catch (e) { err = e; }
  check('the session renews, and the renewed token works', !!renewed && renewed !== token && (await provider.pull(renewed, 0, 1).then(() => true, () => false)), err ? plain(err) : 'a new access token');
  await a.signOut({ keepLocal: true });
  check('signed out on the device', a.state.status === 'signed-out');
  const after = await req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1 }, renewed || token);
  check('the signed-out session is refused by the project at once', verdict(after) === 'denied-session', 'HTTP ' + after.status + (after.code ? ', code ' + after.code : '') + ', ' + verdict(after));
  console.log('NEXT: the administrator confirms in the dashboard that the session is gone. The one made-up record stays in that account until the user is deleted.');
  done();
})().catch(e => stop(plain(e), 2));

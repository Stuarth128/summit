/* With the public key and NO signed-in user, the development project must refuse everything, and the refusal
   must come from the database (a genuine privilege denial), not from a malformed token.

     SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<legacy anon key> node dev/hosted/anon-check.js
     SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...> node dev/hosted/anon-check.js

   Run it once with each kind of key the project has. It writes nothing when the lock-down works.
   Exit 0: every gate passed. 1: something was allowed that must not be. 3: refused, but not provably by the
   database (INCONCLUSIVE). The first version of this script (commit ec20719) only looked at the HTTP status. */
'use strict';
const { setup, verdict, reporter } = require('./lib.js');
const { req, style } = setup(), out = reporter();
(async () => {
  console.log('key style: ' + style + (style === 'publishable' ? ' (sent as apikey only, no bearer token)' : ' (sent as apikey and as bearer token)'));
  /* control: the key itself is accepted. Without this, every refusal below could just mean "bad key". */
  let r = await req('/auth/v1/settings', null, null, 'GET'); out.line('key-accepted', 'the public key is accepted by the project', r.ok ? 'PASS' : 'FAIL', r);
  const must = (name, r) => { const v = verdict(r); out.line('anonymous-lock-down', name, v === 'denied' ? 'PASS' : v === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r); };
  must('anonymous read of sync_records', await req('/rest/v1/sync_records?select=k&limit=1', null, null, 'GET'));
  must('anonymous read of sync_accounts', await req('/rest/v1/sync_accounts?select=user_id&limit=1', null, null, 'GET'));
  must('anonymous insert into sync_records', await req('/rest/v1/sync_records', { user_id: '00000000-0000-4000-8000-00000000000a', k: 'x', t: 1, rev: 1 }));
  must('anonymous update of sync_records', await req('/rest/v1/sync_records?k=eq.x', { v: 0 }, null, 'PATCH'));
  must('anonymous delete from sync_records', await req('/rest/v1/sync_records?k=eq.x', null, null, 'DELETE'));
  must('anonymous sync_pull', await req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1 }));
  must('anonymous sync_push', await req('/rest/v1/rpc/sync_push', { records: [] }));
  for (const f of ['sync_canon', 'sync_push_inner', 'sync_pull_inner', 'sync_session_uid']) {
    r = await req('/rest/v1/rpc/' + f, f === 'sync_canon' ? { j: {} } : f === 'sync_push_inner' ? { records: [] } : f === 'sync_pull_inner' ? { after: 0, max_rows: 1 } : {});
    /* a function that does not exist yet (before the second migration) answers "not found", which is also not an allowance */
    out.line('anonymous-lock-down', 'anonymous call of ' + f, verdict(r) === 'denied' || r.status === 404 ? 'PASS' : verdict(r) === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r);
  }
  /* a made-up bearer token is thrown out before the database: reported separately, and never counted as lock-down */
  r = await req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1 }, 'not-a-token'); out.line('malformed-token', 'a made-up bearer token is rejected (this says nothing about privileges)', verdict(r) === 'allowed' ? 'FAIL' : 'PASS', r);
  out.done();
})().catch(e => { console.error('could not reach the project: ' + e.message); process.exit(2); });

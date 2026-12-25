/* Two ordinary test users against the DEVELOPMENT project, through the public API only.
   It writes a handful of made-up records under the two test users and nothing else. Create the users in the
   dashboard under Authentication > Users (not team invites), confirmed, with throwaway passwords. Delete them after.

     SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<legacy anon key>      (or SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>) \
     TEST_A_EMAIL=... TEST_A_PASSWORD=... TEST_B_EMAIL=... TEST_B_PASSWORD=... node dev/hosted/isolation-check.js

   Gates printed at the end:
     isolation    two users cannot see or change each other's records, by any route
     direct       signed-in users are refused direct table access BY THE DATABASE (code 42501)
     revocation   a signed-out session stops working at once. Needs the second migration; before it, this gate
                  fails because an access token stays valid until it expires. That is the finding from the first run.
     malformed    a made-up token is rejected (not evidence about privileges)
   Exit 0 all gates passed, 1 a gate failed, 3 something was refused but not provably by the database. */
'use strict';
const { setup, verdict, reporter } = require('./lib.js');
const env = process.env; for (const n of ['TEST_A_EMAIL', 'TEST_A_PASSWORD', 'TEST_B_EMAIL', 'TEST_B_PASSWORD']) if (!env[n]) { console.error('Set ' + n + '.'); process.exit(2); }
const { req, style } = setup(), out = reporter();
(async () => {
  console.log('key style: ' + style);
  const signIn = async (email, password) => { const r = await req('/auth/v1/token?grant_type=password', { email, password }); if (!r.ok) throw new Error('could not sign in a test user (HTTP ' + r.status + ')'); return { token: r.body.access_token, refresh: r.body.refresh_token, id: r.body.user.id }; };
  const A = await signIn(env.TEST_A_EMAIL, env.TEST_A_PASSWORD), A2 = await signIn(env.TEST_A_EMAIL, env.TEST_A_PASSWORD), B = await signIn(env.TEST_B_EMAIL, env.TEST_B_PASSWORD);
  const t = Date.now() - 60000, run = 'iso-' + t, key = run + ':a';
  const push = (u, records) => req('/rest/v1/rpc/sync_push', { records }, u.token), pull = u => req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1000 }, u.token);
  const mine = (r, k) => ((r.body && r.body.records) || []).find(x => x.k === k);
  const ok = (gate, name, pass, r) => out.line(gate, name, pass ? 'PASS' : 'FAIL', r);
  let r = await push(A, [{ k: key, t, d: 'dev-check-a', v: { text: 'made-up, user A' } }]); ok('isolation', 'user A can push', r.ok && r.body.results[0].status === 'accepted', r);
  r = await push(A, [{ k: key, t, d: 'dev-check-a', v: { text: 'made-up, user A' } }]); ok('isolation', 'the same push again is "same"', r.ok && r.body.results[0].status === 'same', r);
  r = await pull(B); ok('isolation', 'user B cannot see user A\'s record', r.ok && !mine(r, key), r);
  r = await push(B, [{ k: key, t: t + 5000, d: 'dev-check-b', v: null, user_id: A.id, account: A.id }]); ok('isolation', 'user B naming user A in the payload writes only to B', r.ok, r);
  r = await pull(A); ok('isolation', 'user A\'s record is unchanged', r.ok && !!mine(r, key) && !!mine(r, key).v && mine(r, key).v.text === 'made-up, user A', r);
  r = await pull(B); ok('isolation', 'user B holds its own copy of that key (a deletion)', r.ok && !!mine(r, key) && mine(r, key).v === null, r);
  for (const [name, u] of [['A', A], ['B', B]]) {
    const direct = (what, r) => { const v = verdict(r); out.line('direct', 'signed-in user ' + name + ': direct ' + what, v === 'denied' ? 'PASS' : v === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r); };
    r = await req('/rest/v1/sync_records?select=k&limit=1', null, u.token, 'GET'); if (r.ok && Array.isArray(r.body) && r.body.length) out.line('direct', 'signed-in user ' + name + ': direct read RETURNED ROWS', 'FAIL', r); else direct('read', r);
    direct('insert', await req('/rest/v1/sync_records', { user_id: A.id, k: run + ':direct', t, rev: 999999 }, u.token));
    direct('update', await req('/rest/v1/sync_records?k=eq.' + encodeURIComponent(key), { v: 0 }, u.token, 'PATCH'));
    direct('delete', await req('/rest/v1/sync_records?k=eq.' + encodeURIComponent(key), null, u.token, 'DELETE'));
    r = await req('/rest/v1/rpc/sync_push_inner', { records: [] }, u.token);   /* exists only after the second migration; "not found" is not an allowance */
    if (r.status === 404) out.line('direct', 'signed-in user ' + name + ': direct call of sync_push_inner (not present yet)', 'PASS', r); else direct('call of sync_push_inner', r);
  }
  r = await pull(A); ok('isolation', 'after every direct attempt, user A\'s record is still there and nothing was added', r.ok && !!mine(r, key) && !mine(r, run + ':direct'), r);
  /* sessions: renewal keeps working, sign-out of one session stops that session only, at once */
  r = await req('/auth/v1/token?grant_type=refresh_token', { refresh_token: A.refresh }); const renewed = r.ok ? { token: r.body.access_token } : null;
  ok('revocation', 'a renewed token works', !!renewed && (await pull(renewed)).ok, r);
  await req('/auth/v1/logout?scope=local', {}, (renewed || A).token);
  r = await pull(renewed || A); out.line('revocation', 'after sign-out, that session\'s token is refused at once', verdict(r) === 'denied-session' ? 'PASS' : verdict(r) === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r);
  r = await pull(A); out.line('revocation', 'the token from before the renewal (same session) is refused too', verdict(r) === 'denied-session' ? 'PASS' : verdict(r) === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r);
  r = await push(renewed || A, [{ k: run + ':after', t, d: 'dev-check-a', v: 1 }]); out.line('revocation', 'and cannot write', verdict(r) === 'denied-session' ? 'PASS' : verdict(r) === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r);
  r = await pull(A2); ok('revocation', 'the same user\'s other session still works, and nothing was written by the signed-out one', r.ok && !mine(r, run + ':after'), r);
  r = await req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1 }); out.line('isolation', 'no signed-in user: sync_pull is refused by the database', verdict(r) === 'denied' ? 'PASS' : verdict(r) === 'allowed' ? 'FAIL' : 'INCONCLUSIVE', r);
  r = await req('/rest/v1/rpc/sync_push', { records: [] }, 'not-a-token'); out.line('malformed', 'a made-up token is rejected (this says nothing about privileges)', verdict(r) === 'allowed' ? 'FAIL' : 'PASS', r);
  for (const u of [A2, B]) await req('/auth/v1/logout?scope=local', {}, u.token);
  out.done();
})().catch(e => { console.error('stopped: ' + e.message); process.exit(2); });

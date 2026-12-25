/* Two ordinary test users against the DEVELOPMENT project, through the public API only.
   NOT RUN YET by anyone. It writes a handful of made-up records under the two test users and nothing else.
   Run it only on the development project, with throwaway test users created in the dashboard under
   Authentication > Users (not team invites), each with a throwaway password. See dev/SYNC-M3.md.

     SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<public anon key> \
     TEST_A_EMAIL=... TEST_A_PASSWORD=... TEST_B_EMAIL=... TEST_B_PASSWORD=... node dev/hosted/isolation-check.js

   Everything comes from the environment. Nothing is printed except each check's result. */
'use strict';
const { keyKind } = require('../../js/sync-supabase.js');
const env = process.env, url = (env.SUPABASE_URL || '').replace(/\/+$/, ''), key = env.SUPABASE_ANON_KEY || '';
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || keyKind(key) !== 'public') { console.error('Set SUPABASE_URL and the PUBLIC anon key. A secret key is refused.'); process.exit(2); }
for (const n of ['TEST_A_EMAIL', 'TEST_A_PASSWORD', 'TEST_B_EMAIL', 'TEST_B_PASSWORD']) if (!env[n]) { console.error('Set ' + n + '.'); process.exit(2); }
const req = (path, body, bearer, method) => fetch(url + path, { method: method || 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + (bearer || key) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) })
  .then(async r => { let j = null; try { j = JSON.parse(await r.text()); } catch (e) { j = null; } return { status: r.status, ok: r.ok, body: j }; });
let bad = 0; const check = (name, pass, note) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + (note ? ' — ' + note : '')); if (!pass) bad++; };
const refused = r => [401, 403, 404].includes(r.status);
(async () => {
  const signIn = async (email, password) => { const r = await req('/auth/v1/token?grant_type=password', { email, password }); if (!r.ok) throw new Error('could not sign in a test user (status ' + r.status + ')'); return { token: r.body.access_token, id: r.body.user.id }; };
  const A = await signIn(env.TEST_A_EMAIL, env.TEST_A_PASSWORD), B = await signIn(env.TEST_B_EMAIL, env.TEST_B_PASSWORD), t = Date.now() - 60000, run = 'iso-' + t;
  const push = (u, records) => req('/rest/v1/rpc/sync_push', { records }, u.token), pull = u => req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1000 }, u.token);
  const mine = (r, k) => (r.body && r.body.records || []).find(x => x.k === k);
  let r = await push(A, [{ k: run + ':a', t, d: 'dev-check-a', v: { text: 'made-up, user A' } }]); check('user A can push', r.ok && r.body.results[0].status === 'accepted', 'status ' + r.status);
  r = await push(A, [{ k: run + ':a', t, d: 'dev-check-a', v: { text: 'made-up, user A' } }]); check('the same push again is "same"', r.ok && r.body.results[0].status === 'same');
  r = await pull(B); check('user B cannot see user A\'s record', r.ok && !mine(r, run + ':a'));
  r = await push(B, [{ k: run + ':a', t: t + 5000, d: 'dev-check-b', v: null, user_id: A.id, account: A.id }]); check('user B naming user A in the payload writes only to B', r.ok);
  r = await pull(A); check('user A\'s record is unchanged', r.ok && mine(r, run + ':a') && mine(r, run + ':a').v && mine(r, run + ':a').v.text === 'made-up, user A');
  r = await pull(B); check('user B holds its own copy of that key', r.ok && mine(r, run + ':a') && mine(r, run + ':a').v === null);
  for (const [name, u] of [['A', A], ['B', B]]) {
    r = await req('/rest/v1/sync_records?select=k&limit=1', null, u.token, 'GET'); check('signed-in user ' + name + ' cannot read the table directly', refused(r) || (r.ok && Array.isArray(r.body) && r.body.length === 0), 'status ' + r.status);
    r = await req('/rest/v1/sync_records', { user_id: A.id, k: run + ':direct', t, rev: 999999 }, u.token); check('signed-in user ' + name + ' cannot insert directly', refused(r), 'status ' + r.status);
    r = await req('/rest/v1/sync_records?k=eq.' + encodeURIComponent(run + ':a'), { v: 0 }, u.token, 'PATCH'); check('signed-in user ' + name + ' cannot update directly', refused(r) || (r.ok && (!r.body || r.body.length === 0)), 'status ' + r.status);
    r = await req('/rest/v1/sync_records?k=eq.' + encodeURIComponent(run + ':a'), null, u.token, 'DELETE'); check('signed-in user ' + name + ' cannot delete directly', refused(r) || r.status === 204, 'status ' + r.status);
  }
  r = await pull(A); check('after every direct attempt, user A\'s record is still there', r.ok && !!mine(r, run + ':a') && !mine(r, run + ':direct'));
  r = await req('/rest/v1/rpc/sync_pull', { after: 0, max_rows: 1 }); check('no signed-in user: sync_pull is refused', refused(r), 'status ' + r.status);
  r = await req('/rest/v1/rpc/sync_push', { records: [] }, 'not-a-token'); check('a made-up token is refused', refused(r), 'status ' + r.status);
  for (const u of [A, B]) await req('/auth/v1/logout?scope=local', {}, u.token);
  r = await pull(A); check('after sign-out the old token stops working (may take until it expires on some setups)', refused(r), 'status ' + r.status);
  console.log(bad ? bad + ' check(s) failed' : 'all checks passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('stopped: ' + e.message); process.exit(2); });

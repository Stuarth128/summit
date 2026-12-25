/* Checks, from outside, that the development project refuses the public (anonymous) key everything it should.
   NOT RUN YET by anyone: this session has no network path to the project. It only reads and attempts calls that
   must be refused; if any attempt succeeds it says so and exits 1. It writes nothing when the lock-down works.

     SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<the public anon key> node dev/hosted/anon-check.js

   Pass only the anon (public) key, through the environment. Never the service-role key. Nothing is printed
   except the result of each check. */
'use strict';
const url = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), key = process.env.SUPABASE_ANON_KEY || '';
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || !key) { console.error('Set SUPABASE_URL and SUPABASE_ANON_KEY.'); process.exit(2); }
if (/service_role/.test(Buffer.from((key.split('.')[1] || ''), 'base64').toString('utf8'))) { console.error('That is a service-role key. Stop: use the anon key only.'); process.exit(2); }
const h = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
const call = (path, opt) => fetch(url + '/rest/v1/' + path, Object.assign({ headers: h }, opt)).then(async r => ({ status: r.status, body: (await r.text()).slice(0, 200) }));
(async () => {
  let bad = 0; const check = (name, pass, got) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + ' — ' + got.status); if (!pass) bad++; };
  const refused = r => r.status === 401 || r.status === 403 || r.status === 404;
  let r = await call('sync_records?select=k&limit=1'); check('anonymous read of sync_records is refused', refused(r), r);
  r = await call('sync_accounts?select=user_id&limit=1'); check('anonymous read of sync_accounts is refused', refused(r), r);
  r = await call('sync_records', { method: 'POST', body: JSON.stringify({ user_id: '00000000-0000-4000-8000-00000000000a', k: 'x', t: 1, rev: 1 }) }); check('anonymous insert is refused', refused(r), r);
  r = await call('sync_records?k=eq.x', { method: 'DELETE' }); check('anonymous delete is refused', refused(r), r);
  r = await call('rpc/sync_pull', { method: 'POST', body: JSON.stringify({ after: 0, max_rows: 1 }) }); check('anonymous sync_pull is refused', refused(r), r);
  r = await call('rpc/sync_push', { method: 'POST', body: JSON.stringify({ records: [] }) }); check('anonymous sync_push is refused', refused(r), r);
  r = await call('rpc/sync_canon', { method: 'POST', body: JSON.stringify({ j: {} }) }); check('helper functions are not callable', refused(r), r);
  console.log(bad ? bad + ' check(s) failed' : 'all refused, as intended'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('could not reach the project: ' + e.message); process.exit(2); });

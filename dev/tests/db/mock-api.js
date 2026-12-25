/* LOCAL TESTS ONLY. A small stand-in for a project's public API in front of the local test database, so the
   hosted check scripts in dev/hosted/ can be run end to end without a hosted project.
   It imitates, as far as the public documentation describes them: the apikey header, a legacy anon key or a
   publishable key, a bearer token that is either a user's or absent, password sign-in creating a session row,
   renewal keeping the session, sign-out deleting the session row, and errors carrying the database's own code.
   It is NOT the real service. Passing here shows the scripts and the SQL agree with each other, nothing more. */
'use strict';
const http = require('node:http'), { spawnSync } = require('node:child_process'), crypto = require('node:crypto');
const DB = process.env.SUMMIT_TEST_DB, PORT = Number(process.env.PORT || 0), KEY = process.env.MOCK_KEY;
function sql(script, vars) {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate', '-d', DB]; Object.keys(vars || {}).forEach(k => args.push('-v', k + '=' + vars[k]));
  const r = spawnSync('psql', args, { input: script, encoding: 'utf8' });
  if (r.status !== 0) { const m = /ERROR:\s+([0-9A-Z]{5})/.exec(r.stderr || ''); const e = new Error('sql'); e.sqlstate = m ? m[1] : 'XX000'; throw e; }
  const lines = r.stdout.trim().split('\n'); return lines[lines.length - 1];
}
const asRole = (role, claims, stmt, vars) => sql("begin;\nselect set_config('request.jwt.claims', :'claims', true) \\gset x_\nset local role " + role + ';\n' + stmt + '\ncommit;\n', Object.assign({ claims: JSON.stringify(claims || {}) }, vars));
const mint = (uid, sid) => 'mock.' + Buffer.from(JSON.stringify({ sub: uid, role: 'authenticated', session_id: sid, exp: Math.floor(Date.now() / 1000) + 3600, jti: crypto.randomUUID() })).toString('base64url');
/* a browser on another address may call it, as with the real service */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
const send = (res, status, body) => { res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, CORS)); res.end(body === undefined ? '' : JSON.stringify(body)); };
const RPC = { sync_push: "select public.sync_push(:'p'::jsonb -> 'records');", sync_pull: "select public.sync_pull((:'p'::jsonb ->> 'after')::bigint, (:'p'::jsonb ->> 'max_rows')::int);",
  sync_push_inner: "select public.sync_push_inner(:'p'::jsonb -> 'records');", sync_pull_inner: "select public.sync_pull_inner((:'p'::jsonb ->> 'after')::bigint, (:'p'::jsonb ->> 'max_rows')::int);",
  sync_canon: "select to_jsonb(public.sync_canon(:'p'::jsonb -> 'j'));", sync_session_uid: 'select to_jsonb(public.sync_session_uid());' };
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), body = raw ? JSON.parse(raw) : {}, auth = req.headers.authorization, bearer = auth ? auth.replace(/^Bearer /, '') : null;
    if (req.headers.apikey !== KEY) return send(res, 401, { message: 'Invalid API key' });
    let role = 'anon', claims = { role: 'anon' };
    if (bearer && bearer !== KEY) {
      try { if (!bearer.startsWith('mock.')) throw 0; claims = JSON.parse(Buffer.from(bearer.slice(5), 'base64url').toString()); if (claims.exp * 1000 < Date.now()) throw 0; role = 'authenticated'; }
      catch (e) { return send(res, 401, { code: 'PGRST301', message: 'JWT could not be decoded' }); }
    }
    const fail = e => { const c = e.sqlstate; if (c === '42883' || c === '42P01') return send(res, 404, { code: 'PGRST202', message: 'not found' }); return send(res, c === '42501' ? (role === 'anon' ? 401 : 403) : c === '28000' ? 403 : 400, { code: c, message: 'refused' }); };
    try {
      if (u.pathname === '/auth/v1/settings') return send(res, 200, { external: { email: true }, disable_signup: true });
      /* email code: the code is kept in a table that only the local test reads; an unknown address gets the same answer */
      if (u.pathname === '/auth/v1/otp') { sql("create table if not exists auth.mock_otp (email text primary key, code text); insert into auth.mock_otp select :'e', lpad((floor(random() * 1000000))::int::text, 6, '0') where exists (select 1 from auth.users where email = :'e') on conflict (email) do update set code = excluded.code", { e: body.email }); return send(res, 200, {}); }
      if (u.pathname === '/auth/v1/verify') {
        const uid = sql("delete from auth.mock_otp o using auth.users x where o.email = :'e' and o.code = :'c' and x.email = o.email returning x.id", { e: body.email, c: String(body.token) }); if (!uid || body.type !== 'email') return send(res, 403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
        const sid = crypto.randomUUID(); sql("insert into auth.sessions (id, user_id) values (:'s', :'u')", { s: sid, u: uid });
        return send(res, 200, { access_token: mint(uid, sid), refresh_token: 'r.' + sid, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: body.email } });
      }
      if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
        const uid = sql("select id from auth.users where email = :'e'", { e: body.email }); if (!uid) return send(res, 400, { error_code: 'invalid_credentials' });
        const sid = crypto.randomUUID(); sql("insert into auth.sessions (id, user_id) values (:'s', :'u')", { s: sid, u: uid });
        return send(res, 200, { access_token: mint(uid, sid), refresh_token: 'r.' + sid, expires_in: 3600, user: { id: uid, email: body.email } });
      }
      if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') {
        const sid = String(body.refresh_token || '').slice(2), uid = sql("select user_id from auth.sessions where id::text = :'s'", { s: sid }); if (!uid) return send(res, 400, { error_code: 'refresh_token_not_found' });
        return send(res, 200, { access_token: mint(uid, sid), refresh_token: 'r.' + sid, expires_in: 3600, user: { id: uid } });
      }
      if (u.pathname === '/auth/v1/logout') { if (role !== 'authenticated') return send(res, 401, { code: 'PGRST301' }); sql("delete from auth.sessions where id::text = :'s'", { s: claims.session_id }); return send(res, 204); }
      const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(u.pathname);
      if (rpc) { if (!RPC[rpc[1]]) return send(res, 404, { code: 'PGRST202' }); return send(res, 200, JSON.parse(asRole(role, claims, RPC[rpc[1]], { p: JSON.stringify(body) }))); }
      const tbl = /^\/rest\/v1\/(sync_records|sync_accounts)$/.exec(u.pathname);
      if (tbl) {
        const stmt = req.method === 'GET' ? "select coalesce(jsonb_agg(x), '[]'::jsonb) from (select * from public." + tbl[1] + ' limit 1) x;'
          : req.method === 'POST' ? "insert into public.sync_records (user_id, k, t, rev) values ((:'p'::jsonb ->> 'user_id')::uuid, :'p'::jsonb ->> 'k', 1, 999999) returning '[]'::jsonb;"
          : req.method === 'PATCH' ? "update public.sync_records set v = '0' where k = 'x'; select '[]'::jsonb;" : "delete from public.sync_records where k = 'x'; select '[]'::jsonb;";
        return send(res, 200, JSON.parse(asRole(role, claims, stmt, { p: JSON.stringify(body) })));
      }
      return send(res, 404, { message: 'no such path' });
    } catch (e) { if (e.sqlstate) return fail(e); return send(res, 500, { message: 'mock error' }); }
  });
}).listen(PORT, '127.0.0.1', function () { console.log('PORT ' + this.address().port); });

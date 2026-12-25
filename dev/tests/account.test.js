/* Tests for sign-in, sessions and per-account caches. Run:  node --test dev/tests/account.test.js
   SIMULATED: the sign-in service here is a pretend one in memory, and the hosted adapter is exercised only
   against a pretend HTTP layer. Nothing in this file talks to a real service. Made-up users only. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../../js/sync-core.js');
const { Account } = require('../../js/sync-account.js');
const Supa = require('../../js/sync-supabase.js');
const { FakeAuth, MemoryDb, MemoryStorage } = require('../sync-fake.js');

const T0 = Date.UTC(2027, 0, 6, 16, 0, 0), ANA = 'ana@example.test', BEN = 'ben@example.test';
function world() {
  const clock = { t: T0 }, auth = FakeAuth({ now: () => clock.t }); auth.createUser(ANA); auth.createUser(BEN);
  /* a browser on a device: its own storage and its own databases, one per account */
  function browser() { const dbs = {}; return { storage: MemoryStorage(), dbs, dbFor: id => dbs[id] || (dbs[id] = MemoryDb()), locks: {} }; }
  /* an open copy of the app in that browser */
  function app(b) { let chain = Promise.resolve(); const lock = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
    return Account({ provider: auth, storage: b.storage, dbFor: b.dbFor, now: () => clock.t, lock: b.lock || (b.lock = lock) }); }
  async function signIn(a, email) { await a.requestCode(email); const u = await a.verify(email, auth.inbox(email)); clock.t += 61000; return u; }
  return { clock, auth, browser, app, signIn, tick: ms => { clock.t += ms || 1000; } };
}
function appXp(snapshot) {
  const mem = {}, ctx = { localStorage: { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } }, console, Date, Math, JSON, Object, Array, String, Number, isFinite };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../js/core.js'), 'utf8') + '\n;this.__api = { Store, G };', ctx);
  ctx.__api.Store.replaceAll(JSON.parse(JSON.stringify(snapshot))); return ctx.__api.G.tally().total;
}

test('sign-in by six-digit code: wrong, malformed, expired and used codes are refused', async () => {
  const w = world(), a = w.app(w.browser());
  await assert.rejects(a.requestCode('not an email'), e => e.code === 'bad_request'); await assert.rejects(a.requestCode('a@b<script>'), e => e.code === 'bad_request');
  assert.equal(await a.requestCode('  ANA@Example.Test '), ANA, 'the address is tidied');
  const code = w.auth.inbox(ANA); assert.match(code, /^\d{6}$/);
  for (const bad of ['', '12345', '1234567', 'abcdef', '12 34', null]) await assert.rejects(a.verify(ANA, bad), e => e.code === 'invalid_code');
  await assert.rejects(a.verify(ANA, code === '000000' ? '111111' : '000000'), e => e.code === 'invalid_code'); assert.equal(a.state.status, 'signed-out');
  const u = await a.verify(ANA, code.slice(0, 3) + ' ' + code.slice(3)); assert.equal(u.email, ANA); assert.equal(a.state.status, 'signed-in');
  const b = w.app(w.browser()); await assert.rejects(b.verify(ANA, code), e => e.code === 'invalid_code', 'a code works once');
  await assert.rejects(b.requestCode(ANA), e => e.code === 'rate_limited', 'one request a minute');
  w.tick(61000); await b.requestCode(ANA); const c2 = w.auth.inbox(ANA); w.tick(11 * 60000); await assert.rejects(b.verify(ANA, c2), e => e.code === 'invalid_code', 'a code expires');
  await b.requestCode(ANA); const c3 = w.auth.inbox(ANA), wrong = c3 === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) await assert.rejects(b.verify(ANA, wrong), e => e.code === 'invalid_code');
  await assert.rejects(b.verify(ANA, c3), e => e.code === 'invalid_code', 'after five wrong tries the code is dead');
  w.tick(61000); assert.equal(await b.requestCode('nobody@example.test'), 'nobody@example.test'); assert.equal(w.auth.inbox('nobody@example.test'), null, 'an unknown address gets the same answer and no code');
});

test('fresh reinstall: sign in with a code on a clean device and the same records and XP come back', async () => {
  const w = world(), phone = w.browser(), a = w.app(phone); await w.signIn(a, ANA);
  const s = a.open().store; await s.seed({ 'habit:h-food': { name: 'Meals', kind: 'check' }, 'habit:h-study': { name: 'Study', kind: 'num', unit: 'h' } });
  await s.set('done:2027-01-06:t1', 1); await s.set('h:2027-01-06:h-food', 1); await s.set('h:2027-01-06:h-study', 1.5); await s.set('j:2027-01-06', { text: 'made-up line' }); await s.set('meta:prefs', { theme: 'dark' });
  await a.open().engine.sync(); const before = { digest: await s.digest(), xp: appXp(await s.snapshot()) }; assert.equal(before.xp, 20 + 5 + 45 + 10);
  const clean = w.browser(), b = w.app(clean);                       /* the app was deleted and installed again: nothing local at all */
  assert.equal(b.state.status, 'signed-out'); assert.equal(clean.storage.keys().length, 0);
  await w.signIn(b, ANA); assert.equal(await b.open().store.size(), 0); await b.open().engine.sync();
  assert.equal(await b.open().store.digest(), before.digest); assert.equal(appXp(await b.open().store.snapshot()), before.xp);
  assert.deepEqual(await b.open().store.get('meta:prefs'), { theme: 'dark' }); assert.notEqual(b.device(), a.device(), 'the reinstalled app is a new device');
});

test('the session survives a restart, renews itself before it runs out, and renews once when two copies ask together', async () => {
  const w = world(), phone = w.browser(), a = w.app(phone); await w.signIn(a, ANA);
  const first = await a.token(); const again = w.app(phone); assert.equal(again.state.status, 'signed-in', 'reopening the app stays signed in'); assert.equal(await again.token(), first);
  w.tick(3600000 - 30000);                                           /* thirty seconds before the token runs out */
  const [t1, t2, t3] = await Promise.all([a.token(), a.token(), again.token()]);
  assert.notEqual(t1, first); assert.equal(t1, t2); assert.equal(t1, t3, 'the second copy used the renewed session instead of renewing again');
  await a.open().store.set('h:2027-01-06:h-study', 1); await a.open().engine.sync(); await again.open().engine.sync();
  w.tick(3 * 3600000);                                               /* asleep for hours: the access token is long dead */
  await a.open().store.set('h:2027-01-06:h-study', 2); const r = await a.open().engine.sync(); assert.equal(r.sent, 1, 'a stale token is renewed and the sync goes through');
  assert.equal(a.state.status, 'signed-in');
});

test('a token the server stops accepting mid-way is renewed once and the call retried; a dead session keeps the local data', async () => {
  const w = world(), phone = w.browser(), a = w.app(phone); await w.signIn(a, ANA);
  await a.open().store.set('j:2027-01-06', { text: 'made-up line' });
  const real = w.auth.push; let n = 0; w.auth.push = async (t, r) => { if (++n === 1) { const e = new Error('Not signed in.'); e.code = 'unauthorized'; throw e; } return real(t, r); };
  await a.open().engine.sync(); assert.equal(n, 2); assert.equal(await a.open().store.outboxSize(), 0); w.auth.push = real;
  /* the session is ended on the server (signed out elsewhere, or revoked) */
  await a.open().store.set('done:2027-01-06:t1', 1); w.auth.revokeAll(ANA);
  await assert.rejects(a.open().engine.sync(), e => e.code === 'unauthorized'); assert.equal(a.state.status, 'expired'); assert.equal(a.state.user.email, ANA);
  assert.equal(phone.storage.getItem(a.keys.session), null, 'the dead tokens are gone from the device');
  const db = phone.dbFor(w.auth.accountOf(ANA)), kept = Core.AccountStore({ account: w.auth.accountOf(ANA), device: a.device(), db });
  assert.equal(await kept.get('done:2027-01-06:t1'), 1, 'the records are still on the device'); assert.equal(await kept.outboxSize(), 1, 'and the unsent change still waits');
  assert.throws(() => a.open(), e => e.code === 'unauthorized');
  await w.signIn(a, ANA); await a.open().engine.sync(); assert.equal(await a.open().store.outboxSize(), 0, 'signing in again as the same person sends it');
});

test('a renewal token is used once: two copies with a stale copy of the session do not knock each other out', async () => {
  const w = world(), phone = w.browser(), a = w.app(phone); await w.signIn(a, ANA); const b = w.app(phone);
  w.tick(3600000); await a.token();                                  /* copy a renews; copy b still holds the old session in memory */
  await b.open().store.set('h:2027-01-06:h-food', 1); await b.open().engine.sync();
  assert.equal(b.state.status, 'signed-in'); assert.equal(a.state.status, 'signed-in'); assert.equal(await a.token(), await b.token());
});

test('two people on one device: sign-out clears the cache, the next person sees nothing, each gets their own data back', async () => {
  const w = world(), shared = w.browser(), a = w.app(shared); await w.signIn(a, ANA);
  await a.open().store.set('j:2027-01-06', { text: 'only for Ana' }); await a.open().store.set('done:2027-01-06:t1', 1);
  await assert.rejects(a.signOut(), e => e.code === 'pending' && e.pending === 2, 'sign-out refuses while changes are not uploaded');
  assert.equal(a.state.status, 'signed-in'); await a.open().engine.sync();
  const anaDb = shared.dbFor(w.auth.accountOf(ANA)), token = await a.token(); await a.signOut();
  assert.equal(a.state.status, 'signed-out'); assert.equal(anaDb.isEmpty(), true, 'her records are gone from the device');
  assert.deepEqual(shared.storage.keys(), [a.keys.device], 'only the device id is left in storage');
  await assert.rejects(w.auth.pull(token, 0), e => e.code === 'unauthorized', 'the old token no longer works on the server');
  const b = w.app(shared); await w.signIn(b, BEN); await b.open().engine.sync();
  assert.equal(await b.open().store.size(), 0, 'Ben sees nothing of Ana\'s'); assert.notEqual(shared.dbFor(w.auth.accountOf(BEN)), anaDb);
  await b.open().store.set('j:2027-01-06', { text: 'Ben\'s own' }); await b.open().engine.sync(); await b.signOut();
  const a2 = w.app(shared); await w.signIn(a2, ANA); await a2.open().engine.sync();
  assert.equal((await a2.open().store.get('j:2027-01-06')).text, 'only for Ana'); assert.equal(await a2.open().store.size(), 2);
  /* a forced sign-out with unsent changes discards them, and only them */
  await a2.open().store.set('h:2027-01-06:h-study', 9); await a2.signOut({ discardPending: true });
  const a3 = w.app(shared); await w.signIn(a3, ANA); await a3.open().engine.sync(); assert.equal(await a3.open().store.get('h:2027-01-06:h-study', 'none'), 'none'); assert.equal(await a3.open().store.size(), 2);
});

test('signing out in one open copy is followed by the other; offline sign-out still clears the device', async () => {
  const w = world(), phone = w.browser(), a = w.app(phone), b = w.app(phone); await w.signIn(a, ANA); b.reload(); assert.equal(b.state.status, 'signed-in');
  let heard = ''; b.on(s => { heard = s.status; });
  w.auth.online = false; await a.signOut(); b.reload();
  assert.equal(b.state.status, 'signed-out'); assert.equal(heard, 'signed-out'); await assert.rejects(b.token(), e => e.code === 'unauthorized');
  assert.equal(phone.storage.getItem(a.keys.session), null);
});

test('nothing secret is logged or put in an error, and stored sessions that look wrong are ignored', async () => {
  const w = world(), phone = w.browser(), seen = []; const orig = {};
  for (const m of ['log', 'info', 'warn', 'error', 'debug']) { orig[m] = console[m]; console[m] = (...x) => seen.push(x.map(String).join(' ')); }
  try {
    const a = w.app(phone); await w.signIn(a, ANA); const s = JSON.parse(phone.storage.getItem(a.keys.session));
    await a.open().store.set('j:2027-01-06', { text: 'made-up line' }); await a.open().engine.sync();
    const errors = [];
    w.auth.online = false; await a.open().engine.sync().catch(e => errors.push(e)); w.auth.online = true;
    w.auth.revokeAll(ANA); await a.open().engine.sync().catch(e => errors.push(e)); await a.token().catch(e => errors.push(e));
    await a.verify(ANA, '123456').catch(e => errors.push(e));
    const text = seen.join('\n') + errors.map(e => e.message + ' ' + JSON.stringify(e)).join('\n') + JSON.stringify(a.state);
    assert.equal(text.includes(s.access), false); assert.equal(text.includes(s.refresh), false); assert.equal(errors.length, 4);
  } finally { for (const m in orig) console[m] = orig[m]; }
  for (const junk of ['{not json', '{"user":{"id":"../../x"},"access":"a","refresh":"r","expiresAt":1}', '{"user":{"id":"ok"},"access":"","refresh":"r","expiresAt":1}', '[]', 'null']) {
    const b = w.browser(); b.storage.setItem('summit.account.v1.session', junk); assert.equal(w.app(b).state.status, 'signed-out', junk);
  }
});

/* ---------- the hosted adapter, against a pretend HTTP layer (NOT a real project) ---------- */
function fakeHttp(auth, publishable) {
  const calls = [], KEY = publishable ? 'sb_publishable_localmock' : 'hdr.' + Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url') + '.sig';
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  const wire = s => ({ access_token: s.access, refresh_token: s.refresh, expires_in: 3600, expires_at: Math.floor(s.expiresAt / 1000), token_type: 'bearer', user: s.user });
  async function f(url, init) {
    const u = new URL(url), body = JSON.parse(init.body || '{}'), bearer = (init.headers.Authorization || '').replace(/^Bearer /, ''); calls.push({ path: u.pathname + u.search, headers: init.headers, body, init });
    if (init.headers.apikey !== KEY) return res(401, { message: 'Invalid API key' });
    /* as documented: a publishable key is not a JWT and is rejected as a bearer token */
    if (publishable && bearer === KEY) return res(401, { message: 'Invalid JWT' });
    try {
      if (u.pathname === '/auth/v1/otp') { await auth.requestCode(body.email); return res(200, {}); }
      if (u.pathname === '/auth/v1/verify') return res(200, wire(await auth.verifyCode(body.email, body.token)));
      if (u.pathname === '/auth/v1/token') return res(200, wire(await auth.refresh(body.refresh_token)));
      if (u.pathname === '/auth/v1/logout') { await auth.signOut(bearer); return res(204); }
      if (u.pathname === '/rest/v1/rpc/sync_push') return res(200, await auth.push(bearer, body.records));
      if (u.pathname === '/rest/v1/rpc/sync_pull') return res(200, await auth.pull(bearer, body.after, body.max_rows));
      return res(404, { message: 'not found' });
    } catch (e) {
      if (e.code === 'rate_limited') return res(429, { error_code: 'over_email_send_rate_limit', msg: 'echo ' + JSON.stringify(body) });
      if (e.code === 'invalid_code') return res(403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      if (e.code === 'invalid_grant') return res(400, { error_code: 'refresh_token_not_found', msg: 'echo ' + body.refresh_token });
      if (e.code === 'unauthorized') return res(401, { code: 'PGRST301', message: 'JWT expired ' + bearer });
      if (e.code === 'offline') throw new TypeError('fetch failed');
      return res(500, { message: 'boom' });
    }
  }
  return { fetch: f, calls, KEY };
}
test('hosted adapter (pretend HTTP only): request shapes, the public key only, errors mapped without echoing secrets', async () => {
  const w = world(), http = fakeHttp(w.auth), URLP = 'https://abcdefghijklmnopqrst.supabase.co';
  const secret = 'hdr.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.sig';
  assert.throws(() => Supa.Provider({ url: URLP, anonKey: secret, fetch: http.fetch }), /secret/); assert.throws(() => Supa.Provider({ url: URLP, anonKey: 'sb_secret_abc', fetch: http.fetch }), /secret/);
  assert.throws(() => Supa.Provider({ url: URLP, anonKey: 'whatever', fetch: http.fetch }), /public anon key/);
  for (const bad of ['http://abcdefghijklmnopqrst.supabase.co', 'https://evil.example/x', 'https://abc.supabase.co.evil.test', 'javascript:alert(1)']) assert.throws(() => Supa.Provider({ url: bad, anonKey: http.KEY, fetch: http.fetch }), /project address/);
  assert.equal(Supa.keyKind('sb_publishable_abc'), 'public');
  const provider = Supa.Provider({ url: URLP + '/', anonKey: http.KEY, fetch: http.fetch }), phone = w.browser();
  const a = Account({ provider, storage: phone.storage, dbFor: phone.dbFor, now: () => w.clock.t });
  await a.requestCode(ANA); await assert.rejects(a.verify(ANA, w.auth.inbox(ANA) === '000000' ? '111111' : '000000'), e => e.code === 'invalid_code');
  await a.verify(ANA, w.auth.inbox(ANA)); const sess = JSON.parse(phone.storage.getItem(a.keys.session));
  await a.open().store.set('j:2027-01-06', { text: 'made-up line' }); await a.open().engine.sync();
  const phone2 = w.browser(), b = Account({ provider, storage: phone2.storage, dbFor: phone2.dbFor, now: () => w.clock.t });
  w.tick(61000); await b.requestCode(ANA); await b.verify(ANA, w.auth.inbox(ANA)); await b.open().engine.sync();
  assert.equal(await b.open().store.digest(), await a.open().store.digest(), 'restore through the adapter');
  const by = p => http.calls.filter(c => c.path.startsWith(p));
  assert.deepEqual(by('/auth/v1/otp')[0].body, { email: ANA, create_user: false }, 'a code is only sent to an existing account');
  assert.deepEqual(Object.keys(by('/auth/v1/verify')[0].body).sort(), ['email', 'token', 'type']); assert.equal(by('/auth/v1/verify')[0].body.type, 'email');
  assert.deepEqual(Object.keys(by('/rest/v1/rpc/sync_push')[0].body), ['records']); assert.deepEqual(by('/rest/v1/rpc/sync_pull')[0].body, { after: 0, max_rows: 500 });
  assert.equal(by('/rest/v1/rpc/sync_push')[0].headers.Authorization, 'Bearer ' + sess.access); assert.equal(by('/auth/v1/otp')[0].headers.Authorization, 'Bearer ' + http.KEY);
  assert.ok(http.calls.every(c => c.headers.apikey === http.KEY && c.init.method === 'POST' && c.init.credentials === 'omit' && !/token=|access|refresh_token=/.test(c.path)), 'no token ever travels in an address');
  assert.ok(http.calls.every(c => !JSON.stringify(c.body).includes('user_id')), 'no user id is ever sent');
  /* a stale token: the adapter reports unauthorized, the account renews and retries */
  w.tick(3 * 3600000); await a.open().store.set('h:2027-01-06:h-food', 1); await a.open().engine.sync(); assert.equal(by('/auth/v1/token?grant_type=refresh_token').length, 1);
  /* errors: mapped to plain codes, and the server's text (which can echo what was sent) is never passed on */
  const errs = []; w.auth.revokeAll(ANA); await a.open().engine.sync().catch(e => errs.push(e)); assert.equal(a.state.status, 'expired');
  await b.requestCode(ANA); w.tick(1000); await b.requestCode(ANA).catch(e => errs.push(e)); w.auth.online = false; await b.requestCode(ANA).catch(e => errs.push(e));
  assert.deepEqual(errs.map(e => e.code), ['unauthorized', 'rate_limited', 'offline']);
  const text = errs.map(e => e.message + JSON.stringify(e)).join(' '); assert.equal(/echo|JWT|fr\.|fa\./.test(text), false, text);
  w.auth.online = true; await b.signOut({ discardPending: true }); assert.equal(by('/auth/v1/logout?scope=local').length, 1);
});

test('hosted adapter (pretend HTTP only): a new publishable key goes in apikey only, never as a bearer token', async () => {
  const w = world(), http = fakeHttp(w.auth, true), provider = Supa.Provider({ url: 'https://abcdefghijklmnopqrst.supabase.co', anonKey: http.KEY, fetch: http.fetch }), phone = w.browser();
  const a = Account({ provider, storage: phone.storage, dbFor: phone.dbFor, now: () => w.clock.t });
  await a.requestCode(ANA); await a.verify(ANA, w.auth.inbox(ANA)); const sess = JSON.parse(phone.storage.getItem(a.keys.session));
  await a.open().store.set('j:2027-01-06', { text: 'made-up line' }); await a.open().engine.sync(); w.tick(3 * 3600000); await a.open().store.set('h:2027-01-06:h-food', 1); await a.open().engine.sync();
  const unsigned = http.calls.filter(c => /^\/auth\/v1\/(otp|verify|token)/.test(c.path)), signed = http.calls.filter(c => c.path.startsWith('/rest/v1/rpc/'));
  assert.ok(unsigned.length >= 3 && unsigned.every(c => c.headers.apikey === http.KEY && !('Authorization' in c.headers)), 'no bearer token at all when nobody is signed in');
  assert.ok(signed.length >= 4 && signed.every(c => c.headers.apikey === http.KEY && /^Bearer fa\./.test(c.headers.Authorization)), 'the user\'s own token when signed in');
  assert.equal(signed[0].headers.Authorization, 'Bearer ' + sess.access); assert.equal(await a.open().store.outboxSize(), 0);
});

test('the account layer is not part of the installed app and holds no project details', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
  assert.equal(/sync-account|sync-supabase/.test(read('index.html') + read('sw.js')), false);
  const src = read('js/sync-account.js') + read('js/sync-supabase.js');
  assert.equal(/console\.|localStorage|eyJ[A-Za-z0-9_-]{8}|[a-z0-9]{20}\.supabase\.co|innerHTML/.test(src), false, 'no logging, no fixed storage, no key, no project address, no HTML building');
});

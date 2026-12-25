/* Summit account sync: sign-in session and per-account cache. Provider-neutral. NOT loaded by index.html.

   A provider is any object with:
     requestCode(email)             ask for a six-digit code to be sent
     verifyCode(email, code)        -> session { user: { id, email }, access, refresh, expiresAt (ms) }
     refresh(refreshToken)          -> session (same shape)
     signOut(access)                end the session on the server
     push(access, records), pull(access, after, limit)   the sync contract in dev/SYNC.md
   Errors carry a `code`: invalid_code, rate_limited, unauthorized, invalid_grant, offline, bad_request.

   Rules this file keeps:
   - tokens live in one storage key and nowhere else; they are never put in a message, a log line or a URL;
   - each signed-in user has their own database (see dbFor), so signing out and in as someone else can never mix data;
   - sign-out removes the session and that user's cached records from the device, and refuses while changes are
     still waiting to upload unless told to discard them;
   - an expired session keeps the cached records and the outbox: signing in again as the same user continues. */
(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('./sync-core.js') : root.SyncCore;
  const api = factory(core, root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncAccount = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Core, root) {
  'use strict';
  const REFRESH_EARLY = 60 * 1000;                       /* renew this long before the access token runs out */
  const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,255}$/;
  const fail = (code, message) => { const e = new Error(message); e.code = code; return e; };
  const cleanEmail = s => String(s == null ? '' : s).trim().toLowerCase();
  function goodSession(s) {
    return !!s && !!s.user && typeof s.user.id === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(s.user.id) &&
      typeof s.access === 'string' && !!s.access && typeof s.refresh === 'string' && !!s.refresh && typeof s.expiresAt === 'number';
  }

  function Account(opts) {
    const provider = opts.provider, storage = opts.storage, dbFor = opts.dbFor, now = opts.now || Date.now;
    const lock = opts.lock || (fn => fn()), prefix = opts.prefix || 'summit.account.v1.';
    const K_SESSION = prefix + 'session', K_DEVICE = prefix + 'device', K_LAST = prefix + 'last';
    const subs = []; let session = null, refreshing = null, opened = null;
    const state = { status: 'signed-out', user: null };
    const tell = () => subs.forEach(f => { try { f(state); } catch (e) { /* a listener must not break sign-in */ } });

    function read() { try { const s = JSON.parse(storage.getItem(K_SESSION) || 'null'); return goodSession(s) ? s : null; } catch (e) { return null; } }
    function adopt(s) {
      session = s;
      const last = (() => { try { return JSON.parse(storage.getItem(K_LAST) || 'null'); } catch (e) { return null; } })();
      if (s) { state.status = 'signed-in'; state.user = { id: s.user.id, email: s.user.email || '' }; }
      else if (last && last.expired) { state.status = 'expired'; state.user = { id: last.id, email: last.email || '' }; }
      else { state.status = 'signed-out'; state.user = null; }
      if (opened && (!s || opened.id !== s.user.id)) opened = null;
    }
    function save(s) { storage.setItem(K_SESSION, JSON.stringify(s)); storage.setItem(K_LAST, JSON.stringify({ id: s.user.id, email: s.user.email || '' })); adopt(s); }
    /* another open copy of the app signed in, out, or renewed the session: follow it */
    function reload() { const before = state.status + ':' + (state.user && state.user.id); adopt(read()); if (before !== state.status + ':' + (state.user && state.user.id)) tell(); return state; }

    function device() {
      let d = storage.getItem(K_DEVICE);
      if (!d || !/^[A-Za-z0-9._-]{1,64}$/.test(d)) { d = 'dev-' + (opts.random ? opts.random() : rand()); storage.setItem(K_DEVICE, d); }
      return d;
    }
    function rand() { const a = new Uint8Array(8); (root.crypto || require('node:crypto').webcrypto).getRandomValues(a); return Array.from(a, x => x.toString(16).padStart(2, '0')).join(''); }

    async function requestCode(email) {
      const e = cleanEmail(email); if (!EMAIL.test(e)) throw fail('bad_request', 'That does not look like an email address.');
      await provider.requestCode(e); return e;
    }
    async function verify(email, code) {
      const e = cleanEmail(email), c = String(code == null ? '' : code).replace(/\s/g, '');
      if (!EMAIL.test(e)) throw fail('bad_request', 'That does not look like an email address.');
      if (!/^\d{6}$/.test(c)) throw fail('invalid_code', 'The code is six digits.');
      const s = await provider.verifyCode(e, c);
      if (!goodSession(s)) throw fail('bad_request', 'The sign-in answer was not understood.');
      save(s); tell(); return state.user;
    }
    /* A token that is still good for at least a minute. Renewal happens once at a time, across every open copy:
       inside the lock the stored session is read again, because another copy may have renewed it already, and a
       renewal token must never be used twice. */
    function token(force) {
      if (!session) return Promise.reject(fail('unauthorized', state.status === 'expired' ? 'Sign in again to continue.' : 'Not signed in.'));
      if (!force && session.expiresAt - now() > REFRESH_EARLY) return Promise.resolve(session.access);
      if (refreshing) return refreshing;
      const used = session.access;
      refreshing = lock(async () => {
        const stored = read();
        if (stored && stored.access !== used && stored.expiresAt - now() > REFRESH_EARLY) { adopt(stored); return stored.access; }
        const cur = stored || session; if (!cur) throw fail('unauthorized', 'Not signed in.');
        let s;
        try { s = await provider.refresh(cur.refresh); }
        catch (e) { if (e && e.code === 'invalid_grant') { expire(); throw fail('unauthorized', 'Sign in again to continue.'); } throw e; }
        if (!goodSession(s) || s.user.id !== cur.user.id) { expire(); throw fail('unauthorized', 'Sign in again to continue.'); }
        save(s); return s.access;
      });
      const done = () => { refreshing = null; }; refreshing.then(done, done);
      return refreshing;
    }
    /* the session is no longer accepted: forget the tokens, keep the cached records and what is waiting to upload */
    function expire() {
      const u = state.user; storage.removeItem(K_SESSION);
      if (u) storage.setItem(K_LAST, JSON.stringify({ id: u.id, email: u.email, expired: true }));
      adopt(null); tell();
    }
    async function authed(call) {
      try { return await call(await token()); }
      catch (e) { if (!e || e.code !== 'unauthorized' || !session) throw e; return call(await token(true)); }     /* one renewal, one retry */
    }
    const transport = { push: (_, records) => authed(t => provider.push(t, records)), pull: (_, after, limit) => authed(t => provider.pull(t, after, limit)) };

    /* the signed-in user's store and engine; a different user gets a different database */
    function open() {
      if (!session) throw fail('unauthorized', 'Not signed in.');
      if (opened && opened.id === session.user.id) return opened;
      const id = session.user.id, db = dbFor(id), store = Core.AccountStore({ account: id, device: device(), db, now });
      opened = { id, store, engine: Core.Engine({ store, transport, token: null, lock: opts.syncLock ? opts.syncLock(id) : undefined }) };
      return opened;
    }
    /* Leaving. By default this device forgets the user's records, so the next person to use it finds nothing.
       Anything not yet uploaded would be lost, so it refuses unless told to discard. */
    async function signOut(o) {
      const keep = !!(o && o.keepLocal), discard = !!(o && o.discardPending);
      const u = state.user; if (!u) return;
      const db = dbFor(u.id), store = Core.AccountStore({ account: u.id, device: device(), db, now });
      const pending = await store.outboxSize();
      if (pending && !discard && !keep) { const e = fail('pending', pending + (pending === 1 ? ' change has' : ' changes have') + ' not been uploaded yet.'); e.pending = pending; throw e; }
      const access = session && session.access;
      storage.removeItem(K_SESSION); storage.removeItem(K_LAST); adopt(null);
      if (!keep) await store.wipe();
      tell();
      if (access) { try { await provider.signOut(access); } catch (e) { /* offline: the device has already forgotten the session */ } }
    }
    adopt(read());
    return { state, requestCode, verify, token, open, signOut, reload, transport, device, on: f => { subs.push(f); }, keys: { session: K_SESSION, device: K_DEVICE, last: K_LAST } };
  }
  return { Account, REFRESH_EARLY, cleanEmail, goodSession };
});

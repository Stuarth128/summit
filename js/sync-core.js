/* Summit account sync, foundation. Provider-neutral: no network code and no service names in this file.
   It is NOT loaded by index.html. The app's own Store and its GitHub sync are untouched; see dev/SYNC.md.

   A record is { k: key, t: time in ms, d: device id, v: value or null }. A null value is a deletion and is kept
   (a tombstone) so that the deletion itself can win or lose like any other change. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- bounds: the same numbers are enforced by the database functions ---------- */
  const MAX_SKEW = 5 * 60 * 1000;       /* how far ahead of the server a record's time may be */
  const MAX_KEY = 200;                  /* characters in a key */
  const MAX_TIME = 999999999999999;     /* 15 digits of milliseconds */
  const MAX_VALUE = 65536;              /* bytes of a value's canonical text */
  const MAX_BATCH = 500;                /* records in one push */
  /* device ids are plain ASCII so that they sort the same in the app and in a database */
  const DEVICE = /^[A-Za-z0-9._-]{0,64}$/;

  /* JSON with object keys in a fixed order, so two equal values always give the same text */
  function canon(v) {
    if (v === undefined || v === null) return 'null';
    if (typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  function bytes(s) { let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xd800 && c <= 0xdbff) ? (i++, 4) : 3; } return n; }

  /* Which of two records for the same key wins. Positive: a. Negative: b. Zero: they are the same change.
     1. the later time wins (this is the app's existing rule);
     2. at the same time, the larger device id wins, so every device picks the same one;
     3. same time and device: a deletion wins over a value, then the larger canonical text.
     The order is total, so merging is commutative, associative and idempotent. */
  function compare(a, b) {
    if (a.t !== b.t) return a.t > b.t ? 1 : -1;
    const ad = a.d || '', bd = b.d || '';
    if (ad !== bd) return ad > bd ? 1 : -1;
    const an = a.v == null, bn = b.v == null;
    if (an !== bn) return an ? 1 : -1;
    const ac = canon(a.v), bc = canon(b.v);
    return ac === bc ? 0 : ac > bc ? 1 : -1;
  }

  function valid(r) {
    return !!r && typeof r.k === 'string' && r.k.length > 0 && r.k.length <= MAX_KEY &&
      typeof r.t === 'number' && isFinite(r.t) && r.t >= 0 && r.t <= MAX_TIME && Math.floor(r.t) === r.t &&
      (r.d === undefined || (typeof r.d === 'string' && DEVICE.test(r.d))) &&
      (r.v == null || bytes(canon(r.v)) <= MAX_VALUE);
  }
  const same = (a, b) => a.t === b.t && (a.d || '') === (b.d || '') && canon(a.v) === canon(b.v);

  /* ---------- one account's records on one device ----------
     Nothing is kept in memory between calls. Every operation is one transaction on the database it is given:
     it reads what is there now, changes it, and commits records, outbox, cursor and clock together or not at all.
     Two open copies of the app on the same account therefore cannot overwrite each other's changes, and a crash
     leaves either the old state or the new one.

     `db` is a driver with tx(mode, fn): fn receives { get(store, key), put(store, key, value), del(store, key),
     all(store) } and runs inside one transaction ('r' or 'rw'). Stores: 'rec' key -> [t, v, d], 'out' key -> 1,
     'meta' name -> value. Drivers: IndexedDB in js/sync-idb.js, an in-memory one for tests in dev/sync-fake.js.
     One database per account, so two accounts on one device never share data. */
  function AccountStore(opts) {
    const account = String(opts.account || ''), device = String(opts.device || ''), db = opts.db, now = opts.now || Date.now;
    if (!account || !device) throw new Error('an account and a device id are required');
    if (!DEVICE.test(device)) throw new Error('a device id may only use letters, digits, dot, dash and underscore, up to 64');
    if (!db || typeof db.tx !== 'function') throw new Error('a database driver is required');
    const rec = (k, r) => ({ k, t: r[0], d: r[2] || '', v: r[1] === undefined ? null : r[1] });
    const meta = async (t, name) => Number(await t.get('meta', name)) || 0;

    /* A local change is stamped later than the wall clock, later than anything this device has seen, and later
       than the record it replaces. Read and write happen in one transaction, so two copies of the app changing
       the same record one after the other both land, in order. */
    function set(k, v) {
      const val = v === undefined ? null : v;
      if (typeof k !== 'string' || !k || k.length > MAX_KEY) return Promise.reject(new Error('bad key'));
      if (val != null && bytes(canon(val)) > MAX_VALUE) return Promise.reject(new Error('value too large'));
      return db.tx('rw', async t => {
        const cur = await t.get('rec', k), clock = await meta(t, 'clock');
        const ts = Math.max(Math.floor(now()), clock + 1, cur ? cur[0] + 1 : 0);
        if (ts > MAX_TIME) throw new Error('time out of range');
        t.put('rec', k, [ts, val, device]); t.put('out', k, 1); t.put('meta', 'clock', ts);
        return ts;
      });
    }
    /* Records brought in from somewhere else on this device (the plan's seeds at time 0, or the app's existing
       store on first sign-in). Each is kept only if it beats what is there, and is then queued for upload.
       Running the same import again changes nothing, and it can never replace something newer. */
    function importRecords(records) {
      return db.tx('rw', async t => {
        let n = 0;
        for (const r of records || []) {
          if (!valid(r)) continue;
          const cur = await t.get('rec', r.k);
          if (!cur || compare(r, rec(r.k, cur)) > 0) { t.put('rec', r.k, [r.t, r.v === undefined ? null : r.v, r.d || '']); t.put('out', r.k, 1); n++; }
        }
        return n;
      });
    }
    const seed = items => importRecords(Object.keys(items || {}).map(k => ({ k, t: 0, d: '', v: items[k] })));
    const record = k => db.tx('r', async t => { const r = await t.get('rec', k); return r ? rec(k, r) : null; });
    const get = (k, d) => record(k).then(r => (r && r.v != null ? r.v : d));
    /* the records waiting to upload, oldest key order, at most `limit` */
    function pending(limit) {
      return db.tx('r', async t => {
        const keys = (await t.all('out')).map(e => e[0]).sort().slice(0, limit || MAX_BATCH), out = [];
        for (const k of keys) { const r = await t.get('rec', k); if (r) out.push(rec(k, r)); }
        return out;
      });
    }
    /* The server's answer to a push. A key leaves the outbox only if it has not changed since it was sent. */
    function ack(sent, results) {
      const by = {}; (results || []).forEach(r => { if (r && typeof r.k === 'string') by[r.k] = r; });
      return db.tx('rw', async t => {
        const bad = [];
        for (const x of sent) {
          const cur = await t.get('rec', x.k), res = by[x.k];
          if (!cur || !res) continue;                      /* no answer for this key: it stays in the outbox */
          const untouched = same(rec(x.k, cur), x);
          if (res.status === 'invalid') { if (untouched) { t.del('out', x.k); bad.push(x.k); } continue; }
          if (untouched) t.del('out', x.k);
          const w = res.rec;
          if (w && valid(w)) {
            /* 'adjusted': the server pulled a time back; take its version so both sides agree */
            if (untouched && res.status === 'adjusted') t.put('rec', x.k, [w.t, w.v, w.d || '']);
            else if (compare(w, rec(x.k, cur)) > 0) { t.put('rec', x.k, [w.t, w.v, w.d || '']); t.del('out', x.k); }
          }
        }
        return bad;
      });
    }
    /* Records from the server, and the cursor that goes with them, in one transaction. Repeating a page changes nothing. */
    function merge(records, cursor) {
      return db.tx('rw', async t => {
        let changed = 0, clock = await meta(t, 'clock'); const cur0 = await meta(t, 'cursor'), limit = Math.floor(now()) + MAX_SKEW;
        for (const r of records || []) {
          if (!valid(r)) continue;
          const cur = await t.get('rec', r.k);
          if (!cur || compare(r, rec(r.k, cur)) > 0) { t.put('rec', r.k, [r.t, r.v === undefined ? null : r.v, r.d || '']); t.del('out', r.k); changed++; }
          /* remember the latest time seen, but never trust a time far in the future for our own clock */
          if (r.t > clock && r.t <= limit) clock = r.t;
        }
        t.put('meta', 'clock', clock);
        if (cursor != null && cursor > cur0) t.put('meta', 'cursor', cursor);
        return changed;
      });
    }
    /* the shape the app's Store uses: key -> [time, value], deletions included */
    const snapshot = () => db.tx('r', async t => { const o = {}; (await t.all('rec')).forEach(e => { o[e[0]] = [e[1][0], e[1][1]]; }); return o; });
    const digest = () => db.tx('r', async t => canon((await t.all('rec')).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(e => [e[0], e[1][0], e[1][2] || '', e[1][1]])));
    /* The whole local state as plain data, and putting such a copy back exactly, each in one transaction.
       Used to return to where things were when a restore does not check out. */
    const dumpState = () => db.tx('r', async t => ({ rec: await t.all('rec'), out: (await t.all('out')).map(e => e[0]), cursor: await meta(t, 'cursor'), clock: await meta(t, 'clock') }));
    function restoreState(st) {
      return db.tx('rw', async t => {
        for (const e of await t.all('rec')) t.del('rec', e[0]);
        for (const e of await t.all('out')) t.del('out', e[0]);
        (st.rec || []).forEach(e => t.put('rec', e[0], e[1])); (st.out || []).forEach(k => t.put('out', k, 1));
        t.put('meta', 'cursor', st.cursor || 0); t.put('meta', 'clock', st.clock || 0);
      });
    }
    /* what a screen needs to show the state of sync */
    const status = () => db.tx('r', async t => ({ records: (await t.all('rec')).length, pending: (await t.all('out')).length, cursor: await meta(t, 'cursor') }));
    return { account, device, set, del: k => set(k, null), seed, importRecords, get, record, pending, ack, merge, snapshot, digest, status, dumpState, restoreState,
      cursor: () => status().then(s => s.cursor), size: () => status().then(s => s.records), outboxSize: () => status().then(s => s.pending),
      wipe: () => db.destroy(), onChange: fn => (db.onChange ? db.onChange(fn) : null) };
  }

  /* ---------- the exchange with a server ----------
     transport is any object with push(token, records) -> { results: [{ k, status, rec }] }
     and pull(token, afterCursor, limit) -> { records, cursor, more }. Both may reject; nothing is lost if they do.
     opts.lock(fn), if given, runs fn while holding a lock shared by every open copy of the app (Web Locks in a
     browser), so only one of them talks to the server at a time. Without it they may overlap, which is safe
     because every step is idempotent. */
  function Engine(opts) {
    const store = opts.store, transport = opts.transport, token = opts.token;
    const BATCH = Math.min(opts.batch || 200, MAX_BATCH), PAGE = opts.page || 500, lock = opts.lock || (fn => fn());
    const state = { status: 'idle', error: '', last: 0, pending: 0 }; const subs = []; let running = null;
    const tell = () => subs.forEach(f => { try { f(state); } catch (e) { /* a listener must not break sync */ } });
    async function push() {
      let sent = 0; const invalid = [];
      for (let guard = 0; guard < 1000; guard++) {
        const recs = await store.pending(BATCH); if (!recs.length) break;
        const res = await transport.push(token, recs);
        const bad = await store.ack(recs, res && res.results); sent += recs.length; bad.forEach(k => invalid.push(k));
      }
      return { sent, invalid };
    }
    async function pull() {
      let got = 0;
      for (let guard = 0; guard < 10000; guard++) {
        const res = await transport.pull(token, await store.cursor(), PAGE);
        got += await store.merge(res.records, res.cursor);
        if (!res.more) break;
      }
      return { changed: got };
    }
    /* one exchange at a time; a second call while one is running waits for the same result */
    function sync() {
      if (running) return running;
      state.status = 'syncing'; state.error = ''; tell();
      running = lock(async () => { const a = await push(), b = await pull(); return { sent: a.sent, invalid: a.invalid, changed: b.changed }; });
      const end = async err => { running = null; state.status = err ? 'error' : 'ok'; state.error = err ? String(err.message || err) : ''; if (!err) state.last = Date.now(); try { state.pending = await store.outboxSize(); } catch (e) { /* shown as it was */ } tell(); };
      running.then(() => end(null), end);
      return running;
    }
    return { push, pull, sync, state, on: f => { subs.push(f); } };
  }

  return { MAX_SKEW, MAX_KEY, MAX_TIME, MAX_VALUE, MAX_BATCH, canon, bytes, compare, valid, same, AccountStore, Engine };
});

/* Summit account sync, foundation (M1). Provider-neutral: no network code and no service names in this file.
   It is NOT loaded by index.html. The app's own Store and its GitHub sync are untouched; see dev/SYNC.md.

   A record is { k: key, t: time in ms, d: device id, v: value or null }. A null value is a deletion and is kept
   (a tombstone) so that the deletion itself can win or lose like any other change. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* how far ahead of the server's clock a record's time may be before the server pulls it back */
  const MAX_SKEW = 5 * 60 * 1000;
  const MAX_KEY = 200, MAX_DEVICE = 64;
  /* device ids are plain ASCII so that they sort the same in the app and in a database */
  const DEVICE = /^[A-Za-z0-9._-]{0,64}$/;

  /* JSON with object keys in a fixed order, so two equal values always give the same text */
  function canon(v) {
    if (v === undefined || v === null) return 'null';
    if (typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }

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
      typeof r.t === 'number' && isFinite(r.t) && r.t >= 0 && Math.floor(r.t) === r.t &&
      (r.d === undefined || (typeof r.d === 'string' && DEVICE.test(r.d)));
  }
  const same = (a, b) => a.t === b.t && (a.d || '') === (b.d || '') && canon(a.v) === canon(b.v);

  /* ---------- one account's records on one device ----------
     Everything (records, the outbox, the pull cursor, the local clock) is one JSON text under one storage key,
     written in a single setItem. A crash therefore leaves either the old state or the new one, never half.
     The key is per account, so two accounts on one device never share or merge data. */
  function LocalStore(opts) {
    const account = String(opts.account), device = String(opts.device), storage = opts.storage, now = opts.now || Date.now;
    if (!account || !device) throw new Error('an account and a device id are required');
    if (!DEVICE.test(device)) throw new Error('a device id may only use letters, digits, dot, dash and underscore, up to ' + MAX_DEVICE);
    const KEY = (opts.prefix || 'summit.acct.v1.') + account;
    let s = { kv: {}, out: {}, cursor: 0, clock: 0 };
    const raw = storage.getItem(KEY);
    if (raw) {
      let p; try { p = JSON.parse(raw); } catch (e) { throw new Error('the saved data for this account cannot be read; it was left as it is'); }
      s = { kv: p.kv || {}, out: p.out || {}, cursor: Number(p.cursor) || 0, clock: Number(p.clock) || 0 };
    }
    const draft = () => ({ kv: Object.assign({}, s.kv), out: Object.assign({}, s.out), cursor: s.cursor, clock: s.clock });
    /* write first, then switch: if the write fails, memory still matches what is on disk */
    function commit(n) { storage.setItem(KEY, JSON.stringify(n)); s = n; }
    const rec = (k, r) => ({ k, t: r[0], d: r[2] || '', v: r[1] === undefined ? null : r[1] });

    /* A local change is stamped later than the wall clock, later than anything this device has seen, and later
       than the record it replaces. A device whose clock runs behind can therefore still change a record it has
       already received. */
    function set(k, v) {
      if (typeof k !== 'string' || !k || k.length > MAX_KEY) throw new Error('bad key');
      const n = draft(), cur = n.kv[k], t = Math.max(Math.floor(now()), n.clock + 1, cur ? cur[0] + 1 : 0);
      n.kv[k] = [t, v === undefined ? null : v, device]; n.out[k] = 1; n.clock = t; commit(n);
      return t;
    }
    /* plan records: time 0, added only where nothing exists yet */
    function seed(items) {
      const n = draft(); let c = 0;
      for (const k in items) if (!n.kv[k]) { n.kv[k] = [0, items[k], '']; n.out[k] = 1; c++; }
      if (c) commit(n);
      return c;
    }
    function get(k, d) { const r = s.kv[k]; return r && r[1] != null ? r[1] : d; }
    function record(k) { return s.kv[k] ? rec(k, s.kv[k]) : null; }
    function pending() { return Object.keys(s.out).sort().filter(k => s.kv[k]).map(k => rec(k, s.kv[k])); }

    /* The server's answer to a push. A key leaves the outbox only if it has not changed since it was sent. */
    function ack(sent, results) {
      const n = draft(), by = {}, bad = [];
      (results || []).forEach(r => { if (r && typeof r.k === 'string') by[r.k] = r; });
      sent.forEach(x => {
        const cur = n.kv[x.k], res = by[x.k];
        if (!cur || !res) return;                       /* no answer for this key: it stays in the outbox */
        const untouched = same(rec(x.k, cur), x);
        if (res.status === 'invalid') { if (untouched) { delete n.out[x.k]; bad.push(x.k); } return; }
        if (untouched) delete n.out[x.k];
        const w = res.rec;
        if (w && valid(w)) {
          /* 'adjusted': the server pulled a too-early or too-late time back; take its version so both sides agree */
          if (untouched && res.status === 'adjusted') n.kv[x.k] = [w.t, w.v, w.d || ''];
          else if (compare(w, rec(x.k, n.kv[x.k])) > 0) { n.kv[x.k] = [w.t, w.v, w.d || '']; delete n.out[x.k]; }
        }
      });
      commit(n);
      return bad;
    }
    /* Records from the server, and the cursor that goes with them, in one write. Repeating a page changes nothing. */
    function merge(records, cursor) {
      const n = draft(); let changed = 0;
      (records || []).forEach(r => {
        if (!valid(r)) return;
        const cur = n.kv[r.k];
        if (!cur || compare(r, rec(r.k, cur)) > 0) { n.kv[r.k] = [r.t, r.v === undefined ? null : r.v, r.d || '']; delete n.out[r.k]; changed++; }
        /* remember the latest time seen, but never trust a time far in the future for our own clock */
        if (r.t > n.clock && r.t <= Math.floor(now()) + MAX_SKEW) n.clock = r.t;
      });
      if (cursor != null && cursor > n.cursor) n.cursor = cursor;
      commit(n);
      return changed;
    }
    /* the shape the app's Store uses: key -> [time, value], deletions included */
    function snapshot() { const o = {}; for (const k in s.kv) o[k] = [s.kv[k][0], s.kv[k][1]]; return o; }
    function digest() { return canon(Object.keys(s.kv).sort().map(k => [k, s.kv[k][0], s.kv[k][2] || '', s.kv[k][1]])); }
    function wipe() { storage.removeItem(KEY); s = { kv: {}, out: {}, cursor: 0, clock: 0 }; }
    return { account, device, set, del: k => set(k, null), seed, get, record, pending, ack, merge, snapshot, digest, wipe,
      cursor: () => s.cursor, size: () => Object.keys(s.kv).length, outboxSize: () => Object.keys(s.out).length, storageKey: KEY };
  }

  /* ---------- the exchange with a server ----------
     transport is any object with push(token, records) -> { results: [{ k, status, rec }] }
     and pull(token, afterCursor, limit) -> { records, cursor, more }. Both may reject; nothing is lost if they do. */
  function Engine(opts) {
    const store = opts.store, transport = opts.transport, token = opts.token, BATCH = opts.batch || 200, PAGE = opts.page || 500;
    let running = null;
    async function push() {
      let sent = 0; const invalid = [];
      for (let guard = 0; guard < 1000; guard++) {
        const recs = store.pending().slice(0, BATCH); if (!recs.length) break;
        const res = await transport.push(token, recs);
        const bad = store.ack(recs, res && res.results); sent += recs.length; bad.forEach(k => invalid.push(k));
      }
      return { sent, invalid };
    }
    async function pull() {
      let got = 0;
      for (let guard = 0; guard < 10000; guard++) {
        const res = await transport.pull(token, store.cursor(), PAGE);
        got += store.merge(res.records, res.cursor);
        if (!res.more) break;
      }
      return { changed: got };
    }
    /* one exchange at a time; a second call while one is running waits for the same result */
    function sync() {
      if (running) return running;
      running = (async () => { const a = await push(), b = await pull(); return { sent: a.sent, invalid: a.invalid, changed: b.changed }; })();
      const done = () => { running = null; }; running.then(done, done);
      return running;
    }
    return { push, pull, sync };
  }

  return { MAX_SKEW, canon, compare, valid, same, LocalStore, Engine };
});

/* Summit account sync: an independent backup of one account's records, and restoring from it. Provider-neutral.
   NOT loaded by index.html. It reads and writes only through an AccountStore; it has no network code and never
   touches the app's own storage or the old GitHub sync.

   The file is the app's existing backup format, so the app as it is today can also open it:
     { format: 'summit-backup', version: 2, saved, count, sha256, kv: { key: [time, value, device] } }
   The fingerprint covers every record, so a file that was cut short or altered is refused before anything is written. */
(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('./sync-core.js') : root.SyncCore;
  const api = factory(core, root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncBackup = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Core, root) {
  'use strict';
  const fail = (code, message) => { const e = new Error(message); e.code = code; return e; };
  const sorted = records => records.slice().sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
  const canonOf = records => Core.canon(sorted(records).map(r => [r.k, r.t, r.d || '', r.v === undefined ? null : r.v]));
  async function sha256(text) {
    const c = (root.crypto && root.crypto.subtle) ? root.crypto : require('node:crypto').webcrypto;
    const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), x => x.toString(16).padStart(2, '0')).join('');
  }
  const fingerprint = records => sha256(canonOf(records));
  async function recordsOf(store) { const st = await store.dumpState(); return st.rec.map(e => ({ k: e[0], t: e[1][0], d: e[1][2] || '', v: e[1][1] === undefined ? null : e[1][1] })); }

  /* everything in the account as it is on this device, deletions included */
  async function make(store, now) {
    const records = sorted(await recordsOf(store)), kv = {};
    records.forEach(r => { kv[r.k] = [r.t, r.v, r.d]; });
    return { format: 'summit-backup', version: 2, saved: new Date(now ? now() : Date.now()).toISOString(), count: records.length, sha256: await fingerprint(records), kv };
  }
  /* is this a complete, unaltered backup? Returns { ok, reason, records } and never throws on bad input. */
  async function check(file) {
    try {
      if (!file || typeof file !== 'object' || file.format !== 'summit-backup') return { ok: false, reason: 'This is not a Summit backup file.' };
      if (file.version !== 2 || !file.kv || typeof file.kv !== 'object' || Array.isArray(file.kv)) return { ok: false, reason: 'This backup was not made by the account export.' };
      const records = [];
      for (const k of Object.keys(file.kv)) {
        const r = file.kv[k]; if (!Array.isArray(r) || r.length < 2) return { ok: false, reason: 'A record in the file is damaged.' };
        const rec = { k, t: r[0], d: r[2] || '', v: r[1] === undefined ? null : r[1] };
        if (!Core.valid(rec)) return { ok: false, reason: 'A record in the file is out of bounds.' };
        records.push(rec);
      }
      if (records.length !== file.count) return { ok: false, reason: 'The file is incomplete: it holds ' + records.length + ' of ' + file.count + ' records.' };
      if ((await fingerprint(records)) !== file.sha256) return { ok: false, reason: 'The file has been changed since it was made.' };
      return { ok: true, records: sorted(records) };
    } catch (e) { return { ok: false, reason: 'The file could not be read.' }; }
  }
  /* what differs between two sets of records: used for the record-by-record comparison after a restore */
  function diff(a, b) {
    const A = {}, B = {}, out = { missing: [], extra: [], different: [] };
    a.forEach(r => { A[r.k] = r; }); b.forEach(r => { B[r.k] = r; });
    for (const k in A) { if (!B[k]) out.missing.push(k); else if (!Core.same(A[k], B[k])) out.different.push(k); }
    for (const k in B) if (!A[k]) out.extra.push(k);
    out.same = !out.missing.length && !out.extra.length && !out.different.length;
    return out;
  }
  /* Bring a backup into an account on this device.
     1. the file is checked first; a bad file changes nothing;
     2. the local state is copied;
     3. the records go in as one transaction (each only if it beats what is there) and are queued for upload;
     4. the result is read back and compared with the file. With { exact: true } (an empty account is expected)
        the account must end up holding exactly the file's records. Otherwise every record of the file must be
        present, or beaten by something newer that was already there;
     5. if the comparison fails, the copy from step 2 is put back and nothing is left queued.
     Running it again changes nothing. Uploading is the caller's next step (engine.sync), and is safe to retry. */
  async function restore(store, file, opts) {
    const c = await check(file); if (!c.ok) throw fail('bad_backup', c.reason);
    const before = await store.dumpState();
    if (opts && opts.exact && before.rec.length) throw fail('not_empty', 'This account already holds records. Restore into an empty account, or merge without the exact check.');
    const imported = await store.importRecords(c.records);
    const now = await recordsOf(store), d = diff(c.records, now); let ok;
    if (opts && opts.exact) ok = d.same;
    else { const have = {}; now.forEach(r => { have[r.k] = r; }); ok = c.records.every(r => have[r.k] && Core.compare(have[r.k], r) >= 0); }
    if (!ok) { await store.restoreState(before); const e = fail('verify_failed', 'The restored records did not match the file. Nothing was kept.'); e.diff = d; throw e; }
    return { imported, kept: c.records.length - imported, count: c.records.length, sha256: file.sha256, exact: !!(opts && opts.exact) };
  }
  return { make, check, restore, diff, fingerprint, recordsOf };
});

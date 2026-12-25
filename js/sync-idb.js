/* Summit account sync: the IndexedDB driver for AccountStore (js/sync-core.js). Browser only.
   NOT loaded by index.html. One database per account. Every tx() is one IndexedDB transaction over all three
   stores, so the browser itself serialises writers across tabs, windows and the installed app. */
(function (root) {
  'use strict';
  const VERSION = 1, STORES = ['rec', 'out', 'meta'];
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  function IdbDb(name) {
    let opening = null; const subs = []; let chan = null;
    try { if (typeof BroadcastChannel === 'function') { chan = new BroadcastChannel('summit-sync:' + name); chan.onmessage = () => subs.forEach(f => f()); } } catch (e) { chan = null; }
    function open() {
      return opening || (opening = new Promise((res, rej) => {
        const r = indexedDB.open(name, VERSION);
        /* upgrades only ever add what is missing; nothing is deleted or rewritten here */
        r.onupgradeneeded = () => { STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }); };
        r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); opening = null; }; res(d); };
        /* a database written by a newer version of the app is left exactly as it is */
        r.onerror = () => { opening = null; rej(r.error && r.error.name === 'VersionError' ? new Error('this data was saved by a newer version of the app; it was left as it is') : r.error); };
        r.onblocked = () => { opening = null; rej(new Error('the database is in use by another open copy')); };
      }));
    }
    async function tx(mode, fn) {
      const d = await open(), rw = mode === 'rw', tr = d.transaction(STORES, rw ? 'readwrite' : 'readonly');
      const done = new Promise((res, rej) => { tr.oncomplete = () => res(); tr.onabort = () => rej(tr.error || new Error('the change was not saved')); tr.onerror = () => rej(tr.error); });
      done.catch(() => { /* reported through the awaited path below */ });
      const t = {
        get: (s, k) => req(tr.objectStore(s).get(k)),
        put: (s, k, v) => { tr.objectStore(s).put(v, k); },
        del: (s, k) => { tr.objectStore(s).delete(k); },
        all: async s => { const st = tr.objectStore(s), keys = await req(st.getAllKeys()), vals = await req(st.getAll()); return keys.map((k, i) => [k, vals[i]]); }
      };
      let out;
      try { out = await fn(t); } catch (e) { try { tr.abort(); } catch (x) { /* already finished */ } throw e; }
      await done;
      if (rw) { subs.forEach(f => f()); if (chan) try { chan.postMessage(1); } catch (e) { /* other copies refresh on their next read */ } }
      return out;
    }
    function destroy() {
      return (opening || Promise.resolve(null)).then(d => { if (d) d.close(); opening = null; }, () => { opening = null; })
        .then(() => new Promise((res, rej) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = () => res(); r.onerror = () => rej(r.error); r.onblocked = () => res(); }));
    }
    return { tx, destroy, onChange: f => { subs.push(f); }, name };
  }
  /* one lock shared by every open copy of the app, where the browser has Web Locks; otherwise run as it comes */
  const webLock = name => fn => (root.navigator && root.navigator.locks ? root.navigator.locks.request('summit-sync:' + name, fn) : fn());

  root.SyncIdb = { IdbDb, webLock, VERSION };
})(typeof self !== 'undefined' ? self : this);

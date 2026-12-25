/* A pretend server for the account sync foundation. Development and tests only.
   It holds made-up accounts in memory. Its "tokens" are labels, not credentials, and its account separation
   shows that the client and the contract keep accounts apart; it proves nothing about a real database. */
(function (root, factory) {
  const core = typeof module === 'object' && module.exports ? require('../js/sync-core.js') : root.SyncCore;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncFake = api;
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  function FakeServer(opts) {
    const now = (opts && opts.now) || Date.now;
    const accounts = {}, tokens = {}; let n = 0;
    function createAccount(label) { const id = 'acct-' + (++n) + '-' + label; accounts[id] = { rev: 0, recs: {} }; return id; }
    /* a fresh "sign-in" for an existing account, as a reinstalled app would do */
    function signIn(id) { if (!accounts[id]) throw new Error('no such account'); const t = 'fake-token-' + (++n); tokens[t] = id; return t; }
    function signOut(t) { delete tokens[t]; }
    function acct(token) { const id = tokens[token]; if (!id) { const e = new Error('not signed in'); e.status = 401; throw e; } return accounts[id]; }

    /* The account comes from the token alone. Anything in the request that names an account is ignored. */
    function push(token, records) {
      const a = acct(token), limit = Math.floor(now()) + Core.MAX_SKEW, results = [];
      (records || []).forEach(r => {
        if (!Core.valid(r)) { results.push({ k: r && r.k, status: 'invalid' }); return; }
        const inc = { k: r.k, t: r.t, d: r.d || '', v: r.v === undefined ? null : r.v }, cur = a.recs[r.k];
        let status = 'accepted';
        /* a time too far ahead is pulled back, but never to at or before the record it replaces from the same device */
        if (inc.t > limit) { inc.t = Math.max(limit, cur && cur.d === inc.d ? cur.t + 1 : 0); status = 'adjusted'; }
        if (cur) {
          const c = Core.compare(inc, cur);
          if (c === 0) { results.push({ k: r.k, status: status === 'adjusted' ? 'adjusted' : 'same', rec: pub(cur) }); return; }
          if (c < 0) { results.push({ k: r.k, status: 'stale', rec: pub(cur) }); return; }
        }
        a.recs[r.k] = { k: inc.k, t: inc.t, d: inc.d, v: inc.v, rev: ++a.rev };
        results.push(status === 'adjusted' ? { k: r.k, status, rec: pub(a.recs[r.k]) } : { k: r.k, status });
      });
      return { results };
    }
    const pub = r => ({ k: r.k, t: r.t, d: r.d, v: r.v });
    function pull(token, after, limit) {
      const a = acct(token), all = Object.keys(a.recs).map(k => a.recs[k]).filter(r => r.rev > (after || 0)).sort((x, y) => x.rev - y.rev);
      const page = all.slice(0, limit || 500);
      return { records: page.map(pub), cursor: page.length ? page[page.length - 1].rev : (after || 0), more: all.length > page.length };
    }
    /* for tests only: look inside */
    const inspect = id => ({ rev: accounts[id].rev, count: Object.keys(accounts[id].recs).length, digest: Core.canon(Object.keys(accounts[id].recs).sort().map(k => { const r = accounts[id].recs[k]; return [k, r.t, r.d, r.v]; })) });
    return { createAccount, signIn, signOut, push, pull, inspect };
  }

  /* The line between a device and the server, with switches for the ways it can go wrong. */
  function FakeTransport(server) {
    const t = {
      online: true,
      loseAnswers: 0,     /* the server does the work, then the answer never arrives */
      failRequests: 0,    /* the request never reaches the server */
      calls: { push: 0, pull: 0 },
      async push(token, records) {
        t.calls.push++; gate();
        const res = server.push(token, JSON.parse(JSON.stringify(records)));
        lost(); return JSON.parse(JSON.stringify(res));
      },
      async pull(token, after, limit) {
        t.calls.pull++; gate();
        const res = server.pull(token, after, limit);
        lost(); return JSON.parse(JSON.stringify(res));
      }
    };
    function gate() { if (!t.online) throw new Error('offline'); if (t.failRequests > 0) { t.failRequests--; throw new Error('request failed'); } }
    function lost() { if (t.loseAnswers > 0) { t.loseAnswers--; throw new Error('answer lost'); } }
    return t;
  }

  /* storage that lives in memory and can be told to fail, standing in for the browser's */
  function MemoryStorage() {
    const m = {};
    const s = { failWrites: 0, writes: 0,
      getItem: k => (k in m ? m[k] : null),
      setItem(k, v) { if (s.failWrites > 0) { s.failWrites--; throw new Error('storage full'); } s.writes++; m[k] = String(v); },
      removeItem(k) { delete m[k]; }, keys: () => Object.keys(m) };
    return s;
  }

  return { FakeServer, FakeTransport, MemoryStorage };
});

/* Summit account sync: the provider adapter for a Supabase project (email code sign-in and the two sync functions).
   NOT loaded by index.html. No dependency: plain HTTPS requests to the project's Auth and Data API.

   STATUS: written from the public API's documented shape and exercised only against a pretend server in
   dev/tests/account.test.js. It has NOT been run against a hosted project. See dev/SYNC-M3.md.

   It is given the project address and the PUBLIC (anon / publishable) key at run time. Neither is in this
   repository. A service-role or secret key is refused. Nothing here writes tokens anywhere or logs them. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SyncSupabase = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const fail = (code, message, status) => { const e = new Error(message); e.code = code; if (status) e.status = status; return e; };

  /* what kind of key this is, without trusting it: the role inside a legacy key, or the prefix of a new one */
  function keyKind(key) {
    const k = String(key || '');
    if (/^sb_secret_/.test(k)) return 'secret';
    if (/^sb_publishable_/.test(k)) return 'public';
    const parts = k.split('.');
    if (parts.length !== 3) return 'unknown';
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/'), text = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
      const role = JSON.parse(text).role;
      return role === 'anon' ? 'public' : role === 'service_role' ? 'secret' : 'unknown';
    } catch (e) { return 'unknown'; }
  }

  function Provider(opts) {
    const url = String(opts.url || '').replace(/\/+$/, ''), key = String(opts.anonKey || ''), doFetch = opts.fetch || (typeof fetch === 'function' ? fetch.bind(root) : null);
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && !(opts.allowLocal && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url))) throw fail('bad_request', 'The project address must look like https://<project>.supabase.co');
    const kind = keyKind(key);
    if (kind === 'secret') throw fail('bad_request', 'That is a secret (service-role) key. It must never be used in an app. Use the public anon key.');
    if (kind !== 'public') throw fail('bad_request', 'That does not look like the project\'s public anon key.');
    if (!doFetch) throw fail('bad_request', 'No way to make requests here.');

    /* The public key always goes in `apikey`. The bearer token is the signed-in user's access token. With no user:
       a legacy anon key (a JWT) is also sent as the bearer token; a new publishable key is NOT, because it is not a
       JWT and the platform rejects it there. */
    const legacy = !/^sb_publishable_/.test(key);
    function headers(bearer) { const h = { 'Content-Type': 'application/json', apikey: key }; if (bearer) h.Authorization = 'Bearer ' + bearer; else if (legacy) h.Authorization = 'Bearer ' + key; return h; }
    async function call(path, body, bearer, where) {
      let res;
      try {
        res = await doFetch(url + path, { method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
          headers: headers(bearer), body: JSON.stringify(body || {}) });
      } catch (e) { throw fail('offline', 'No connection.'); }
      let data = null; try { const text = await res.text(); data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (res.ok) return data;
      /* map the answer to a plain code; the server's own text is not passed on, because it can echo what was sent */
      const err = (data && (data.error_code || data.code || data.error)) || '';
      if (res.status === 429 || /rate_limit/.test(err)) throw fail('rate_limited', 'Too many tries. Wait a little and try again.', res.status);
      if (where === 'verify') throw fail('invalid_code', 'That code is wrong or has expired.', res.status);
      if (where === 'refresh') throw fail(res.status >= 500 ? 'offline' : 'invalid_grant', 'The session has ended.', res.status);
      if (res.status === 401 || res.status === 403 || err === 'PGRST301' || err === '28000' || err === '42501') throw fail('unauthorized', 'Not signed in.', res.status);
      if (res.status >= 500) throw fail('offline', 'The service is not answering.', res.status);
      throw fail('bad_request', 'The request was refused.', res.status);
    }
    function session(d) {
      if (!d || !d.access_token || !d.refresh_token || !d.user || !d.user.id) throw fail('bad_request', 'The sign-in answer was not understood.');
      const expiresAt = d.expires_at ? d.expires_at * 1000 : Date.now() + (Number(d.expires_in) || 3600) * 1000;
      return { user: { id: String(d.user.id), email: String(d.user.email || '') }, access: d.access_token, refresh: d.refresh_token, expiresAt };
    }
    return {
      /* create_user false: a code is only sent to an address that already has an account */
      requestCode: email => call('/auth/v1/otp', { email, create_user: !!opts.allowSignup }, null, 'otp').then(() => true),
      verifyCode: (email, code) => call('/auth/v1/verify', { type: 'email', email, token: code }, null, 'verify').then(session),
      refresh: refreshToken => call('/auth/v1/token?grant_type=refresh_token', { refresh_token: refreshToken }, null, 'refresh').then(session),
      signOut: access => call('/auth/v1/logout?scope=local', {}, access, 'logout').then(() => true),
      push: (access, records) => call('/rest/v1/rpc/sync_push', { records }, access, 'rpc'),
      pull: (access, after, limit) => call('/rest/v1/rpc/sync_pull', { after: after || 0, max_rows: limit || 500 }, access, 'rpc')
    };
  }
  return { Provider, keyKind };
});

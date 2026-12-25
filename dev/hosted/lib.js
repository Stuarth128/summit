/* Shared by the hosted check scripts. Works with either kind of public key:
   - a legacy anon key (a JWT): sent as `apikey` and, when no user is signed in, also as the bearer token;
   - a new publishable key (sb_publishable_...): sent as `apikey` ONLY. It is not a JWT and must not be used as a
     bearer token. With a user signed in, the bearer token is always the user's own access token.
   A refusal only counts as proof of the lock-down when it comes from the database itself. A request thrown out
   earlier, because the token was malformed or the key was not accepted, proves nothing about privileges. */
'use strict';
const { keyKind } = require('../../js/sync-supabase.js');
function setup() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, ''), key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
  /* the local stand-in used by dev/tests/db/hosted-scripts.sh is the only other address accepted */
  const local = process.env.SUMMIT_LOCAL_MOCK === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(url);
  if (!local && !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) { console.error('Set SUPABASE_URL to the development project address.'); process.exit(2); }
  if (keyKind(key) !== 'public') { console.error('Set SUPABASE_ANON_KEY (legacy) or SUPABASE_PUBLISHABLE_KEY (new) to the PUBLIC key. A secret or service-role key is refused.'); process.exit(2); }
  const style = /^sb_publishable_/.test(key) ? 'publishable' : 'legacy-anon';
  function headers(bearer) { const h = { 'Content-Type': 'application/json', apikey: key }; if (bearer) h.Authorization = 'Bearer ' + bearer; else if (style === 'legacy-anon') h.Authorization = 'Bearer ' + key; return h; }
  const req = (path, body, bearer, method) => fetch(url + path, { method: method || 'POST', headers: headers(bearer), body: (method || 'POST') === 'GET' || body == null ? undefined : JSON.stringify(body) })
    .then(async r => { let j = null; try { j = JSON.parse(await r.text()); } catch (e) { j = null; } return { status: r.status, ok: r.ok, body: j, code: j && (j.code || j.error_code || '') }; });
  return { req, style };
}
/* what kind of answer this is. Only 'denied' is evidence about privileges. */
function verdict(r) {
  if (r.ok) return 'allowed';
  if (r.code === '42501') return 'denied';                       /* the database: this role may not do this */
  if (r.code === '28000') return 'denied-session';               /* our function: not signed in, or the session is gone */
  if (/^PGRST30[0-9]$/.test(r.code || '') || (r.status === 401 && !r.code)) return 'token-rejected';   /* thrown out before the database */
  return 'other';
}
function reporter() {
  const gates = {}; let bad = 0, unsure = 0;
  const line = (gate, name, state, r) => { gates[gate] = gates[gate] || { pass: 0, fail: 0, unsure: 0 }; gates[gate][state === 'PASS' ? 'pass' : state === 'FAIL' ? 'fail' : 'unsure']++; if (state === 'FAIL') bad++; if (state === 'INCONCLUSIVE') unsure++;
    console.log(state + ' [' + gate + '] ' + name + (r ? ' — HTTP ' + r.status + (r.code ? ', code ' + r.code : '') + ', ' + verdict(r) : '')); };
  const done = () => { console.log('---'); for (const g in gates) console.log('GATE ' + g + ': ' + (gates[g].fail ? 'FAIL' : gates[g].unsure ? 'INCONCLUSIVE' : 'PASS') + ' (' + gates[g].pass + ' pass, ' + gates[g].fail + ' fail, ' + gates[g].unsure + ' inconclusive)'); process.exit(bad ? 1 : unsure ? 3 : 0); };
  return { line, done };
}
module.exports = { setup, verdict, reporter };

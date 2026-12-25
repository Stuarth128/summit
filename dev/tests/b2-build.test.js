/* Which page-address and endpoint combinations the Gate B2 build accepts, in each mode.
   node --test dev/tests/b2-build.test.js      No network, made-up addresses only. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const BUILD = path.join(__dirname, '../b2/build.js'), EP = 'https://abcdefghijklmnopqrst.supabase.co', PH = 'planner-user.github.io';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b2build-'));
function build(flags, origin, endpoint, planner) {
  const out = path.join(tmp, 'p' + Math.random().toString(36).slice(2)), r = spawnSync('node', [BUILD].concat(flags, ['--out', out, '--endpoint', endpoint, '--origin', origin, '--planner-host', planner || PH]), { encoding: 'utf8' });
  return { code: r.status, text: r.stdout + r.stderr, out, files: fs.existsSync(out) ? fs.readdirSync(out).sort() : [], cfg: fs.existsSync(path.join(out, 'config.js')) ? JSON.parse(fs.readFileSync(path.join(out, 'config.js'), 'utf8').split('window.B2_CONFIG = ')[1].replace(/;\s*$/, '')) : null };
}
const NINE = ['MANIFEST.txt', 'b2.css', 'b2.js', 'config.js', 'index.html', 'sync-account.js', 'sync-core.js', 'sync-idb.js', 'sync-supabase.js'];

test('local-hosted: exactly http://127.0.0.1:<port> with exactly an https project address is accepted', () => {
  const r = build(['--local-hosted'], 'http://127.0.0.1:8791', EP); assert.equal(r.code, 0, r.text);
  assert.deepEqual(r.files, NINE); assert.equal(r.cfg.mode, 'local-hosted'); assert.equal(r.cfg.origin, 'http://127.0.0.1:8791'); assert.equal(r.cfg.endpoint, EP);
  assert.equal('local' in r.cfg, false, 'the switch that lets the adapter use plain http is NOT set for a real project');
  const html = fs.readFileSync(path.join(r.out, 'index.html'), 'utf8'); assert.ok(html.includes("connect-src " + EP + ";")); assert.equal(/unsafe|\*|127\.0\.0\.1|localhost/.test(html.match(/content="([^"]*)"/g).join(' ')), false, 'the policy names only the project address');
  const all = r.files.map(f => fs.readFileSync(path.join(r.out, f), 'utf8')).join('\n'); assert.equal(/sb_(secret|publishable)_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\.|@[a-z0-9-]+\.(com|org)/.test(all), false, 'no key and no email address in the package');
  for (const f of ['b2.js', 'sync-core.js', 'sync-idb.js', 'sync-account.js', 'sync-supabase.js']) assert.equal(fs.readFileSync(path.join(r.out, f), 'utf8'), fs.readFileSync(path.join(__dirname, f === 'b2.js' ? '../b2/b2.js' : '../../js/' + f), 'utf8'), f + ' is the repository file, unchanged');
});

test('local-hosted: every other page address is refused', () => {
  const bad = ['http://localhost:8791', 'https://127.0.0.1:8791', 'http://127.0.0.1', 'http://127.0.0.1:80', 'http://127.0.0.1:443', 'http://127.0.0.1:8791/', 'http://127.0.0.1:8791/b2', 'http://127.0.0.2:8791', 'http://0.0.0.0:8791',
    'http://192.168.1.20:8791', 'http://10.0.0.5:8791', 'http://[::1]:8791', 'http://127.0.0.1.example.test:8791', 'http://user@127.0.0.1:8791', 'http://127.0.0.1:8765', 'http://127.0.0.1:99999', 'https://some-org.github.io', 'http://my-mac.local:8791', 'http://127.1:8791', 'http://2130706433:8791'];
  for (const o of bad) { const r = build(['--local-hosted'], o, EP); assert.equal(r.code, 2, o + ' -> ' + r.text); assert.deepEqual(r.files, [], o + ' wrote nothing'); }
});

test('local-hosted: every endpoint but an exact https project address is refused', () => {
  const bad = ['http://abcdefghijklmnopqrst.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co/', 'https://abcdefghijklmnopqrst.supabase.co/rest/v1', 'https://abcdefghijklmnopqrst.supabase.co:443', 'https://abcdefghijklmnopqrst.supabase.co.evil.test',
    'https://evil.test/abcdefghijklmnopqrst.supabase.co', 'https://short.supabase.co', 'https://ABCDEFGHIJKLMNOPQRST.supabase.co', 'http://127.0.0.1:54321', 'http://localhost:54321', 'https://localhost', 'https://abcdefghijklmnopqrst.supabase.com', 'https://x.abcdefghijklmnopqrst.supabase.co'];
  for (const e of bad) { const r = build(['--local-hosted'], 'http://127.0.0.1:8791', e); assert.equal(r.code, 2, e + ' -> ' + r.text); assert.deepEqual(r.files, []); }
});

test('the modes cannot be mixed, and each keeps to its own kind of address', () => {
  assert.equal(build(['--local-hosted', '--local-test'], 'http://127.0.0.1:8791', EP).code, 2);
  assert.equal(build([], 'http://127.0.0.1:8791', EP).code, 2, 'the public mode refuses a loopback page address');
  assert.equal(build([], 'http://some-org.github.io', EP).code, 2); assert.equal(build([], 'https://some-org.github.io/', EP).code, 2); assert.equal(build([], 'https://some-org.github.io/path', EP).code, 2);
  assert.equal(build([], 'https://some-org.github.io', 'http://127.0.0.1:54321').code, 2, 'the public mode refuses a local endpoint');
  assert.equal(build([], 'https://' + PH, EP).code, 2, 'the planner\'s own host is refused'); assert.equal(build(['--local-hosted'], 'http://127.0.0.1:8791', EP, '127.0.0.1:8791').code, 2);
  assert.equal(build(['--local-test'], 'http://localhost:8771', EP).code, 2, 'the test mode refuses a real project address');
  const pub = build([], 'https://some-org.github.io', EP); assert.equal(pub.code, 0); assert.equal(pub.cfg.mode, 'public'); assert.equal('local' in pub.cfg, false);
  const t = build(['--local-test'], 'http://localhost:8771', 'http://127.0.0.1:54321'); assert.equal(t.code, 0); assert.equal(t.cfg.mode, 'local-test'); assert.equal(t.cfg.local, true);
});

test('the adapter itself refuses a plain-http endpoint unless the test switch is set, whatever the page says', () => {
  const Supa = require('../../js/sync-supabase.js'), key = 'sb_publishable_localmock';
  assert.throws(() => Supa.Provider({ url: 'http://127.0.0.1:54321', anonKey: key, fetch: () => {} }), /project address/);
  assert.throws(() => Supa.Provider({ url: 'http://127.0.0.1:54321', anonKey: key, fetch: () => {}, allowLocal: false }), /project address/);
  assert.doesNotThrow(() => Supa.Provider({ url: EP, anonKey: key, fetch: () => {} }));
  const src = fs.readFileSync(path.join(__dirname, '../b2/b2.js'), 'utf8'); assert.ok(src.includes('allowLocal: !!cfg.local'), 'the page passes the switch only from the build\'s test mode');
});

test('serve.sh refuses anything but an intact local-hosted package', () => {
  const serve = path.join(__dirname, '../b2/serve.sh'), run = dir => spawnSync('bash', [serve, dir], { encoding: 'utf8', timeout: 4000 });
  const pub = build([], 'https://some-org.github.io', EP); assert.equal(run(pub.out).status, 2); assert.match(run(pub.out).stdout, /not built with --local-hosted/);
  const ok = build(['--local-hosted'], 'http://127.0.0.1:8791', EP); fs.writeFileSync(path.join(ok.out, 'extra.txt'), 'x'); assert.match(run(ok.out).stdout, /exactly the nine/);
  fs.unlinkSync(path.join(ok.out, 'extra.txt')); fs.appendFileSync(path.join(ok.out, 'b2.js'), '\n// changed'); assert.match(run(ok.out).stdout, /does not match MANIFEST/);
  assert.equal(run(path.join(tmp, 'nothing')).status, 2);
});
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

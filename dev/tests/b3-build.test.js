/* What the Summit Preview (Gate B3) build accepts and what it produces. No network, made-up addresses only.
   node --test dev/tests/b3-build.test.js */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const BUILD = path.join(__dirname, '../b3/build.js'), EP = 'https://abcdefghijklmnopqrst.supabase.co', ORG = 'https://preview-org.github.io', PH = 'planner-user.github.io';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b3build-'));
function build(flags, origin, endpoint, planner) {
  const out = path.join(tmp, 'p' + Math.random().toString(36).slice(2)), r = spawnSync('node', [BUILD].concat(flags, ['--out', out, '--endpoint', endpoint, '--origin', origin, '--planner-host', planner || PH]), { encoding: 'utf8' });
  return { code: r.status, text: r.stdout + r.stderr, out, files: fs.existsSync(out) ? fs.readdirSync(out).sort() : [], read: f => fs.readFileSync(path.join(out, f), 'utf8') };
}
const FILES = ['MANIFEST.txt', 'b3.css', 'b3.js', 'config.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.webmanifest', 'sw.js', 'sync-account.js', 'sync-core.js', 'sync-idb.js', 'sync-supabase.js'];

test('a separate https host with an exact project address builds exactly the fourteen files', () => {
  const r = build([], ORG, EP); assert.equal(r.code, 0, r.text); assert.deepEqual(r.files, FILES);
  const cfg = JSON.parse(r.read('config.js').split('window.B3_CONFIG = ')[1].replace(/;\s*$/, ''));
  assert.equal(cfg.origin, ORG); assert.equal(cfg.endpoint, EP); assert.equal(cfg.plannerHost, PH); assert.match(cfg.version, /^[0-9a-f]{12}$/); assert.equal('local' in cfg, false);
  const text = FILES.filter(f => !f.endsWith('.png')).map(r.read).join('\n');
  assert.equal(/sb_(secret|publishable)_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\./.test(text), false, 'no key'); assert.equal(/[a-z0-9._-]+@[a-z0-9-]+\.(com|org|net|hn)\b/i.test(text), false, 'no email address');
  for (const f of ['sync-core.js', 'sync-idb.js', 'sync-account.js', 'sync-supabase.js']) assert.equal(r.read(f), fs.readFileSync(path.join(__dirname, '../../js', f), 'utf8'), f + ' is the app\'s own file, unchanged');
  for (const f of ['core.js', 'main.js', 'game.js', 'app.css', 'widget.js', 'sync-backup.js']) assert.equal(r.files.includes(f), false, 'no planner file: ' + f);
  const lines = r.read('MANIFEST.txt').trim().split('\n'); assert.equal(lines.length, 14); assert.match(lines[0], new RegExp('package ' + cfg.version));
});

test('the page policy: own files, own manifest, own worker, the one project address, nothing else', () => {
  const r = build([], ORG, EP), html = r.read('index.html'), csp = /Content-Security-Policy" content="([^"]*)"/.exec(html)[1], want = {
    'default-src': "'none'", 'script-src': "'self'", 'style-src': "'self'", 'connect-src': EP, 'img-src': "'self'", 'manifest-src': "'self'", 'worker-src': "'self'", 'font-src': "'none'", 'media-src': "'none'", 'object-src': "'none'", 'frame-src': "'none'", 'child-src': "'none'", 'base-uri': "'none'", 'form-action': "'none'" };
  const got = Object.fromEntries(csp.split(';').map(x => x.trim()).filter(Boolean).map(x => [x.split(' ')[0], x.split(' ').slice(1).join(' ')])); assert.deepEqual(got, want);
  assert.equal(/unsafe|\*|data:|blob:|https:\s/.test(csp), false);
  const refs = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g)).map(m => m[1]); assert.ok(refs.length >= 9); refs.forEach(x => assert.ok(r.files.includes(x), x + ' is in the package')); refs.forEach(x => assert.equal(/^(https?:)?\/\//.test(x), false));
  assert.equal(/<script(?![^>]*\bsrc=)|<style|\sstyle=|\son[a-z]+=/.test(html), false, 'nothing inline');
});

test('the web manifest and the service worker are the preview\'s own', () => {
  const r = build([], ORG, EP), man = JSON.parse(r.read('manifest.webmanifest')), sw = r.read('sw.js');
  assert.equal(man.name, 'Summit Preview'); assert.equal(man.id, '/summit-preview'); assert.equal(man.start_url, '/'); assert.equal(man.scope, '/'); assert.equal(man.display, 'standalone');
  const planner = JSON.parse(fs.readFileSync(path.join(__dirname, '../../manifest.webmanifest'), 'utf8')); assert.notEqual(man.name, planner.name); assert.notEqual(man.id, planner.id); assert.notEqual(man.short_name, planner.short_name);
  man.icons.forEach(i => { assert.ok(r.files.includes(i.src)); const b = fs.readFileSync(path.join(r.out, i.src)); assert.equal(b.readUInt32BE(16) + 'x' + b.readUInt32BE(20), i.sizes, 'the icon is really that size'); });
  for (const f of ['icon-180.png', 'icon-192.png', 'icon-512.png']) assert.equal(fs.existsSync(path.join(__dirname, '../..', f)) && fs.readFileSync(path.join(__dirname, '../..', f)).equals(fs.readFileSync(path.join(r.out, f))), false, 'not the planner\'s icon');
  const listed = JSON.parse(/FILES = (\[[^\]]*\])/.exec(sw)[1]); assert.deepEqual(listed.slice().sort(), FILES.filter(f => f !== 'MANIFEST.txt' && f !== 'sw.js'));
  assert.equal(/__VERSION__|__FILES__|__CONNECT__/.test(sw + r.read('index.html')), false); assert.equal(/skipWaiting\(\)/.test(sw.split("addEventListener('message'")[0]), false, 'a new version never takes over by itself');
  assert.match(sw, /u\.origin !== self\.location\.origin\) return/); assert.match(sw, /startsWith\('summit-b3-'\)/);
});

test('the version changes when an address changes', () => {
  const v = r => /"version":"([0-9a-f]{12})"/.exec(r.read('config.js'))[1], a = build([], ORG, EP), b = build([], ORG, EP), c = build([], 'https://another-org.github.io', EP), d = build([], ORG, 'https://bbcdefghijklmnopqrst.supabase.co');
  assert.equal(v(a), v(b)); assert.notEqual(v(a), v(c)); assert.notEqual(v(a), v(d));
});

test('refused page addresses', () => {
  for (const o of ['https://' + PH, 'https://' + PH + '/preview', 'http://preview-org.github.io', 'https://preview-org.github.io/', 'https://preview-org.github.io/summit', 'https://preview-org.github.io:8443', 'https://Preview-Org.github.io', 'https://user@preview-org.github.io',
    'http://127.0.0.1:8791', 'http://localhost:8080', 'https://localhost', 'https://preview-org.github.io?x=1', 'https://preview-org.github.io#x', 'preview-org.github.io', 'https://192.168.1.20', 'https://']) {
    const r = build([], o, EP); assert.equal(r.code, 2, o + ' -> ' + r.text); assert.deepEqual(r.files, [], o + ' wrote nothing'); }
  assert.equal(build([], 'https://planner-user.github.io', EP, 'planner-user.github.io').code, 2); assert.match(build([], 'https://' + PH, EP).text, /SAME browser origin/);
  assert.equal(build([], ORG, EP, 'https://planner-user.github.io/summit').code, 2, 'the planner host must be a bare host');
});

test('refused endpoints, and the test mode keeps to localhost', () => {
  for (const e of ['http://abcdefghijklmnopqrst.supabase.co', EP + '/', EP + '/rest/v1', EP + ':443', EP + '.evil.test', 'https://evil.test/abcdefghijklmnopqrst.supabase.co', 'https://short.supabase.co', 'https://ABCDEFGHIJKLMNOPQRST.supabase.co', 'http://127.0.0.1:54321', 'https://abcdefghijklmnopqrst.supabase.com', 'https://x.abcdefghijklmnopqrst.supabase.co']) {
    const r = build([], ORG, e); assert.equal(r.code, 2, e + ' -> ' + r.text); assert.deepEqual(r.files, []); }
  assert.equal(build(['--local-test'], ORG, EP).code, 2); assert.equal(build(['--local-test'], 'http://localhost:8781', EP).code, 2);
  const t = build(['--local-test'], 'http://localhost:8781', 'http://127.0.0.1:54321'); assert.equal(t.code, 0, t.text); assert.match(t.read('config.js'), /"local":true/);
  assert.equal(spawnSync('node', [BUILD, '--out', path.join(__dirname, '../b3/out'), '--endpoint', EP, '--origin', ORG, '--planner-host', PH], { encoding: 'utf8' }).status, 2, 'never builds into the repository');
});

test('the planner does not load or cache any of this', () => {
  const root = path.join(__dirname, '../..'), app = fs.readFileSync(path.join(root, 'index.html'), 'utf8') + fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.equal(/b3\.js|b3\.css|summit-b3|dev\/b3|Summit Preview/.test(app), false);
});
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

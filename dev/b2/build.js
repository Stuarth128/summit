/* Builds the Gate B2 browser test as a small static package. It deploys nothing and contacts nothing.

     node dev/b2/build.js --out <folder outside the repository> \
        --endpoint https://<project>.supabase.co \
        --origin   https://<organization>.github.io \
        --planner-host <the host the planner itself is served from>

   The project address and the page's own address are written into the package (config.js and the page's
   policy). They are NOT in this repository. No key, no email address and no secret goes into the package:
   the public key and the address are typed into the page when it is used.
   It refuses: an endpoint that is not a project address; a page address that is not https; a page address on
   the planner's own host (a different path on the same host is the same browser origin and shares storage). */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '../..'), arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : ''; };
const stop = m => { console.error('STOPPED: ' + m); process.exit(2); };
const out = arg('out'), endpoint = arg('endpoint').replace(/\/+$/, ''), origin = arg('origin').replace(/\/+$/, ''), plannerHost = arg('planner-host'), local = process.argv.includes('--local-test');
if (!out || !endpoint || !origin || !plannerHost) stop('give --out, --endpoint, --origin and --planner-host.');
let o, e; try { o = new URL(origin); e = new URL(endpoint); } catch (x) { stop('an address could not be read.'); }
if (local) { if (!/^(localhost|127\.0\.0\.1)$/.test(o.hostname) || !/^(localhost|127\.0\.0\.1)$/.test(e.hostname)) stop('--local-test is only for localhost addresses.'); }
else {
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(endpoint)) stop('the endpoint must be https://<project>.supabase.co');
  if (o.protocol !== 'https:' || o.pathname !== '/' || o.port) stop('the page address must be https://<host> with no path and no port.');
}
if (o.host === plannerHost) stop('the page address is on the planner\'s own host. A different path there is the SAME browser origin and would share the planner\'s storage. Use a different host.');
if (path.resolve(out).startsWith(ROOT + path.sep) || path.resolve(out) === ROOT) stop('--out must be outside the repository.');
let commit = 'unknown'; try { commit = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); const dirty = execFileSync('git', ['-C', ROOT, 'status', '--porcelain', '--', 'js', 'dev/b2'], { encoding: 'utf8' }).trim(); if (dirty) commit += ' (with uncommitted changes)'; } catch (x) { /* not a checkout */ }
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const copy = (from, to) => fs.copyFileSync(path.join(ROOT, from), path.join(out, to));
copy('dev/b2/b2.js', 'b2.js'); copy('dev/b2/b2.css', 'b2.css');
for (const f of ['sync-core.js', 'sync-idb.js', 'sync-account.js', 'sync-supabase.js']) copy('js/' + f, f);
fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('__CONNECT__', endpoint));
fs.writeFileSync(path.join(out, 'config.js'), '/* written by dev/b2/build.js; holds no key and no secret */\nwindow.B2_CONFIG = ' + JSON.stringify({ endpoint, origin, plannerHost, commit, local: local || undefined }) + ';\n');
/* exactly these eight files, plus MANIFEST.txt itself: nine in all, and nothing else */
const EXPECT = ['b2.css', 'b2.js', 'config.js', 'index.html', 'sync-account.js', 'sync-core.js', 'sync-idb.js', 'sync-supabase.js'];
const files = fs.readdirSync(out).filter(f => f !== 'MANIFEST.txt').sort();
if (JSON.stringify(files) !== JSON.stringify(EXPECT)) stop('the package does not hold exactly the expected files: ' + files.join(', '));
const lines = files.map(f => crypto.createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex') + '  ' + f);
fs.writeFileSync(path.join(out, 'MANIFEST.txt'), 'Summit Gate B2 browser test, built from ' + commit + '\n' + lines.join('\n') + '\n');
const all = files.map(f => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
/* a last look for anything shaped like a real key: a long token after either prefix, or a JWT */
if (/sb_(secret|publishable)_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/.test(all)) stop('the package appears to contain a key. Nothing should.');
console.log('Built ' + (files.length + 1) + ' files in ' + out + ' (' + files.length + ' listed below, plus MANIFEST.txt)' + '\n' + lines.join('\n') + '\nThe page will run only at ' + origin + ' and connect only to ' + e.host.replace(/^[a-z0-9]+/, '<project>') + '.');

#!/usr/bin/env node
/* Builds Summit Preview, the Gate B3 test app, as a static package. It deploys nothing and contacts nothing.

     node dev/b3/build.js --out <folder outside the repository> \
        --endpoint https://<project>.supabase.co --origin https://<organization>.github.io \
        --planner-host <the host the planner is served from>

   --local-test builds it for localhost with a local endpoint, for the automated tests only.

   The package is for the ROOT of its own host. The two addresses are written into config.js and the page's
   policy; they are not in this repository. No key, address or secret goes into the package. It refuses: an
   endpoint that is not exactly a project address over https; a page address that is not exactly https://<host>;
   a page address on the planner's host; an output folder inside the repository; a package that does not hold
   exactly the expected files; and anything shaped like a key or an email address in the package. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '../..'), arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : ''; };
const stop = m => { console.error('STOPPED: ' + m); process.exit(2); };
const out = arg('out'), endpoint = arg('endpoint'), origin = arg('origin'), plannerHost = arg('planner-host'), local = process.argv.includes('--local-test');
if (!out || !endpoint || !origin || !plannerHost) stop('give --out, --endpoint, --origin and --planner-host.');
let o, e; try { o = new URL(origin); e = new URL(endpoint); } catch (x) { stop('an address could not be read.'); }
if (local) { if (!/^(localhost|127\.0\.0\.1)$/.test(o.hostname) || !/^(localhost|127\.0\.0\.1)$/.test(e.hostname) || origin !== o.origin) stop('--local-test is only for localhost addresses.'); }
else {
  /* the exact text is checked, not a parsed form */
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(endpoint)) stop('the endpoint must be exactly https://<project>.supabase.co (no path, no port, no trailing slash).');
  if (!/^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(origin) || origin !== o.origin) stop('the page address must be exactly https://<host>: lower case, no path, no port, no trailing slash.');
}
if (!local && /^[\d.]+$/.test(o.hostname)) stop('the page address must be a named host, not a number address.');
if (!/^[a-z0-9.-]+(:\d+)?$/.test(plannerHost)) stop('--planner-host must be a bare host, for example someone.github.io.');
if (o.host === plannerHost || o.hostname === plannerHost.split(':')[0]) stop('the page address is on the planner\'s own host. A different path there is the SAME browser origin and would share the planner\'s storage. Use a different host.');
if (path.resolve(out).startsWith(ROOT + path.sep) || path.resolve(out) === ROOT) stop('--out must be outside the repository.');
let commit = 'unknown'; try { commit = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); if (execFileSync('git', ['-C', ROOT, 'status', '--porcelain', '--', 'js', 'dev/b3'], { encoding: 'utf8' }).trim()) commit += ' (with uncommitted changes)'; } catch (x) { /* not a checkout */ }
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const copy = (from, to) => fs.copyFileSync(path.join(ROOT, from), path.join(out, to));
const SYNC = ['sync-core.js', 'sync-idb.js', 'sync-account.js', 'sync-supabase.js'], OWN = ['b3.js', 'b3.css', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
OWN.forEach(f => copy('dev/b3/' + f, f)); SYNC.forEach(f => copy('js/' + f, f));
fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('__CONNECT__', endpoint));
/* the version is a fingerprint of everything the app is made of, so any change to any file is a new version */
const CACHED = ['index.html'].concat(OWN, SYNC, ['config.js']).sort();
const h = crypto.createHash('sha256'); CACHED.filter(f => f !== 'config.js').forEach(f => h.update(f).update(fs.readFileSync(path.join(out, f)))); h.update(endpoint).update(origin).update(plannerHost);
const version = h.digest('hex').slice(0, 12);
/* `local` (which lets the adapter use a plain-http endpoint) is set for the automated tests only */
fs.writeFileSync(path.join(out, 'config.js'), '/* written by dev/b3/build.js; holds no key and no secret */\nwindow.B3_CONFIG = ' + JSON.stringify({ endpoint, origin, plannerHost, commit, version, local: local || undefined }) + ';\n');
fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(CACHED)));
/* exactly these files, plus MANIFEST.txt: and nothing else */
const EXPECT = CACHED.concat(['sw.js']).sort();
const files = fs.readdirSync(out).filter(f => f !== 'MANIFEST.txt').sort();
if (JSON.stringify(files) !== JSON.stringify(EXPECT)) stop('the package does not hold exactly the expected files: ' + files.join(', '));
const lines = files.map(f => crypto.createHash('sha256').update(fs.readFileSync(path.join(out, f))).digest('hex') + '  ' + f);
fs.writeFileSync(path.join(out, 'MANIFEST.txt'), 'Summit Preview (Gate B3), package ' + version + ', built from ' + commit + '\n' + lines.join('\n') + '\n');
const text = files.filter(f => !f.endsWith('.png')).map(f => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
if (/sb_(secret|publishable)_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/.test(text)) stop('the package appears to contain a key. Nothing should.');
if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|org|net|io|co|dev|me|edu|hn)\b/.test(text)) stop('the package appears to contain an email address. Nothing should.');
const man = JSON.parse(fs.readFileSync(path.join(out, 'manifest.webmanifest'), 'utf8'));
if (man.name !== 'Summit Preview' || man.id !== '/summit-preview' || man.start_url !== '/' || man.scope !== '/') stop('the web manifest is not the preview\'s own.');
console.log('Built ' + (files.length + 1) + ' files in ' + out + ' (' + files.length + ' listed below, plus MANIFEST.txt)\n' + lines.join('\n') + '\nPackage ' + version + (local ? ' (local-test)' : '') + '\nThe app will run only at ' + origin + '/ and connect only to ' + e.host.replace(/^[a-z0-9]+/, '<project>') + '.');

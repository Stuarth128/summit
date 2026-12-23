// Summit widget for the free Scriptable app (iPhone). Version 4.
// It reads your plan and your progress from your private repository and works out today by itself.
//
// What each size shows:
//   Small, Medium  a bright "next" card while something is open; a dark card with your phrase of the day
//                  when the day is free or closed.
//   Large          the phrase of the day, big, over your route up the mountain for the year.
//   Lock Screen    rectangular, circular and inline versions.
// Any Home Screen size shows the phrase view if you set the widget's Parameter to: quote
// The Summit app fills in the values below when you copy this script from More > Widget.
// OPEN_WITH is the name of a shortcut in the Shortcuts app that opens the installed Summit app. When it is
// empty, a tap on the widget opens the link in Safari instead, because iOS offers no direct way in.

const OWNER = '__OWNER__';
const REPO = '__REPO__';
const BRANCH = '__BRANCH__';
const APP_URL = '__APP_URL__';
const OPEN_WITH = '__OPEN_WITH__';

const KEY = 'summit-token';
const LIME = '#c8ff2e', INK = '#0b0b0c', WHITE = '#fafafa', GREY = '#a0a0ab', FLAME = '#ff7a1a';
const HERO = { base: LIME, far: '#b7ee1c', near: '#a3d911', ink: INK, soft: new Color(INK, 0.62), accent: INK, track: new Color(INK, 0.16), timer: INK };
const NIGHT = { base: '#0c0c0f', far: '#16161b', near: '#202027', ink: WHITE, soft: new Color(GREY), accent: LIME, track: new Color(WHITE, 0.14), timer: FLAME };

// ---------- dates ----------
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const parse = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const monday = s => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
const diff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
const clock = at => { if (!at) return ''; const p = at.split(':').map(Number); return ((p[0] + 11) % 12 + 1) + (p[1] ? ':' + String(p[1]).padStart(2, '0') : '') + (p[0] < 12 ? ' am' : ' pm'); };
const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');
const trim = n => String(Math.round((Number(n) || 0) * 10) / 10);

// ---------- data ----------
async function getToken() {
  if (Keychain.contains(KEY)) return Keychain.get(KEY);
  if (config.runsInWidget) return null;
  const a = new Alert();
  a.title = 'Summit access token';
  a.message = 'Paste your token. In Summit: More, Widget, Copy token. It stays in the Keychain on this iPhone.';
  a.addSecureTextField('Token');
  a.addAction('Save');
  a.addCancelAction('Cancel');
  if (await a.presentAlert() === -1) return null;
  const t = a.textFieldValue(0).trim();
  if (!t) return null;
  Keychain.set(KEY, t);
  return t;
}
async function getFile(path, token) {
  const r = new Request('https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/' + path + '?ref=' + BRANCH);
  r.headers = { 'Accept': 'application/vnd.github.raw+json', 'Authorization': 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' };
  r.timeoutInterval = 20;
  const j = await r.loadJSON();
  return { json: j, status: r.response ? r.response.statusCode : 0 };
}
function matches(t, date) {
  const r = t.rule || {};
  if (r.date) return r.date === date;
  if (t.from && date < t.from) return false;
  if (t.until && date > t.until) return false;
  const d = parse(date);
  if (r.dow) return r.dow.indexOf(d.getDay()) >= 0;
  if (r.dom) { const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return r.dom.some(x => Math.min(x, last) === d.getDate()); }
  return !!r.daily;
}
function summarise(plan, state, inbox) {
  // your edits in the app override the plan; a deleted item is stored as null
  const data = Object.assign({}, plan.items || {});
  const kv = Object.assign({}, (state && state.kv) || {});
  // things reported from outside the app arrive one record per line; the newest record of a key wins
  String(inbox || '').split('\n').forEach(line => {
    if (!line.trim()) return;
    try { const r = JSON.parse(line); if (r && typeof r.k === 'string' && r.t > 0 && (!Array.isArray(kv[r.k]) || r.t >= kv[r.k][0])) kv[r.k] = [r.t, r.v === undefined ? null : r.v]; } catch (e) { /* skip a damaged line */ }
  });
  for (const k in kv) { const rec = kv[k]; if (!Array.isArray(rec)) continue; if (rec[1] == null) delete data[k]; else data[k] = rec[1]; }
  const now = new Date(), today = iso(now), mon = monday(today);
  const tasks = Object.keys(data).filter(k => k.startsWith('task:')).map((k, i) => Object.assign({ id: k.slice(5), i }, data[k])).filter(t => matches(t, today) && !data['skip:' + today + ':' + t.id])
    .sort((a, b) => { const x = a.at || '99', y = b.at || '99'; return x < y ? -1 : x > y ? 1 : a.i - b.i; });
  const doneOf = t => Number(data['done:' + today + ':' + t.id]) || 0;
  const low = data['energy:' + today] === 'low';
  const next = tasks.find(t => !(doneOf(t) > 0));
  const weekSum = id => { let s = 0; for (let i = 0; i < 7; i++) s += Number(data['h:' + addDays(mon, i) + ':' + id]) || 0; return s; };
  const seen = {};
  for (const k in data) { if (k.startsWith('done:')) seen[k.slice(5, 15)] = 1; else if (k.startsWith('h:')) seen[k.slice(2, 12)] = 1; }
  let d = today, streak = 0; if (!seen[d]) d = addDays(d, -1);
  while (seen[d] && streak < 800) { streak++; d = addDays(d, -1); }
  let moved = Number(data['meta:gridCredit']) || 0;
  for (const k in data) if (k.startsWith('box:')) moved += Number(k.slice(4)) || 0;
  let label = '', route = 0, lastEnd = '';
  Object.keys(data).filter(k => k.startsWith('cycle:')).forEach(k => {
    const c = data[k], n = Number(k.slice(6));
    if (c.end > lastEnd) lastEnd = c.end;
    if (today < c.start || today > (c.review || c.end)) return;
    const weeks = Math.max(1, Math.round((diff(c.end, monday(c.start)) + 1) / 7)), week = Math.floor(diff(today, monday(c.start)) / 7) + 1;
    if (n === 0) { label = 'Kickoff · day ' + (diff(today, c.start) + 1); route = 0.05; }
    else if (today > c.end) { label = (c.label || 'Cycle ' + n) + ' · review'; route = n; }
    else { label = (c.label || 'Cycle ' + n) + ' · week ' + week; route = (n - 1) + Math.min(1, week / weeks); }
  });
  if (!label && lastEnd && today > lastEnd) route = 4;
  const profile = data['meta:profile'] || {};
  const quotes = Array.isArray(data['meta:quotes']) && data['meta:quotes'].length ? data['meta:quotes'] : ['Motivation goes. Discipline is what stays.'];
  const dayNo = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  const parts = String(quotes[dayNo % quotes.length]).split(' — ');
  const f = data['focus:now'], blockEnd = f && f.start && f.date === today && next && f.id === next.id ? f.start + f.mins * 60000 : 0;
  return {
    block: blockEnd > Date.now() ? blockEnd : 0,
    label, route, tasks: tasks.map(t => doneOf(t)), total: tasks.length, done: tasks.reduce((s, t) => s + doneOf(t), 0),
    next: next ? { title: low && next.low ? next.low : next.title, at: clock(next.at) } : null, low,
    streak, lit: !!seen[today], study: weekSum('h-study'), studyTarget: profile.studyTarget || 8, play: weekSum('h-game'),
    moved, currency: profile.currency || '', level: (data['meta:leash'] || {}).level || 1, phrase: parts[0], by: parts[1] || ''
  };
}

// ---------- drawing ----------
function poly(dc, pts, color) {
  const p = new Path();
  p.move(new Point(pts[0][0], pts[0][1]));
  for (let i = 1; i < pts.length; i++) p.addLine(new Point(pts[i][0], pts[i][1]));
  p.closeSubpath();
  dc.addPath(p); dc.setFillColor(new Color(color)); dc.fillPath();
}
function dot(dc, x, y, r, color) { dc.setFillColor(new Color(color)); dc.fillEllipse(new Rect(x - r, y - r, r * 2, r * 2)); }
// the background: flat colour with two mountain ridges; on the large widget also your route for the year
function background(fam, P, route) {
  const W = fam === 'small' ? 360 : 760, H = fam === 'large' ? 800 : 360, top = fam === 'large' ? 0.5 : 0.12;
  const y = f => H * (top + (1 - top) * f);
  const dc = new DrawContext(); dc.size = new Size(W, H); dc.opaque = true; dc.respectScreenScale = false;
  dc.setFillColor(new Color(P.base)); dc.fillRect(new Rect(0, 0, W, H));
  poly(dc, [[0, y(0.74)], [W * 0.14, y(0.56)], [W * 0.25, y(0.68)], [W * 0.41, y(0.40)], [W * 0.53, y(0.62)], [W * 0.67, y(0.36)], [W * 0.80, y(0.58)], [W * 0.92, y(0.46)], [W, y(0.60)], [W, H], [0, H]], P.far);
  const ridge = [[0, 0.95], [0.08, 0.91], [0.29, 0.80], [0.50, 0.69], [0.71, 0.55], [0.93, 0.27], [1, 0.38]];
  poly(dc, ridge.map(p => [W * p[0], y(p[1])]).concat([[W, H], [0, H]]), P.near);
  if (fam === 'large') {
    const camps = ridge.slice(1, 6).map(p => [W * p[0], y(p[1]) - 6]);
    for (let i = 0; i < 4; i++) for (let k = 1; k < 9; k++) dot(dc, camps[i][0] + (camps[i + 1][0] - camps[i][0]) * k / 9, camps[i][1] + (camps[i + 1][1] - camps[i][1]) * k / 9, 2.5, WHITE);
    camps.forEach((c, i) => { dot(dc, c[0], c[1], 11, WHITE); dot(dc, c[0], c[1], 7.5, route >= i ? LIME : P.near); });
    const seg = Math.max(0, Math.min(3, Math.floor(route))), f = Math.max(0, Math.min(1, route - seg));
    const mx = route >= 4 ? camps[4][0] : camps[seg][0] + (camps[seg + 1][0] - camps[seg][0]) * f, my = route >= 4 ? camps[4][1] : camps[seg][1] + (camps[seg + 1][1] - camps[seg][1]) * f;
    dot(dc, mx, my, 17, INK); dot(dc, mx, my, 12, LIME);
    const flag = new Path(), s = camps[4];
    flag.move(new Point(s[0], s[1] - 12)); flag.addLine(new Point(s[0], s[1] - 54)); flag.addLine(new Point(s[0] + 30, s[1] - 45)); flag.addLine(new Point(s[0], s[1] - 36)); flag.closeSubpath();
    dc.addPath(flag); dc.setFillColor(new Color(LIME)); dc.fillPath();
  }
  return dc.getImage();
}
// a progress ring with a label in the middle
function ring(frac, label, px, fg, track, ink) {
  const dc = new DrawContext(); dc.size = new Size(px, px); dc.opaque = false; dc.respectScreenScale = false;
  const lw = px * 0.12, r = (px - lw) / 2, c = px / 2, f = Math.max(0, Math.min(1, frac));
  dc.setLineWidth(lw); dc.setStrokeColor(track); dc.strokeEllipse(new Rect(lw / 2, lw / 2, px - lw, px - lw));
  if (f > 0) {
    const pts = [], steps = Math.max(2, Math.round(72 * f));
    for (let i = 0; i <= steps; i++) { const a = -Math.PI / 2 + 2 * Math.PI * f * i / steps; pts.push(new Point(c + r * Math.cos(a), c + r * Math.sin(a))); }
    const p = new Path(); p.addLines(pts);
    dc.addPath(p); dc.setStrokeColor(new Color(fg)); dc.setLineWidth(lw); dc.strokePath();
    dc.setFillColor(new Color(fg));
    [pts[0], pts[pts.length - 1]].forEach(q => dc.fillEllipse(new Rect(q.x - lw / 2, q.y - lw / 2, lw, lw)));
  }
  dc.setFont(Font.heavySystemFont(px * 0.25)); dc.setTextColor(new Color(ink)); dc.setTextAlignedCenter();
  dc.drawTextInRect(label, new Rect(0, c - px * 0.16, px, px * 0.34));
  return dc.getImage();
}
function text(parent, str, size, weight, color, lines) {
  const t = parent.addText(String(str));
  t.font = weight === 'heavy' ? Font.heavySystemFont(size) : weight === 'bold' ? Font.boldSystemFont(size) : Font.mediumSystemFont(size);
  t.textColor = typeof color === 'string' ? new Color(color) : color;
  t.lineLimit = lines || 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
function streakChip(parent, s, P) {
  const row = parent.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  const img = row.addImage(SFSymbol.named('flame.fill').image);
  img.imageSize = new Size(13, 13); img.tintColor = s.lit ? new Color(P === HERO ? INK : FLAME) : P.soft;
  row.addSpacer(3);
  text(row, s.streak, 14, 'heavy', s.lit ? P.ink : P.soft);
}
function topRow(w, s, P, left) {
  const row = w.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, left.toUpperCase(), 10, 'bold', P === HERO ? P.soft : P.accent);
  row.addSpacer();
  streakChip(row, s, P);
}
// a live countdown to midnight, shown while there is still something to protect today
function timer(parent, s, P, size) {
  if (s.total ? !s.next : s.lit) return false;
  const n = new Date(), end = s.block ? new Date(s.block) : new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const row = parent.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, s.block ? 'BLOCK ENDS IN  ' : 'DAY ENDS IN  ', Math.max(9, size - 4), 'bold', P.soft);
  const d = row.addDate(end); d.applyTimerStyle(); d.font = Font.heavySystemFont(size); d.textColor = new Color(P.timer);
  return true;
}
function nextLabel(s) { return 'Next' + (s.next.at ? ' · ' + s.next.at : '') + (s.low ? ' · low day' : ''); }

// while something is open: the bright card
function heroSmall(w, s) {
  w.setPadding(14, 14, 13, 14);
  topRow(w, s, HERO, nextLabel(s));
  w.addSpacer(5);
  text(w, s.next.title, 19, 'heavy', HERO.ink, 3);
  w.addSpacer();
  text(w, trim(s.done) + ' of ' + s.total + ' done', 11, 'bold', HERO.soft);
  w.addSpacer(2);
  timer(w, s, HERO, 14);
}
function heroMedium(w, s) {
  w.setPadding(15, 17, 14, 15);
  const row = w.addStack(); row.layoutHorizontally();
  const left = row.addStack(); left.layoutVertically();
  text(left, nextLabel(s).toUpperCase(), 10, 'bold', HERO.soft);
  left.addSpacer(4);
  text(left, s.next.title, 23, 'heavy', HERO.ink, 3);
  left.addSpacer();
  timer(left, s, HERO, 16);
  row.addSpacer();
  const right = row.addStack(); right.layoutVertically(); right.centerAlignContent();
  const img = right.addImage(ring(s.total ? s.done / s.total : 0, trim(s.done) + '/' + s.total, 240, INK, HERO.track, INK));
  img.imageSize = new Size(88, 88);
  right.addSpacer(6);
  streakChip(right, s, HERO);
}
// who said the phrase of the day, when it is a quotation (there is no room for it on the small size)
function byLine(w, s, fam) { if (s.by && fam !== 'small') { w.addSpacer(3); text(w, s.by, 10, 'bold', NIGHT.soft); } }
// free day or day closed: the dark card with the phrase of the day
function calm(w, s, fam) {
  const closed = s.total > 0;
  w.setPadding(14, fam === 'small' ? 14 : 17, 13, 15);
  topRow(w, s, NIGHT, closed ? 'Day closed' : (s.label || 'Free day'));
  w.addSpacer(fam === 'small' ? 6 : 8);
  if (closed) { text(w, trim(s.done) + ' of ' + s.total + '. Done.', fam === 'small' ? 20 : 25, 'heavy', LIME); w.addSpacer(4); text(w, s.phrase, fam === 'small' ? 12 : 14, 'bold', NIGHT.ink, 3); }
  else { text(w, s.phrase, fam === 'small' ? 17 : 22, 'heavy', NIGHT.ink, s.by && fam !== 'small' ? 3 : 4); byLine(w, s, fam); }
  w.addSpacer();
  if (!timer(w, s, NIGHT, 14)) text(w, closed ? 'Log your hours, then stop.' : 'Checked in. Rest.', 11, 'bold', NIGHT.soft);
}
// the phrase, big, over the route for the year
function phraseView(w, s, fam) {
  if (fam !== 'large') { calmPhrase(w, s, fam); return; }
  w.setPadding(20, 20, 16, 20);
  topRow(w, s, NIGHT, s.label || 'Summit');
  w.addSpacer(14);
  text(w, s.phrase, 31, 'heavy', NIGHT.ink, 5);
  if (s.by) { w.addSpacer(6); text(w, s.by, 13, 'bold', LIME); }
  w.addSpacer(12);
  text(w, s.next ? nextLabel(s) + ': ' + s.next.title : s.total ? 'Day closed. ' + trim(s.done) + ' of ' + s.total + '.' : 'Free day', 14, 'bold', s.next ? LIME : NIGHT.soft, 2);
  w.addSpacer(3);
  timer(w, s, NIGHT, 16);
  w.addSpacer();
}
function calmPhrase(w, s, fam) {
  w.setPadding(14, fam === 'small' ? 14 : 17, 13, 15);
  topRow(w, s, NIGHT, s.label || 'Summit');
  w.addSpacer(fam === 'small' ? 6 : 8);
  text(w, s.phrase, fam === 'small' ? 17 : 22, 'heavy', NIGHT.ink, s.by && fam !== 'small' ? 3 : 4);
  byLine(w, s, fam);
  w.addSpacer();
  if (s.next) text(w, nextLabel(s) + ': ' + s.next.title, 11, 'bold', LIME);
  timer(w, s, NIGHT, 13);
}
function lockScreen(w, s, fam, problem) {
  if (problem) { text(w, 'Summit: ' + problem, 12, 'bold', WHITE, 3); return; }
  if (fam === 'accessoryCircular') { const img = w.addImage(ring(s.total ? s.done / s.total : 0, s.total ? trim(s.done) + '/' + s.total : String(s.streak), 180, WHITE, new Color(WHITE, 0.3), WHITE)); img.centerAlignImage(); return; }
  if (fam === 'accessoryInline') { text(w, s.next ? nextLabel(s) + ': ' + s.next.title : s.total ? 'Day closed' : s.phrase, 12, 'bold', WHITE); return; }
  text(w, s.next ? s.next.title : s.total ? 'Day closed' : s.phrase, 15, 'heavy', WHITE, 2);
  const row = w.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, (s.total ? trim(s.done) + '/' + s.total : 'free') + ' · streak ' + s.streak + (s.next && s.next.at ? ' · ' + s.next.at : ''), 11, 'bold', WHITE);
}
function build(s, problem) {
  const w = new ListWidget(), fam = config.widgetFamily || 'medium';
  if (OPEN_WITH && OPEN_WITH.indexOf('__') !== 0) w.url = 'shortcuts://run-shortcut?name=' + encodeURIComponent(OPEN_WITH);
  else if (APP_URL.indexOf('http') === 0) w.url = APP_URL;
  if (fam.indexOf('accessory') === 0) { lockScreen(w, s, fam, problem); return w; }
  if (problem) { w.backgroundImage = background(fam, NIGHT, 0); w.setPadding(16, 16, 16, 16); text(w, 'SUMMIT', 10, 'bold', LIME); w.addSpacer(6); text(w, problem, 13, 'bold', NIGHT.ink, 6); return w; }
  const param = String((typeof args !== 'undefined' && args.widgetParameter) || '').toLowerCase();
  if (fam === 'large' || param.indexOf('quote') >= 0) { w.backgroundImage = background(fam, NIGHT, s.route); phraseView(w, s, fam); return w; }
  if (s.next) { w.backgroundImage = background(fam, HERO, s.route); if (fam === 'small') heroSmall(w, s); else heroMedium(w, s); return w; }
  w.backgroundImage = background(fam, NIGHT, s.route); calm(w, s, fam);
  return w;
}

// ---------- run ----------
let summary = null, problem = '';
if (OWNER.indexOf('__') === 0) problem = 'Copy this script from the Summit app (More, Widget) so it knows your repository.';
else {
  const token = await getToken();
  if (!token) problem = 'Open Scriptable and run this script once to add your token.';
  else {
    try {
      const plan = await getFile('plan.json', token);
      if (plan.status === 401 || plan.status === 403) { problem = 'The token was refused. Run the script in Scriptable to enter a new one.'; if (!config.runsInWidget) Keychain.remove(KEY); }
      else if (!plan.json || !plan.json.items) problem = 'No plan found in ' + REPO + '.';
      else {
        let state = null;
        try { const st = await getFile('state.json', token); if (st.json && st.json.kv) state = st.json; } catch (e) { state = null; }
        let inbox = '';
        try {
          const r = new Request('https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/inbox.jsonl?ref=' + BRANCH);
          r.headers = { 'Accept': 'application/vnd.github.raw+json', 'Authorization': 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' };
          r.timeoutInterval = 15;
          const text = await r.loadString();
          if (r.response && r.response.statusCode === 200) inbox = text;
        } catch (e) { inbox = ''; }
        summary = summarise(plan.json, state, inbox);
      }
    } catch (e) { problem = 'Offline. It refreshes when the phone is back online.'; }
  }
}
const widget = build(summary, problem);
widget.refreshAfterDate = new Date(Math.min(Date.now() + 15 * 60 * 1000, summary && summary.block ? summary.block + 5000 : Infinity));
Script.setWidget(widget);
if (!config.runsInWidget) { if (config.widgetFamily === 'large') await widget.presentLarge(); else if (config.widgetFamily === 'small') await widget.presentSmall(); else await widget.presentMedium(); }
Script.complete();

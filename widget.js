// Summit widget for the free Scriptable app (iPhone).
// It reads your plan and your progress from your private repository and works out today by itself,
// so it is right even on a day you have not opened the app yet.
// Sizes: small, medium, and the rectangular Lock Screen widget. Large shows one phrase a day;
// so does any size if you set the widget's Parameter to: quote
// The Summit app fills in the four values below when you copy this script from More > Widget.

const OWNER = '__OWNER__';
const REPO = '__REPO__';
const BRANCH = '__BRANCH__';
const APP_URL = '__APP_URL__';

const KEY = 'summit-token';
const C = { top: '#17171b', bottom: '#09090b', ink: '#fafafa', ink2: '#a0a0ab', accent: '#c8ff2e', dim: '#2a2a30', flame: '#ff7a1a' };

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
function summarise(plan, state) {
  // your edits in the app override the plan; a deleted item is stored as null
  const data = Object.assign({}, plan.items || {});
  const kv = (state && state.kv) || {};
  for (const k in kv) { const rec = kv[k]; if (!Array.isArray(rec)) continue; if (rec[1] == null) delete data[k]; else data[k] = rec[1]; }
  const today = iso(new Date()), mon = monday(today);
  const tasks = Object.keys(data).filter(k => k.startsWith('task:')).map((k, i) => Object.assign({ id: k.slice(5), i }, data[k])).filter(t => matches(t, today))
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
  let label = '';
  Object.keys(data).filter(k => k.startsWith('cycle:')).forEach(k => {
    const c = data[k], n = Number(k.slice(6));
    if (today >= c.start && today <= (c.review || c.end)) label = n === 0 ? 'Kickoff · day ' + (diff(today, c.start) + 1) : today > c.end ? (c.label || 'Cycle ' + n) + ' · review' : (c.label || 'Cycle ' + n) + ' · week ' + (Math.floor(diff(today, monday(c.start)) / 7) + 1);
  });
  const profile = data['meta:profile'] || {};
  return {
    label, tasks: tasks.map(t => doneOf(t)), total: tasks.length, done: tasks.reduce((s, t) => s + doneOf(t), 0),
    next: next ? { title: low && next.low ? next.low : next.title, at: clock(next.at) } : null, low,
    streak, lit: !!seen[today], study: weekSum('h-study'), studyTarget: profile.studyTarget || 8, play: weekSum('h-game'),
    moved, currency: profile.currency || '', level: (data['meta:leash'] || {}).level || 1, quotes: Array.isArray(data['meta:quotes']) ? data['meta:quotes'] : []
  };
}

// ---------- drawing ----------
function text(parent, str, size, weight, color, lines) {
  const t = parent.addText(String(str));
  t.font = weight === 'heavy' ? Font.heavySystemFont(size) : weight === 'bold' ? Font.boldSystemFont(size) : Font.mediumSystemFont(size);
  t.textColor = new Color(color || C.ink);
  t.lineLimit = lines || 1;
  t.minimumScaleFactor = 0.7;
  return t;
}
function header(w, s) {
  const row = w.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, (s.label || 'Summit').toUpperCase(), 9.5, 'bold', C.accent);
  row.addSpacer();
  const img = row.addImage(SFSymbol.named('flame.fill').image);
  img.imageSize = new Size(11, 11); img.tintColor = new Color(s.lit ? C.flame : C.ink2);
  row.addSpacer(3);
  text(row, s.streak, 12, 'heavy', s.lit ? C.ink : C.ink2);
}
function segments(parent, s, width) {
  const row = parent.addStack(); row.layoutHorizontally(); row.spacing = 3;
  const n = Math.max(s.total, 1), wEach = Math.max(4, (width - 3 * (n - 1)) / n);
  for (let i = 0; i < n; i++) {
    const seg = row.addStack(); seg.size = new Size(wEach, 6); seg.cornerRadius = 3;
    const v = s.total ? s.tasks[i] : 0;
    seg.backgroundColor = new Color(v >= 1 ? C.accent : v > 0 ? '#7d9e25' : C.dim);
  }
}
function main(parent, s, width) {
  if (!s.total) { text(parent, 'Free day', 20, 'heavy', C.ink); parent.addSpacer(2); text(parent, 'Check in and rest.', 12, 'medium', C.ink2); }
  else if (!s.next) { text(parent, 'Day closed', 20, 'heavy', C.accent); parent.addSpacer(2); text(parent, trim(s.done) + ' of ' + s.total + ' done', 12, 'medium', C.ink2); }
  else { text(parent, ('Next' + (s.next.at ? ' · ' + s.next.at : '') + (s.low ? ' · low day' : '')).toUpperCase(), 9, 'bold', C.ink2); parent.addSpacer(2); text(parent, s.next.title, 17, 'heavy', C.ink, 2); }
  parent.addSpacer();
  segments(parent, s, width);
  parent.addSpacer(5);
  text(parent, (s.total ? trim(s.done) + '/' + s.total + ' today' : 'No tasks') + ' · ' + trim(s.study) + '/' + s.studyTarget + ' h', 10.5, 'medium', C.ink2);
  timer(parent, s);
}
// a live countdown to midnight, shown while there is still something to protect today
function timer(parent, s) {
  if (s.total ? !s.next : s.lit) return;
  const n = new Date(), end = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const row = parent.addStack(); row.layoutHorizontally(); row.centerAlignContent();
  text(row, 'DAY ENDS IN  ', 9, 'bold', C.flame);
  const d = row.addDate(end); d.applyTimerStyle(); d.font = Font.heavySystemFont(12); d.textColor = new Color(C.flame);
}
// one phrase a day, big. Used by the large widget, or any size with the widget parameter set to: quote
function quoteView(w, s, fam) {
  w.setPadding(18, 18, 16, 18);
  header(w, s);
  w.addSpacer();
  const list = s.quotes.length ? s.quotes : ['Motivation goes. Discipline is what stays.'];
  const n = new Date(), day = Math.floor((n - new Date(n.getFullYear(), 0, 0)) / 864e5);
  const parts = String(list[day % list.length]).split(' — ');
  const q = text(w, parts[0], fam === 'large' ? 30 : fam === 'medium' ? 21 : 16, 'heavy', C.ink, fam === 'large' ? 7 : 4);
  q.minimumScaleFactor = 0.5;
  if (parts[1]) { w.addSpacer(6); text(w, parts[1], 12, 'bold', C.accent); }
  w.addSpacer();
  text(w, s.next ? 'Next: ' + s.next.title + (s.next.at ? ' · ' + s.next.at : '') : s.total ? 'Day closed' : 'Free day', 12, 'medium', C.ink2);
  timer(w, s);
}
function stat(parent, name, value) {
  text(parent, name.toUpperCase(), 8.5, 'bold', C.ink2);
  text(parent, value, 15, 'heavy', C.ink);
  parent.addSpacer(5);
}
function build(s, problem) {
  const w = new ListWidget(), fam = config.widgetFamily || 'small';
  if (APP_URL.indexOf('http') === 0) w.url = APP_URL;
  if (fam.indexOf('accessory') === 0) {
    if (problem) { text(w, 'Summit', 13, 'bold'); text(w, problem, 11, 'medium', C.ink, 2); return w; }
    text(w, s.next ? s.next.title : s.total ? 'Day closed' : 'Free day', 14, 'heavy', C.ink, 2);
    text(w, (s.total ? trim(s.done) + '/' + s.total : 'free') + ' · streak ' + s.streak + ' · ' + trim(s.study) + ' h', 11, 'medium');
    return w;
  }
  const g = new LinearGradient(); g.colors = [new Color(C.top), new Color(C.bottom)]; g.locations = [0, 1];
  w.backgroundGradient = g; w.setPadding(14, 14, 13, 14);
  if (problem) { text(w, 'SUMMIT', 9.5, 'bold', C.accent); w.addSpacer(6); text(w, problem, 12, 'medium', C.ink2, 5); return w; }
  if (fam === 'large' || String((typeof args !== 'undefined' && args.widgetParameter) || '').toLowerCase().indexOf('quote') >= 0) { quoteView(w, s, fam); return w; }
  header(w, s); w.addSpacer(8);
  if (fam === 'small') { main(w, s, 126); return w; }
  const row = w.addStack(); row.layoutHorizontally();
  const left = row.addStack(); left.layoutVertically(); left.size = new Size(170, 0); main(left, s, 166);
  row.addSpacer(14);
  const right = row.addStack(); right.layoutVertically();
  stat(right, 'Study', trim(s.study) + ' / ' + s.studyTarget + ' h');
  stat(right, 'Play', trim(s.play) + ' h');
  stat(right, 'Moved', s.currency + fmt(s.moved));
  text(right, 'LEASH LEVEL ' + s.level, 8.5, 'bold', C.accent);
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
        summary = summarise(plan.json, state);
      }
    } catch (e) { problem = 'Offline. It refreshes when the phone is back online.'; }
  }
}
const widget = build(summary, problem);
widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
Script.setWidget(widget);
if (!config.runsInWidget) { if (config.widgetFamily === 'large') await widget.presentLarge(); else if (config.widgetFamily === 'medium') await widget.presentMedium(); else await widget.presentSmall(); }
Script.complete();

'use strict';
/* Summit: storage, sync, schedule and money logic. No personal data lives in this file. */

/* ---------- dates (local time, ISO strings) ---------- */
const D = {
  iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  parse(s) { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2] || 1); },
  today() { return D.iso(new Date()); },
  add(s, n) { const d = D.parse(s); d.setDate(d.getDate() + n); return D.iso(d); },
  monday(s) { const d = D.parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return D.iso(d); },
  diff(a, b) { return Math.round((D.parse(a) - D.parse(b)) / 864e5); },
  fmt(s, opt) { return D.parse(s).toLocaleDateString('en-US', opt || { weekday: 'short', month: 'short', day: 'numeric' }); },
  lastDom(y, m) { return new Date(y, m, 0).getDate(); },
  addMonths(ym, n) { const p = ym.split('-').map(Number); const d = new Date(p[0], p[1] - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); },
  monthName(ym, long) { return D.parse(ym + '-01').toLocaleDateString('en-US', long ? { month: 'long', year: 'numeric' } : { month: 'short' }); }
};

/* ---------- key-value store: every record is [timestamp, value] so two devices can merge ---------- */
const Store = (() => {
  const LS = 'summit.kv.v1';
  let kv = {};
  let memo = {};
  const subs = [];
  let mem = false;
  function load() {
    try { kv = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { kv = {}; mem = true; }
  }
  function persist() {
    try { localStorage.setItem(LS, JSON.stringify(kv)); } catch (e) { mem = true; }
  }
  function emit(why) { memo = {}; subs.forEach(f => { try { f(why); } catch (e) { console.error(e); } }); }
  function get(k, d) { const r = kv[k]; return r && r[1] != null ? r[1] : d; }
  function set(k, v, quiet) { kv[k] = [Date.now(), v]; persist(); if (!quiet) emit('set'); else memo = {}; }
  function del(k) { set(k, null); }
  function list(prefix) {
    if (memo[prefix]) return memo[prefix];
    const out = [];
    for (const k in kv) {
      if (k.startsWith(prefix) && kv[k][1] != null) {
        const v = kv[k][1];
        out.push(v && typeof v === 'object' && !Array.isArray(v) ? Object.assign({ id: k.slice(prefix.length), key: k }, v) : { id: k.slice(prefix.length), key: k, value: v });
      }
    }
    out.sort((a, b) => (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1));
    memo[prefix] = out;
    return out;
  }
  function seed(items) {
    let n = 0;
    for (const k in kv) if (kv[k][0] === 0 && !(k in items)) { delete kv[k]; n++; }
    for (const k in items) {
      if (!kv[k]) { kv[k] = [0, items[k]]; n++; }
      else if (kv[k][0] === 0 && JSON.stringify(kv[k][1]) !== JSON.stringify(items[k])) { kv[k] = [0, items[k]]; n++; }
    }
    if (n) { persist(); emit('seed'); }
    return n;
  }
  function merge(remote) {
    let pulled = 0, ahead = 0;
    for (const k in remote) {
      const r = remote[k];
      if (!Array.isArray(r)) continue;
      if (!kv[k] || r[0] > kv[k][0]) { kv[k] = r; pulled++; }
    }
    for (const k in kv) if (kv[k][0] > 0 && (!remote[k] || remote[k][0] < kv[k][0])) ahead++;
    if (pulled) { persist(); emit('merge'); }
    return { pulled, ahead };
  }
  function userRecords() { const o = {}; for (const k in kv) if (kv[k][0] > 0) o[k] = kv[k]; return o; }
  function all() { return kv; }
  function replaceAll(o) { kv = o || {}; persist(); emit('replace'); }
  function hasPlan() { return !!get('meta:profile'); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  load();
  return { get, set, del, list, seed, merge, userRecords, all, replaceAll, hasPlan, uid, on: f => subs.push(f), emit, inMemory: () => mem };
})();

/* ---------- sync with a private GitHub repository (optional) ---------- */
const Sync = (() => {
  const LS = 'summit.sync';
  let busy = false, again = false, timer = null;
  const state = { status: 'off', last: 0, error: '' };
  function cfg() { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { return null; } }
  function setCfg(c) { try { if (c) localStorage.setItem(LS, JSON.stringify(c)); else localStorage.removeItem(LS); } catch (e) { /* storage unavailable */ } state.status = c ? 'idle' : 'off'; }
  function b64e(str) { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  function b64d(b64) { const s = atob(b64.replace(/\s/g, '')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new TextDecoder().decode(b); }
  async function call(url, opt) {
    const c = cfg();
    const r = await fetch('https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + url, Object.assign({ cache: 'no-store' }, opt, {
      headers: Object.assign({ 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + c.token, 'X-GitHub-Api-Version': '2022-11-28' }, opt && opt.headers)
    }));
    return r;
  }
  async function getFile(path) {
    const c = cfg();
    const r = await call('/contents/' + path + '?ref=' + encodeURIComponent(c.branch || 'main'));
    if (r.status === 404) return null;
    if (r.status === 401 || r.status === 403) throw new Error('GitHub refused the token (' + r.status + '). Check that it can read and write this repository.');
    if (!r.ok) throw new Error('GitHub answered ' + r.status + ' reading ' + path);
    const j = await r.json();
    let content = j.content;
    if (!content && j.sha) {
      const b = await call('/git/blobs/' + j.sha);
      if (!b.ok) throw new Error('GitHub answered ' + b.status + ' reading ' + path);
      content = (await b.json()).content;
    }
    return { text: b64d(content || ''), sha: j.sha };
  }
  async function putFile(path, text, sha, message) {
    const c = cfg();
    const body = { message: message || 'sync', content: b64e(text), branch: c.branch || 'main' };
    if (sha) body.sha = sha;
    const r = await call('/contents/' + path, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    if (r.status === 409 || r.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e; }
    if (!r.ok) throw new Error('GitHub answered ' + r.status + ' saving ' + path);
    return (await r.json()).content.sha;
  }
  function parseInbox(text) {
    const o = {};
    String(text || '').split('\n').forEach(line => {
      line = line.trim(); if (!line) return;
      try { const r = JSON.parse(line); if (r && typeof r.k === 'string' && r.t > 0 && (!o[r.k] || r.t >= o[r.k][0])) o[r.k] = [r.t, r.v === undefined ? null : r.v]; } catch (e) { /* skip a damaged line */ }
    });
    return o;
  }
  async function once() {
    const plan = await getFile('plan.json');
    if (plan) { const p = JSON.parse(plan.text); if (p && p.items) Store.seed(p.items); }
    /* things reported from outside the app (for example by Claude on a computer) arrive as one line each */
    const inbox = await getFile('inbox.jsonl');
    if (inbox) Store.merge(parseInbox(inbox.text));
    const st = await getFile('state.json');
    const remote = st ? (JSON.parse(st.text).kv || {}) : {};
    const m = Store.merge(remote);
    if (m.ahead || !st) {
      await putFile('state.json', JSON.stringify({ format: 'summit-state', saved: new Date().toISOString(), kv: Store.userRecords() }), st && st.sha, 'sync from ' + (navigator.platform || 'device'));
      try {
        const w = await getFile('widget.json');
        await putFile('widget.json', JSON.stringify(typeof widgetSummary === 'function' ? widgetSummary() : {}, null, 1), w && w.sha, 'widget summary');
      } catch (e) { /* the widget summary is optional */ }
    }
  }
  async function run() {
    if (!cfg()) return;
    if (busy) { again = true; return; }
    busy = true; state.status = 'syncing'; Store.emit('sync');
    try {
      try { await once(); } catch (e) { if (e.conflict) await once(); else throw e; }
      state.status = 'ok'; state.last = Date.now(); state.error = '';
    } catch (e) {
      state.status = 'error'; state.error = (e && e.message) || String(e);
    } finally {
      busy = false; Store.emit('sync');
      if (again) { again = false; run(); }
    }
  }
  function soon() { if (!cfg()) return; clearTimeout(timer); timer = setTimeout(run, 15000); }
  return { cfg, setCfg, run, soon, state };
})();

/* ---------- plan and schedule ---------- */
const P = {
  profile() { return Store.get('meta:profile', {}); },
  cycles() { return Store.list('cycle:').map(c => Object.assign({}, c, { n: Number(c.id) })).sort((a, b) => a.n - b.n); },
  cycleFor(date) {
    const cs = P.cycles();
    for (const c of cs) if (date >= c.start && date <= (c.review || c.end)) return c;
    return null;
  },
  weekIn(c, date) { return Math.floor(D.diff(date, D.monday(c.start)) / 7) + 1; },
  cycleWeeks(c) { return Math.round((D.diff(c.end, D.monday(c.start)) + 1) / 7); },
  label(date) {
    const c = P.cycleFor(date);
    if (!c) return '';
    if (date > c.end) return c.label + ' · review week';
    if (c.n === 0) return 'Kickoff · day ' + (D.diff(date, c.start) + 1);
    return c.label + ' · week ' + P.weekIn(c, date) + ' of ' + P.cycleWeeks(c);
  },
  matches(t, date) {
    const r = t.rule || {};
    if (r.date) return r.date === date;
    if (t.from && date < t.from) return false;
    if (t.until && date > t.until) return false;
    const d = D.parse(date);
    if (r.dow) return r.dow.indexOf(d.getDay()) >= 0;
    if (r.dom) { const last = D.lastDom(d.getFullYear(), d.getMonth() + 1); return r.dom.some(x => Math.min(x, last) === d.getDate()); }
    return !!r.daily;
  },
  tasksOn(date) { return Store.list('task:').filter(t => P.matches(t, date) && !Store.get('skip:' + date + ':' + t.id)); },
  done(date, id) { return Store.get('done:' + date + ':' + id, 0); },
  dayScore(date) {
    const ts = P.tasksOn(date); let done = 0;
    ts.forEach(t => { done += P.done(date, t.id); });
    return { done, total: ts.length, pct: ts.length ? Math.round(done / ts.length * 100) : null };
  },
  weekScore(mon, upTo) {
    let done = 0, total = 0;
    for (let i = 0; i < 7; i++) {
      const d = D.add(mon, i);
      if (upTo && d > upTo) break;
      const s = P.dayScore(d); done += s.done; total += s.total;
    }
    return { done, total, pct: total ? Math.round(done / total * 100) : null };
  },
  hv(date, id) { return Store.get('h:' + date + ':' + id, 0); },
  weekSum(id, mon) { let s = 0; for (let i = 0; i < 7; i++) s += Number(P.hv(D.add(mon, i), id)) || 0; return s; },
  weekCount(id, mon) { let s = 0; for (let i = 0; i < 7; i++) if (P.hv(D.add(mon, i), id)) s++; return s; },
  streak(id) {
    let d = D.today(), n = 0;
    if (!P.hv(d, id)) d = D.add(d, -1);
    while (P.hv(d, id) && n < 1000) { n++; d = D.add(d, -1); }
    return n;
  },
  taskStreak(id) {
    const t = Store.get('task:' + id); if (!t) return 0;
    let d = D.today(), n = 0, guard = 0;
    while (guard++ < 400) {
      if (P.matches(Object.assign({ id }, t), d)) { if (P.done(d, id)) n++; else if (d !== D.today()) break; }
      d = D.add(d, -1);
      if (t.from && d < t.from) break;
    }
    return n;
  },
  /* a focus block: one timer at a time, remembered by its start so it survives closing the app */
  blockMins(t) { return Number(t && t.mins) || (t && t.link === 'study' ? 90 : 25); },
  focus(date, id) { const f = Store.get('focus:now'); return f && f.start && f.date === date && (id == null || f.id === id) ? f : null; },
  focusLeft(f) { return Math.max(0, Math.ceil((f.start + f.mins * 60000 - Date.now()) / 1000)); },
  focusCredit(f) { return Math.min(f.mins, Math.round((Date.now() - f.start) / 60000 / 5) * 5); },
  goalTitle(id) { const g = Store.get('goal:' + id); return g ? g.title : ''; },
  energy(date) { return Store.get('energy:' + date, 'normal'); }
};

/* ---------- money: the grid and the snowball ---------- */
const M = {
  meta() { return Object.assign({ surplus: 0, cushionTarget: 0, paydays: [15, 30], planStart: '2027-01', variableBudget: 0 }, Store.get('meta:money', {})); },
  GRID_N: 365,
  gridTotal() { return M.GRID_N * (M.GRID_N + 1) / 2; },
  boxes() { const o = {}; Store.list('box:').forEach(b => { o[Number(b.id)] = b.value; }); return o; },
  moved() { let s = 0; const b = M.boxes(); for (const n in b) s += Number(n); return s + (Store.get('meta:gridCredit', 0) || 0); },
  crossedValue() { let s = 0; const b = M.boxes(); for (const n in b) s += Number(n); return s; },
  movedByMonth() { const o = {}; const b = M.boxes(); for (const n in b) { const ym = String(b[n]).slice(0, 7); o[ym] = (o[ym] || 0) + Number(n); } return o; },
  /* paydays that have passed since the plan started, up to and including the date */
  paydaysPassed(date) {
    const m = M.meta(); let n = 0; let ym = m.planStart; const endYm = date.slice(0, 7);
    let guard = 0;
    while (ym <= endYm && guard++ < 60) {
      const p = ym.split('-').map(Number); const last = D.lastDom(p[0], p[1]);
      m.paydays.forEach(pd => { const day = ym + '-' + String(Math.min(pd, last)).padStart(2, '0'); if (day <= date) n++; });
      ym = D.addMonths(ym, 1);
    }
    return n;
  },
  floorTarget(date) { const m = M.meta(); return Math.min(m.surplus * 12, M.paydaysPassed(date) * m.surplus / m.paydays.length); },
  fullTarget(date) { const m = M.meta(); return Math.min(M.gridTotal(), M.paydaysPassed(date) * M.gridTotal() / (12 * m.paydays.length)); },
  /* choose uncrossed boxes for an amount, largest first; what is left over becomes credit for next time */
  pick(amount) {
    const crossed = M.boxes(); let left = Math.floor(amount + (Store.get('meta:gridCredit', 0) || 0)); const out = [];
    for (let n = M.GRID_N; n >= 1 && left > 0; n--) { if (!crossed[n] && n <= left) { out.push(n); left -= n; } }
    return { boxes: out, credit: left };
  },
  /* month-by-month projection that follows the sheet: cushion first, then each card in order */
  project(surplusOverride, months) {
    const m = M.meta(); const surplus = surplusOverride == null ? m.surplus : surplusOverride;
    const debts = Store.list('debt:').filter(d => d.attack).sort((a, b) => a.order - b.order).map(d => ({ id: d.id, name: d.name, bal: Number(d.balance) || 0, base: Number(d.base != null ? d.base : d.pay) || 0, rate: Number(d.rate) || 0 }));
    let cushion = 0; const rows = []; let ym = m.planStart;
    for (let i = 0; i < (months || 24); i++) {
      const toCushion = Math.min(surplus, Math.max(0, m.cushionTarget - cushion));
      cushion += toCushion; let extra = surplus - toCushion; const bal = {}; let interest = 0;
      debts.forEach(d => {
        const int = Math.round(d.bal * d.rate / 12 * 100) / 100; interest += int;
        const avail = d.base + extra; const pay = Math.min(d.bal + int, avail);
        extra = avail - pay; d.bal = Math.max(0, Math.round((d.bal + int - pay) * 100) / 100); bal[d.id] = d.bal;
      });
      rows.push({ ym, cushion, bal, interest });
      ym = D.addMonths(ym, 1);
    }
    return rows;
  },
  cushionNow() { return Math.min(M.meta().cushionTarget, M.moved()); },
  actualBalances(id) { return Store.list('bal:' + id + ':').map(b => ({ ym: b.id, value: Number(b.value) })).sort((a, b) => a.ym < b.ym ? -1 : 1); },
  spendOn(date) { return Store.list('spend:' + date + ':'); },
  spendMonth(ym) { let s = 0; Store.list('spend:' + ym).forEach(x => { s += Number(x.amt) || 0; }); return s; },
  budget() {
    const lines = Store.list('bud:'); let income = 0, out = 0;
    lines.forEach(l => { if (l.type === 'income') income += Number(l.amount) || 0; else out += Number(l.amount) || 0; });
    return { lines, income, out, surplus: Math.round((income - out) * 100) / 100 };
  }
};

/* ---------- the game layer: experience is always worked out from what was recorded, never stored ---------- */
const G = {
  QUESTS: ['Ten minutes of tidying the place you work.', 'A ten-minute walk outside, no phone.', 'Read ten pages of a real book.', 'Write down tomorrow\'s first step.', 'Stretch for five minutes.', 'Clear one thing you have been avoiding for a week.', 'Message someone you have not spoken to this month.'],
  RANKS: ['Base camp', 'Foothills', 'Tree line', 'Ridge', 'High camp', 'Summit push', 'Summit'],
  need(l) { return 50 * l * (l - 1); },
  levelOf(xp) { let l = 1; while (G.need(l + 1) <= xp && l < 999) l++; return l; },
  rank(l) { return G.RANKS[Math.min(G.RANKS.length - 1, Math.floor((l - 1) / 5))]; },
  quests() { const q = Store.get('meta:quests'); return q && q.length ? q : G.QUESTS; },
  /* experience earned, in total or between two dates; things without a date only count in the total */
  tally(from, to) {
    const kv = Store.all(), by = { tasks: 0, study: 0, checks: 0, money: 0, extra: 0 }, hab = {}, per = Number(M.meta().xpPer) || 5;
    const inR = d => !from || (d >= from && d <= to);
    for (const k in kv) {
      const v = kv[k][1]; if (v == null) continue;
      if (k.startsWith('done:')) { if (inR(k.slice(5, 15))) by.tasks += 20 * (Number(v) || 0); }
      else if (k.startsWith('h:')) {
        if (!inR(k.slice(2, 12))) continue;
        const id = k.slice(13), h = id in hab ? hab[id] : (hab[id] = Store.get('habit:' + id) || null);
        if (!h || h.limit) continue;
        if (h.kind === 'num') {
          const n = Number(v) || 0;
          if (h.body) { if (n >= (h.dayTarget || 1)) by.checks += 5; }
          else if (h.xp != null) by.extra += h.xp * n;
          else if (h.unit === 'h') by.study += 30 * n;
        } else if (v) by.checks += 5;
      }
      else if (k.startsWith('box:')) { if (inR(String(v).slice(0, 10))) by.money += Number(k.slice(4)) / per; }
      else if (k.startsWith('sq:')) { if (inR(k.slice(3, 13))) by.extra += 10; }
      else if (k.startsWith('j:')) { if (inR(k.slice(2, 12)) && v.text) by.extra += 10; }
      else if (k.startsWith('unit:')) { if (inR(String(v).slice(0, 10))) by.extra += 50; }
      else if (k.startsWith('led:')) { if (v.date && inR(v.date)) by.extra += 15; }
      else if (k.startsWith('chal:')) { const c = G.chalState(v); if (c.state === 'done' && inR(D.add(v.start, v.days - 1))) by.extra += v.days * 15; }
      else if (!from && k.startsWith('ms:')) { if (v.done) by.extra += 40; }
      else if (!from && k.startsWith('phase:')) by.extra += 250 * (Number(v) || 0);
    }
    let total = 0; for (const n in by) { by[n] = Math.round(by[n]); total += by[n]; }
    return { total, by };
  },
  state() {
    const xp = G.tally().total, level = G.levelOf(xp), base = G.need(level), span = G.need(level + 1) - base;
    return { xp, level, into: xp - base, span, toNext: span - (xp - base), pct: Math.round((xp - base) / span * 100), rank: G.rank(level) };
  },
  /* a challenge: one check-in habit, every day, for a number of days. One missed day ends it. */
  chalState(c) {
    const t = D.today(); let n = 0;
    for (let i = 0; i < c.days; i++) {
      const d = D.add(c.start, i); if (d > t) break;
      if (P.hv(d, c.habit)) n++; else if (d < t) return { state: 'failed', n, missed: d };
    }
    return { state: n >= c.days ? 'done' : 'active', n };
  },
  challenge() {
    const list = Store.list('chal:').sort((a, b) => a.start < b.start ? 1 : a.start > b.start ? -1 : (a.id < b.id ? 1 : -1));
    if (!list.length) return null;
    const c = list[0], h = Store.get('habit:' + c.habit) || {};
    return Object.assign({ name: h.name || '', today: !!P.hv(D.today(), c.habit), won: list.filter(x => G.chalState(x).state === 'done').length }, c, G.chalState(c));
  },
  /* the longest run of days in a row a habit was checked */
  bestRun(id) {
    const days = [], kv = Store.all(), tail = ':' + id;
    for (const k in kv) if (k.startsWith('h:') && k.endsWith(tail) && k.length === 12 + tail.length && kv[k][1]) days.push(k.slice(2, 12));
    days.sort(); let best = 0, run = 0, prev = '';
    days.forEach(d => { run = prev && D.add(prev, 1) === d ? run + 1 : 1; if (run > best) best = run; prev = d; });
    return best;
  }
};

/* a small summary other tools (an iPhone widget, for example) can read from the private repository */
function widgetSummary() {
  const t = D.today(); const mon = D.monday(t); const pr = P.profile();
  const ds = P.dayScore(t); const ws = P.weekScore(mon, t);
  return {
    updated: new Date().toISOString(), date: t, label: P.label(t),
    today: { done: ds.done, total: ds.total }, weekScore: ws.pct,
    studyHours: P.weekSum('h-study', mon), studyTarget: pr.studyTarget || 8, gamingHours: P.weekSum('h-game', mon),
    moved: M.moved(), floor: Math.round(M.floorTarget(t)), full: Math.round(M.fullTarget(t)), gridTotal: M.gridTotal(),
    leashLevel: (Store.get('meta:leash', {}).level) || 1,
    level: G.state().level, xp: G.state().xp
  };
}

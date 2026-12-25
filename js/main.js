'use strict';
/* Summit: actions, settings and startup. */

const strip = o => { const c = Object.assign({}, o); delete c.id; delete c.key; return c; };
const goalOptions = () => [['', 'No goal']].concat(goals().map(g => [g.id, g.title]));
const areaOptions = () => areas().map(a => [a.id, a.name]);
const WIDGETS = [['manual', 'Simple progress bar'], ['stages', 'Stages'], ['streak', 'Streak'], ['count', 'Counter'], ['grid', '365 grid'], ['snowball', 'Debt snowball'], ['jar', 'Savings jar'], ['spend', 'Spending'], ['phases', 'Phases'], ['course', 'Course trail'], ['hours', 'Study hours'], ['ledger', 'Ledger'], ['leash', 'Leash'], ['sleep', 'Sleep gauge']];
const KINDS = [['approval', 'Approval'], ['shipped', 'Shipped improvement'], ['report', 'Weekly report'], ['case', 'Case study'], ['learned', 'Learned']];

W.manual = g => { const p = Number(g.progress) || 0; return `<div class="w-manual">${meter(p, 's1', p + '%')}<div class="stepper wide"><button data-act="goalStep" data-id="${esc(g.id)}" data-d="-10" aria-label="Less">−</button><output>${p}%</output><button data-act="goalStep" data-id="${esc(g.id)}" data-d="10" aria-label="More">+</button></div></div>`; };

/* push notifications: this device's subscription is saved with the synced data, where the scheduled sender finds it */
const Push = {
  supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; },
  id() { let id = ''; try { id = localStorage.getItem('summit.device') || ''; if (!id) { id = Store.uid(); localStorage.setItem('summit.device', id); } } catch (e) { id = 'device'; } return id; },
  key() { return (Store.get('meta:push', {}) || {}).publicKey || ''; },
  on() { try { return !!Store.get('push:' + Push.id()) && Push.supported() && Notification.permission === 'granted'; } catch (e) { return false; } },
  bytes(b64) { const pad = '='.repeat((4 - b64.length % 4) % 4), raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; },
  badge() { try { if (!navigator.setAppBadge) return; const t = D.today(), n = P.tasksOn(t).filter(x => !(P.done(t, x.id) > 0)).length; (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => { /* not allowed here */ }); } catch (e) { /* no badge support */ } }
};
let widgetCode = '';
function copyText(text, okMsg) {
  const fallback = () => { /* older browsers: select from a hidden field */
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;left:0;top:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove(); toast(ok ? okMsg : 'Copying was blocked by the browser.');
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(okMsg), fallback); else fallback();
}
let pendingRender = false;
function typing() { const a = document.activeElement; return a && a.closest && a.closest('#view') && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'range'; }
function render(why) {
  const v = document.getElementById('view'), nav = document.getElementById('nav');
  const fab = document.getElementById('fab');
  if (!Store.hasPlan()) { nav.hidden = true; fab.hidden = true; v.innerHTML = welcome(); return; }
  nav.hidden = false; fab.hidden = false;
  if (why && why !== 'set' && why !== 'nav' && typing()) { pendingRender = true; return; }
  const fresh = v.dataset.tab !== UI.tab || why === 'nav', before = fresh ? null : FX.states(v);
  /* the arrival animation belongs to go() alone; any other redraw must not replay it */
  v.classList.remove('enter');
  v.innerHTML = (Views[UI.tab] || Views.today)();
  v.dataset.tab = UI.tab;
  FX.mark(v, before); FX.bars(v, UI.tab + ':' + (UI.tab === 'today' ? UI.date : ''), fresh);
  Push.badge();
  const active = TABS.some(t => t[0] === UI.tab) ? UI.tab : (PARENT[UI.tab] || 'more');
  nav.querySelectorAll('button[data-tab]').forEach(b => { const on = b.dataset.tab === active; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  FX.nav(); Photos.hydrate(v);
}
/* after a change: show what was earned, and mark a new level once */
let lastXp = null;
function xpCheck(why) {
  if (!Store.hasPlan()) return;
  const s = G.state(); let seen = null;
  try { seen = Number(localStorage.getItem('summit.lvl')) || null; } catch (e) { /* not saved */ }
  /* one piece of feedback at a time: a new level replaces the XP chip */
  const up = why === 'set' && seen && s.level > seen;
  if (up) FX.levelUp(s); else if (why === 'set' && lastXp != null && s.xp > lastXp) FX.xp(s.xp - lastXp);
  if (seen !== s.level) { try { localStorage.setItem('summit.lvl', s.level); } catch (e) { /* not saved */ } }
  lastXp = s.xp;
}
function complete(id, date, val, mins) {
  const t = Store.get('task:' + id) || {};
  const study = t.link === 'study' || (mins > 0 && t.group === 'study');
  if (study && mins > 0) { const k = 'h:' + date + ':h-study'; Store.set(k, Math.round(((Number(Store.get(k, 0)) || 0) + mins / 60) * 100) / 100, true); }
  Store.set('done:' + date + ':' + id, val);
  try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* no haptics here */ }
  const ts = P.tasksOn(date);
  if (ts.length && !ts.some(x => !(P.done(date, x.id) > 0))) celebrate();
  if (study && mins > 0) toast(fmtMins(mins) + ' banked. ' + num(P.weekSum('h-study', D.monday(date))) + ' study hours this week.');
  else if (t.link === 'study') Sheet.open('How long was it?', '<div class="pillgrid">' + [0.5, 1, 1.5, 2, 3, 3.5].map(h => '<button class="btn big" data-act="logHours" data-date="' + date + '" data-h="' + h + '">' + h + ' h</button>').join('') + '</div><p class="fine">Adds to the study hours for this day.</p><div class="btnrow"><button class="btn quiet" data-act="closeSheet">Skip</button></div>', { noFocus: true });
  else if (t.link === 'move') Forms.move();
  else if (t.link === 'ledger') Forms.ledger(null, 'report', date);
  else if (t.link === 'balance') Forms.balance();
  else if (t.link === 'reflect') { UI.rdate = date; go('reflect'); }
}
function celebrate(quiet) {
  if (!quiet) toast('Day closed.');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || (!quiet && document.querySelector('.lvlup'))) return;
  const box = document.createElement('div'); box.className = 'burst';
  for (let i = 0; i < 20; i++) {
    const p = document.createElement('i'), a = Math.PI * 2 * i / 20, r = 80 + Math.random() * 110;
    p.style.setProperty('--x', (Math.cos(a) * r).toFixed(0) + 'px'); p.style.setProperty('--y', (Math.sin(a) * r).toFixed(0) + 'px');
    p.style.animationDelay = Math.round(Math.random() * 90) + 'ms'; if (i % 3 === 0) p.className = 'b2';
    box.appendChild(p);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 1200);
}
function go(tab) {
  const order = x => TABS.findIndex(t => t[0] === x), from = order(UI.tab), to = order(tab), v = document.getElementById('view');
  /* tabs slide a little toward the side they sit on; pages opened from a tab rise */
  v.dataset.dir = from >= 0 && to >= 0 && from !== to ? (to > from ? 'fwd' : 'back') : 'up';
  UI.tab = tab;
  try { if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab); } catch (e) { /* not allowed here */ }
  /* one transition, done in the same turn as the tap: the new screen is drawn at once and settles into place.
     Nothing is faded out first, so there is never an empty or an old screen in between, however fast the taps come. */
  render('nav'); window.scrollTo(0, 0);
  void v.offsetWidth; v.classList.add('enter'); FX.count(v);
}
function syncDot() {
  const b = document.getElementById('syncbtn'); if (!b) return;
  const s = Sync.cfg() ? Sync.state.status : 'off';
  b.dataset.state = s;
  b.setAttribute('aria-label', 'Sync: ' + ({ off: 'not connected', idle: 'connected', syncing: 'syncing', ok: 'up to date', error: 'error' }[s] || s));
}
function welcome() {
  return `<div class="welcome">${Art.tent()}<h1>Summit</h1><p>Your year, one camp at a time.</p>
    <label class="btn primary">Load my plan file<input type="file" accept=".json,application/json" data-chg="planFile" hidden></label>
    <button class="btn" data-act="syncSetup">Connect my private sync</button>
    <p class="fine">Nothing personal ships with this app. Your plan and your progress stay on this device unless you connect your own private repository.</p></div>`;
}
function applyTheme() {
  let t = 'auto'; try { t = localStorage.getItem('summit.theme') || 'auto'; } catch (e) { /* default */ }
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', dark ? '#09090b' : '#f4f4f1');
  return t;
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function loadPlanText(text) {
  let p; try { p = JSON.parse(text); } catch (e) { toast('That file is not valid JSON.'); return; }
  if (p && p.format === 'summit-plan' && p.items) { Store.seed(p.items); toast('Plan loaded.'); render('nav'); }
  else if (p && p.format === 'summit-backup' && p.kv) { Store.replaceAll(p.kv); toast('Backup restored.'); render('nav'); }
  else toast('That file is not a Summit plan or backup.');
}

function settingsSheet() {
  const c = Sync.cfg(), s = Sync.state, pr = P.profile(), th = applyTheme();
  const when = s.last ? new Date(s.last).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'never';
  Sheet.open('Settings', `
    <h3>Appearance</h3><div class="seg">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(x => `<button class="${th === x[0] ? 'on' : ''}" data-act="theme" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>
    <h3>You</h3><div class="btnrow"><button class="btn" data-act="editProfile">Name and targets</button><button class="btn" data-act="editMoney">Money settings</button><button class="btn" data-act="editRules">Rules, low-day list, phrases</button></div>
    <h3>Sync between devices</h3>
    ${c ? `<p class="fine">Connected to <b>${esc(c.owner)}/${esc(c.repo)}</b>. Last sync: ${when}.${s.error ? ' <span class="status crit">' + icon('x') + ' ' + esc(s.error) + '</span>' : ''}</p><div class="btnrow"><button class="btn primary" data-act="syncNow">Sync now</button><button class="btn" data-act="syncSetup">Change</button><button class="btn danger" data-act="syncOff">Disconnect</button></div>`
      : '<p class="fine">Progress stays on this device. Connect a private GitHub repository to share it between your Mac and iPhone.</p><div class="btnrow"><button class="btn primary" data-act="syncSetup">Connect</button></div>'}
    <h3>Reminders</h3><p class="fine">Adds the daily blocks, the weekly review and both paydays to your calendar with alerts.</p><div class="btnrow"><a class="btn" href="reminders.ics">Add reminders to Calendar</a></div>
    <h3>Install</h3><p class="fine">iPhone: open this page in Safari, tap Share, then Add to Home Screen. Mac: in Safari choose File, then Add to Dock.</p>
    <h3>Your data</h3><div class="btnrow"><button class="btn" data-act="exportData">Export a backup</button><label class="btn">Load a plan or backup<input type="file" accept=".json,application/json" data-chg="planFile" hidden></label></div>
    ${Store.inMemory() ? '<p class="status warn">This browser is not saving data. Turn off private browsing.</p>' : ''}
    <p class="fine">${esc(pr.name || '')} · plan year ${esc(pr.year || '')}</p>`, { noFocus: true });
}

/* ---------- forms ---------- */
const Forms = {
  area(id) {
    const a = id ? Store.get('area:' + id) : { score: 5, role: 'Maintenance' };
    Sheet.form(id ? 'Life area' : 'New life area', [{ k: 'name', label: 'Name' }, { k: 'score', label: 'Score today, 0 to 10', type: 'range', min: 0, max: 10 }, { k: 'role', label: 'Role this year', type: 'select', options: ['Priority 1', 'Priority 2', 'Priority 3', 'Foundation', 'Maintenance'] }], a,
      v => { if (!v.name) return; const nid = id || Store.uid(); Store.set('area:' + nid, Object.assign({ start: v.score, order: areas().length + 1 }, a, v)); }, id ? () => Store.del('area:' + id) : null);
  },
  goal(id) {
    const g = id ? Store.get('goal:' + id) : { widget: 'manual', priority: 0, area: UI.area !== 'all' ? UI.area : (areas()[0] || {}).id };
    Sheet.form(id ? 'Edit goal' : 'New goal', [{ k: 'title', label: 'Goal' }, { k: 'area', label: 'Life area', type: 'select', options: areaOptions() }, { k: 'priority', label: 'Top priority', type: 'select', options: [[0, 'No'], [1, 'Priority 1'], [2, 'Priority 2'], [3, 'Priority 3']] },
      { k: 'why', label: 'Why it matters', type: 'textarea' }, { k: 'proof', label: 'Done means', type: 'textarea' }, { k: 'widget', label: 'Progress widget', type: 'select', options: WIDGETS }, { k: 'progress', label: 'Progress % (simple bar only)', type: 'number' }], g,
      v => { if (!v.title) return; v.priority = Number(v.priority) || 0; Store.set('goal:' + (id || 'g-' + Store.uid()), Object.assign({ order: 99 }, g, v)); }, id ? () => Store.del('goal:' + id) : null);
  },
  task(id, date) {
    const t = id ? Store.get('task:' + id) : { group: 'study', rule: { date: date || UI.date } };
    const r = t.rule || {}, vals = Object.assign({}, t, { when: r.date ? 'once' : r.dow ? 'weekly' : r.dom ? 'monthly' : 'daily', date: r.date || t.from || date || UI.date, days: r.dow || [], dom: (r.dom || []).join(', ') });
    Sheet.form(id ? 'Edit task' : 'New task', [{ k: 'title', label: 'Task' }, { k: 'note', label: 'Detail (optional)' }, { k: 'at', label: 'Time (optional)', type: 'time' }, { k: 'mins', label: 'Block length in minutes (optional)', type: 'number', hint: 'The timer on the card runs this long.' }, { k: 'low', label: 'Short version for low days', hint: 'What still counts on a bad day. It scores half.' }, { k: 'group', label: 'Group', type: 'select', options: Object.keys(GROUPS).map(k => [k, GROUPS[k]]) }, { k: 'goal', label: 'Linked goal', type: 'select', options: goalOptions() },
      { k: 'when', label: 'Repeats', type: 'select', options: [['once', 'Once, on the date below'], ['weekly', 'Every week on the chosen days'], ['monthly', 'Every month on the dates below'], ['daily', 'Every day']] }, { k: 'date', label: 'Date, or first day if it repeats', type: 'date' }, { k: 'days', label: 'Days of the week', type: 'days' }, { k: 'dom', label: 'Days of the month', placeholder: '15, 30' }], vals,
      v => {
        if (!v.title) return;
        const o = { title: v.title, note: v.note, low: v.low, group: v.group, goal: v.goal, at: v.at || undefined, mins: v.mins || undefined, link: t.link };
        if (v.when === 'once') o.rule = { date: v.date || UI.date };
        else { o.from = v.date || D.today(); o.rule = v.when === 'weekly' ? { dow: v.days.length ? v.days : [D.parse(o.from).getDay()] } : v.when === 'monthly' ? { dom: String(v.dom).split(/[^0-9]+/).filter(Boolean).map(Number) } : { daily: true }; }
        Store.set('task:' + (id || 'u' + Store.uid()), o);
      }, id ? () => Store.del('task:' + id) : null);
  },
  habit(id) {
    const h = id ? Store.get('habit:' + id) : { kind: 'check', weekTarget: 7 };
    Sheet.form(id ? 'Edit habit' : 'New habit', [{ k: 'name', label: 'Habit' }, { k: 'short', label: 'Short label' }, { k: 'kind', label: 'Tracked as', type: 'select', options: [['check', 'Done or not'], ['num', 'A number']] }, { k: 'unit', label: 'Unit (numbers only)', placeholder: 'h' }, { k: 'weekTarget', label: 'Target per week', type: 'number' }, { k: 'limit', label: 'This is a limit, not a target', type: 'checkbox' }, { k: 'vice', label: 'Count it as days clean on the Level page', type: 'checkbox' }, { k: 'goal', label: 'Linked goal', type: 'select', options: goalOptions() }], h,
      v => { if (!v.name) return; Store.set('habit:' + (id || 'h' + Store.uid()), Object.assign({ order: 99 }, h, v)); }, id ? () => Store.del('habit:' + id) : null);
  },
  ms(id, date) {
    const m = id ? Store.get('ms:' + id) : { date: date || D.today() };
    Sheet.form(id ? 'Edit milestone' : 'New milestone', [{ k: 'title', label: 'Milestone' }, { k: 'date', label: 'Due', type: 'date' }, { k: 'goal', label: 'Linked goal', type: 'select', options: goalOptions() }], m,
      v => { if (!v.title) return; Store.set('ms:' + (id || 'u' + Store.uid()), Object.assign({}, m, v)); }, id ? () => Store.del('ms:' + id) : null);
  },
  cycle(n) {
    const c = Store.get('cycle:' + n); if (!c) return;
    Sheet.form('Edit ' + (c.label || 'cycle'), [{ k: 'name', label: 'Name' }, { k: 'start', label: 'Starts', type: 'date' }, { k: 'end', label: 'Ends', type: 'date' }, { k: 'p1', label: 'Priority 1 in this stretch', type: 'textarea' }, { k: 'p2', label: 'Priority 2 in this stretch', type: 'textarea' }, { k: 'p3', label: 'Priority 3 in this stretch', type: 'textarea' }], c,
      v => Store.set('cycle:' + n, Object.assign({}, c, v)));
  },
  debt(id) {
    const d = id ? Store.get('debt:' + id) : { attack: false, order: 9 }, vals = Object.assign({}, d, { ratePct: d.rate == null ? '' : Math.round(d.rate * 10000) / 100 });
    Sheet.form(id ? 'Edit debt' : 'New debt', [{ k: 'name', label: 'Name' }, { k: 'balance', label: 'Starting balance', type: 'number' }, { k: 'pay', label: 'Monthly payment', type: 'number' }, { k: 'base', label: 'Part of that payment that goes to this debt', type: 'number', hint: 'Leave empty to use the whole payment.' }, { k: 'ratePct', label: 'Yearly interest rate, %', type: 'number' }, { k: 'attack', label: 'In the snowball', type: 'checkbox' }, { k: 'order', label: 'Attack order', type: 'number' }, { k: 'note', label: 'Note', type: 'textarea' }], vals,
      v => { if (!v.name) return; const o = Object.assign({}, d, v, { rate: v.ratePct == null ? null : v.ratePct / 100 }); delete o.ratePct; if (o.base == null) delete o.base; Store.set('debt:' + (id || 'd' + Store.uid()), o); }, id ? () => Store.del('debt:' + id) : null);
  },
  budget(id) {
    const b = id ? Store.get('bud:' + id) : { type: 'expense' };
    Sheet.form(id ? 'Edit budget line' : 'New budget line', [{ k: 'name', label: 'Name' }, { k: 'type', label: 'Type', type: 'select', options: [['income', 'Income'], ['expense', 'Expense'], ['card', 'Card minimum']] }, { k: 'amount', label: 'Monthly amount', type: 'number' }, { k: 'note', label: 'Note' }], b,
      v => { if (!v.name) return; Store.set('bud:' + (id || 'u' + Store.uid()), Object.assign({ order: 99 }, b, v)); }, id ? () => Store.del('bud:' + id) : null);
  },
  spend(key, date) {
    const s = key ? Store.get(key) : { cat: 'Food' };
    Sheet.form(key ? 'Edit spending' : 'Log spending', [{ k: 'amt', label: 'Amount', type: 'number' }, { k: 'cat', label: 'Category', type: 'select', options: ['Food', 'Gas', 'Other'] }, { k: 'note', label: 'Note' }], s,
      v => { if (!v.amt) return; const d = date || UI.date; Store.set(key || 'spend:' + d + ':' + Store.uid(), Object.assign({}, s, v), true); if (!key) Store.set('h:' + d + ':h-spend', 1); else Store.emit('set'); }, key ? () => Store.del(key) : null);
  },
  ledger(id, kind, date) {
    const e = id ? Store.get('led:' + id) : { kind: kind || 'report', date: date || D.today() };
    Sheet.form(id ? 'Edit ledger entry' : 'New ledger entry', [{ k: 'date', label: 'Date', type: 'date' }, { k: 'kind', label: 'Kind', type: 'select', options: KINDS }, { k: 'code', label: 'Code name', hint: 'Never a client or matter name.' }, { k: 'what', label: 'What it is, in one line' }, { k: 'changes', label: 'What it changes' }, { k: 'undo', label: 'How to undo it' }, { k: 'explain', label: 'I can explain it line by line', type: 'checkbox' }], e,
      v => { if (!v.what && !v.code) return; Store.set('led:' + (id || Store.uid()), Object.assign({}, e, v)); }, id ? () => Store.del('led:' + id) : null);
  },
  balance() {
    const ds = attackDebts(); if (!ds.length) { toast('Add a debt to the snowball first.'); return; }
    Sheet.form('Statement balance', [{ k: 'debt', label: 'Debt', type: 'select', options: ds.map(d => [d.id, d.name]) }, { k: 'ym', label: 'Statement month', type: 'month' }, { k: 'value', label: 'Balance on the statement', type: 'number' }], { debt: ds[0].id, ym: D.today().slice(0, 7) },
      v => { if (v.value == null || !/^\d{4}-\d{2}$/.test(v.ym)) { toast('Enter the month and the balance.'); return; } Store.set('bal:' + v.debt + ':' + v.ym, v.value); });
  },
  move() {
    Sheet.form('Log a money move', [{ k: 'amount', label: 'Amount moved to the cushion or onto a card, above the minimums', type: 'number', hint: 'Boxes are crossed off largest first. What does not fit a box waits for the next move.' }], {},
      v => {
        const amt = Number(v.amount) || 0; if (amt <= 0) return;
        const m = M.meta(), before = M.moved(), toCushion = Math.min(amt, Math.max(0, m.cushionTarget - before)), p = M.pick(amt), day = D.today();
        p.boxes.forEach(n => Store.set('box:' + n, day, true));
        Store.set('meta:gridCredit', p.credit);
        const d = attackDebts()[0];
        toast(money(amt) + ' logged: ' + (toCushion ? money(toCushion) + ' to the cushion' : '') + (toCushion && amt > toCushion ? ', ' : '') + (amt > toCushion ? money(amt - toCushion) + ' on ' + (d ? d.name : 'the card') : '') + '. ' + p.boxes.length + ' boxes crossed off.');
      });
  },
  profile() {
    const p = P.profile();
    Sheet.form('Name and targets', [{ k: 'name', label: 'Name' }, { k: 'north', label: 'What a good year looks like', type: 'textarea' }, { k: 'bedtime', label: 'Lights out' }, { k: 'studyTarget', label: 'Study hours per week', type: 'number' }, { k: 'scoreTarget', label: 'Weekly score target, %', type: 'number' }], p, v => Store.set('meta:profile', Object.assign({}, p, v)));
  },
  money() {
    const m = M.meta(), vals = Object.assign({}, m, { pd: m.paydays.join(', '), credit: Store.get('meta:gridCredit', 0) || 0 });
    Sheet.form('Money settings', [{ k: 'surplus', label: 'Monthly surplus', type: 'number', hint: 'Update this the day your income changes. Every projection recalculates.' }, { k: 'cushionTarget', label: 'Cushion target', type: 'number' }, { k: 'variableBudget', label: 'Monthly budget for food and gas', type: 'number' }, { k: 'pd', label: 'Paydays', placeholder: '15, 30' }, { k: 'credit', label: 'Moved but not yet matched to a box', type: 'number' }], vals,
      v => { const o = Object.assign({}, Store.get('meta:money', {}), { surplus: v.surplus || 0, cushionTarget: v.cushionTarget || 0, variableBudget: v.variableBudget || 0, paydays: String(v.pd).split(/[^0-9]+/).filter(Boolean).map(Number) }); if (!o.paydays.length) o.paydays = [15, 30]; Store.set('meta:gridCredit', v.credit || 0, true); Store.set('meta:money', o); });
  },
  rules() {
    Sheet.form('Rules and low-day list', [{ k: 'rule', label: 'Approval rule', type: 'textarea' }, { k: 'low', label: 'Low-day protocol, one line each', type: 'textarea' }, { k: 'quotes', label: 'Widget phrases, one line each', type: 'textarea' }, { k: 'quests', label: 'Side quests, one line each', type: 'textarea', hint: 'Small optional things for low and free days. Leave empty for the built-in list.' }], { quests: (Store.get('meta:quests', []) || []).join('\n'), rule: Store.get('meta:firmRule', ''), low: (Store.get('meta:lowday', []) || []).join('\n'), quotes: (Store.get('meta:quotes', []) || []).join('\n') },
      v => { Store.set('meta:quests', v.quests.split('\n').map(x => x.trim()).filter(Boolean), true); Store.set('meta:firmRule', v.rule, true); Store.set('meta:quotes', v.quotes.split('\n').map(x => x.trim()).filter(Boolean), true); Store.set('meta:lowday', v.low.split('\n').map(x => x.trim()).filter(Boolean)); });
  },
  sync() {
    const c = Sync.cfg() || { branch: 'main' };
    Sheet.form('Connect private sync', [{ k: 'owner', label: 'GitHub user name' }, { k: 'repo', label: 'Private repository name', placeholder: 'summit-data' }, { k: 'branch', label: 'Branch' }, { k: 'token', label: 'Access token', type: 'password', hint: 'A fine-grained token limited to that one repository, with Contents set to read and write. It is stored only on this device.' }], c,
      v => { if (!v.owner || !v.repo || !v.token) { toast('User name, repository and token are all needed.'); return; } Sync.setCfg({ owner: v.owner, repo: v.repo, branch: v.branch || 'main', token: v.token }); toast('Connecting…'); Sync.run().then(() => { toast(Sync.state.status === 'ok' ? 'Synced.' : 'Sync failed: ' + Sync.state.error); render('nav'); }); });
  }
};

/* ---------- actions ---------- */
const Actions = {
  closeSheet() { Sheet.close(); },
  settings() { settingsSheet(); },
  tab(el) { if (el.dataset.tab === 'today' && UI.tab === 'today') UI.date = D.today(); go(el.dataset.tab); },
  backToday() { UI.date = D.today(); render('nav'); },
  theme(el) { try { localStorage.setItem('summit.theme', el.dataset.v); } catch (e) { /* not saved */ } applyTheme(); settingsSheet(); },
  gotoGoal(el) { const id = el.dataset.id, b = goalSheet(id); if (b) Sheet.open(b.title, b.body, { base: () => goalSheet(id), noFocus: true }); },
  doneNow(el) {
    const card = el.closest('.now'), id = el.dataset.id, d = el.dataset.date, v = Number(el.dataset.v) || 1, f = P.focus(d, id), mins = f ? P.focusCredit(f) : 0;
    if (card) card.classList.add('pop');
    setTimeout(() => { if (f) Store.set('focus:now', null, true); complete(id, d, v, mins); }, card ? 180 : 0);
  },
  focusStart(el) { Store.set('focus:now', { id: el.dataset.id, date: el.dataset.date, start: Date.now(), mins: Number(el.dataset.mins) || 25 }); Sync.run(); },
  focusStop() { Store.del('focus:now'); toast('Timer stopped. Nothing was logged.'); },
  logHours(el) { const k = 'h:' + el.dataset.date + ':h-study', v = (Number(Store.get(k, 0)) || 0) + Number(el.dataset.h); Sheet.close(); Store.set(k, v); toast(num(P.weekSum('h-study', D.monday(el.dataset.date))) + ' study hours this week.'); },
  pickDay(el) { UI.pdate = el.dataset.date; render('nav'); },
  quickAdd() {
    const d = UI.tab === 'today' ? UI.date : D.today(), b = (act, attrs, ic, name) => '<button class="mtile" data-act="' + act + '" ' + attrs + '><i>' + icon(ic) + '</i><b>' + name + '</b></button>';
    Sheet.open('Add', '<div class="menu">' + b('quickSpend', 'data-date="' + d + '"', 'receipt', 'Spending') + b('moveMoney', '', 'coins', 'Money move') + b('addLedger', 'data-kind="approval" data-date="' + d + '"', 'check', 'Approval line') + b('addLedger', 'data-kind="report" data-date="' + d + '"', 'reflect', 'Ledger entry') + b('addTask', 'data-date="' + d + '"', 'plus', 'Task') + b('logBalance', '', 'card', 'Card balance') + '</div>', { noFocus: true });
  },
  showSpend(el) {
    const d = el.dataset.date, list = M.spendOn(d);
    Sheet.open('Spent on ' + D.fmt(d, { month: 'short', day: 'numeric' }), '<ul class="plain">' + list.map(s => '<li data-act="editSpend" data-key="' + esc(s.key) + '" role="button" tabindex="0"><div><b>' + esc(s.cat || 'Other') + '</b><small>' + esc(s.note || '') + '</small></div><span>' + money(s.amt) + '</span></li>').join('') + '</ul><div class="btnrow"><button class="btn" data-act="addSpend" data-date="' + d + '">' + icon('plus') + ' Log spending</button></div>', { noFocus: true });
  },
  gotoDay(el) { UI.date = el.dataset.date; go('today'); },
  gotoWeek(el) { UI.pdate = el.dataset.date; UI.planner = 'week'; go('planner'); },
  areaFilter(el) { UI.area = el.dataset.id; render('nav'); },
  plannerView(el) { UI.planner = el.dataset.v; render('nav'); },
  plannerMonth(el) { const ym = D.addMonths(UI.pdate.slice(0, 7), Number(el.dataset.d)); UI.pdate = ym + '-01'; render('nav'); },
  plannerWeek(el) { UI.pdate = D.add(UI.pdate, 7 * Number(el.dataset.d)); render('nav'); },
  habitWeek(el) { UI.hdate = D.add(UI.hdate, 7 * Number(el.dataset.d)); render('nav'); },
  todayNav(el) { UI.date = D.add(UI.date, Number(el.dataset.d)); render('nav'); },
  reflectView(el) { UI.reflect = el.dataset.v; render('nav'); },
  reflectNav(el) { UI.rdate = D.add(UI.rdate, 7 * Number(el.dataset.d)); render('nav'); },
  reflectGoto(el) { UI.rdate = el.dataset.date; UI.reflect = 'week'; render('nav'); window.scrollTo(0, 0); },
  energy(el) { Store.set('energy:' + UI.date, el.dataset.v === 'low' ? 'low' : null); },
  toggleTask(el) {
    const id = el.dataset.id, d = el.dataset.date, t = Store.get('task:' + id) || {}, v = P.done(d, id), low = P.energy(d) === 'low' && t.low;
    if (v === 0) complete(id, d, low ? 0.5 : 1); else Store.set('done:' + d + ':' + id, v < 1 ? 1 : null);
  },
  lowTask(el) { Store.set('done:' + el.dataset.date + ':' + el.dataset.id, 0.5); toast('Low-energy version counted. The streak holds.'); },
  addTask(el) { Forms.task(null, el.dataset.date); },
  editTask(el) { Forms.task(el.dataset.id); },
  habitToggle(el) { const k = 'h:' + el.dataset.date + ':' + el.dataset.id; Store.set(k, Store.get(k) ? null : 1); },
  habitStep(el) { const k = 'h:' + el.dataset.date + ':' + el.dataset.id, v = Math.max(0, (Number(Store.get(k, 0)) || 0) + Number(el.dataset.d)); Store.set(k, v || null); },
  habitNum(el) {
    const h = Store.get('habit:' + el.dataset.id, {}), k = 'h:' + el.dataset.date + ':' + el.dataset.id;
    Sheet.form(h.name + ' · ' + D.fmt(el.dataset.date), [{ k: 'v', label: h.unit === 'h' ? 'Hours' : 'How many', type: 'number' }], { v: Store.get(k, '') }, v => Store.set(k, v.v > 0 ? v.v : null));
  },
  addHabit() { Forms.habit(); }, editHabit(el) { Forms.habit(el.dataset.id); },
  addArea() { Forms.area(); }, editArea(el) { Forms.area(el.dataset.id); },
  areaScore(el) { const a = Store.get('area:' + el.dataset.id); if (a) Store.set('area:' + el.dataset.id, Object.assign({}, a, { score: clamp((a.score || 0) + Number(el.dataset.d), 0, 10) })); },
  addGoal() { Forms.goal(); }, editGoal(el) { Forms.goal(el.dataset.id); },
  goalStep(el) { const g = Store.get('goal:' + el.dataset.id); if (g) Store.set('goal:' + el.dataset.id, Object.assign({}, g, { progress: clamp((Number(g.progress) || 0) + Number(el.dataset.d), 0, 100) })); },
  editCycle(el) { Forms.cycle(el.dataset.id); },
  addMs(el) { Forms.ms(null, el.dataset.date); }, editMs(el) { Forms.ms(el.dataset.id); },
  toggleMs(el) { const m = Store.get('ms:' + el.dataset.id); if (m) Store.set('ms:' + el.dataset.id, Object.assign({}, m, { done: !m.done })); },
  moveMoney() { Forms.move(); },
  logBalance() { Forms.balance(); },
  addDebt() { Forms.debt(); }, editDebt(el) { Forms.debt(el.dataset.id); },
  addBudget() { Forms.budget(); }, editBudget(el) { Forms.budget(el.dataset.id); },
  useSurplus() { const m = Store.get('meta:money', {}); Store.set('meta:money', Object.assign({}, m, { surplus: M.budget().surplus })); toast('Surplus updated. Projections recalculated.'); },
  addSpend(el) { Forms.spend(null, el.dataset.date || D.today()); }, editSpend(el) { Forms.spend(el.dataset.key); },
  addLedger(el) { Forms.ledger(null, el.dataset.kind, el.dataset.date); }, editLedger(el) { Forms.ledger(el.dataset.id); },
  phaseUp(el) { const k = 'phase:' + el.dataset.id; Store.set(k, (Store.get(k, 0) || 0) + 1); toast('Exit test passed. Next phase.'); },
  phaseDown(el) { const k = 'phase:' + el.dataset.id; Store.set(k, Math.max(0, (Store.get(k, 0) || 0) - 1)); },
  toggleUnit(el) { const k = 'unit:' + el.dataset.course + ':' + el.dataset.i; Store.set(k, Store.get(k) ? null : D.today()); },
  setStage(el) { const k = 'stage:' + el.dataset.id, i = Number(el.dataset.i), cur = Store.get(k, 0) || 0; Store.set(k, cur === i + 1 ? i : i + 1); },
  leashLevel(el) { const L = leash(), n = clamp(L.level + Number(el.dataset.d), 1, Math.max(1, L.levels.length)); if (n !== L.level) { Store.set('meta:leash', Object.assign({}, Store.get('meta:leash', {}), { level: n })); toast('Leash level ' + n + '.'); } },
  openGrid() {
    const crossed = M.boxes(); let cells = '';
    for (let n = 1; n <= M.GRID_N; n++) cells += '<button class="' + (crossed[n] ? 'x' : '') + '" data-act="toggleBox" data-n="' + n + '" aria-pressed="' + !!crossed[n] + '">' + n + '</button>';
    Sheet.open('The 365 grid', '<p class="fine" id="gridstat">' + money(M.crossedValue()) + ' of ' + money(M.gridTotal()) + ' crossed off. Tap a box to cross it off or put it back.</p><div class="biggrid">' + cells + '</div>', { wide: true, noFocus: true });
  },
  toggleBox(el) {
    const k = 'box:' + el.dataset.n, on = !!Store.get(k);
    Store.set(k, on ? null : D.today()); el.classList.toggle('x', !on); el.setAttribute('aria-pressed', String(!on));
    const s = document.getElementById('gridstat'); if (s) s.textContent = money(M.crossedValue()) + ' of ' + money(M.gridTotal()) + ' crossed off. Tap a box to cross it off or put it back.';
  },
  editProfile() { Forms.profile(); }, editMoney() { Forms.money(); }, editRules() { Forms.rules(); },
  syncSetup() { Forms.sync(); },
  syncNow() { toast('Syncing…'); Sync.run().then(() => { toast(Sync.state.status === 'ok' ? 'Synced.' : 'Sync failed: ' + Sync.state.error); settingsSheet(); }); },
  syncOff() { Sync.setCfg(null); toast('Sync disconnected. Data stays on this device.'); settingsSheet(); },
  syncTap() { if (Sync.cfg()) Actions.syncNow(); else settingsSheet(); },
  widgetSetup() {
    const c = Sync.cfg();
    if (!c) { toast('Connect sync first. The widget reads your private repository.'); return; }
    /* load the script now so the copy button can write to the clipboard inside the tap itself */
    fetch('widget.js').then(r => r.ok ? r.text() : '').then(t => { widgetCode = t.replace('__OWNER__', c.owner).replace('__REPO__', c.repo).replace('__BRANCH__', c.branch || 'main').replace('__APP_URL__', location.origin + location.pathname + '#today'); }).catch(() => { widgetCode = ''; });
    Sheet.open('Home Screen widget', '<p class="fine">Shows your next task, today\'s progress, your streak and study hours. It reads your private repository directly, so it is right even before you open the app.</p>' +
      '<ol class="steps"><li>Install the free <b>Scriptable</b> app from the App Store.</li>' +
      '<li>Tap <b>Copy widget script</b> below. In Scriptable tap +, paste, and name it Summit.</li>' +
      '<li>Tap the play button once. It asks for your token: come back here, tap <b>Copy token</b>, and paste it.</li>' +
      '<li>On the Home Screen, hold an empty spot, tap +, choose Scriptable and a size. Then hold the new widget, tap Edit Widget and pick Summit as the script.</li></ol>' +
      '<div class="btnrow"><button class="btn primary" data-act="copyWidget">Copy widget script</button><button class="btn" data-act="copyToken">Copy token</button></div>' +
      '<p class="fine">The token stays in the iPhone Keychain, not in the script. The widget refreshes about every 15 minutes; iOS decides the exact moment.</p>' +
      '<details class="more"><summary>Make a tap open this app, not Safari</summary><p class="fine">iOS has no official way to do this. One trick through the Shortcuts app works on some iOS versions. Test it before you switch.</p>' +
      '<ol class="steps"><li>Tap <b>Copy app link</b> below. In the Shortcuts app tap +, add the action <b>Open URLs</b> and paste the link into it.</li>' +
      '<li>Name the shortcut <b>Open Summit</b>, exactly like that.</li>' +
      '<li>Run it once from Shortcuts. If this app opens, go on. If Safari opens or says the address is invalid, your iPhone does not allow it: stop here and keep the normal script.</li>' +
      '<li>Tap <b>Copy script that opens the app</b> and paste it over the Summit script in Scriptable.</li></ol>' +
      '<div class="btnrow"><button class="btn" data-act="copyAppLink">Copy app link</button><button class="btn" data-act="copyWidget" data-open="Open Summit">Copy script that opens the app</button></div>' +
      '<p class="fine">A tap then passes through Shortcuts for a moment and lands on Today.</p></details>', { noFocus: true });
  },
  copyWidget(el) { if (!widgetCode) { toast('Still loading the script. Tap again in a second.'); return; } copyText(widgetCode.replace("'__OPEN_WITH__'", "'" + ((el && el.dataset.open) || '') + "'"), 'Widget script copied. Paste it into Scriptable.'); },
  copyAppLink() { copyText('webapp://' + location.host + location.pathname.replace(/index\.html$/, ''), 'App link copied. Paste it into the Open URLs action.'); },
  copyToken() { const c = Sync.cfg(); if (c && c.token) copyText(c.token, 'Token copied. Paste it into Scriptable.'); },
  pushSetup() {
    const on = Push.on();
    Sheet.open('Nudges', '<p class="fine">Push notifications that do not give up. They read your plan, so they know what is still open.</p>' +
      '<ul class="rules"><li>A morning brief with the first move of the day.</li><li>A heads-up before each timed block.</li><li>A follow-up when a block slips, and a last call an hour later.</li><li>A streak rescue before midnight, twice.</li><li>A different tone after days of silence.</li><li>"Day closed" when you finish everything.</li></ul>' +
      '<p class="status ' + (on ? 'good' : 'warn') + '">' + icon(on ? 'check' : 'bell') + (on ? 'On for this device' : 'Off for this device') + '</p>' +
      '<div class="btnrow">' + (on ? '<button class="btn danger" data-act="pushOff">Turn off on this device</button>' : '<button class="btn primary big" data-act="pushOn">Turn on nudges</button>') + '</div>' +
      '<p class="fine">On an iPhone this only works in the app opened from its Home Screen icon. They arrive within about 20 minutes of the moment, from 6 am to 1 am.</p>', { noFocus: true });
  },
  pushOn() {
    if (!Push.supported()) { toast('Open Summit from its Home Screen icon. Notifications only work in the installed app.'); return; }
    if (!Sync.cfg()) { toast('Connect sync first. The sender reads your private repository.'); return; }
    const key = Push.key();
    if (!key) { toast('The notification key has not arrived yet. Sync once, then try again.'); Sync.run(); return; }
    let asked;
    try { asked = Notification.requestPermission(); } catch (e) { toast('This browser cannot ask for notifications.'); return; }
    Promise.resolve(asked).then(p => {
      if (p !== 'granted') { toast('Notifications are blocked. Allow them for Summit in the iPhone Settings app.'); return null; }
      return navigator.serviceWorker.ready.then(reg => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Push.bytes(key) })).then(sub => {
        Store.set('push:' + Push.id(), { sub: sub.toJSON(), device: (navigator.platform || 'device'), added: new Date().toISOString() });
        Sync.run(); toast('Nudges are on.'); Actions.pushSetup();
      });
    }).catch(e => toast('Could not turn on nudges: ' + ((e && e.message) || e)));
  },
  pushOff() {
    const done = () => { Store.del('push:' + Push.id()); Sync.run(); toast('Nudges are off on this device.'); Actions.pushSetup(); };
    if (!Push.supported()) { done(); return; }
    navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => sub ? sub.unsubscribe() : null).then(done, done);
  },
  exportData() { download('summit-backup-' + D.today() + '.json', JSON.stringify({ format: 'summit-backup', saved: new Date().toISOString(), kv: Store.all() })); }
};
Object.assign(Actions, GameActions);
const Changes = {
  top3(el) { const k = 'top3:' + UI.date, a = (Store.get(k, ['', '', '']) || []).slice(); a[Number(el.dataset.i)] = el.value.trim(); Store.set(k, a, true); Sync.soon(); },
  saveReview(el) { const k = el.dataset.key, o = Object.assign({}, Store.get(k, {})); o[el.dataset.k] = el.type === 'range' ? Number(el.value) : el.value; Store.set(k, o, true); Sync.soon(); },
  planFile(el) { const f = el.files && el.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { Sheet.close(); loadPlanText(String(r.result)); }; r.readAsText(f); }
};

/* ---------- events and startup ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const f = Actions[el.dataset.act]; if (!f) return;
  if (el.tagName !== 'A') e.preventDefault();
  f(el, e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('sheet').hidden) { Sheet.close(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role=button][data-act]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
document.addEventListener('change', e => { const el = e.target.closest('[data-chg]'); if (el && Changes[el.dataset.chg]) Changes[el.dataset.chg](el); });
document.addEventListener('focusout', () => { if (pendingRender) setTimeout(() => { if (!typing()) { pendingRender = false; render('nav'); } }, 50); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (Views[h] && h !== UI.tab) go(h); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (UI.date !== D.today() && UI._day !== D.today()) { UI.date = D.today(); } UI._day = D.today(); Sync.run(); render('nav'); } else if (Sync.cfg()) Sync.run(); });
Store.on(why => { if (why === 'sync') { if (UI.tab === 'more' && Store.hasPlan()) render('nav'); return; } render(why); Sheet.refresh(); xpCheck(why); if (why === 'set') Sync.soon(); });
try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) { /* older browsers */ }

setInterval(() => {
  const el = document.getElementById('cd'), line = document.getElementById('cdline');
  if (el) { el.textContent = cdText(); if (line) line.classList.toggle('urgent', line.dataset.safe !== '1' && dayLeft() < 3 * 3600); }
  const fx = document.getElementById('fx'), card = document.getElementById('fxcard');
  if (fx && card && !card.classList.contains('over')) {
    const f = P.focus(D.today());
    if (f) {
      const left = P.focusLeft(f);
      if (left) { fx.textContent = fxText(left); const bar = document.getElementById('fxbar'); if (bar) bar.style.setProperty('--p', Math.min(100, 100 - left / (f.mins * 60) * 100).toFixed(1)); }
      else { render('nav'); toast('Block done. Tap Done to bank it.'); try { if (navigator.vibrate) navigator.vibrate([60, 40, 60]); } catch (e) { /* no haptics here */ } }
    }
  }
  if (UI._day && D.today() !== UI._day) { if (UI.date === UI._day) UI.date = D.today(); UI._day = D.today(); if (Store.hasPlan() && !typing()) render('nav'); }
}, 1000);

(function start() {
  applyTheme();
  const navBtn = t => `<button data-act="tab" data-tab="${t[0]}">${icon(t[0])}<span>${t[1]}</span></button>`;
  document.getElementById('nav').innerHTML = '<i class="navglow" aria-hidden="true"></i>' + TABS.map(navBtn).join('');
  document.getElementById('fab').innerHTML = icon('plus');
  const h = location.hash.slice(1); if (Views[h]) UI.tab = h;
  UI._day = D.today();
  render('nav'); xpCheck('start'); FX.count(document.getElementById('view'));
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  /* on a development machine: a real plan if one is served at /private/, otherwise the demo plan in dev/ */
  if (!Store.hasPlan() && local) fetch('/private/plan.json').then(r => r.ok ? r : fetch('dev/sample-plan.json')).then(r => r.ok ? r.text() : null).then(t => { if (t) loadPlanText(t); }).catch(() => { /* no local plan file */ });
  if (Sync.cfg()) Sync.run();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || local)) navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
})();

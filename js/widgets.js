'use strict';
/* Summit: shared state, goal progress and the goal widgets. */

/* pages that are opened from a tab and light that tab up in the bar */
const PARENT = { level: 'today', journal: 'today' };
const UI = { tab: 'today', date: D.today(), planner: 'week', pdate: D.today(), hdate: D.today(), area: 'all', reflect: 'week', rdate: D.today() };
const GROUPS = { firm: 'Firm', study: 'Study', money: 'Money', body: 'Body', life: 'Life' };
const TABS = [['today', 'Today'], ['goals', 'Goals'], ['money', 'Money'], ['planner', 'Plan'], ['more', 'More']];

const goals = () => Store.list('goal:');
const areas = () => Store.list('area:');
const areaName = id => { const a = Store.get('area:' + id); return a ? a.name : ''; };
const priGoals = () => goals().filter(g => g.priority > 0).sort((a, b) => a.priority - b.priority);
const attackDebts = () => Store.list('debt:').filter(d => d.attack).sort((a, b) => a.order - b.order);
const leash = () => Object.assign({ level: 1, levels: [] }, Store.get('meta:leash', {}));

function routeProgress(date) {
  const c = P.cycleFor(date);
  if (!c) { const cs = P.cycles(); return cs.length && date > cs[cs.length - 1].end ? 4 : 0; }
  if (c.n === 0) return 0.04;
  if (date > c.end) return c.n;
  return (c.n - 1) + clamp(P.weekIn(c, date) / P.cycleWeeks(c), 0.05, 1);
}

function leashVerdict(date) {
  const L = leash(), mon = D.monday(date), study = P.weekSum('h-study', mon), game = P.weekSum('h-game', mon);
  const block = P.tasksOn(date).filter(t => t.group === 'study' || (L.level >= 2 && t.group === 'firm'));
  const left = block.filter(t => !(P.done(date, t.id) > 0));
  const why = [];
  if (left.length) why.push(left.length === 1 ? 'Still open today: ' + left[0].title + '.' : left.length + ' of today\'s blocks are still open.');
  if (L.level >= 2 && game >= study) why.push('Gaming (' + num(game) + ' h) has caught up with study (' + num(study) + ' h) this week.');
  return { ok: !why.length, why, study, game, level: L.level };
}

function goalProgress(g) {
  const t = D.today(), mon = D.monday(t), pr = P.profile();
  switch (g.widget) {
    case 'snowball': {
      const d = attackDebts()[0]; if (!d) return { pct: 0, label: '' };
      const act = M.actualBalances(d.id), now = act.length ? act[act.length - 1].value : d.balance;
      return { pct: pctOf(d.balance - now, d.balance), label: money(now) + ' left on ' + d.name };
    }
    case 'jar': { const m = M.meta(); return { pct: pctOf(M.cushionNow(), m.cushionTarget), label: money(M.cushionNow()) + ' of ' + money(m.cushionTarget) }; }
    case 'grid': return { pct: pctOf(M.crossedValue(), M.gridTotal()), label: money(M.crossedValue()) + ' of ' + money(M.gridTotal()) };
    case 'spend': {
      const ym = t.slice(0, 7), day = Number(t.slice(8)); let n = 0;
      for (let i = 1; i <= day; i++) if (P.hv(ym + '-' + String(i).padStart(2, '0'), 'h-spend')) n++;
      return { pct: pctOf(n, day), label: n + ' of ' + day + ' days logged this month' };
    }
    case 'phases': { const n = (g.phases || []).length, i = Store.get('phase:' + g.id, 0); return { pct: pctOf(i, n), label: i >= n ? 'All phases passed' : 'Phase ' + (i + 1) + ' of ' + n }; }
    case 'course': { const c = Store.get('course:' + g.course, { units: [] }), n = Store.list('unit:' + g.course + ':').length; return { pct: pctOf(n, c.units.length), label: n + ' of ' + c.units.length + ' done' }; }
    case 'hours': { const h = P.weekSum('h-study', mon), tg = pr.studyTarget || 8; return { pct: pctOf(h, tg), label: num(h) + ' of ' + tg + ' hours this week' }; }
    case 'ledger': {
      const cs = P.cycles().filter(c => c.n > 0); const start = cs.length ? cs[0].start : t;
      const weeks = Math.max(1, Math.floor(D.diff(t, D.monday(start)) / 7) + 1), set = {};
      Store.list('led:').forEach(e => { if (e.date >= start) set[D.monday(e.date)] = 1; });
      const n = Object.keys(set).length;
      return t < start ? { pct: 0, label: 'Starts ' + D.fmt(start, { month: 'short', day: 'numeric' }) } : { pct: pctOf(n, weeks), label: n + ' of ' + weeks + ' weeks with a ledger entry' };
    }
    case 'count': { const n = Store.list('led:').filter(e => e.kind === g.countKind && (g.countKind !== 'shipped' || e.explain)).length; return { pct: pctOf(n, g.target || 1), label: n + ' of ' + (g.target || 1) }; }
    case 'stages': { const n = (g.stages || []).length, i = Store.get('stage:' + g.id, 0); return { pct: pctOf(i, n), label: i + ' of ' + n + ' stages' }; }
    case 'leash': { const L = leash(); return { pct: pctOf(L.level, Math.max(L.levels.length, 1)), label: 'Level ' + L.level + ' of ' + Math.max(L.levels.length, 1) }; }
    case 'sleep': { const h = Store.get('habit:' + g.habit, {}), n = P.weekCount(g.habit, mon); return { pct: pctOf(n, h.weekTarget || 5), label: n + ' of ' + (h.weekTarget || 5) + ' nights this week' }; }
    case 'streak': {
      if (g.habit) { const h = Store.get('habit:' + g.habit, {}), n = P.weekCount(g.habit, mon); return { pct: pctOf(n, h.weekTarget || 7), label: n + ' of ' + (h.weekTarget || 7) + ' days this week' }; }
      if (g.task) { const n = P.taskStreak(g.task); return { pct: n ? 100 : 0, label: n + ' in a row' }; }
      return { pct: 0, label: '' };
    }
    default: return { pct: Number(g.progress) || 0, label: (Number(g.progress) || 0) + '%' };
  }
}

/* ---------- goal widgets ---------- */
const W = {
  grid(g) {
    const t = D.today(), crossed = M.boxes(), val = M.crossedValue(), total = M.gridTotal(), floor = M.floorTarget(t), full = M.fullTarget(t), credit = Store.get('meta:gridCredit', 0) || 0;
    let cells = '';
    for (let n = 1; n <= M.GRID_N; n++) cells += '<i' + (crossed[n] ? ' class="x"' : '') + '></i>';
    const yearFloor = M.meta().surplus * 12;
    return `<div class="w-grid">
      <div class="statrow"><div><b>${money(val)}</b><span>crossed off of ${money(total)}</span></div><div><b>${Object.keys(crossed).length}</b><span>of ${M.GRID_N} boxes</span></div></div>
      <div class="minigrid" data-act="openGrid" role="button" tabindex="0" aria-label="Open the 365 grid">${cells}</div>
      <div class="pace"><span>Floor pace today</span>${meter(pctOf(val + credit, Math.max(floor, 1)), val + credit >= floor ? 'good' : 'warn')}<span class="pace-n">${money(val + credit)} / ${money(floor)}</span></div>
      <div class="pace"><span>Full-grid pace today</span>${meter(pctOf(val + credit, Math.max(full, 1)), 's2')}<span class="pace-n">${money(val + credit)} / ${money(full)}</span></div>
      <p class="fine">Floor for the year: ${money(yearFloor)} (${pctOf(yearFloor, total)}% of the grid). Full grid: ${money(total)}.${credit ? ' ' + money(credit) + ' moved is waiting for a box that fits.' : ''}</p>
      <div class="btnrow">${g && g.bare ? '' : '<button class="btn primary" data-act="moveMoney">Log a money move</button>'}<button class="btn" data-act="openGrid">Open the grid</button></div>
    </div>`;
  },
  snowball(g) {
    const debts = attackDebts(), rows = M.project(null, 36), fullRows = M.project(M.gridTotal() / 12, 36), ym = D.today().slice(0, 7);
    const zero = (rs, id) => { const r = rs.find(x => x.bal[id] === 0); return r ? D.monthName(r.ym, true) : 'after ' + D.monthName(rs[rs.length - 1].ym, true); };
    let html = '';
    debts.forEach(d => {
      const act = M.actualBalances(d.id), now = act.length ? act[act.length - 1] : null, planRow = rows.find(r => r.ym === ym), plan = planRow ? planRow.bal[d.id] : null;
      const cur = now ? now.value : d.balance;
      html += `<div class="debt"><div class="debt-top"><b>${esc(d.name)}</b><span>${money(cur)}${now ? ' · ' + D.monthName(now.ym) + ' statement' : ' · starting balance'}</span></div>
        ${meter(pctOf(d.balance - cur, d.balance), now && plan != null && cur > plan + 1 ? 'warn' : 'good', 'paid down ' + pctOf(d.balance - cur, d.balance) + '%')}
        <p class="fine">${plan != null ? 'Plan for the end of ' + D.monthName(ym) + ': ' + money(plan) + '. ' : ''}Zero in ${zero(rows, d.id)} on the floor, ${zero(fullRows, d.id)} on the full grid.</p></div>`;
    });
    const int12 = rows.slice(0, 12).reduce((s, r) => s + r.interest, 0);
    const others = Store.list('debt:').filter(d => !d.attack);
    html += `<p class="fine">Interest on these cards over the first 12 months at the floor pace: ${money(int12)}.</p>
      <div class="btnrow"><button class="btn primary" data-act="logBalance">Log a statement balance</button><button class="btn" data-act="addDebt">Add a debt</button></div>
      <details class="more"><summary>All debts (${debts.length + others.length})</summary><ul class="plain">` +
      debts.concat(others).map(d => `<li data-act="editDebt" data-id="${esc(d.id)}" role="button" tabindex="0"><div><b>${esc(d.name)}</b>${d.attack ? chip('attack ' + d.order, 'accent') : ''}<small>${esc(d.note || '')}</small></div><span>${d.balance == null ? 'to confirm' : money(d.balance)}<small>${d.pay ? money(d.pay) + ' a month' : ''}</small></span></li>`).join('') + '</ul></details>';
    return '<div class="w-snow">' + html + '</div>';
  },
  jar(g) {
    const m = M.meta(), now = M.cushionNow(), rows = M.project(null, 24), r = rows.find(x => x.cushion >= m.cushionTarget);
    return `<div class="w-jar">${Art.jar(pctOf(now, m.cushionTarget))}<div><b class="big">${money(now)}</b><span>of ${money(m.cushionTarget)}</span>
      <p class="fine">The first ${money(m.cushionTarget)} you log goes here. ${now >= m.cushionTarget ? 'Full. Everything after this goes to the cards.' : (r ? 'Full in ' + D.monthName(r.ym, true) + ' at the floor pace.' : '')}</p>
      ${g && g.bare ? '' : '<button class="btn" data-act="moveMoney">Log a money move</button>'}</div></div>`;
  },
  spend(g) {
    const t = D.today(), ym = t.slice(0, 7), m = M.meta(), spent = M.spendMonth(ym), b = M.budget(), diff = Math.abs(b.surplus - m.surplus) > 1;
    return `<div class="w-spend"><div class="statrow"><div><b>${money(spent)}</b><span>logged in ${D.monthName(ym, true)}</span></div><div><b>${money(m.variableBudget)}</b><span>food and gas budget</span></div></div>
      ${meter(pctOf(spent, Math.max(m.variableBudget, 1)), spent > m.variableBudget ? 'crit' : 'good')}
      <p class="fine">${spent > m.variableBudget ? 'Over budget by ' + money(spent - m.variableBudget) + '. That comes out of the surplus.' : money(m.variableBudget - spent) + ' left this month.'}</p>
      <div class="btnrow">${g && g.bare ? '' : '<button class="btn primary" data-act="addSpend">Log spending</button>'}<button class="btn" data-act="addBudget">Add a budget line</button></div>
      <details class="more"><summary>Budget: ${money(b.income)} in, ${money(b.out)} out, ${money(b.surplus)} surplus</summary>
      ${diff ? `<p class="fine">The plan uses a surplus of ${money(m.surplus)}. <button class="link" data-act="useSurplus">Use ${money(b.surplus)}</button></p>` : ''}
      <ul class="plain">${b.lines.map(l => `<li data-act="editBudget" data-id="${esc(l.id)}" role="button" tabindex="0"><div><b>${esc(l.name)}</b><small>${esc(l.note || '')}</small></div><span class="${l.type === 'income' ? 'pos' : ''}">${l.type === 'income' ? '+' : ''}${money(l.amount)}</span></li>`).join('')}</ul></details></div>`;
  },
  phases(g) {
    const ph = g.phases || [], i = Store.get('phase:' + g.id, 0), cur = ph[i];
    return `<div class="w-phases">${Art.peaks(ph, i)}${cur ? `<div class="phase-now"><b>Phase ${i + 1}: ${esc(cur.name)}</b><span>Target: ${D.fmt(cur.end, { month: 'short', day: 'numeric', year: 'numeric' })}</span><p><em>Exit test.</em> ${esc(cur.exit)}</p></div>` : '<p><b>All four phases passed.</b></p>'}
      <div class="btnrow">${cur ? '<button class="btn primary" data-act="phaseUp" data-id="' + esc(g.id) + '">I passed the exit test</button>' : ''}${i > 0 ? '<button class="btn" data-act="phaseDown" data-id="' + esc(g.id) + '">Undo</button>' : ''}</div></div>`;
  },
  course(g) {
    const c = Store.get('course:' + g.course); if (!c) return '';
    const done = {}; Store.list('unit:' + g.course + ':').forEach(u => { done[Number(u.id)] = u.value; });
    const next = c.units.findIndex((_, i) => !done[i]);
    return `<div class="w-course">${Art.trail(c.units, done, g.course)}<p class="fine">${next < 0 ? 'Course complete.' : 'Next: ' + esc(c.units[next]) + '. Tap a marker when it is submitted.'}</p></div>`;
  },
  hours(g) {
    const t = D.today(), mon = D.monday(t), tg = P.profile().studyTarget || 8, h = P.weekSum('h-study', mon);
    let bars = '', sum4 = 0;
    for (let i = 7; i >= 0; i--) { const m = D.add(mon, -7 * i), v = P.weekSum('h-study', m); if (i < 4) sum4 += v; bars += `<i class="${v >= tg ? 'hit' : ''}" style="height:${clamp(v / (tg * 1.5) * 100, 4, 100)}%" data-tip="Week of ${D.fmt(m, { month: 'short', day: 'numeric' })}: ${num(v)} h"></i>`; }
    return `<div class="w-hours"><div class="statrow"><div><b>${num(h)} h</b><span>this week, target ${tg}</span></div><div><b>${num(sum4 / 4)} h</b><span>four-week average</span></div></div>
      ${meter(pctOf(h, tg), h >= tg ? 'good' : '')}<div class="spark" aria-hidden="true">${bars}</div>
      <p class="fine">${sum4 / 4 < 6 && D.today() >= '2027-02-01' ? 'Under 6 hours on average: cut another front, not this one.' : 'Log hours on the Today tab after each block.'}</p></div>`;
  },
  ledger(g) {
    const all = Store.list('led:').sort((a, b) => a.date < b.date ? 1 : -1), rule = Store.get('meta:firmRule', '');
    const row = e => `<li data-act="editLedger" data-id="${esc(e.id)}" role="button" tabindex="0"><div><b>${esc(e.code || 'No code name')}</b>${chip(e.kind || 'note')}<small>${esc(e.what || '')}</small></div><span>${D.fmt(e.date, { month: 'short', day: 'numeric' })}</span></li>`;
    return `<div class="w-ledger"><blockquote>${esc(rule)}</blockquote>
      <div class="statrow"><div><b>${all.length}</b><span>ledger entries</span></div><div><b>${all.filter(e => e.kind === 'approval').length}</b><span>approvals with their line</span></div></div>
      <ul class="plain">${all.slice(0, 4).map(row).join('') || '<li class="empty">Nothing logged yet. Code names only, never a client or matter name.</li>'}</ul>
      ${all.length > 4 ? '<details class="more"><summary>All entries (' + all.length + ')</summary><ul class="plain">' + all.slice(4).map(row).join('') + '</ul></details>' : ''}
      <div class="btnrow"><button class="btn primary" data-act="addLedger" data-kind="approval">Add an approval line</button><button class="btn" data-act="addLedger" data-kind="report">Add an entry</button></div></div>`;
  },
  count(g) {
    const list = Store.list('led:').filter(e => e.kind === g.countKind && (g.countKind !== 'shipped' || e.explain)), tg = g.target || 1;
    let pips = ''; for (let i = 0; i < tg; i++) pips += '<i class="' + (i < list.length ? 'on' : '') + '">' + (i < list.length ? icon('flag') : '') + '</i>';
    return `<div class="w-count"><div class="pips">${pips}</div><ul class="plain">${list.map(e => `<li data-act="editLedger" data-id="${esc(e.id)}" role="button" tabindex="0"><div><b>${esc(e.code || '')}</b><small>${esc(e.what || '')}</small></div><span>${D.fmt(e.date, { month: 'short', day: 'numeric' })}</span></li>`).join('')}</ul>
      <button class="btn" data-act="addLedger" data-kind="${esc(g.countKind)}">Add one</button></div>`;
  },
  stages(g) {
    const st = g.stages || [], i = Store.get('stage:' + g.id, 0);
    return '<ol class="w-stages">' + st.map((s, k) => `<li class="${k < i ? 'done' : k === i ? 'now' : ''}" data-act="setStage" data-id="${esc(g.id)}" data-i="${k}" role="button" tabindex="0"><i>${k < i ? icon('check') : k + 1}</i><span>${esc(s)}</span></li>`).join('') + '</ol><p class="fine">Tap a stage when it is done.</p>';
  },
  leash(g) {
    const L = leash(), lv = L.levels[L.level - 1] || { name: '', rules: [] }, v = leashVerdict(D.today()), mx = Math.max(v.study, v.game, 1);
    let pips = ''; L.levels.forEach((x, i) => { pips += `<i class="${i < L.level ? 'on' : ''}" data-tip="Level ${i + 1}: ${esc(x.name)} (${esc(x.weeks || '')})">${i + 1}</i>`; });
    return `<div class="w-leash"><div class="leash-top"><div class="pips num">${pips}</div><div><b>Level ${L.level}: ${esc(lv.name)}</b><span>${esc(lv.weeks || '')}</span></div></div>
      <ul class="rules">${lv.rules.map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
      <div class="vs"><span>Study</span><div class="vsbar s1"><i style="width:${v.study / mx * 100}%"></i></div><b>${num(v.study)} h</b><span>Gaming</span><div class="vsbar s2"><i style="width:${v.game / mx * 100}%"></i></div><b>${num(v.game)} h</b></div>
      <div class="btnrow"><button class="btn" data-act="leashLevel" data-d="1">Level up</button><button class="btn" data-act="leashLevel" data-d="-1">Level down</button></div></div>`;
  },
  sleep(g) {
    const h = Store.get('habit:' + g.habit, {}), mon = D.monday(D.today()), n = P.weekCount(g.habit, mon);
    return `<div class="w-sleep">${Art.gauge(n, 7, h.weekTarget || 5, 'nights on time this week')}<div><b>${P.streak(g.habit)}</b><span>nights in a row</span><p class="fine">The tick marks the target: ${h.weekTarget || 5} nights.</p></div></div>`;
  },
  streak(g) {
    const t = D.today(), mon = D.monday(t); let dots = '', n;
    if (g.habit) { n = P.streak(g.habit); for (let i = 0; i < 7; i++) { const d = D.add(mon, i); dots += `<i class="${P.hv(d, g.habit) ? 'on' : ''}${d === t ? ' today' : ''}">${'MTWTFSS'[i]}</i>`; } }
    else { n = g.task ? P.taskStreak(g.task) : 0; }
    return `<div class="w-streak"><b class="big">${n}</b><span>${g.habit ? 'days in a row' : 'in a row'}</span>${dots ? '<div class="dots">' + dots + '</div>' : ''}</div>`;
  }
};


'use strict';
/* Summit: the main screens. One next action at a time; everything else is one tap away. */

const Views = {};
const backBtn = () => `<button class="iconbtn back" data-act="tab" data-tab="more" aria-label="Back to More">${icon('left')}</button>`;
const fmtTime = at => { if (!at) return ''; const p = at.split(':').map(Number); return ((p[0] + 11) % 12 + 1) + (p[1] ? ':' + String(p[1]).padStart(2, '0') : '') + (p[0] < 12 ? ' am' : ' pm'); };

/* time left until the day ends at midnight, as h:mm:ss */
function dayLeft() { const n = new Date(), end = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1); return Math.max(0, Math.floor((end - n) / 1000)); }
function cdText() { const s = dayLeft(); return Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
function countdownLine(openN, touched) {
  const safe = !openN && touched, urgent = !safe && dayLeft() < 3 * 3600;
  return '<div class="cdline' + (safe ? ' safe' : '') + (urgent ? ' urgent' : '') + '" id="cdline" data-safe="' + (safe ? 1 : 0) + '">' + icon(safe ? 'check' : 'clock') + '<span>' + (safe ? 'Streak safe. Day ends in' : openN ? openN + ' open. Day ends in' : 'Check in. Day ends in') + '</span><b id="cd">' + cdText() + '</b></div>';
}
function fxText(s) { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); }
function fmtMins(m) { return m < 60 ? m + ' min' : (Math.round(m / 6) / 10) + ' h'; }
function dateNav(date, act, label) {
  return `<div class="datenav"><button class="iconbtn" data-act="${act}" data-d="-1" aria-label="Previous">${icon('left')}</button><div><b>${esc(label)}</b></div><button class="iconbtn" data-act="${act}" data-d="1" aria-label="Next">${icon('right')}</button></div>`;
}
function sortedTasks(d) {
  return P.tasksOn(d).map((t, i) => ({ t, i })).sort((a, b) => { const x = a.t.at || '99', y = b.t.at || '99'; return x < y ? -1 : x > y ? 1 : a.i - b.i; }).map(x => x.t);
}
/* days in a row on which you showed up: any action or check-in counts */
function showStreak() {
  const seen = {}, kv = Store.all();
  for (const k in kv) { if (kv[k][1] == null) continue; if (k.startsWith('done:')) seen[k.slice(5, 15)] = 1; else if (k.startsWith('h:')) seen[k.slice(2, 12)] = 1; else if (k.startsWith('sq:')) seen[k.slice(3, 13)] = 1; else if (k.startsWith('j:')) seen[k.slice(2, 12)] = 1; }
  let d = D.today(), n = 0;
  if (!seen[d]) d = D.add(d, -1);
  while (seen[d] && n < 800) { n++; d = D.add(d, -1); }
  return { n, today: !!seen[D.today()] };
}
function qRow(t, date) {
  const v = P.done(date, t.id), meta = [fmtTime(t.at), GROUPS[t.group] || ''].filter(Boolean).join(' · ');
  return `<li class="q grp-${esc(t.group || 'life')} ${v >= 1 ? 'done' : v > 0 ? 'half' : ''}">
    <button class="qcheck" data-s="t:${esc(t.id)}=${v}" data-act="toggleTask" data-id="${esc(t.id)}" data-date="${date}" aria-pressed="${v > 0}" aria-label="${esc(t.title)}">${v >= 1 ? icon('check') : v > 0 ? '½' : ''}</button>
    <div class="q-main" data-act="editTask" data-id="${esc(t.id)}" role="button" tabindex="0"><span>${esc(t.title)}</span><small>${esc(meta)}</small></div></li>`;
}
function tasksBlock(date) {
  const ts = sortedTasks(date);
  return ts.length ? '<ul class="queue">' + ts.map(t => qRow(t, date)).join('') + '</ul>' : '<p class="empty">Nothing scheduled. A free day is part of the plan.</p>';
}

/* ---------- Today ---------- */
Views.today = () => {
  const d = UI.date, t = D.today(), low = P.energy(d) === 'low', ts = sortedTasks(d), st = showStreak();
  const open = ts.filter(x => !(P.done(d, x.id) > 0)), done = ts.filter(x => P.done(d, x.id) > 0), now = open[0];
  const hs = Store.list('habit:'), checks = hs.filter(h => h.kind !== 'num'), nums = hs.filter(h => h.kind === 'num');
  const v = leashVerdict(d), spent = M.spendOn(d).reduce((s, x) => s + (Number(x.amt) || 0), 0);
  const dd = D.parse(d), title = d === t ? 'Today' : d === D.add(t, 1) ? 'Tomorrow' : d === D.add(t, -1) ? 'Yesterday' : D.fmt(d, { weekday: 'long' });
  const doneN = done.reduce((s, x) => s + P.done(d, x.id), 0);
  let hero;
  if (!ts.length) hero = `<section class="now free"><p class="now-tag">Free day</p><h2>Nothing scheduled.</h2><p class="now-note">Check in below and rest. That is the plan.</p></section>`;
  else if (!now) hero = `<section class="now closed" data-s="now=closed"><p class="now-tag">Day closed</p><h2>${ts.length} of ${ts.length}. Done.</h2><p class="now-note">${st.n > 1 ? st.n + ' days in a row. ' : ''}Log your hours, then stop.</p></section>`;
  else if (d === t && P.focus(d, now.id)) {
    const f = P.focus(d, now.id), left = P.focusLeft(f), useLow = low && now.low, ends = new Date(f.start + f.mins * 60000), credit = P.focusCredit(f);
    hero = `<section class="now running ${left ? '' : 'over'} grp-${esc(now.group || 'life')}" id="fxcard">
      <div class="now-top"><p class="now-tag"><i></i>${left ? 'In block · ends ' + fmtTime(ends.getHours() + ':' + ends.getMinutes()) : 'Block done'}</p></div>
      <h2>${esc(useLow ? now.low : now.title)}</h2>
      <div class="fx"><b id="fx">${left ? fxText(left) : 'Time.'}</b><div class="fxbar"><i id="fxbar" style="--p:${Math.min(100, 100 - left / (f.mins * 60) * 100).toFixed(1)}"></i></div></div>
      <div class="now-actions"><button class="btn big" data-act="doneNow" data-id="${esc(now.id)}" data-date="${d}" data-v="${useLow ? 0.5 : 1}">${icon('check')} ${left ? 'Finish' : 'Done' + (credit ? ' · ' + fmtMins(credit) : '')}</button>
        <button class="btn big quiet" data-act="focusStop">${left ? 'Cancel' : 'Discard'}</button></div>
      <p class="now-alt">${left ? 'Finishing early banks the time you did.' : 'The block is over. Tap Done to bank it.'}</p></section>`;
  }
  else {
    const useLow = low && now.low, mins = P.blockMins(now), block = !!(now.mins || now.link === 'study'), live = d === t;
    const doneBtn = cls => `<button class="btn big ${cls}" data-act="doneNow" data-id="${esc(now.id)}" data-date="${d}" data-v="${useLow ? 0.5 : 1}">${icon('check')} Done</button>`;
    const startBtn = cls => `<button class="btn big ${cls}" data-act="focusStart" data-id="${esc(now.id)}" data-date="${d}" data-mins="${mins}">${icon('play')} ${cls ? fmtMins(mins) : 'Start · ' + fmtMins(mins)}</button>`;
    hero = `<section class="now grp-${esc(now.group || 'life')}" data-s="now=${esc(now.id)}">
      <div class="now-top"><p class="now-tag"><i></i>${esc(GROUPS[now.group] || 'Next')}${now.at ? ' · ' + fmtTime(now.at) : ''}${open.length > 1 ? ' · ' + open.length + ' left' : ' · last one'}</p>
        <button class="iconbtn sm" data-act="editTask" data-id="${esc(now.id)}" aria-label="Edit">${icon('edit')}</button></div>
      <h2>${esc(useLow ? now.low : now.title)}</h2>
      ${useLow ? '<p class="now-note">Low-energy version. It keeps the streak and counts half.</p>' : now.note ? '<p class="now-note">' + esc(now.note) + '</p>' : ''}
      <div class="now-actions">${!live ? doneBtn('') : block ? startBtn('') + doneBtn('quiet') : doneBtn('') + startBtn('quiet')}</div>
      ${now.low && !low ? '<button class="now-alt tap" data-act="doneNow" data-id="' + esc(now.id) + '" data-date="' + d + '" data-v="0.5"><b>Short version instead</b> ' + esc(now.low) + '</button>' : ''}</section>`;
  }
  return `<header class="t-head"><div><p class="eyebrow">${esc(P.label(d) || D.fmt(d, { month: 'long', year: 'numeric' }))}</p><h1>${title}</h1><p class="t-sub">${D.fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}</p></div>
    <div class="t-tools"><span class="pill streak ${st.today ? 'lit' : ''}" data-tip="Days in a row you showed up">${icon('flame')}<b>${st.n}</b></span>
      <button class="pill lowbtn ${low ? 'on' : ''}" data-act="energy" data-v="${low ? 'normal' : 'low'}" aria-pressed="${low}">${icon('battery')}<span>Low day</span></button></div></header>
  ${xpLine()}
  <div class="daybar"><button class="iconbtn sm" data-act="todayNav" data-d="-1" aria-label="Previous day">${icon('left')}</button>
    <div class="segs" role="img" aria-label="${num(doneN)} of ${ts.length} done">${ts.length ? ts.map((x, i) => { const dv = P.done(d, x.id); return '<i data-s="seg:' + i + '=' + dv + '" class="' + (dv >= 1 ? 'on' : dv > 0 ? 'half' : '') + '"></i>'; }).join('') : '<i class="rest"></i>'}</div>
    <b class="daycount">${ts.length ? num(doneN) + '/' + ts.length : 'free'}</b>
    <button class="iconbtn sm" data-act="todayNav" data-d="1" aria-label="Next day">${icon('right')}</button></div>
  ${d !== t ? '<button class="link center" data-act="backToday">Back to today</button>' : ''}
  ${hero}
  ${d === t ? countdownLine(open.length, st.today) : ''}
  ${questCard(d, low, ts)}
  ${open.length > 1 ? '<section><h4 class="lbl">Up next</h4><ul class="queue">' + open.slice(1).map(x => qRow(x, d)).join('') + '</ul></section>' : ''}
  ${done.length ? '<details class="donebox"><summary>Done · ' + done.length + '</summary><ul class="queue">' + done.map(x => qRow(x, d)).join('') + '</ul></details>' : ''}
  <section><h4 class="lbl">Check in</h4><div class="checkin">${checks.map(h => { const on = !!P.hv(d, h.id); return `<button class="ci ${on ? 'on' : ''}" data-s="h:${esc(h.id)}=${on ? 1 : 0}" data-act="habitToggle" data-id="${esc(h.id)}" data-date="${d}" aria-pressed="${on}" aria-label="${esc(h.name)}" data-tip="${esc(h.name)}"><i>${icon(on ? 'check' : (h.icon || 'check'))}</i><span>${esc(h.short || h.name)}</span></button>`; }).join('')}</div></section>
  <section class="hours">${nums.map(h => { const step = h.unit === 'h' ? 0.5 : 1; return `<div class="hour"><span>${esc(h.short || h.name)}</span><b>${num(P.hv(d, h.id))}<small>${h.unit ? esc(h.unit) : ''}</small></b>
      <div class="pm"><button data-act="habitStep" data-id="${esc(h.id)}" data-date="${d}" data-d="-${step}" aria-label="Less ${esc(h.name)}">−</button><button data-act="habitStep" data-id="${esc(h.id)}" data-date="${d}" data-d="${step}" aria-label="More ${esc(h.name)}">+</button></div></div>`; }).join('')}</section>
  ${journalLine(d)}
  <div class="playline ${v.ok ? 'ok' : 'no'}"><span class="status ${v.ok ? 'good' : 'crit'}">${icon(v.ok ? 'check' : 'x')}${v.ok ? 'Clear to play' : 'Not yet'}</span><small>${v.ok ? 'Study ' + num(v.study) + ' h · play ' + num(v.game) + ' h this week' : esc(v.why[0])}</small></div>
  ${spent ? '<button class="spentline" data-act="showSpend" data-date="' + d + '"><span>Spent</span><b>' + money(spent) + '</b></button>' : ''}`;
};

/* ---------- Goals ---------- */
function goalSheet(id) {
  const g0 = Store.get('goal:' + id); if (!g0) return null;
  const g = Object.assign({ id }, g0), p = goalProgress(g);
  return { title: g.title, body: `<div class="gs-top">${g.priority ? '<span class="badge">Priority ' + g.priority + '</span>' : ''}<span class="role">${esc(areaName(g.area))} · ${esc(p.label)}</span></div>
    <div class="widget">${W[g.widget] ? W[g.widget](g) : W.manual(g)}</div>
    <details class="more"><summary>Why, and what done means</summary>${g.why ? '<p class="why">' + esc(g.why) + '</p>' : ''}${g.proof ? '<p class="why"><em>Done means.</em> ' + esc(g.proof) + '</p>' : ''}</details>
    <div class="btnrow"><button class="btn" data-act="editGoal" data-id="${esc(id)}">${icon('edit')} Edit goal</button></div>` };
}
Views.goals = () => {
  const gs = goals(), pri = priGoals(), rest = gs.filter(g => !(g.priority > 0));
  let html = `<header class="page-head"><h1>Goals</h1><button class="btn sm" data-act="addGoal">${icon('plus')} Goal</button></header><div class="bento">` +
    pri.map(g => { const p = goalProgress(g); return `<button class="bcard" data-act="gotoGoal" data-id="${esc(g.id)}"><span class="bnum">${g.priority}</span><h3>${esc(g.title)}</h3><b class="bpct">${p.pct}<small>%</small></b>${meter(p.pct, 'acc', p.label)}<small>${esc(p.label)}</small></button>`; }).join('') + '</div>';
  areas().forEach(a => {
    const list = rest.filter(g => g.area === a.id).sort((x, y) => (x.order || 0) - (y.order || 0));
    if (!list.length) return;
    html += `<section><h4 class="lbl">${esc(a.name)}</h4><ul class="glist">` + list.map(g => { const p = goalProgress(g); return `<li data-act="gotoGoal" data-id="${esc(g.id)}" role="button" tabindex="0"><div><span>${esc(g.title)}</span><small>${esc(p.label)}</small></div>${Art.ring(p.pct, p.pct + '', '', 44)}</li>`; }).join('') + '</ul></section>';
  });
  return html;
};

/* ---------- Plan ---------- */
Views.planner = () => {
  const seg = '<div class="seg" role="tablist">' + [['week', 'Week'], ['month', 'Month'], ['year', 'Year']].map(s => `<button role="tab" aria-selected="${UI.planner === s[0]}" class="${UI.planner === s[0] ? 'on' : ''}" data-act="plannerView" data-v="${s[0]}">${s[1]}</button>`).join('') + '</div>';
  return `<header class="page-head"><h1>Plan</h1>${seg}</header>` + Views['planner_' + UI.planner]();
};
Views.planner_week = () => {
  const mon = D.monday(UI.pdate), t = D.today(), sel = UI.pdate, ws = P.weekScore(mon, mon <= t ? t : null), s = P.dayScore(sel);
  let pills = '';
  for (let i = 0; i < 7; i++) {
    const d = D.add(mon, i), ds = P.dayScore(d), state = !ds.total ? 'free' : ds.done >= ds.total ? 'full' : ds.done > 0 ? 'part' : 'none';
    pills += `<button class="dpill ${d === sel ? 'on' : ''} ${d === t ? 'today' : ''}" data-act="pickDay" data-date="${d}" aria-label="${D.fmt(d)}${ds.total ? ', ' + ds.done + ' of ' + ds.total + ' done' : ', free'}"><small>${'MTWTFSS'[i]}</small><b>${D.parse(d).getDate()}</b><i class="${state}"></i></button>`;
  }
  return dateNav(UI.pdate, 'plannerWeek', 'Week of ' + D.fmt(mon, { month: 'short', day: 'numeric' })) +
    `<p class="weekline">${esc(P.label(mon) || '')}${ws.total ? ' · ' + num(ws.done) + ' of ' + ws.total + ' done' : ''}</p><div class="dpills">${pills}</div>
    <section class="card"><div class="sec-head"><h2>${D.fmt(sel, { weekday: 'long', month: 'short', day: 'numeric' })}</h2><span class="role">${s.total ? num(s.done) + '/' + s.total : 'free'}</span></div>${tasksBlock(sel)}
      <div class="btnrow"><button class="btn sm" data-act="addTask" data-date="${sel}">${icon('plus')} Task</button><button class="btn sm" data-act="gotoDay" data-date="${sel}">Open this day</button></div></section>`;
};
Views.planner_year = () => {
  const t = D.today(), ms = Store.list('ms:').sort((a, b) => a.date < b.date ? -1 : 1), pg = priGoals();
  let html = '';
  P.cycles().forEach(c => {
    const cur = t >= c.start && t <= (c.review || c.end), weeks = c.n === 0 ? 0 : P.cycleWeeks(c), m0 = D.monday(c.start);
    let cells = '';
    for (let i = 0; i < weeks; i++) { const mon = D.add(m0, 7 * i), s = mon <= t ? P.weekScore(mon, t) : { pct: null }; cells += `<button class="wk ${scoreClass(s.pct)} ${D.monday(t) === mon ? 'now' : ''}" data-act="gotoWeek" data-date="${mon}" data-tip="Week ${i + 1} · ${D.fmt(mon, { month: 'short', day: 'numeric' })}${s.pct == null ? '' : ' · ' + s.pct + '%'}" aria-label="Week ${i + 1}">${i + 1}</button>`; }
    const list = ms.filter(m => m.date >= c.start && m.date <= (c.review || c.end)), left = list.filter(m => !m.done).length;
    html += `<section class="card cycle ${cur ? 'current' : ''}"><div class="sec-head"><div><span class="eyebrow">${esc(c.label || '')}${cur ? ' · you are here' : ''}</span><h2>${esc(c.name)}</h2><small>${D.fmt(c.start, { month: 'short', day: 'numeric' })} to ${D.fmt(c.end, { month: 'short', day: 'numeric' })}</small></div>
      <button class="iconbtn sm" data-act="editCycle" data-id="${c.n}" aria-label="Edit cycle">${icon('edit')}</button></div>
      ${weeks ? '<div class="weeks" aria-label="Weeks of this cycle">' + cells + '</div>' : ''}
      <details class="more" ${cur ? 'open' : ''}><summary>Goals${list.length ? ' and ' + list.length + ' milestones' + (left ? ' · ' + left + ' open' : '') : ''}</summary>
        <dl>${[1, 2, 3].map(n => { const g = pg.find(x => x.priority === n); return c['p' + n] ? `<dt>${esc(g ? areaName(g.area) : 'Priority ' + n)}</dt><dd>${esc(c['p' + n])}</dd>` : ''; }).join('')}</dl>
        ${list.length ? '<ul class="mslist">' + list.map(msRow).join('') + '</ul>' : ''}
        <button class="btn sm ghost" data-act="addMs" data-date="${c.end}">${icon('plus')} Milestone</button></details></section>`;
  });
  return html;
};

/* ---------- Stats ---------- */
Views.progress = () => {
  const t = D.today(), mon = D.monday(t), pr = P.profile(), tg = pr.studyTarget || 8, st = showStreak();
  const weeks = []; for (let i = 11; i >= 0; i--) weeks.push(D.add(mon, -7 * i));
  const wl = weeks.map(w => 'Week of ' + D.fmt(w, { month: 'short', day: 'numeric' })), wsh = weeks.map(w => D.fmt(w, { month: 'numeric', day: 'numeric' }));
  const scores = weeks.map(w => P.weekScore(w, t).pct), study = weeks.map(w => P.weekSum('h-study', w)), game = weeks.map(w => P.weekSum('h-game', w));
  const m = M.meta(), months = []; for (let i = 0; i < 12; i++) months.push(D.addMonths(m.planStart, i));
  const byM = M.movedByMonth(), nowYm = t.slice(0, 7); let acc = 0;
  for (const k in byM) if (k < m.planStart) acc += byM[k];
  const actual = months.map(ym => { acc += byM[ym] || 0; return ym <= nowYm ? acc : null; });
  const floorL = months.map((ym, i) => Math.round(m.surplus * (i + 1))), fullL = months.map((ym, i) => Math.round(M.gridTotal() * (i + 1) / 12));
  const rows = M.project(null, 12), d0 = attackDebts()[0];
  let debtChart = '';
  if (d0) {
    const act = {}; M.actualBalances(d0.id).forEach(b => { act[b.ym] = b.value; });
    debtChart = `<h3>${esc(d0.name)} balance against the plan</h3>` + Chart.lines({ title: d0.name + ' balance', labels: months.map(x => D.monthName(x, true)), short: months.map(x => D.monthName(x)[0]), xName: 'Month', fmt: money, tickFmt: v => Math.round(v / 1000) + 'k',
      series: [{ name: 'Statement', cls: 's1', values: months.map(ym => act[ym] == null ? null : act[ym]) }, { name: 'Plan', cls: 'neutral', dashed: true, values: rows.map(r => r.bal[d0.id]) }] });
  }
  const hs = Store.list('habit:').filter(h => !h.limit), ws = scores[11];
  return `<header class="page-head sub-head">${backBtn()}<h1>Stats</h1></header>
  <section class="bento stats"><div class="bcard hot"><span class="bico">${icon('flame')}</span><b class="bpct">${st.n}</b><small>day streak</small></div>
    <div class="bcard"><b class="bpct">${ws == null ? 0 : ws}<small>%</small></b>${meter(ws || 0, 'acc')}<small>week score · target ${pr.scoreTarget || 85}</small></div>
    <div class="bcard"><b class="bpct">${num(study[11])}<small>h</small></b>${meter(pctOf(study[11], tg), 'acc')}<small>study · target ${tg}</small></div>
    <div class="bcard"><b class="bpct">${pctOf(M.crossedValue(), M.gridTotal())}<small>%</small></b>${meter(pctOf(M.crossedValue(), M.gridTotal()), 'acc')}<small>grid · ${money(M.moved())}</small></div></section>
  <section class="card"><h2>Week score</h2>${Chart.bars({ title: 'Weekly execution score', labels: wl, short: wsh, xName: 'Week', fmt: v => Math.round(v) + '%', series: [{ name: 'Score', cls: 's1', values: scores }], target: { value: pr.scoreTarget || 85, label: 'Target ' + (pr.scoreTarget || 85) + '%' } })}</section>
  <section class="card"><h2>Study and play</h2>${Chart.bars({ title: 'Study and gaming hours per week', labels: wl, short: wsh, xName: 'Week', fmt: v => num(v) + ' h', tickFmt: v => num(v), series: [{ name: 'Study', cls: 's1', values: study }, { name: 'Gaming', cls: 's2', values: game }], target: { value: tg, label: 'Study target ' + tg + ' h' } })}</section>
  <section class="card"><h2>Money moved</h2>${Chart.lines({ title: 'Money moved, running total', labels: months.map(x => D.monthName(x, true)), short: months.map(x => D.monthName(x)[0]), xName: 'Month', fmt: money, tickFmt: v => Math.round(v / 1000) + 'k', series: [{ name: 'Moved', cls: 's1', values: actual }, { name: 'Floor', cls: 'neutral', dashed: true, values: floorL }, { name: 'Full grid', cls: 's2', dashed: true, values: fullL }] })}</section>
  <details class="card fold"><summary><h2>More numbers</h2></summary>${debtChart}
    <h3>Habit consistency, last 4 weeks</h3><ul class="hbars">${hs.map(h => { let got = 0; for (let i = 0; i < 4; i++) got += h.kind === 'num' ? P.weekSum(h.id, D.add(mon, -7 * i)) : P.weekCount(h.id, D.add(mon, -7 * i)); const p = pctOf(got, (h.weekTarget || 7) * 4); return `<li><span>${esc(h.name)}</span>${meter(p, 's1', p + '%')}<b>${p}%</b></li>`; }).join('')}</ul>
    <h3>Every goal</h3><ul class="hbars">${goals().map(g => { const p = goalProgress(g); return `<li data-act="gotoGoal" data-id="${esc(g.id)}" role="button" tabindex="0"><span>${esc(g.title)}</span>${meter(p.pct, 's1', p.pct + '%')}<b>${p.pct}%</b></li>`; }).join('')}</ul></details>`;
};

/* ---------- More ---------- */
Views.more = () => {
  const t = D.today(), c = P.cycleFor(t), pr = P.profile(), yearEnd = (pr.year || 2027) + '-12-31', left = Math.max(0, D.diff(yearEnd, t)), s = Sync.cfg() ? Sync.state.status : 'off';
  const syncText = { off: 'Not connected', idle: 'Connected', syncing: 'Syncing', ok: 'Up to date', error: 'Needs attention' }[s] || s;
  const tile = (act, attrs, ic, name, sub) => `<button class="mtile" data-act="${act}" ${attrs}><i>${icon(ic)}</i><b>${name}</b><small>${esc(sub)}</small></button>`;
  return `<header class="page-head"><h1>More</h1></header>
  <section class="card route-card">${Art.route(routeProgress(t), c ? c.name : '')}<div class="route-meta"><div><b>${esc(c ? c.name : 'Not started yet')}</b><span>${esc(pr.north || '')}</span></div><div><b>${left}</b><span>days left</span></div></div></section>
  <div class="menu">${tile('tab', 'data-tab="level"', 'bolt', 'Level', 'Lv ' + G.state().level + ' · challenges and XP')}${tile('tab', 'data-tab="progress"', 'progress', 'Stats', 'Scores, hours and money charts')}
    ${tile('tab', 'data-tab="journal"', 'reflect', 'Journal', 'One line a day')}${tile('tab', 'data-tab="habits"', 'habits', 'Habits', 'Week grid and streaks')}${tile('tab', 'data-tab="overview"', 'wheel', 'Wheel of Life', 'Re-score your eight areas')}
    ${tile('tab', 'data-tab="reflect"', 'reflect', 'Reflect', 'Weekly and 12-week reviews')}${tile('syncTap', '', 'sync', 'Sync', syncText)}
    ${tile('pushSetup', '', 'bell', 'Nudges', Push.on() ? 'On for this device' : 'Off')}${tile('widgetSetup', '', 'today', 'Widget', 'Next task on the Home Screen')}<a class="mtile" href="reminders.ics"><i>${icon('planner')}</i><b>Reminders</b><small>Add them to Calendar</small></a>${tile('settings', '', 'gear', 'Settings', 'Theme, targets, backup')}</div>`;
};
Views.overview = () => {
  const t = D.today(), c = P.cycleFor(t), as = areas(), pg = priGoals();
  return `<header class="page-head sub-head">${backBtn()}<h1>Wheel of Life</h1><button class="btn sm" data-act="addArea">${icon('plus')} Area</button></header>
  <section class="card wheel-card">${Art.wheel(as)}<div class="legend"><span><i class="sw s1"></i>Now</span><span><i class="sw dashed neutral"></i>Start of the year</span></div>
    <ul class="areas">${as.map(a => `<li><button class="area-name" data-act="editArea" data-id="${esc(a.id)}"><b>${esc(a.name)}</b><small>${esc(a.role || '')}</small></button>
      <div class="stepper"><button data-act="areaScore" data-id="${esc(a.id)}" data-d="-1" aria-label="Lower ${esc(a.name)}">−</button><output>${a.score || 0}</output><button data-act="areaScore" data-id="${esc(a.id)}" data-d="1" aria-label="Raise ${esc(a.name)}">+</button></div></li>`).join('')}</ul></section>
  ${c ? `<section class="card focus"><div class="sec-head"><h2>${esc(c.name)}</h2><button class="iconbtn sm" data-act="editCycle" data-id="${c.n}" aria-label="Edit">${icon('edit')}</button></div>
    <dl>${[1, 2, 3].map(n => { const g = pg.find(x => x.priority === n); return c['p' + n] ? `<dt>${esc(g ? areaName(g.area) : 'Priority ' + n)}</dt><dd>${esc(c['p' + n])}</dd>` : ''; }).join('')}</dl></section>` : ''}`;
};

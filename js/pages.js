'use strict';
/* Summit: secondary pages (month calendar, habits, reviews). */

function msRow(m) {
  return `<li class="ms ${m.done ? 'done' : ''}"><button class="check sm" data-act="toggleMs" data-id="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(m.title)}">${m.done ? icon('check') : ''}</button>
    <div data-act="editMs" data-id="${esc(m.id)}" role="button" tabindex="0"><span>${esc(m.title)}</span><small>${D.fmt(m.date, { month: 'short', day: 'numeric' })}${m.goal ? ' · ' + esc(P.goalTitle(m.goal)) : ''}</small></div></li>`;
}
function scoreClass(p) { return p == null ? '' : p >= 85 ? 'q4' : p >= 70 ? 'q3' : p >= 50 ? 'q2' : 'q1'; }
Views.planner_month = () => {
  const ym = UI.pdate.slice(0, 7), first = ym + '-01', start = D.monday(first), t = D.today(), m = M.meta();
  const ms = Store.list('ms:').filter(x => x.date.slice(0, 7) === ym).sort((a, b) => a.date < b.date ? -1 : 1);
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = D.add(start, i); if (i >= 35 && d.slice(0, 7) !== ym) break;
    const s = P.dayScore(d), dd = D.parse(d), last = D.lastDom(dd.getFullYear(), dd.getMonth() + 1), pay = m.paydays.some(p => Math.min(p, last) === dd.getDate()), flag = ms.some(x => x.date === d);
    cells += `<button class="day ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === t ? 'today' : ''}" data-act="gotoDay" data-date="${d}" aria-label="${D.fmt(d)}${s.total ? ', ' + s.done + ' of ' + s.total + ' done' : ''}">
      <span class="dnum">${dd.getDate()}</span>${s.total ? '<span class="dbar"><i style="width:' + (s.done / s.total * 100) + '%"></i></span><span class="dcount">' + s.done + '/' + s.total + '</span>' : ''}
      <span class="dmarks">${pay ? '<i class="pay" title="Payday">' + esc(cur()) + '</i>' : ''}${flag ? '<i class="flg">' + icon('flag') + '</i>' : ''}</span></button>`;
  }
  return dateNav(UI.pdate, 'plannerMonth', D.monthName(ym, true)) +
    '<div class="cal"><div class="cal-head">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => '<span>' + x + '</span>').join('') + '</div><div class="cal-grid">' + cells + '</div></div>' +
    `<section class="card"><div class="sec-head"><h2>Milestones in ${D.monthName(ym, true)}</h2><button class="btn sm" data-act="addMs" data-date="${ym}-28">${icon('plus')} Milestone</button></div>${ms.length ? '<ul class="mslist">' + ms.map(msRow).join('') + '</ul>' : '<p class="empty">No milestones this month.</p>'}</section>`;
};

/* ---------- 5. Habits ---------- */
Views.habits = () => {
  const t = D.today(), mon = D.monday(UI.hdate), hs = Store.list('habit:');
  let html = `<header class="page-head sub-head">${backBtn()}<h1>Habits</h1><button class="btn sm" data-act="addHabit">${icon('plus')} Habit</button></header>` + dateNav(mon, 'habitWeek', 'Week of ' + D.fmt(mon, { month: 'short', day: 'numeric' }));
  hs.forEach(h => {
    let days = '';
    for (let i = 0; i < 7; i++) {
      const d = D.add(mon, i), v = P.hv(d, h.id), future = d > t;
      days += h.kind === 'num'
        ? `<button class="hd num ${v ? 'on' : ''} ${d === t ? 'today' : ''}" ${future ? 'disabled' : ''} data-act="habitNum" data-id="${esc(h.id)}" data-date="${d}" aria-label="${D.fmt(d)}: ${num(v)}"><small>${'MTWTFSS'[i]}</small><b>${v ? num(v) : ''}</b></button>`
        : `<button class="hd ${v ? 'on' : ''} ${d === t ? 'today' : ''}" ${future ? 'disabled' : ''} data-s="hd:${esc(h.id)}:${d}=${v ? 1 : 0}" data-act="habitToggle" data-id="${esc(h.id)}" data-date="${d}" aria-pressed="${!!v}" aria-label="${D.fmt(d)}"><small>${'MTWTFSS'[i]}</small><b>${v ? icon('check') : ''}</b></button>`;
    }
    const wk = h.kind === 'num' ? P.weekSum(h.id, mon) : P.weekCount(h.id, mon), tg = h.weekTarget || 0;
    let heat = '';
    for (let w = 11; w >= 0; w--) { const m0 = D.add(D.monday(t), -7 * w), val = h.kind === 'num' ? P.weekSum(h.id, m0) : P.weekCount(h.id, m0), ratio = tg ? val / tg : (val ? 1 : 0); heat += `<i class="${h.limit ? (val ? 'q2' : '') : scoreClass(val ? Math.min(100, ratio * 100) : null)}" data-tip="Week of ${D.fmt(m0, { month: 'short', day: 'numeric' })}: ${num(val)}${h.unit ? ' ' + esc(h.unit) : ''}"></i>`; }
    html += `<article class="card habit"><div class="goal-head"><div><h3>${esc(h.name)}</h3><small>${h.goal ? esc(P.goalTitle(h.goal)) : ''}</small></div><button class="iconbtn sm" data-act="editHabit" data-id="${esc(h.id)}" aria-label="Edit habit">${icon('edit')}</button></div>
      <div class="hweek">${days}</div>
      <div class="hstats"><span><b>${num(wk)}${h.unit ? ' ' + esc(h.unit) : ''}</b> ${h.limit ? 'this week' : 'of ' + tg + (h.kind === 'num' ? '' : ' days')}</span>${h.kind === 'num' ? '' : '<span><b>' + P.streak(h.id) + '</b> day streak</span>'}<div class="heat" aria-label="Last 12 weeks">${heat}</div></div></article>`;
  });
  return html + '<p class="fine center">The strip on the right of each habit shows the last 12 weeks.</p>';
};


/* ---------- 7. Reflect ---------- */
const WEEK_Q = [['worked', 'What worked this week?'], ['blocked', 'What got in the way?'], ['change', 'One change for next week']];
const CYCLE_Q = [['r1', 'Priority 1: result against the goal'], ['r2', 'Priority 2: result against the goal'], ['r3', 'Priority 3: result against the goal'], ['keep', 'Keep doing'], ['stop', 'Stop doing'], ['start', 'Start doing'], ['next', 'What changes in the next cycle?']];
Views.reflect = () => {
  const seg = '<div class="seg" role="tablist">' + [['week', 'Weekly'], ['cycle', '12-week']].map(s => `<button role="tab" aria-selected="${UI.reflect === s[0]}" class="${UI.reflect === s[0] ? 'on' : ''}" data-act="reflectView" data-v="${s[0]}">${s[1]}</button>`).join('') + '</div>';
  return `<header class="page-head sub-head">${backBtn()}<h1>Reflect</h1>${seg}</header>` + (UI.reflect === 'week' ? reflectWeek() : reflectCycle());
};
function reflectWeek() {
  const t = D.today(), mon = D.monday(UI.rdate), sun = D.add(mon, 6), pr = P.profile(), ws = P.weekScore(mon, t), rv = Store.get('rev:w:' + mon, {}), L = leash();
  let moved = 0; const bx = M.boxes(); for (const n in bx) if (bx[n] >= mon && bx[n] <= sun) moved += Number(n);
  const study = P.weekSum('h-study', mon), game = P.weekSum('h-game', mon), nights = P.weekCount('h-bed', mon), led = Store.list('led:').filter(e => e.date >= mon && e.date <= sun).length;
  let verdict = '';
  if (ws.pct != null) {
    if (ws.pct >= (pr.scoreTarget || 85) && L.level < L.levels.length) verdict = 'Score at or above target. If this is the fourth week on this level, level up.';
    else if (ws.pct < 70) verdict = 'Under 70%. Two weeks like this in a row drops the leash one level. Shrink next week instead of pushing harder.';
    else verdict = 'Between 70% and the target. Hold the level and fix one thing.';
  }
  const past = Store.list('rev:w:').sort((a, b) => a.id < b.id ? 1 : -1).filter(r => r.id !== mon).slice(0, 8);
  return dateNav(mon, 'reflectNav', 'Week of ' + D.fmt(mon, { month: 'short', day: 'numeric' })) + `<p class="weekline">${esc(P.label(mon) || '')}</p>
  <section class="tiles stat six"><div class="tile"><b class="tile-num">${ws.pct == null ? '0' : ws.pct + '%'}</b><span>Score</span></div><div class="tile"><b class="tile-num">${num(study)}</b><span>Study hours</span></div><div class="tile"><b class="tile-num">${num(game)}</b><span>Gaming hours</span></div>
    <div class="tile"><b class="tile-num">${nights}</b><span>Nights on time</span></div><div class="tile"><b class="tile-num">${Math.round(moved).toLocaleString('en-US')}</b><span>${esc(cur())} moved</span></div><div class="tile"><b class="tile-num">${led}</b><span>Ledger entries</span></div></section>
  ${verdict ? '<section class="card note"><h3>Leash check</h3><p>' + verdict + '</p><div class="btnrow"><button class="btn sm" data-act="leashLevel" data-d="1">Level up</button><button class="btn sm" data-act="leashLevel" data-d="-1">Level down</button><span class="role">Level ' + L.level + '</span></div></section>' : ''}
  <section class="card"><h2>Three questions</h2>${WEEK_Q.map(q => `<label class="field"><span>${q[1]}</span><textarea rows="3" data-chg="saveReview" data-key="rev:w:${mon}" data-k="${q[0]}">${esc(rv[q[0]] || '')}</textarea></label>`).join('')}
    <label class="field"><span>Energy this week, 1 to 10</span><div class="rangebox"><input type="range" min="1" max="10" value="${rv.energy || 5}" data-chg="saveReview" data-key="rev:w:${mon}" data-k="energy" oninput="this.nextElementSibling.textContent=this.value"><output>${rv.energy || 5}</output></div></label>
    <p class="fine">Saved as you type. Then check the Wheel of Life on Overview: did any score move?</p></section>
  ${past.length ? '<section class="card"><h2>Earlier weeks</h2><ul class="plain">' + past.map(r => `<li data-act="reflectGoto" data-date="${esc(r.id)}" role="button" tabindex="0"><div><b>Week of ${D.fmt(r.id, { month: 'short', day: 'numeric' })}</b><small>${esc(r.change || r.worked || '')}</small></div><span>${(P.weekScore(r.id).pct == null ? '' : P.weekScore(r.id).pct + '%')}</span></li>`).join('') + '</ul></section>' : ''}`;
}
function reflectCycle() {
  const t = D.today(); let html = '';
  P.cycles().filter(c => c.n > 0).forEach(c => {
    const rv = Store.get('rev:c:' + c.n, {}), weeks = P.cycleWeeks(c), m0 = D.monday(c.start), started = t >= c.start; let sum = 0, cnt = 0;
    for (let i = 0; i < weeks; i++) { const mon = D.add(m0, 7 * i); if (mon > t) break; const s = P.weekScore(mon, t); if (s.pct != null) { sum += s.pct; cnt++; } }
    const open = t >= c.start && t <= (c.review || c.end);
    html += `<details class="card cyc-review" ${open ? 'open' : ''}><summary><div><span class="eyebrow">${esc(c.label || '')}${c.review ? ' · review week ' + D.fmt(D.add(c.end, 1), { month: 'short', day: 'numeric' }) + ' to ' + D.fmt(c.review, { month: 'short', day: 'numeric' }) : ''}</span><h2>${esc(c.name)}</h2></div><b class="tile-num">${cnt ? Math.round(sum / cnt) + '%' : ''}</b></summary>
      ${started ? `<dl>${[1, 2, 3].map(n => c['p' + n] ? '<dt>Goal ' + n + '</dt><dd>' + esc(c['p' + n]) + '</dd>' : '').join('')}</dl>
      ${CYCLE_Q.map(q => `<label class="field"><span>${q[1]}</span><textarea rows="2" data-chg="saveReview" data-key="rev:c:${c.n}" data-k="${q[0]}">${esc(rv[q[0]] || '')}</textarea></label>`).join('')}
      <p class="fine">Saved as you type. Finish by re-scoring the Wheel of Life and editing the next cycle in the Planner.</p>` : '<p class="empty">Opens when this cycle starts.</p>'}</details>`;
  });
  return html;
}

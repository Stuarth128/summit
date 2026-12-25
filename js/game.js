'use strict';
/* Summit: level and challenges, the money tab, the journal, and the motion helpers. */

const backTo = (tab, name) => `<button class="iconbtn back" data-act="tab" data-tab="${tab}" aria-label="Back to ${name}">${icon('left')}</button>`;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- photos stay on the device, in the browser's own database ---------- */
const Photos = (() => {
  let dbp = null; const urls = {};
  function db() {
    return dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('summit-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  }
  function tx(mode, fn) {
    return db().then(d => new Promise((res, rej) => { const t = d.transaction('p', mode), rq = fn(t.objectStore('p')); t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); }));
  }
  const get = k => tx('readonly', s => s.get(k));
  const put = (k, blob) => { delete urls[k]; return tx('readwrite', s => s.put(blob, k)); };
  const del = k => { delete urls[k]; return tx('readwrite', s => s.delete(k)).catch(() => { /* nothing to remove */ }); };
  /* make it small enough to keep hundreds of them */
  function shrink(file) {
    return new Promise((res, rej) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(b => b ? res(b) : rej(new Error('The photo could not be read.')), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('That file is not a photo.')); };
      img.src = u;
    });
  }
  /* fill in every <img data-photo="date">; a photo taken on another device is simply left out */
  function hydrate(root) {
    if (!root || !('indexedDB' in window)) return;
    root.querySelectorAll('img[data-photo]').forEach(im => {
      const k = im.dataset.photo, gone = () => { const w = im.closest('.jphoto'); if (w) w.remove(); };
      if (urls[k]) { im.src = urls[k]; return; }
      get(k).then(b => { if (b) { urls[k] = URL.createObjectURL(b); im.src = urls[k]; } else gone(); }).catch(gone);
    });
  }
  return { get, put, del, shrink, hydrate };
})();

/* ---------- motion ---------- */
const FX = {
  /* slide the highlight of the bottom bar to the active tab */
  nav() {
    const n = document.getElementById('nav'), g = n && n.querySelector('.navglow'), b = n && n.querySelector('button.on');
    if (!g) return;
    if (!b) { g.style.opacity = 0; return; }
    g.style.width = b.offsetWidth + 'px'; g.style.transform = 'translateX(' + b.offsetLeft + 'px)'; g.style.opacity = 1;
  },
  /* numbers marked data-count roll up to their value */
  count(root) {
    if (reducedMotion()) return;
    root.querySelectorAll('[data-count]').forEach(el => {
      const end = Number(el.dataset.count) || 0, t0 = performance.now(), dur = 700;
      if (!end) return;
      const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(end * e).toLocaleString('en-US'); if (p < 1 && el.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  },
  /* progress bars carry their value in data-p. After a redraw of the same screen each one moves from where it
     was to where it is now, by transform only. A new screen fills them from empty in the stylesheet instead. */
  _bars: null,
  bars(root, tab, fresh) {
    const els = Array.prototype.slice.call(root.querySelectorAll('[data-p]')), vals = els.map(e => Number(e.dataset.p) || 0), prev = FX._bars;
    FX._bars = { tab, vals };
    if (fresh || !prev || prev.tab !== tab || prev.vals.length !== vals.length || reducedMotion()) return;
    const tx = p => 'translateX(' + (p - 100) + '%)';
    els.forEach((e, k) => { if (e.animate && Math.abs(prev.vals[k] - vals[k]) >= 0.5) e.animate([{ transform: tx(prev.vals[k]) }, { transform: tx(vals[k]) }], { duration: 520, easing: 'cubic-bezier(.2, .8, .2, 1)' }); });
  },
  /* the one control that changed since the last draw gets its small animation; everything else stays still */
  states(root) { const o = {}; root.querySelectorAll('[data-s]').forEach(e => { const s = e.dataset.s, k = s.indexOf('='); o[s.slice(0, k)] = s.slice(k + 1); }); return o; },
  mark(root, prev) {
    if (!prev || reducedMotion()) return;
    root.querySelectorAll('[data-s]').forEach(e => { const s = e.dataset.s, k = s.indexOf('='), key = s.slice(0, k); if (key in prev && prev[key] !== s.slice(k + 1)) e.classList.add('just'); });
  },
  xp(n) {
    const c = document.createElement('div'); c.className = 'xpfly'; c.textContent = '+' + n + ' XP';
    document.body.appendChild(c); setTimeout(() => c.remove(), 1500);
  },
  levelUp(s) {
    const o = document.createElement('div'); o.className = 'lvlup'; o.setAttribute('role', 'status');
    o.innerHTML = '<div><small>Level up</small><b>' + s.level + '</b><span>' + esc(s.rank) + '</span></div>';
    const close = () => { o.classList.add('out'); setTimeout(() => o.remove(), 300); };
    o.addEventListener('click', close); document.body.appendChild(o); setTimeout(close, 2600);
    try { if (navigator.vibrate) navigator.vibrate([30, 50, 30, 50, 80]); } catch (e) { /* no haptics here */ }
    if (typeof celebrate === 'function') celebrate(true);
  }
};

/* ---------- the row on Today: level, bar, and the running challenge ---------- */
function xpLine() {
  const s = G.state(), c = G.challenge();
  return `<button class="xpline" data-act="tab" data-tab="level" aria-label="Level ${s.level}. ${s.toNext} XP to the next level."><b class="lv">Lv ${s.level}</b><span class="xpbar"><i data-p="${s.pct}" style="--p:${s.pct}"></i></span>
    <small>${s.toNext.toLocaleString('en-US')} XP to go</small>${c && c.state === 'active' ? '<span class="chalchip ' + (c.today ? 'in' : '') + '">' + icon('flag') + c.n + '/' + c.days + '</span>' : ''}</button>`;
}
function questCard(d, low, ts) {
  if (d !== D.today() || !(low || !ts.length)) return '';
  const done = Store.list('sq:' + d + ':'); if (done.length >= 3) return '';
  const qs = G.quests().filter(q => !done.some(x => x.value === q)); if (!qs.length) return '';
  const q = qs[(D.diff(d, d.slice(0, 4) + '-01-01') + (UI.sqSkip || 0)) % qs.length];
  return `<section class="sq"><p class="eyebrow">Side quest · +10 XP${done.length ? ' · ' + done.length + ' done today' : ''}</p><h3>${esc(q)}</h3>
    <div class="btnrow"><button class="btn primary" data-act="questDone" data-date="${d}" data-q="${esc(q)}">${icon('check')} Done</button><button class="btn quiet" data-act="questSkip">Another</button></div></section>`;
}
function journalLine(d) {
  if (d > D.today()) return '';
  const e = Store.get('j:' + d, {});
  return `<button class="jline ${e.text ? 'on' : ''}" data-act="journalOpen" data-date="${d}">${icon('reflect')}<span>${e.text ? esc(e.text) : 'One line about ' + (d === D.today() ? 'today' : 'this day')}</span>${e.text ? '' : '<small>+10 XP</small>'}</button>`;
}

/* ---------- Level ---------- */
Views.level = () => {
  const t = D.today(), mon = D.monday(t), s = G.state(), day = G.tally(t, t).total, wk = G.tally(mon, t), c = G.challenge(), st = showStreak();
  const vices = Store.list('habit:').filter(h => h.vice);
  let chal;
  if (c && c.state === 'active') {
    let dots = ''; for (let i = 0; i < c.days; i++) { const d = D.add(c.start, i); dots += '<i class="' + (P.hv(d, c.habit) ? 'on' : '') + (d === t ? ' today' : '') + '"></i>'; }
    chal = `<div class="chal-top">${Art.ring(pctOf(c.n, c.days), c.n + '', 'of ' + c.days, 84)}<div><b>${esc(c.name)}</b><span>${c.days} days in a row · ${c.days * 15} XP at the end</span>
        <p class="status ${c.today ? 'good' : 'warn'}">${icon(c.today ? 'check' : 'clock')}${c.today ? 'Today is in' : 'Check it in today'}</p></div></div>
      <div class="chaldots" style="--n:${Math.min(c.days, 21)}">${dots}</div>
      <div class="btnrow">${c.today ? '' : '<button class="btn primary" data-act="habitToggle" data-id="' + esc(c.habit) + '" data-date="' + t + '">' + icon('check') + ' Check in</button>'}<button class="btn quiet" data-act="chalDrop" data-id="${esc(c.id)}">Give up</button></div>`;
  } else if (c && c.state === 'failed') {
    chal = `<p><b>${esc(c.name)}</b> stopped at day ${c.n}. ${D.fmt(c.missed, { weekday: 'long' })} was missed.</p><p class="fine">A challenge has no partial credit. Start it again from day one.</p>
      <div class="btnrow"><button class="btn primary" data-act="chalStart" data-habit="${esc(c.habit)}" data-days="${c.days}">Start again</button><button class="btn" data-act="chalPick">Pick another</button></div>`;
  } else {
    chal = `<p>${c ? '<b>' + esc(c.name) + '</b>: ' + c.days + ' days done. +' + c.days * 15 + ' XP.' : 'One habit, every day, no misses. One challenge at a time.'}</p>
      <div class="btnrow"><button class="btn primary" data-act="chalPick">${c ? 'Pick the next one' : 'Pick a challenge'}</button></div>`;
  }
  const rows = [['Tasks', wk.by.tasks], ['Study hours', wk.by.study], ['Check-ins', wk.by.checks], ['Money moved', wk.by.money], ['Everything else', wk.by.extra]], mx = Math.max(1, ...rows.map(r => r[1]));
  return `<header class="page-head sub-head">${backTo('today', 'Today')}<h1>Level</h1></header>
  <section class="lvl-hero"><p class="eyebrow">${esc(s.rank)}</p><div class="lvl-num"><small>Lv</small><b data-count="${s.level}">${s.level}</b></div>
    <div class="xpbar big"><i data-p="${s.pct}" style="--p:${s.pct}"></i></div>
    <div class="lvl-meta"><span><b>${s.into.toLocaleString('en-US')}</b> / ${s.span.toLocaleString('en-US')} XP</span><span>${s.toNext.toLocaleString('en-US')} to level ${s.level + 1}</span></div></section>
  <section class="tiles"><div class="tile"><b class="tile-num">${day}</b><span>XP today</span></div><div class="tile"><b class="tile-num">${wk.total}</b><span>XP this week</span></div><div class="tile"><b class="tile-num">${st.n}</b><span>Day streak</span></div></section>
  <section class="card chal"><div class="sec-head"><h2>Challenge</h2>${c && c.won ? '<span class="role">' + c.won + ' won</span>' : ''}</div>${chal}</section>
  ${vices.length ? '<section><h4 class="lbl">Days clean</h4><div class="bento">' + vices.map(h => { const n = P.streak(h.id), best = G.bestRun(h.id), on = !!P.hv(t, h.id); return `<button class="bcard vice ${on ? 'in' : ''}" data-s="v:${esc(h.id)}=${on ? 1 : 0}" data-act="habitToggle" data-id="${esc(h.id)}" data-date="${t}" aria-pressed="${on}"><b class="bpct">${n}</b><h3>${esc(h.name)}</h3><small>${on ? 'Today is in' : 'Tap when today is clean'} · best ${best}</small></button>`; }).join('') + '</div></section>' : ''}
  <section class="card"><h2>Where this week's XP came from</h2><ul class="hbars xpsrc">${rows.map(r => `<li><span>${r[0]}</span>${meter(pctOf(r[1], mx), 'acc', r[1] + ' XP')}<b>${r[1]}</b></li>`).join('')}</ul>
    <details class="more"><summary>How XP is earned</summary><ul class="rules"><li>A task done: 20. Its short version: 10.</li><li>An hour of study: 30.</li><li>A check-in: 5.</li><li>Money moved: 1 for every ${esc(cur())}${Number(M.meta().xpPer) || 5} crossed off the grid.</li><li>A journal line or a side quest: 10.</li><li>A course unit: 50. A ledger entry: 15. A milestone: 40. A phase passed: 250.</li><li>A challenge finished: 15 for each of its days.</li></ul>
    <p class="fine">Nothing is earned for opening the app. Undo a record and its XP goes with it.</p></details></section>`;
};

/* ---------- Money ---------- */
Views.money = () => {
  const t = D.today(), m = M.meta(), moved = M.moved(), floor = M.floorTarget(t), ym = t.slice(0, 7), spent = M.spendMonth(ym), full = M.cushionNow() >= m.cushionTarget && m.cushionTarget > 0;
  const d0 = attackDebts()[0]; let debtNow = null;
  if (d0) { const act = M.actualBalances(d0.id); debtNow = act.length ? act[act.length - 1].value : d0.balance; }
  const next = (() => { for (let i = 0; i < 40; i++) { const d = D.add(t, i), dd = D.parse(d), last = D.lastDom(dd.getFullYear(), dd.getMonth() + 1); if (m.paydays.some(p => Math.min(p, last) === dd.getDate())) return i; } return null; })();
  const card = (title, body) => '<section class="card"><h2>' + title + '</h2>' + body + '</section>';
  return `<header class="page-head"><h1>Money</h1><button class="btn sm" data-act="quickSpend">${icon('plus')} Spending</button></header>
  <section class="money-hero"><p class="eyebrow">Moved this year</p><b class="mh-num">${esc(cur())}<span data-count="${Math.round(moved)}">${Math.round(moved).toLocaleString('en-US')}</span></b>
    ${meter(pctOf(moved, Math.max(floor, 1)), moved >= floor ? 'good' : 'warn', 'Against the floor pace')}
    <p class="mh-sub">${floor > 0 ? (moved >= floor ? 'On the floor pace. ' : money(floor - moved) + ' behind the floor pace. ') : 'The pace starts with the first payday. '}${next == null ? '' : next === 0 ? 'Payday is today.' : 'Next payday in ' + next + (next === 1 ? ' day.' : ' days.')}</p>
    <div class="now-actions"><button class="btn big" data-act="moveMoney">${icon('coins')} Log a move</button></div></section>
  <section class="tiles"><div class="tile"><b class="tile-num">${pctOf(M.cushionNow(), m.cushionTarget)}%</b><span>Cushion</span></div><div class="tile"><b class="tile-num">${debtNow == null ? '0' : Math.round(debtNow / 1000) + 'k'}</b><span>${esc(d0 ? d0.name : 'Debt')} left</span></div><div class="tile ${spent > m.variableBudget ? 'over' : ''}"><b class="tile-num">${pctOf(spent, Math.max(m.variableBudget, 1))}%</b><span>Budget used</span></div></section>
  ${full ? card('Debts', W.snowball()) + card('Cushion', W.jar({ bare: true })) : card('Cushion', W.jar({ bare: true })) + card('Debts', W.snowball())}
  ${card('The 365 grid', W.grid({ bare: true }))}
  ${card('Spending in ' + D.monthName(ym, true), W.spend({ bare: true }))}`;
};

/* ---------- Journal ---------- */
function journalSheet(date) {
  const e = Store.get('j:' + date, {});
  Sheet.open(D.fmt(date, { weekday: 'long', month: 'short', day: 'numeric' }), `<label class="field" for="jtext"><span>One line about the day</span><textarea id="jtext" rows="3" placeholder="What happened, and what you would repeat.">${esc(e.text || '')}</textarea></label>
    <div class="jpick">${e.photo ? '<span class="jphoto"><img data-photo="' + date + '" alt=""></span>' : ''}<label class="btn">${icon('camera')} ${e.photo ? 'Change the photo' : 'Add a photo'}<input type="file" accept="image/*" id="jfile" hidden></label><small id="jfname"></small></div>
    <p class="fine">The photo stays on this device. The line syncs with the rest.</p>
    <div class="formrow">${e.text || e.photo ? '<button class="btn danger" data-act="journalDel" data-date="' + date + '">Delete</button>' : '<span></span>'}<button class="btn primary" data-act="journalSave" data-date="${date}">Save</button></div>`, { noFocus: true });
  Photos.hydrate(document.getElementById('sheet'));
}
Views.journal = () => {
  const t = D.today(), pr = P.profile(), y = pr.year || Number(t.slice(0, 4)), start = pr.start && pr.start < y + '-01-01' ? pr.start : y + '-01-01', end = y + '-12-31';
  const list = Store.list('j:').filter(e => e.text || e.photo).sort((a, b) => a.id < b.id ? 1 : -1), has = {}; list.forEach(e => { has[e.id] = 1; });
  const total = D.diff(end, start) + 1, passed = clamp(D.diff(t, start) + 1, 0, total);
  let dots = '';
  for (let i = 0; i < total; i++) { const d = D.add(start, i); dots += '<i class="' + (has[d] ? 'w' : d < t ? 'p' : '') + (d === t ? ' t' : '') + '"' + (has[d] ? ' data-act="journalOpen" data-date="' + d + '"' : '') + '></i>'; }
  return `<header class="page-head sub-head">${backTo('today', 'Today')}<h1>Journal</h1><button class="btn sm" data-act="journalOpen" data-date="${t}">${icon('plus')} Today</button></header>
  <section class="card yeardots"><div class="ydots" role="img" aria-label="${passed} of ${total} days passed, ${list.length} written">${dots}</div>
    <p class="fine center">${pctOf(passed, total)}% of the year has passed. ${list.length} ${list.length === 1 ? 'day' : 'days'} written.</p></section>
  ${list.length ? '<ul class="jlist">' + list.map(e => `<li data-act="journalOpen" data-date="${esc(e.id)}" role="button" tabindex="0">${e.photo ? '<span class="jphoto"><img data-photo="' + esc(e.id) + '" alt="" loading="lazy"></span>' : ''}<div><small>${D.fmt(e.id, { weekday: 'short', month: 'short', day: 'numeric' })}</small><p>${esc(e.text || '')}</p></div></li>`).join('') + '</ul>'
    : '<p class="empty center">Nothing written yet. One line a day is enough.</p>'}`;
};

/* ---------- actions ---------- */
const GameActions = {
  questDone(el) { UI.sqSkip = 0; Store.set('sq:' + el.dataset.date + ':' + Store.uid(), el.dataset.q); try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* no haptics here */ } },
  questSkip() { UI.sqSkip = (UI.sqSkip || 0) + 1; render('nav'); },
  chalPick() {
    const hs = Store.list('habit:').filter(h => h.kind !== 'num' && !h.limit);
    Sheet.open('Pick a challenge', '<p class="fine">Check it in every day. One missed day and it starts over.</p><ul class="plain pick">' + hs.map(h => `<li><div><b>${esc(h.name)}</b><small>${P.streak(h.id)} in a row now · best ${G.bestRun(h.id)}</small></div><span><button class="btn sm" data-act="chalStart" data-habit="${esc(h.id)}" data-days="7">7 days</button> <button class="btn sm" data-act="chalStart" data-habit="${esc(h.id)}" data-days="21">21 days</button></span></li>`).join('') + '</ul>', { noFocus: true });
  },
  chalStart(el) { Sheet.close(true); Store.set('chal:' + Store.uid(), { habit: el.dataset.habit, days: Number(el.dataset.days) || 7, start: D.today() }); toast('Challenge started. Day one is today.'); },
  chalDrop(el) { if (!el.dataset.armed) { el.dataset.armed = 1; el.textContent = 'Tap again to give up'; return; } Store.del('chal:' + el.dataset.id); },
  journalOpen(el) { journalSheet(el.dataset.date || D.today()); },
  journalSave(el) {
    const d = el.dataset.date, text = (document.getElementById('jtext').value || '').trim(), f = document.getElementById('jfile'), file = f && f.files && f.files[0], old = Store.get('j:' + d, {});
    const save = photo => { if (!text && !photo) { if (old.text || old.photo) Store.del('j:' + d); } else Store.set('j:' + d, { text, photo: !!photo }); };
    Sheet.close(true);
    if (!file) { save(old.photo); return; }
    Photos.shrink(file).then(b => Photos.put(d, b)).then(() => save(true), e => { toast((e && e.message) || 'The photo could not be saved.'); save(old.photo); });
  },
  journalDel(el) { if (!el.dataset.armed) { el.dataset.armed = 1; el.textContent = 'Tap again to delete'; return; } const d = el.dataset.date; Sheet.close(true); Photos.del(d); Store.del('j:' + d); },
  /* amount, then one tap on the category saves it */
  quickSpend(el) {
    const d = (el && el.dataset.date) || D.today();
    Sheet.open('Log spending', `<label class="field" for="qsamt"><span>Amount</span><input id="qsamt" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0"></label>
      <div class="pillgrid">${['Food', 'Gas', 'Other'].map(c => '<button class="btn big" data-act="saveSpend" data-date="' + d + '" data-cat="' + c + '">' + c + '</button>').join('')}</div>
      <p class="fine">Type the amount, then tap what it was. That saves it.</p>`);
    const i = document.getElementById('qsamt'); if (i) i.focus();
  },
  saveSpend(el) {
    const i = document.getElementById('qsamt'), amt = Number(i && i.value) || 0, d = el.dataset.date;
    if (amt <= 0) { toast('Type the amount first.'); if (i) i.focus(); return; }
    Sheet.close(true); Store.set('spend:' + d + ':' + Store.uid(), { amt, cat: el.dataset.cat }, true); Store.set('h:' + d + ':h-spend', 1);
    toast(money(amt) + ' logged. ' + money(M.spendMonth(d.slice(0, 7))) + ' this month.');
  }
};
document.addEventListener('change', e => { if (e.target && e.target.id === 'jfile') { const n = document.getElementById('jfname'), f = e.target.files && e.target.files[0]; if (n) n.textContent = f ? 'Photo chosen. Save to keep it.' : ''; } });
window.addEventListener('resize', () => FX.nav());

/* UI regression checks on the demo plan. Needs Playwright with Chromium and the app served on port 8765:
   python3 -m http.server 8765 &   then   node dev/tests/ui-regression.js   Exits 1 if any check fails. */
const { chromium } = require('playwright');
const R = []; const ok = (n, c, d) => { R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
(async () => {
  const b = await chromium.launch();
  for (const [name, w, h, rm] of [['se', 375, 667, false], ['pro', 393, 852, false], ['desk', 1280, 800, false], ['pro-reduced', 393, 852, true]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', serviceWorkers: 'block', reducedMotion: rm ? 'reduce' : 'no-preference', hasTouch: w < 500 });
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
    await p.goto('http://localhost:8765/'); await p.waitForSelector('.xpline'); await p.waitForTimeout(3000);
    const xp = () => p.evaluate(() => G.state().xp);
    // tabs
    for (const t of ['goals', 'money', 'planner', 'more', 'today']) { await p.click('#nav [data-tab=' + t + ']'); await p.waitForTimeout(450); const s = await p.evaluate(() => ({ tab: document.getElementById('view').dataset.tab, on: document.querySelector('#nav button.on').dataset.tab, glow: document.querySelector('.navglow').getBoundingClientRect().left, btn: document.querySelector('#nav button.on').getBoundingClientRect().left, anim: document.getAnimations().filter(a => a.playState === 'running' && !(a.effect.target && a.effect.target.closest && a.effect.target.closest('.halo, .cdline, .now-tag'))).length })); ok(name + ' tab ' + t, s.tab === t && s.on === t && Math.abs(s.glow - s.btn) < 1.5, 'indicator offset ' + (s.glow - s.btn).toFixed(1) + 'px, animations still running after 450ms: ' + s.anim); }
    // nav layout stable: widths equal before/after switching
    const widths = await p.evaluate(() => Array.from(document.querySelectorAll('#nav button')).map(x => Math.round(x.getBoundingClientRect().width)));
    ok(name + ' nav buttons equal width, >=44', new Set(widths).size === 1 && widths[0] >= 44, widths.join(','));
    // check-in and undo, XP once
    const x0 = await xp(); await p.click('[data-act=habitToggle][data-id=h-food]'); await p.waitForTimeout(120);
    const just = await p.evaluate(() => document.querySelectorAll('.just').length); const chips = await p.evaluate(() => document.querySelectorAll('.xpfly').length);
    const x1 = await xp(); await p.waitForTimeout(500); const x1b = await xp();
    ok(name + ' check-in gives +5 once', x1 - x0 === 5 && x1b === x1, (x1 - x0) + ' XP, chips shown ' + chips + ', elements animated ' + just);
    ok(name + ' only the changed control animates', rm ? just === 0 : just === 1, just + ' marked');
    await p.click('[data-act=habitToggle][data-id=h-food]'); await p.waitForTimeout(300); const x2 = await xp();
    ok(name + ' undo takes the XP back', x2 === x0, x2 + ' vs ' + x0);
    // double tap fast
    await p.evaluate(() => { const el = document.querySelector('[data-act=habitToggle][data-id=h-bed]'); el.click(); }); await p.evaluate(() => { const el = document.querySelector('[data-act=habitToggle][data-id=h-bed]'); el.click(); el.ownerDocument.querySelector('[data-act=habitToggle][data-id=h-bed]').click(); });
    await p.waitForTimeout(300); const x3 = await xp(); ok(name + ' three rapid taps end at one award', x3 - x0 === 5, (x3 - x0) + ' XP');
    // task done + undo
    const xa = await xp(); await p.click('[data-act=doneNow]'); await p.waitForTimeout(700); const xb = await xp();
    ok(name + ' task done awards once', xb - xa === 20, (xb - xa) + ' XP'); await p.evaluate(() => { const s = document.getElementById('sheet'); if (!s.hidden) Sheet.close(true); }); await p.waitForTimeout(300);
    // counters
    const xc = await xp(); await p.click('[data-act=habitStep][data-id=h-study][data-d="0.5"]'); await p.waitForTimeout(200); await p.click('[data-act=habitStep][data-id=h-study][data-d="-0.5"]'); await p.waitForTimeout(200);
    ok(name + ' counter plus then minus nets zero', (await xp()) === xc);
    const hours = await p.evaluate(() => { const els = Array.from(document.querySelectorAll('.hour')).map(e => e.getBoundingClientRect()); const rows = {}; els.forEach(r => { rows[Math.round(r.top)] = (rows[Math.round(r.top)] || 0) + 1; }); const lab = Array.from(document.querySelectorAll('.hour span')).every(s => s.scrollWidth <= s.clientWidth); const btn = Array.from(document.querySelectorAll('.pm button')).map(e => e.getBoundingClientRect()).every(r => r.width >= 43.5 && r.height >= 43.5); return { rows: Object.values(rows).join('+'), lab, btn, widths: [...new Set(els.map(r => Math.round(r.width)))].join(',') }; });
    ok(name + ' counters balanced', (hours.rows === '2+2' || hours.rows === '4') && hours.lab && hours.btn, 'rows ' + hours.rows + ', widths ' + hours.widths + ', labels fit ' + hours.lab + ', 44px buttons ' + hours.btn);
    // add sheet: focus, trap, escape, restore
    await p.focus('#fab'); await p.keyboard.press('Enter'); await p.waitForTimeout(450);
    const f1 = await p.evaluate(() => ({ open: !document.getElementById('sheet').hidden, inside: document.getElementById('sheet').contains(document.activeElement) }));
    for (let i = 0; i < 12; i++) await p.keyboard.press('Tab'); const f2 = await p.evaluate(() => document.getElementById('sheet').contains(document.activeElement));
    await p.keyboard.press('Escape'); await p.waitForTimeout(350); const f3 = await p.evaluate(() => ({ hidden: document.getElementById('sheet').hidden, back: document.activeElement && document.activeElement.id }));
    ok(name + ' Add sheet focus in, trapped, Escape closes, focus back', f1.open && f1.inside && f2 && f3.hidden && f3.back === 'fab', JSON.stringify([f1, f2, f3]));
    // add -> spending, saved once
    await p.click('#fab'); await p.waitForTimeout(400); await p.click('[data-act=quickSpend]'); await p.waitForTimeout(300); await p.fill('#qsamt', '7'); await p.click('[data-act=saveSpend][data-cat=Gas]'); await p.waitForTimeout(400);
    ok(name + ' Add > Spending saves one record', (await p.evaluate(() => Store.list('spend:' + D.today() + ':').length)) === 1);
    // journal
    const xj = await xp(); await p.click('.jline'); await p.waitForTimeout(400); await p.fill('#jtext', 'Preview check.'); await p.click('[data-act=journalSave]'); await p.waitForTimeout(500);
    const xj2 = await xp(); await p.click('.jline'); await p.waitForTimeout(400); await p.fill('#jtext', 'Preview check, edited.'); await p.click('[data-act=journalSave]'); await p.waitForTimeout(500);
    ok(name + ' journal line +10 once, edit adds nothing', xj2 - xj === 10 && (await xp()) === xj2, (xj2 - xj) + ' then ' + ((await xp()) - xj2));
    await p.evaluate(() => go('journal')); await p.waitForTimeout(450); ok(name + ' journal page lists the entry', (await p.locator('ul.jlist li').count()) === 1);
    // money
    await p.click('#nav [data-tab=money]'); await p.waitForTimeout(450); await p.click('.money-hero [data-act=moveMoney]'); await p.waitForTimeout(400); await p.fill('#f-amount', '300'); await p.click('#editform [type=submit]'); await p.waitForTimeout(500);
    ok(name + ' Money: a move is logged and shown', (await p.evaluate(() => M.moved())) === 300 && /300/.test(await p.textContent('.mh-num')));
    // nothing real under the dock at the end of the page
    for (const t of ['today', 'money', 'level', 'more', 'planner', 'goals', 'journal', 'progress', 'habits']) {
      await p.evaluate(x => go(x), t); await p.waitForTimeout(350); await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(80);
      const o = await p.evaluate(() => { const kids = document.getElementById('view').children, last = kids[kids.length - 1].getBoundingClientRect(), nav = document.getElementById('nav').getBoundingClientRect(), fab = document.getElementById('fab').getBoundingClientRect(); return { gap: Math.round(Math.min(nav.top, fab.top) - last.bottom), x: document.documentElement.scrollWidth > window.innerWidth, fabNav: fab.left - nav.right }; });
      ok(name + ' ' + t + ' ends clear of the dock, no sideways scroll', o.gap >= 8 && !o.x && o.fabNav >= 6, 'gap ' + o.gap + 'px');
    }
    // target sizes on Today (element box plus the declared hit extension)
    await p.evaluate(() => { go('today'); window.scrollTo(0, 0); }); await p.waitForTimeout(350);
    const small = await p.evaluate(() => Array.from(document.querySelectorAll('#view button, #view [role=button], #nav button, #fab')).filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); const a = getComputedStyle(e, '::after'); const ext = a.content !== 'none' && a.position === 'absolute' ? -parseFloat(a.top) || 0 : 0; return { c: e.className || e.id, w: r.width + 2 * ext, h: r.height + 2 * ext }; }).filter(x => x.w < 43.5 || x.h < 43.5).map(x => x.c + ' ' + Math.round(x.w) + 'x' + Math.round(x.h)));
    ok(name + ' Today targets >= 44', small.length === 0, [...new Set(small)].join('; '));
    ok(name + ' no script errors', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  console.log(R.join('\n')); console.log('\n' + R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length);
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})();

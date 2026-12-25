/* Tab-switch checks on the demo plan (rapid taps, scroll, themes, reduced motion). Same setup as ui-regression.js. */
const { chromium } = require('playwright');
const R = []; const ok = (n, c, d) => R.push((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : ''));
(async () => {
  const b = await chromium.launch();
  for (const [name, w, h, scheme, rm] of [['se dark', 375, 667, 'dark', false], ['pro light', 393, 852, 'light', false], ['desk dark', 1280, 800, 'dark', false], ['pro reduced', 393, 852, 'dark', true]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, serviceWorkers: 'block', reducedMotion: rm ? 'reduce' : 'no-preference' });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8765/'); await p.waitForSelector('.xpline'); await p.waitForTimeout(2800);
    // a burst of taps inside one task, and taps one frame apart: the screen must always be the last one tapped
    const burst = await p.evaluate(async () => { const seq = ['goals', 'money', 'planner', 'more', 'today', 'money', 'goals', 'more', 'planner', 'today', 'goals']; let bad = 0; const nav0 = JSON.stringify(document.getElementById('nav').getBoundingClientRect()), fab0 = JSON.stringify(document.getElementById('fab').getBoundingClientRect());
      const check = t => { const v = document.getElementById('view'); if (v.dataset.tab !== t || document.querySelector('#nav button.on').dataset.tab !== t || !v.children.length || JSON.stringify(document.getElementById('nav').getBoundingClientRect()) !== nav0 || JSON.stringify(document.getElementById('fab').getBoundingClientRect()) !== fab0 || scrollY !== 0) bad++; };
      for (const t of seq) { document.querySelector('#nav [data-tab=' + t + ']').click(); check(t); }
      for (const t of seq) { document.querySelector('#nav [data-tab=' + t + ']').click(); check(t); await new Promise(r => requestAnimationFrame(r)); check(t); }
      for (let i = 0; i < 40; i++) { const t = seq[i % seq.length]; document.querySelector('#nav [data-tab=' + t + ']').click(); await new Promise(r => setTimeout(r, 7 + (i * 13) % 60)); check(t); }
      return bad; });
    ok(name + ' 62 rapid switches: always the tapped tab, never empty, dock and scroll fixed', burst === 0, burst + ' bad states');
    // minimum visibility of the new screen at any sampled frame
    const vis = await p.evaluate(async () => { let min = 1; for (const t of ['goals', 'money', 'planner', 'more', 'today']) { document.querySelector('#nav [data-tab=' + t + ']').click(); for (let i = 0; i < 24; i++) { await new Promise(r => requestAnimationFrame(r)); for (const c of document.getElementById('view').children) min = Math.min(min, parseFloat(getComputedStyle(c).opacity)); } } return min; });
    ok(name + ' new screen never transparent', vis >= 0.5, 'lowest block opacity over 120 frames: ' + vis.toFixed(2));
    // settles: nothing left running, class cleaned on redraw, no replay on a same-screen change
    await p.click('#nav [data-tab=today]'); await p.waitForTimeout(900);
    const settle = await p.evaluate(() => document.getAnimations().filter(a => a.animationName === 'arrive' && a.playState === 'running').length);
    await p.click('[data-act=habitToggle][data-id=h-food]'); await p.waitForTimeout(40);
    const replay = await p.evaluate(() => ({ arrive: document.getAnimations().filter(a => a.animationName === 'arrive').length, fill: document.getAnimations().filter(a => a.animationName === 'fill').length, cls: document.getElementById('view').classList.contains('enter') }));
    ok(name + ' arrival ends and is not replayed by a check-in', settle === 0 && replay.arrive === 0 && replay.fill === 0 && !replay.cls, JSON.stringify(replay));
    await p.click('[data-act=habitToggle][data-id=h-food]');
    // from a scrolled position
    for (const t of ['money', 'today', 'more']) { await p.evaluate(() => window.scrollTo(0, 600)); await p.waitForTimeout(60); const navA = await p.evaluate(() => document.getElementById('nav').getBoundingClientRect().top); await p.click('#nav [data-tab=' + t + ']'); const s = await p.evaluate(() => ({ y: scrollY, nav: document.getElementById('nav').getBoundingClientRect().top, top: document.getElementById('view').firstElementChild.getBoundingClientRect().top })); ok(name + ' switch to ' + t + ' from a scrolled page starts at the top, dock unmoved', s.y === 0 && s.nav === navA && s.top >= 0 && s.top < 80, JSON.stringify(s)); await p.waitForTimeout(350); }
    if (rm) ok(name + ' reduced motion: nothing animates on a switch', await p.evaluate(() => { document.querySelector('#nav [data-tab=goals]').click(); return document.getAnimations().filter(a => a.playState === 'running').length === 0; }));
    // sub-pages and back
    for (const t of ['level', 'journal', 'progress', 'habits']) { const r = await p.evaluate(x => { go(x); const v = document.getElementById('view'); return v.dataset.tab === x && v.dataset.dir === 'up'; }, t); ok(name + ' sub-page ' + t, r); }
    ok(name + ' no script errors', !errs.length, errs.join('|')); await ctx.close();
  }
  console.log(R.join('\n')); console.log(R.filter(x => x.startsWith('FAIL')).length + ' failed of ' + R.length); await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})();

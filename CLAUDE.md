# Summit

A personal year planner: an installable web app (PWA) with no build step. Plain HTML, CSS and classic
JavaScript files, served as they are by GitHub Pages from the root of the `main` branch. A push to `main`
is a release.

## The rule that matters most

This repository is public. It must never contain personal data: no names, employers, money figures, goals,
task titles or account names belonging to the person who uses it. Their plan lives in a separate private
repository that the app reads at run time with a token the user enters on each device. Everything personal
goes there, never here. Before every commit, search the changed files for anything that looks personal.

## Layout

- `index.html`, `css/app.css`: the shell and all styles (dark first, one accent colour).
- `js/core.js`: dates (`D`), the key-value store (`Store`), sync (`Sync`), schedule logic (`P`), money (`M`).
- `js/ui.js`: icons, drawings, charts, the sheet and form helpers.
- `js/widgets.js`, `js/views.js`, `js/pages.js`: the screens. Today shows one next action at a time.
- `js/game.js`: the Level page (XP, challenges, days clean), the Money tab, the journal, photo storage and the
  motion helpers (`FX`). It loads before `main.js`; its actions are merged in there as `GameActions`.
- `js/main.js`: actions, forms, events, startup.
- `sw.js`: service worker, network first. Bump `VERSION` in it with every change to the app files, or
  installed copies keep the old ones.
- `widget.js`: a script the user copies from the app into Scriptable (iPhone widgets). The app fills in the
  `__PLACEHOLDER__` values when copying.
- `js/sync-core.js`, `js/sync-idb.js`, `js/sync-account.js`, `js/sync-supabase.js`: account sync, not part of the
  app yet (merge rule, bounds, per-account transactional store and outbox, engine, IndexedDB driver, sign-in
  session, provider adapter). Not loaded by `index.html` or cached by `sw.js`; keep it that way until integration
  is approved. Read `dev/SYNC.md`, then `dev/SYNC-M3.md`. Sign-in by email code is simulated only. No project
  address or key belongs in this repository. `js/sync-backup.js` is the independent backup and restore; nothing
  real moves until every part of `dev/SYNC-GATE-B.md` is done (B1 and B2 passed on the hosted project; B3 iPhone
  preview built in `dev/b3/` and tested locally only, see `dev/SYNC-GATE-B3.md`; no mail route for anyone but the owner). Current state in one page: `dev/SYNC-STATUS.md`. A test page for a phone needs a different HOST from the planner's: another repository
  under the same account is the same origin and is not isolation.
- `supabase/migrations/`: the database side (tables, lock-down, push and pull functions, session check). **Both
  files are applied to the development project and frozen: never edit them, add a new file.** The test suite
  checks their fingerprints. Read `dev/SYNC-M2.md` and `dev/SYNC-SESSIONS.md` (hosted evidence; Gate A passed);
  `bash dev/tests/db/run.sh`, `hosted-scripts.sh` and `recovery-script.sh` in the same folder test locally. This session cannot reach
  the hosted project (`dev/SYNC-ACCESS.md`); the administrator runs `dev/hosted/` and reports back.
- `dev/`: development helpers only. `sample-plan.json` is a demo plan with made-up data;
  `widget-preview.html` draws the widget script in a browser; `serve.ps1` is a preview server for Windows.

## Data model

Every record is `key -> [timestamp, value]`. Plan records have timestamp 0; the user's changes carry the
time they were made; a null value means deleted. Two devices merge by keeping the newer record of each key.
Keys in use: `meta:*`, `area:`, `goal:`, `course:`, `cycle:`, `ms:`, `task:`, `habit:`, `debt:`, `bud:`,
`done:<date>:<taskId>`, `h:<date>:<habitId>`, `skip:<date>:<taskId>`, `energy:<date>`, `spend:<date>:<id>`,
`box:<n>`, `led:<id>`, `bal:<debt>:<month>`, `focus:now`, `push:<device>`, `sq:<date>:<id>` (a side quest done),
`j:<date>` (journal line; its photo stays in IndexedDB on the device), `chal:<id>` (`{habit, days, start}`).

XP and the level are never stored. `G.tally()` in `core.js` works them out from the records every time, so an
undone record takes its XP back and two devices always agree. Habit flags the game layer reads: `vice` (shown
as days clean), `body` with `dayTarget` (sleep, water), `xp` (points per unit of a number habit).

Sync reads `plan.json` and `inbox.jsonl` and reads and writes `state.json` and `widget.json` in the private
repository through the GitHub Contents API. The same matching rules (`P.matches`, `P.tasksOn`) exist in
`widget.js` and in the private repository's sender scripts; change them together.

## Running and testing

    python3 -m http.server 8765        # then open http://localhost:8765/

On localhost the app loads `dev/sample-plan.json` by itself when no plan is stored. Check changes at a phone
width (375 by 812) in both light and dark, and watch the console.

    node --test dev/tests/sync.test.js     # the sync engine, no dependencies
    node dev/tests/ui-sync-idb.js          # the same store on real IndexedDB, two pages at once
    node --test dev/tests/account.test.js  # sign-in, sessions, per-account caches (simulated)
    node --test dev/tests/backup.test.js   # export, wipe, restore, compare (made-up records)
    node dev/tests/ui-account.js           # the development sign-in page (simulated)
    bash dev/tests/db/b2-page.sh           # the one-off email-code test page (dev/b2), built and run locally
    node --test dev/tests/b2-build.test.js # which addresses and endpoints that page's build accepts
    bash dev/tests/db/b3-page.sh           # Summit Preview (dev/b3), the separate installable test app, run locally
    node --test dev/tests/b3-build.test.js # what its build accepts and produces
    node dev/tests/ui-regression.js        # the app on the demo plan; needs Playwright and the server above
    node dev/tests/ui-tabs.js              # tab switching

Tests use made-up data only. Never point them at a real plan or a real account.

## Design direction

Function first. Very little on screen, one next action at a time, details behind a tap. It has to be quick
and pleasant enough to open every day. Do not add explanations, dashboards or settings to the main screens.

## Shape, surfaces and motion

All of it is tokens at the top of `css/app.css`; use them instead of new numbers.

- Radii: `--r-s` 14 (controls), `--r-m` 20 (rows, tiles), `--r-l` 24 (cards), `--r-xl` 30 (hero cards, dock, sheet).
- Surfaces share one recipe (`--shadow` plus `--sheen`) in the "surfaces" block. Tap feedback is one rule list in
  the "touch" block. Small controls get a 44-point target through an invisible `::after`.
- The dock: the five-tab bar and the round add button share one band at the bottom, so nothing floats over
  content. Tab labels are always visible so the bar never changes width.
- Motion tokens: `--dur-press` 110 ms, `--dur-fast` 180 ms, `--dur-base` 280 ms, `--dur-slow` 520 ms; `--out`
  (decelerate, SwiftUI `.easeOut`) and `--spring` (small bounded overshoot, about
  `.spring(response: 0.35, dampingFraction: 0.7)`). Only transform and opacity are animated.
- A new screen (`go()`): drawn in the same turn as the tap, then its blocks settle in with a capped stagger,
  sideways between tabs and upward for sub-pages; progress bars fill once. There is no exit animation and no
  View Transitions API: fading the old screen out first left an empty frame in between. `render()` removes the
  `enter` class, so only `go()` plays the arrival. A redraw of the same screen animates nothing except (a) the control whose `data-s`
  state changed, which gets the class `just`, and (b) bars with `data-p`, which move from their old value
  (`FX.mark`, `FX.bars`). Give new stateful controls a `data-s="key=state"` and new bars a `data-p`.
- One piece of feedback at a time: a level-up replaces the XP chip and the day-closed burst.
- The sheet moves focus in, keeps Tab inside, closes on Escape and returns focus to what opened it.
- Reduced motion turns every animation and transition off; nothing may depend on an animation finishing.

## Writing in the app

Short, plain sentences. No exclamation marks. Sentence case. No spaces around em dashes.

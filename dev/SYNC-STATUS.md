# Account sync: where things stand

One page. Details are in the documents named in each row. Updated 31 December 2026.

**Production:** the planner is v12 on `main` (`54771dd`), still using its GitHub sync. Nothing in this work is part
of it. All account-sync work is on the branch `claude/account-sync-foundation` and has never been merged.

| Step | State | Evidence | Document |
| --- | --- | --- | --- |
| M1 sync engine, outbox, merge rule | Done, local tests | 18 engine tests; two-page IndexedDB 15 | `dev/SYNC.md` |
| M2 database: tables, lock-down, push and pull | Applied to the development project; **frozen** | fingerprint `0141886b…e057`, 9,976 bytes | `dev/SYNC-M2.md` |
| Session check: a signed-out session stops at once | Applied to the development project; **frozen** | fingerprint `9e5143e7…5bf2`, 3,699 bytes | `dev/SYNC-SESSIONS.md` |
| Gate A: lock-down, isolation, direct access, revocation | **Passed on hosted**, made-up users, both key kinds | 74 checks at `53d08c1` | `dev/SYNC-SESSIONS.md` section 5 |
| M3 preparation: sign-in session, adapter, development page | Done, simulated; not in the app | 11 account tests; page 29 | `dev/SYNC-M3.md` |
| Backup and restore module | Done, local | 7 drill tests | `dev/SYNC-GATE-B.md` |
| Gate B1: recovery on hosted, made-up records | **Passed on hosted**, one run, publishable key | 36 of 36 at `2bf54f6` | `dev/SYNC-GATE-B.md` |
| Gate B2: one real email code to the owner | **Passed on hosted**, 25 Dec 2026 | six checks, clean-up verified, at `6013b67` | `dev/SYNC-GATE-B.md` |
| Gate B3: installed app on a real iPhone | **Incomplete, not passed.** The 31 Dec idle check measured 69 h 36 min 42 s (two extra openings on 28 Dec restarted the interval): still signed in, same 10 records and fingerprint, no code needed, but **about 2 h 23 min short of 72 hours, so not a three-day pass.** Pending owner decision: strict repeat not before 3 Jan 17:07:05 UTC, or an explicit waiver. Clean-up still open. By the owner's decision of 30 Dec the idle validation is the one-day and three-day checks; the seven-day check is out of the gate, with one technical reason for it flagged as a separate decision. Published from `5627d2d` as package `8433548944ff` on its own free host, verified (14 files). Evidenced on the real iPhone: sign-in by code and recovery in Safari and in the installed app; the installed app's separate store, marked persistent after sign-in; offline edits with a cold reopen while offline, then resync; two copies converging after an offline conflict; still signed in after a restart and 15 h 46 min; the installed app still working after Safari signed out; **delete and reinstall recovered all 10 made-up records with the identical fingerprint `08d810c491ca`**. Restart and Safari sign-out rest on the owner's confirmation. Mail rollback verified. **One-day idle interval passed** (28 Dec: opened after 40 h 39 min, still signed in, same 10 records and fingerprint, no code needed). iPhone 12 Pro Max, iOS 26.5. **Not yet:** a three-day pass or a recorded waiver, then a reviewed handoff, then clean-up. Not reported: the shared value shown | real: checkpoints 26 Dec (three) and 28 Dec; local: 57 page checks, 7 build tests | `dev/SYNC-GATE-B3.md` |
| B4 pause and restore; B5 recovery written and tried; B6 decisions | Open | none | `dev/SYNC-GATE-B.md` |
| Wiring the app to all this; the real migration | Not started; after every gate | none | `dev/SYNC-M3.md`, `dev/SYNC-GATE-B.md` |

**Standing rules**

- Both migration files are frozen; a database change is a new file. A test checks their fingerprints.
- No project address, key, email address or personal data in this repository. This session has never connected to
  the hosted project; the administrator runs the scripts in `dev/hosted/` and reports back.
- Free plans only. No trial, card, domain or paid feature without separate approval.
- The sync files are not loaded by `index.html` or cached by `sw.js`.
- A test page for a phone needs a different **host** from the planner's. A different path or repository under the
  same account is the same origin.

**Known limits to carry forward**

- Mail: the free project's built-in sign-in email is a link, not a code, and cannot be edited. B2 used a temporary
  mail setup that has been removed. There is no mail route for anyone but the owner. The project's code length is
  8; the app's field takes 6.
- B3 is part-way: one disposable user with made-up records and live sessions is kept on the development project,
  the preview site is still published, and the reinstalled app and the Mac browser are still signed in. All of
  it is kept on purpose until the idle checks are done, then cleaned up. The temporary mail setup is rolled back.
- Never exercised: three or more days of idle time on the phone. WebKit has not
  been run in any automated test.
- The free plan may pause and has no automatic backups; export is the backup.
- The session check protects only the two sync functions.
- Journal photos stay on the device.

**To run everything locally** (made-up data only; needs Node, Playwright and a local PostgreSQL):
`node --test dev/tests/sync.test.js dev/tests/account.test.js dev/tests/backup.test.js dev/tests/b2-build.test.js`,
`dev/tests/b3-build.test.js`, then `bash dev/tests/db/run.sh`, `hosted-scripts.sh`, `recovery-script.sh`, `b2-page.sh` and
`b3-page.sh` in `dev/tests/db/`,
then the four `dev/tests/ui-*.js` scripts with `python3 -m http.server 8765` running.

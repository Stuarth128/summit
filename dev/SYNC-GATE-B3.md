# Gate B3: Summit Preview on a real iPhone

Status: **in progress on real devices; the gate is incomplete and not passed.** The package is published on its
own free host and verified. Evidenced on the real iPhone so far (see "Real-device evidence so far"): sign-in by code and recovery in Safari
and in the installed app, the installed app's separate store, offline edits with a cold reopen, resync, and two
copies converging after an offline conflict, a phone restart, sign-out in Safari with the installed app still
working, and delete and reinstall with full recovery. The temporary mail setup has been rolled back. The one-day idle interval has passed
(checkpoint 4). **Still open: the 3-day idle interval and the final clean-up. Until both are done the gate is not passed.** The
check on 31 December measured 69 h 36 min 42 s, about 2 h 23 min short of 72 hours, because the app had been
opened twice more on 28 December: a good observation, **not a three-day pass** (checkpoint 5). The owner's
decision between a strict repeat and a deliberate waiver is pending. By the owner's decision of 30 December the idle validation is the one-day and three-day checks; the
seven-day check is no longer part of the gate (see "Idle scope"). Originally:
package built and tested locally only. Approved by the owner on 25 December 2026
as an isolated iPhone preview. The administrator sets up the free organization and site and coordinates the
phone test; this repository only provides the package, the checks and this document.

B3 answers what nothing so far can: does sign-in and sync keep working as an installed Home Screen app on the
real phone, offline, across restarts, in two copies at once, and after a delete and reinstall.

## Real-device evidence so far

Checkpoint at 2026-12-26 01:14 UTC, as reported by the administrator from the owner's evidence text. No address,
code, key or project address was given to this session. The preview host contains an account name, so it is
written here as `summit-preview-<owner>.github.io`.

**Deployment**

| Item | As reported |
| --- | --- |
| Source | This repository at `5627d2dbf1f354c64edbfcb1737d15c1cef5513d` |
| Host | A separate free Pages repository, `summit-preview-<owner>/summit-preview-<owner>.github.io`, served over HTTPS at the root of `https://summit-preview-<owner>.github.io` |
| Deploy | Commit `8834006d496252a1c8528008149cf6d3171062e3` in that repository; Actions run `51871020991` |
| Verification | `verify.sh` passed after the deploy: exactly the 14 files |
| Package | `8433548944ff` |
| Service side | One disposable user created beforehand. Temporary free Resend SMTP active, six-digit code. Rate limit 2 emails an hour and 60-second minimum, both unchanged. Public sign-up off. No real records. |

**What each store showed** (times UTC, 26 December 2026)

| Store | Evidence |
| --- | --- |
| Mac, browser tab, device `c699f2` (an extra store, not in the plan) | Request accepted 00:43:29. Signed in with the code 00:45:37, account `b29906`. Two made-up notes uploaded, 0 waiting, fingerprint `9e96407dea42`, position 2. |
| iPhone, browser tab, device `8613d5` (the real phone; browser and iOS version not yet recorded) | First opened 00:49:17. Request accepted 00:50:15. Signed in 00:51:53, same account. Synced at 00:51:54 with 2 changed here: the Mac's two notes arrived. Two more notes added and synced: 4 records, 0 deleted, 0 waiting, fingerprint `4b7442d2b283`, position 4. |
| iPhone, installed app, device `441193` | Opened 00:53:48 as an installed app: a distinct, empty, signed-out store, other storage none. Two requests failed with `rate_limited`, at 00:54:22 and 00:55:33. Count 2 of 3. **Not signed in.** |

In all three: service worker in control with package `8433548944ff`; other storage none; storage marked
persistent: no.

**What this establishes**

- The published package is the built one, on a host separate from the planner's.
- Real mail arrived twice and sign-in by code worked in a browser on two real devices.
- **Recovery in a browser:** a second real device signed in and received the first device's records.
- **Installed mode and isolation:** on this phone the installed app has its own storage, separate from the
  browser's, and starts empty and signed out.
- The project's rate limit is real and was respected: the third and fourth requests inside the hour were
  refused by the project, and the app counted both.

**What it does not establish. None of these may be inferred:**

- Anything about the installed app once signed in. It has not signed in.
- **Opening offline from cold.** "Service worker in control" is not that. It needs airplane mode on **and**
  Wi-Fi off, the app closed from the app switcher, then opened.
- That storage will not be marked persistent after sign-in. The "no" readings in the browser stores are after
  sign-in; the installed app's "no" is from a signed-out store, where the app has not yet asked. Read it again
  after the installed sign-in.
- Offline edits, conflict, restart, sign-out, reinstall, idle time: not started.
- Which browser and iOS version the phone used: to be written down.

**Next, as planned at checkpoint 1** (steps 1 to 3 are now done except restart and sign-out; see checkpoint 2)

1. Installed app: one request is left in that store. Not before 01:57 UTC. If the project refuses it, stop: no
   reset of the count, no other route, no change to the rate limit.
2. After the installed sign-in: it must show the same 4 records and fingerprint `4b7442d2b283` (or the current
   one in the iPhone browser, if anything was added since). Copy the evidence, including the persistence line.
3. Parts 4 to 7 of the checklist: truly offline edits, cold reopen with edits waiting, resync, the conflict,
   restart, sign-out in one copy with the other still working.
4. Part 8, reinstall: at least an hour after the installed app's accepted request, and not before the project's
   rate window allows it.
5. Mail rollback after the reinstall sign-in. Then the idle checks.

### Checkpoint 2: 2026-12-26 06:20 UTC

From the owner's evidence text, as reported by the administrator. The published package is unchanged:
`8433548944ff`, from `5627d2d`. Times are UTC on 26 December 2026. Same account tag `b29906` throughout.

**Installed app signs in and recovers** (device `441193`)

| Time | Event |
| --- | --- |
| 05:02:33 | Code request 3 of 3 accepted by the project. That store has no requests left. |
| 05:02:51 | Signed in with the six-digit code; the 4 existing records arrived at once. |
| 05:03:00, 05:03:01 | Two more made-up notes added and synced: 6 records, 0 waiting, fingerprint `353ddbb6d314`, position 6. |
| after sign-in | Storage marked persistent: **yes**. Service worker in control. |

Mail: Resend's own list shows this as the fourth email in total (one for B2, then B3 on the Mac, in Safari and in
the installed app), status Opened. The fourth B3 email, for the reinstall, has not been sent.

The iPhone browser store (device `8613d5`) is confirmed by the owner as **Safari**. The iPhone model and iOS
version have still not been given.

**Offline, in the installed app**

| Time | Event |
| --- | --- |
| 05:04:16 | Connection lost. |
| 05:04:46, 05:04:56 | A note added and a note changed, offline. |
| 05:05:14 | **Opened again from cold while offline:** still signed in, 7 records, 2 waiting, fingerprint `8ba752d2ffb4`, position 6. |
| 05:05:58 | Connection returned. |
| 05:06:19 | Opened again, online. |
| 05:06:25 | Synced, sent 2: 0 waiting, 7 records, the same fingerprint `8ba752d2ffb4`, position 8. |

**Two copies, one conflict** (Safari `8613d5` and the installed app `441193`)

| Time | Copy | Event |
| --- | --- | --- |
| 05:07:20 | Safari | Synced, 3 changed here. |
| 05:07:47 | Safari | Offline. |
| 05:07:57 | Safari | Set the shared value. |
| 05:08:21 | Installed | Connection lost. |
| 05:08:22 | Installed | Set the shared value (the later one). |
| 05:08:27 | Installed | Added a note. |
| 05:08:50 | Safari | Connection returned. |
| 05:09:06 | Safari | Synced, sent 1. |
| 05:09:13 | Installed | Synced, sent 2. |
| 05:09:18 | Safari | Synced, 2 changed here. |

Afterwards both copies: 9 records, 0 deleted, 0 waiting, the same fingerprint `1cd13db51ca6`, position 11, the
same account, different device tags.

**What checkpoint 2 adds**

- The installed app signs in by code and recovers the account's records. Checklist part 3.
- The installed store is marked persistent after sign-in on this phone. (Safari's was not.)
- **Offline works in the installed app, from cold:** edits made offline were kept, the app opened offline after
  being closed, still signed in, and the edits uploaded when the connection returned. Checklist part 4.
- **Two copies converge after a conflict:** identical fingerprints mean identical records, shared value included.
  Checklist part 5.

**Limits of that evidence**

- **Which shared value won was not separately reported.** The fingerprints prove both copies hold the same value.
  That it is the later one (the installed app's, 05:08:22) follows from the merge rule and the local tests, but
  the text shown on screen was asked for and has not been reported. Treat "the later one won" as expected, not
  observed.
- The evidence text does not say how the connection was cut. That it was airplane mode with Wi-Fi off is as
  instructed, not independently shown; the app's own log does show "connection lost" and an opening marked
  offline.
- iPhone model and iOS version: still missing.

**Not yet evidenced, as of 06:20 UTC** (items 1 to 3 were done later; see checkpoint 3)

1. Part 6: a full phone restart, then the installed app still signed in with the same fingerprint.
2. Part 7: sign out in Safari only (project refuses the old session, nothing left there), then "Sync now" in the
   installed app still works.
3. Part 8: delete the Preview app only, reinstall, sign in with one code in the fresh store (not before 06:03
   UTC and inside the project's rate window), and recover the same fingerprint.
4. The three idle intervals.
5. Clean-up of every store (the Mac browser included), deletion of the test user, the mail rollback, and taking
   the site down.

The temporary mail setup, the 2-an-hour limit and the 60-second minimum stay exactly as they are until the
reinstall sign-in is evidenced. Nothing is to be run or changed meanwhile.

### Checkpoint 3: 2026-12-26, after 21:42 UTC

From the owner's evidence text and confirmations, as reported by the administrator. Package unchanged:
`8433548944ff`, from `5627d2d`. Times are UTC on 26 December 2026. Same account tag `b29906` throughout.

**Restart, and the installed app after a long gap** (device `441193`)

| Time | Event |
| --- | --- |
| 20:55:52 | Opened 15 h 46 min after the last entry: still signed in, 9 records, fingerprint `1cd13db51ca6`, position 11, 0 waiting, persistent yes. |
| 20:55:54 | Synced, nothing changed. |
| 21:35:40 | Synced, nothing changed. |
| 21:35:43 | A note added. |
| 21:35:44 | Synced, sent 1: 10 records, 0 deleted, 0 waiting, fingerprint `08d810c491ca`, position 12. |

The owner confirmed two things in words: the iPhone was **fully restarted before** the 20:55:52 opening, and
**Safari was signed out before** the note and upload at 21:35.

**Delete and reinstall** (the Preview app only)

| Time | Event |
| --- | --- |
| 21:37:44 | First opening of a new store: "first time in this store", no device name yet, signed out, 0 records, position 0, 0 waiting, codes 0 of 3, persistent no, service worker in control with the same package. |
| 21:40:39 | One code requested; accepted by the project. |
| 21:40:51 | Signed in with the six-digit code. Pulled 10 at once, sent 0. |
| after sign-in | New device tag `931fdb`, same account, persistent yes, 10 records, fingerprint `08d810c491ca`, position 12, 0 waiting. |
| 21:42:29 | Synced, nothing changed. |

**What checkpoint 3 adds**

- **Part 6, restart:** after a full restart and almost 16 hours, the installed app was still signed in with the
  same records and fingerprint, and no code was needed.
- **Part 7, sign-out in one copy:** after Safari was signed out, the installed app's session still worked: it
  uploaded a new note.
- **Part 8, reinstall: recovery passes on the real iPhone.** A deleted and reinstalled app started as a new,
  empty, signed-out store, signed in with one code, and recovered all 10 records with the identical fingerprint
  and position.
- Four B3 codes were used in all (Mac browser, Safari, installed app, reinstalled app), one per store.

**Limits of that evidence**

- **The restart and the Safari sign-out rest on the owner's confirmation.** The app's log cannot show a restart,
  and no evidence text was taken from Safari at sign-out. So Safari's own result ("nothing is left here and the
  project refuses the old session") is **not evidenced** on the phone; what is evidenced is that the installed
  app kept working afterwards. The refusal of a signed-out session by the real project was shown in Gate A and
  B2, not here.
- The 15 h 46 min gap is a real elapsed time in the log, but it is under one day and is not one of the idle
  intervals.
- Which shared value won: still not reported. No inference.
- iPhone model and iOS version: still not reported. No inference.

**Mail rollback, verified in the development project's settings** (reported by the administrator)

| Item | Read back |
| --- | --- |
| Template | Default "Magic link" template restored: success message, default subject and body exactly. |
| Code length | Back to 8. Expiry 3,600 seconds, unchanged. |
| Custom SMTP | Disabled: success message and the toggle off. |
| Rate | Built-in 2 an hour, as stated by the disable dialog. Minimum interval 60 seconds, unchanged. |
| Sign-ups | Public sign-up still closed. |
| Resend | The temporary sending-only key for B3 revoked; no API keys remain. No secret was captured anywhere. |

With the mailer back to its default, **no further code can be issued**. If the installed app asks for a sign-in
during the idle checks, that is a finding to record; it is not to be worked around.

**Still open. B3 is incomplete until both are done.**

1. **The idle intervals. None has been measured.** The owner has been asked to leave the Preview closed until at
   least 21:42:29 UTC on 27 December. The intervals are at least 1 day, then at least 3 days, then at least 7
   days, each uninterrupted and measured from the previous opening, each proved by the log line that states the
   elapsed time.
2. **Clean-up, after the idle checks:** "Clear this preview" in the installed app and the Mac browser (and
   Safari, if it holds anything), remove the app, delete the test user and confirm rows 0 and 0, take the site
   down. Until then the test account, its made-up records, the preview site and the live sessions are kept on
   purpose. Nothing is to be deleted and nothing moves to production.

### Checkpoint 4: 28 December 2026, the one-day idle interval

From the owner's evidence text, as reported by the administrator. Same source `5627d2d`, package `8433548944ff`.
Installed Preview, device `931fdb`, account `b29906`. Times UTC.

| Time | Event |
| --- | --- |
| 26 Dec 21:42:29 | Last entry before the gap (a sync with nothing changed). |
| 28 Dec 14:21:34 | Opened as installed app, **40 h 39 min after the last entry**, as stated by the app's own log. |
| 28 Dec 14:21:36, 14:21:41 | Synced online twice, successfully, nothing changed. |

State on opening: still signed in, persistent yes, service worker in control, 10 made-up records, 0 deleted,
0 waiting, fingerprint `08d810c491ca`, position 12: identical to checkpoint 3. Codes requested still 1 of 3, so
no code was needed.

**The one-day idle interval: PASSED.** The measured interval is 40 h 39 min, uninterrupted. Staying signed in
across it also means the session renewed by itself, since an access token lasts one hour.

Device, confirmed separately by the owner: **iPhone 12 Pro Max, iOS 26.5.**

**Next**

- **3-day interval:** at least 3 days measured from 28 Dec 14:21:41 UTC, so not before 31 Dec 14:21:41 UTC
  (08:21:41 in Honduras). The owner has been asked to leave only the Preview closed until after 08:22 Honduras
  time on 31 December.
- ~~7-day interval~~: removed from the gate by the owner on 30 December; see "Idle scope".
- Then the reviewed handoff and the clean-up.

Still not reported, and not inferred: which shared value was shown after the conflict.

### Checkpoint 5: 31 December 2026, the three-day check fell short of 72 hours

From the owner's evidence text, received 31 Dec 17:07 UTC, as reported by the administrator. Installed iPhone
app, device `931fdb`, account `b29906`, built from `5627d2dbf1f354c64edbfcb1737d15c1cef5513d`, package
`8433548944ff`. Times UTC.

| Time | Log entry |
| --- | --- |
| 28 Dec 14:21:34 to 14:21:41 | Checkpoint 4: opened, synced twice. |
| 28 Dec 16:53:55 | **Opened again.** |
| 28 Dec 16:53:57 | Synced. |
| 28 Dec 19:30:13 | **Opened again.** |
| 28 Dec 19:30:15 | Synced. **This is the last entry before the gap.** |
| 31 Dec 17:06:57 | Opened; the app's log says 2 d 21 h after the last entry. |
| 31 Dec 17:06:59, 17:07:05 | Synced twice: sent 0, changed 0, refused 0. |

State on opening: signed in, online, service worker in control, persistent yes, 10 records, 0 deleted,
0 waiting, fingerprint `08d810c491ca`, position 12, codes 1 of 3, no other storage. Identical to checkpoints 3
and 4. No code was needed.

**The measured uninterrupted interval is 69 h 36 min 42 s** (28 Dec 19:30:15 to 31 Dec 17:06:57). That is
**2 h 23 min 18 s short of 72 hours.** The two extra openings on 28 December restarted the interval after the
14:21:41 mark this runbook had counted from, so the earliest valid time had moved to 31 Dec 19:30:15 UTC.

**Result: not a three-day pass.** It is a successful observation of retention, session renewal and sync after
69.6 hours idle. It is recorded as exactly that.

**Decision pending with the owner. Neither option has been taken.**

| Option | What it means | Cost | What it adds |
| --- | --- | --- | --- |
| Strict repeat | Leave the Preview closed from 31 Dec 17:07:05 UTC. Open it once, not before **3 Jan 17:07:05 UTC** (11:07:05 in Honduras). | Three more days. Clean-up and everything waiting on B3 move to 3 January or later. No money, no mail. | A three-day pass as the gate defines it. |
| Deliberate waiver | The owner explicitly accepts 69 h 36 min as sufficient for this gate. The record says "waived at 69 h 36 min", never "passed". | None in time. The record carries a waiver. | Nothing new technically. |

Technical note for the decision: no known mechanism changes between 69.6 and 72 hours. An access token lasts one
hour, so the session had already renewed across a gap about seventy times longer; sessions on this project are
not time-boxed; the one storage rule that depends on elapsed days sits at seven. So a strict repeat is not
expected to show anything different. Its value is that the gate means what it says.

If the repeat is chosen: any opening before the time above restarts the interval again, which is what happened
here. A reminder set some minutes after the earliest time, and no opening in between, avoids a second miss.

The seven-day check stays out of the gate, as decided on 30 December.

### Idle scope: owner decision, 30 December 2026

**The planned idle validation is the first check (done, 40 h 39 min) and the three-day check only.** The
seven-day interval written into this runbook earlier is withdrawn from the gate. The three-day interval is not
shortened: it is at least 72 hours from 28 Dec 14:21:41 UTC, so not before 31 Dec 14:21:41 UTC. The check is
scheduled for 31 December at 08:25 Honduras time (14:25 UTC), which satisfies it.

**One specific technical reason a seven-day check would still tell us something. This is flagged for a separate
decision, not added back.**

- WebKit has a rule that removes a site's script-written storage (which is where this app keeps its session and
  records) after **seven days** of browser use without the person interacting with that site. A three-day check
  does not cross that line; only a check at seven days or more does.
- As far as is known, that rule applies to sites in Safari and **not** to an app added to the Home Screen, and
  this installed store reported "persistent: yes". Both point to the installed app being safe. Neither is proof,
  and the WebKit documentation could not be re-read from this session, so this is stated from general knowledge.
- Nothing on the service side changes at seven days: sessions on this project are not time-boxed, and a session
  renews whenever the app is opened.
- What is at stake if the assumption is wrong: after a week unopened, the installed app would start empty and
  signed out. Records are not lost (they are on the service and come back on sign-in), but the person would need
  a new code.

Options for the owner, none taken:

| Option | Cost | What it gives |
| --- | --- | --- |
| A. Close B3 after the three-day check, as decided. Record the seven-day question as a known, untested limit. | None | B3 closes on 31 December. The limit is carried into the later decisions (B6) and would show itself in real use as a sign-in prompt, not as lost data. |
| B. After the three-day check, leave only the installed Preview on the phone, untouched, and open it once on or after 7 January. Everything else proceeds. | Clean-up of the test user and the site waits about a week. No money, no mail, no effort until then. | Direct evidence across the seven-day line on this phone and iOS version. |

Recommendation: A matches the decision and is reasonable given the two signs above. B is the only way to
replace an assumption with evidence, and costs only a delayed clean-up. This is the owner's call.

### After the three-day check: verification, handoff, clean-up

Nothing below is done before the three-day evidence exists **and** an explicit, reviewed handoff says to proceed.
No paid service is involved at any step.

**1. Is the three-day evidence acceptable?** From the installed app's evidence text (device `931fdb`):

- [ ] A log line "opened as installed app, … after the last entry" showing **at least 3 d 0 h**, and the two
      timestamps either side of the gap at least 72 hours apart. The interval runs from the **last log entry of
      any kind**; as of checkpoint 5 that is 31 Dec 17:07:05 UTC, so not before 3 Jan 17:07:05 UTC. (Or: an
      explicit owner waiver of the 31 December result, recorded as a waiver.)
- [ ] Package `8433548944ff`, built from `5627d2d…`; service worker in control.
- [ ] Session: signed in, account `b29906`; codes requested still 1 of 3.
- [ ] Records 10, deleted 0, waiting 0, fingerprint `08d810c491ca`, position 12.
- [ ] A sync after opening that completed (sent 0, changed 0 is the expected result).
- [ ] Other storage visible: none.

If the app opens signed out or asks for a code: that is the finding. No code can be issued (the mailer is back
to its default) and none is to be arranged. Record exactly what the evidence shows and stop for a decision.

**2. Verification before anything is removed** (administrator; read-only)

- [ ] `bash dev/b3/verify.sh https://summit-preview-<owner>.github.io <package folder>` still ends `VERIFIED`.
      (If the folder is gone, rebuilding from `5627d2d` with the same two addresses gives the same package
      version.)
- [ ] `dev/hosted/readback2.sql`: everything as recorded except the row counts, which should show the one test
      account and its made-up records.
- [ ] Settings read back: default link template, code length 8, custom SMTP off, 2 an hour, 60 seconds, public
      sign-up off. Resend: no API keys.
- [ ] The planner on the phone opens and works as before.

**3. Reviewed handoff.** The evidence and the three lists above go to the owner and to this session. The gate
result is written into this document first: what passed, on whose evidence, and the limits. Clean-up starts only
after that entry is committed and the owner says go.

**4. Clean-up, in this order** (each line reported back as done; never a key, address or code)

Devices first, while the account still exists, so each copy can end its own session:

- [ ] iPhone, installed Preview: tick, "Clear this preview"; expect `CLEARED: VERIFIED`; copy that text. Then
      remove the Preview from the Home Screen. **Not the planner's icon.**
- [ ] iPhone, Safari: open the preview address. It should be signed out. Tick, "Clear this preview"; expect
      `CLEARED: VERIFIED`.
- [ ] Mac browser: open the preview address (it is still signed in there). Tick, "Clear this preview"; expect
      `CLEARED: VERIFIED`.

Service:

- [ ] Confirm the test user has no session left. Delete that one user.
- [ ] `readback2.sql`: rows 0 and 0, everything else exactly as recorded after B2.

Site:

- [ ] Turn Pages off; delete the repository; delete the organization.
- [ ] Confirm the address no longer serves the app.

Local:

- [ ] Delete the package folder and any temporary checkout.
- [ ] The free Resend account may stay or go: the owner's choice. It holds no key.

**5. Close-out.** Record the clean-up read-backs here and in `dev/SYNC-STATUS.md`. Not touched by any of this:
the planner, its data, `main`, the migrations, the project's schema. B4 to B6 remain open after B3, and nothing
moves to production.

## What Summit Preview is

A small separate app in `dev/b3/`. It is not the planner and not the B2 page. It shares no file with the planner
except the four sync files under test, which are copied unchanged.

| Property | How |
| --- | --- |
| Its own place | Built for the root of one host, `https://<organization>.github.io`. The build refuses the planner's host, anything that is not exactly `https://<host>`, and an endpoint that is not exactly `https://<project>.supabase.co`. The app refuses to run at any other address or in a frame. |
| Its own identity | Web manifest id `/summit-preview`, name "Summit Preview", short name "Preview", its own icon (marked PRE), `start_url` and `scope` both `/`. |
| Its own service worker | Caches only the package's twelve app files, answers only requests for those, never touches a request to the project, and only ever deletes caches named `summit-b3-…`. |
| Fails closed | On opening and on every redraw it lists the storage, databases and caches at its address. Anything of the planner's, or anything it did not create, and it stops with no sign-in offered. |
| Policy | `default-src 'none'; script-src 'self'; style-src 'self'; connect-src <the project>; img-src 'self'; manifest-src 'self'; worker-src 'self'`; fonts, media, objects, frames, base and forms all `'none'`. No inline script or style, no wildcard. (A meta-tag policy cannot forbid framing; the script refuses frames.) |
| No real records | Records cannot be typed. Buttons generate notes such as "made-up, installed app a1b2c3, 14:02:07". |
| No secrets in the package | The build stops on anything shaped like a key or an email address. The public key and the address are typed into the app on the phone. |
| Updates are never forced | A newer package downloads and waits. The app shows "Apply the update"; nothing changes until it is pressed. |
| Evidence is safe to share | Address, mode, package version, counts, a fingerprint of the records, and a time-stamped log. No address, code, key or token. |

**What it keeps on the phone**, all under names beginning `summit-b3`: the session (as in the real app this
includes the signed-in address), the public key, a random device name, the log, the count of codes requested,
one database per account, and the offline copy. Sign-out removes the session, key and records and checks.
"Clear this preview" removes everything except the count of codes. Removing the app from the Home Screen removes
that copy's storage, which is what the reinstall test relies on.

**The package is exactly 14 files:** `index.html`, `b3.css`, `b3.js`, `config.js`, `sw.js`,
`manifest.webmanifest`, `icon-180.png`, `icon-192.png`, `icon-512.png`, the four `sync-*.js` files, and
`MANIFEST.txt` listing the fingerprints of the other thirteen. The package version is a fingerprint of the files
and the two addresses, so any change is a new version.

## Email codes: a fixed budget

Safari and the installed app are separate stores on the phone, so each signs in separately, and a reinstalled
app is a third. Each store allows **at most three requests, at least a minute apart, counting failures**, and
nothing is ever re-sent automatically. The intended total was **three emails**; the real run began with an extra
sign-in on a Mac, so it now needs **four accepted codes** (Mac browser, iPhone browser, installed app, installed
app after reinstall). The original plan:

| When | Store | Emails |
| --- | --- | --- |
| Day 1, first hour | Safari | 1 |
| Day 1, first hour | Installed app | 1 |
| Day 1, at least an hour later | Installed app after delete and reinstall | 1 |

The project's own limit is 2 an hour, counted across every store. Keep it there. With the Mac detour, the
installed app's request had to wait for the next hour, and the reinstall request must wait at least an hour after
that one. If a request fails or a code is missed,
wait for the next hour; do not raise the limit and do not send test emails from the dashboard. The week-idle
check should need no new code: the session renews by itself. If it does ask for one, that is a finding to
record, and one more request is available in that store.

Mail is the same temporary setup as B2, put in place privately by the administrator, with the same rules
(`dev/SYNC-GATE-B.md`, "Rules for option 1"): free plan, sending-only key typed into the project settings, the
owner's own inbox only, code length set to 6 and the template showing the code with no link. **It has to stay in
place until the reinstall sign-in is done**, then be rolled back in full.

## Build, publish, verify

The administrator, on a checkout of the commit named in the handoff:

    node dev/b3/build.js --out ~/summit-b3-package \
      --endpoint https://<project>.supabase.co \
      --origin https://<organization>.github.io \
      --planner-host <the host the planner is served from>

It prints the 13 fingerprints and the package version. Keep the folder: it is the reference for every later check.

1. Owner or administrator: create a free GitHub organization for this only. Free plan, no trial, no payment
   method. If any is asked for, stop.
2. Create one public repository in it named exactly `<organization>.github.io`.
3. Upload exactly the 14 files to the root of its default branch. Nothing else: no README, no licence.
4. Turn on Pages for that branch, root folder. No custom domain.
5. `bash dev/b3/verify.sh https://<organization>.github.io ~/summit-b3-package` must end with
   `VERIFIED: the site serves exactly the 14 package files`. It compares every file and the root address byte
   for byte and checks that no planner file is served. Any `DIFF`: stop. Record the first line it prints (package
   version and commit).
6. Administrator: `readback2.sql` rows 0 and 0; mail in place as above; the owner's exact address added as the
   one confirmed user.

## The owner's checklist on the phone

Write down the iPhone model and iOS version first. After each numbered part, press "Copy the evidence" in the
copy you used and send the text. It contains nothing private. Type the address and the codes only into the app.

**Part 1. Safari, before signing in**
1. Open `https://<organization>.github.io/` in Safari. The card must read: "This address" exactly that;
   "Running as" browser tab; "Other storage here" none; "Codes requested" 0 of 3. Anything else: stop.
2. Open the planner as usual and confirm it is unchanged. Go back to the preview: still "none".

**Part 2. Sign in in Safari**
3. Paste the public key, Continue. Type your address, "Send one code". Read the code in Mail, type it, "Sign in".
   Note whether the keyboard offered the code.
4. "Add a note" twice. "Waiting to upload" returns to 0. Note the fingerprint.

**Part 3. Install**
5. Share, "Add to Home Screen". The name offered should be "Summit Preview" with the PRE icon.
6. Open it from the Home Screen. It should open without Safari's bars, read "Running as: installed app", and
   ask for the key and a sign-in: it is a separate store. If it is already signed in, record that instead.
7. Sign in there with a second code. The fingerprint should match Safari's after "Sync now".

**Part 4. Offline**
8. Airplane mode on **and Wi-Fi off** (check both in Control Centre; airplane mode alone can leave Wi-Fi on).
   The card should read "Connection: offline". In the installed app: "Add a note", "Change" a note. "Waiting to upload" shows 2.
9. Close the app from the app switcher and open it again, still fully offline. This cold opening is the offline
   proof; the service worker line alone is not. It must open, still signed in,
   with the same notes and 2 waiting.
10. Airplane mode off. "Sync now" if it has not done so. Waiting returns to 0.

**Part 5. Two copies at once**
11. Airplane mode on. In Safari: "Set it from this copy". In the installed app: "Set it from this copy", then
    "Add a note". Airplane mode off. "Sync now" in Safari, then the app, then Safari again.
12. Both must show the same shared value (the later one) and the same fingerprint.

**Part 6. Restart**
13. Turn the phone off and on. Open the installed app. Still signed in, same fingerprint, no code needed.

**Part 7. Sign out in one copy**
14. In Safari: "Sign out". Expect "Nothing is left here and the project refuses the old session".
15. The installed app must still be signed in and "Sync now" must still work.

**Part 8. Delete and reinstall** (at least an hour after part 3; this is the PREVIEW app only)
16. Note the installed app's fingerprint. Delete "Summit Preview" from the Home Screen. **Do not touch the
    planner's icon.**
17. Open the address in Safari, add it to the Home Screen again, open it. It should be empty and signed out.
18. Sign in with a third code. After "Sync now" the fingerprint must match the one noted.

**Part 9. Finish for the day**
19. Leave the installed app signed in for the idle check below. Send the evidence from each copy.

**Lifecycle and week-idle, recorded separately and only when the time has really passed**
- Three separate, uninterrupted intervals, each measured from the last time the installed app was opened: at
  least 1 day, then at least 3 days, then at least 7 days. Opening the app in between restarts the interval, so
  the three take about 11 days in all. At the end of each: open the installed app, press "Sync now", copy the
  evidence. The log line "opened as installed app, 7 d 2 h after the last entry" is the proof; the interval
  recorded is the one the log shows, not the one intended. Record
  whether it was still signed in, whether records were intact, and whether a code was needed.
- The mail setup can be rolled back before this; if the app asks for a code after a week, record that and decide
  then.
- None of this may be marked passed before the evidence shows the elapsed time.

**At the end:** in every store that was used, tick and press "Clear this preview": the installed app, the
iPhone browser, **and the Mac browser**, which is a separate store holding a signed-in session. Then remove the
app from the Home Screen.

## What the local tests show, and what only the phone can

Local, simulated (`bash dev/tests/db/b3-page.sh`, `node --test dev/tests/b3-build.test.js`): Chromium on Linux,
a local stand-in for the project, a made-up address, separate browser profiles standing in for the phone's
separate stores.

| Checked locally | Still to be seen on the real iPhone |
| --- | --- |
| The build accepts one exact shape of address and endpoint and refuses the rest; exact file list; no key or address in the package | The organization host really is a different origin on the phone, with the planner in use |
| Refuses another address, a frame, planner storage, unknown storage, unknown databases | Add to Home Screen offers the right name and icon and opens standalone |
| Service worker takes control, stores exactly the package, opens offline after reload and after closing | Whether Safari and the installed app really have separate storage on this iOS version |
| Sign-in by code, wrong code refused, session survives reopening | Real mail arrives; whether the keyboard offers the code |
| Offline edits wait and upload later | Airplane mode, app switcher close, phone restart |
| Two stores: separate sessions, same records, a conflict settles the same way in both; two tabs of one store stay in step | The same with Safari and the installed app side by side |
| Sign-out refuses with unsent changes, then leaves nothing and the old session is refused; the other copy keeps working | The same on the phone |
| A fresh store signs in and recovers everything | Delete and reinstall on the phone |
| Three-request limit per store, failures counted, a minute apart, survives reload | The project's real rate limit and real delivery times |
| An update waits and is applied only on request; clear removes everything and checks | How iOS treats a waiting update in an installed app |
| Evidence holds nothing private | Storage after 1, 3 and 7 idle days; behaviour under low storage; Safari's own WebKit engine |

WebKit could not be run here: this environment has Chromium only, and installing another browser engine was not
attempted. So **no WebKit or Safari behaviour has been tested at all**, simulated or otherwise.

## Rollback and clean-up

- **Before anyone signs in:** if `verify.sh` shows any difference, delete the uploaded files or turn Pages off.
  Nothing else exists to undo.
- **Replace a bad package:** build again from the commit named in the handoff (or an earlier pinned one) with the
  same two addresses, upload over the old files, run `verify.sh`. Installed copies show "Apply the update".
- **End of test, in this order:** (1) "Clear this preview" in each copy, the Mac browser included, and remove the
  app from the Home Screen;
  (2) administrator: confirm no session, delete the one user, `readback2.sql` rows 0 and 0; (3) the mail rollback
  in `dev/SYNC-GATE-B.md`, all eight steps, including code length back to 8 and the temporary key deleted;
  (4) turn Pages off, delete the repository, then the organization; (5) confirm the address no longer serves the
  app. An installed copy that was not cleared would still open from its offline copy until removed, which is why
  step 1 comes first.
- **Nothing to undo elsewhere:** the planner, its data, `main`, the migrations and the project's schema are not
  touched by any of this.

## Open

The site, the mail setup and the test user are in place (see "Real-device evidence so far"). Still open:

1. The 3-day idle interval: measured 69 h 36 min 42 s on 31 December, short of 72 hours; strict repeat (not before
   3 Jan 17:07:05 UTC) or an explicit waiver is the owner's pending decision. (The one-day interval passed on 28 December: 40 h 39 min. The 7-day
   interval is no longer part of the gate.)
2. Final clean-up of every store, the user and the site, after the idle checks.
3. Not reported, and not needed for the two items above: the shared value shown after the conflict, and evidence
   text from Safari at sign-out. (The device is an iPhone 12 Pro Max on iOS 26.5.)

Done: checklist parts 1 to 8, and the mail rollback.

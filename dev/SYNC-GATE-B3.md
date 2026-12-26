# Gate B3: Summit Preview on a real iPhone

Status: **package built and tested locally only. Nothing is deployed, no organization or site exists, no mail has
been sent, and nothing has run on a phone. No part of B3 is passed.** Approved by the owner on 25 December 2026
as an isolated iPhone preview. The administrator sets up the free organization and site and coordinates the
phone test; this repository only provides the package, the checks and this document.

B3 answers what nothing so far can: does sign-in and sync keep working as an installed Home Screen app on the
real phone, offline, across restarts, in two copies at once, and after a delete and reinstall.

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
nothing is ever re-sent automatically. The intended total is **three emails**:

| When | Store | Emails |
| --- | --- | --- |
| Day 1, first hour | Safari | 1 |
| Day 1, first hour | Installed app | 1 |
| Day 1, at least an hour later | Installed app after delete and reinstall | 1 |

The project's own limit is 2 an hour. Keep it there: the plan fits it. If a request fails or a code is missed,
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
8. Airplane mode on. In the installed app: "Add a note", "Change" a note. "Waiting to upload" shows 2.
9. Close the app from the app switcher and open it again, still in airplane mode. It must open, still signed in,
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
- After 1 day, 3 days and 7 days without opening it: open the installed app, press "Sync now", copy the evidence.
  The log line "opened as installed app, 7 d 2 h after the last entry" is the proof of elapsed time. Record
  whether it was still signed in, whether records were intact, and whether a code was needed.
- The mail setup can be rolled back before this; if the app asks for a code after a week, record that and decide
  then.
- None of this may be marked passed before the evidence shows the elapsed time.

**At the end:** in each copy, tick and press "Clear this preview", then remove the app from the Home Screen.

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
- **End of test, in this order:** (1) "Clear this preview" in each copy and remove the app from the Home Screen;
  (2) administrator: confirm no session, delete the one user, `readback2.sql` rows 0 and 0; (3) the mail rollback
  in `dev/SYNC-GATE-B.md`, all eight steps, including code length back to 8 and the temporary key deleted;
  (4) turn Pages off, delete the repository, then the organization; (5) confirm the address no longer serves the
  app. An installed copy that was not cleared would still open from its offline copy until removed, which is why
  step 1 comes first.
- **Nothing to undo elsewhere:** the planner, its data, `main`, the migrations and the project's schema are not
  touched by any of this.

## Open before the phone test can start

1. The free organization and its Pages site do not exist yet (administrator).
2. The temporary mail setup is not in place, and must stay until the reinstall sign-in (administrator).
3. The one test user does not exist (administrator).
4. The planner's host must be given to the build (administrator knows it; it is not written here).

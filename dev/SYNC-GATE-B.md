# Gate B: real email, backup and recovery

Status: **B1 and B2 have passed on the hosted development project** (results below). B3 (the installed app on a
real iPhone) has not been started and needs its own approval. B4 to B6 are open. Gate A passed earlier; see `dev/SYNC-SESSIONS.md`.

Until every part of Gate B is done and written down, the app keeps its existing GitHub sync, nothing here is
part of the app, and no real record goes into any hosted project. Everything stays on free plans.

## The local recovery harness (made-up records only)

| File | What it is |
| --- | --- |
| `js/sync-backup.js` | Makes an independent backup file of an account and restores from one. No network code; reads and writes only through `AccountStore`. Not loaded by the app. |
| `dev/tests/backup.test.js` | The drill and its failure cases, 7 tests. Simulated service. |
| `dev/account.html` | "Export a backup" and "Restore from a backup file" on the development page; covered by `dev/tests/ui-account.js`. |

    node --test dev/tests/backup.test.js

**The file** is the app's existing backup format with two additions, a record count and a SHA-256 fingerprint
over every record: `{ format: "summit-backup", version: 2, saved, count, sha256, kv: { key: [time, value, device] } }`.
Because the format is the existing one, the app as it is today can also open the file. That is the independent
route: a backup does not depend on the new sync code to be read.

**What the drill proves, locally:**

1. **Export, lose everything, restore.** 1,504 made-up records (tasks, check-ins, study hours, journal lines,
   money boxes, plan seeds, and deletions) are exported, the device and the account are thrown away, the file is
   restored into a different, empty account, uploaded, and pulled by a third device. Compared record by record:
   none missing, none extra, none different; same fingerprint as the file; same XP total; each record uploaded
   exactly once.
2. **Independent route.** The same file loaded into the app's own store gives the same XP.
3. **Bad files.** Ten kinds of damaged, cut-short, altered or foreign file are refused with a plain reason, and
   nothing is written.
4. **Repeat and merge.** Restoring twice changes nothing the second time. A record changed after the backup is
   not replaced by the older one in the file. The exact mode refuses an account that is not empty.
5. **Failure part-way.** A failed save imports nothing at all. An upload that breaks, loses an answer and is
   resumed after the app is reopened finishes with every record present once.
6. **Rollback.** If what was written does not match the file, the device is put back exactly as it was:
   records, outbox, cursor and clock.
7. **No reach.** The backup code contains no network call and no use of the app's storage or the old sync.

**What it does not prove:** anything about the hosted project, about Safari or an iPhone, or about real records.
The harness never reads the existing GitHub data, the private repository, or the installed app's storage.

## Gate B, part by part

Each part needs its own approval before it starts. Report results as text; never keys, passwords, codes or tokens.

### B1. Recovery drill on the hosted development project (made-up records)

Status: **PASSED on the hosted development project**, one run, publishable key, 36 of 36 checks. The results as
reported are in "B1 hosted results" below. The script also passes against a local stand-in with both kinds of
key (`bash dev/tests/db/recovery-script.sh`), which is not hosted evidence.

The script is `dev/hosted/recovery-check.js`. It uses the app's own sync, adapter and backup code and the app's
own XP code. Node has no IndexedDB, so each "device" keeps its records in the in-memory database driver the
engine tests use; every stage starts from wholly empty storage. It signs the two test users in by password. It
never deletes anything on the project, never uses an administrator key, and never prints or stores a key,
password, token or address.

**It proves two separate things:**

1. **Clean-device recovery, no backup involved.** Account A is filled with 1,604 made-up records (153 of them
   deletions), uploaded in 9 batches. A second empty device reads them back in 4 pages; that readback is the
   reference. A third, wholly fresh device then signs in to A and must end up with the same records one by one,
   the same count, deletions, fingerprint and XP, and nothing waiting to upload.
2. **Independent export and restore into a different account.** A fresh device exports A to a local file. The
   administrator deletes A. The file is checked, restored into the empty account B, and uploaded. Another wholly
   fresh device signs in to B and must hold exactly the file's records, with the same fingerprint and XP as the
   original account.

All record times are between 27 and 41 days before the project's own clock (read from its response), so the
project never has to pull one back; the script fails if even one record is adjusted, refused or stale.

**Before starting (administrator):**

- Both migrations applied; `dev/hosted/readback2.sql` shows rows 0 and 0.
- In Authentication, Users: add two users with made-up `example.com` addresses and throwaway passwords,
  confirmed, no mail. Call them A and B. They must be new and empty.
- Check out the commit named in the handoff. Choose an evidence folder **outside** the repository.

**Environment for every command** (nothing is passed on the command line except the stage and the folder):

    export SUPABASE_URL=https://<project>.supabase.co
    export SUPABASE_ANON_KEY=<legacy public anon key>        # or: export SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>
    export TEST_A_EMAIL=... TEST_A_PASSWORD=... TEST_B_EMAIL=... TEST_B_PASSWORD=...
    EV=~/summit-recovery-evidence-1

**The exact sequence:**

| # | Who | Action | Expected |
| --- | --- | --- | --- |
| 1 | script | `node dev/hosted/recovery-check.js seed --dir "$EV"` | 7 PASS, `STAGE seed: PASS`, exit 0 |
| 2 | script | `node dev/hosted/recovery-check.js clean-device --dir "$EV"` | 7 PASS, exit 0 |
| 3 | script | `node dev/hosted/recovery-check.js export --dir "$EV"` | 3 PASS, exit 0; writes `backup-A.json` in the folder |
| 4 | administrator | Delete user A in the dashboard. | A's rows go with the user |
| 5 | script | `node dev/hosted/recovery-check.js verify-gone --dir "$EV"` | 2 PASS, exit 0 |
| 6 | script | `node dev/hosted/recovery-check.js restore --dir "$EV"` | 7 PASS, exit 0 |
| 7 | script | `node dev/hosted/recovery-check.js verify-restore --dir "$EV"` | 8 PASS, exit 0 |
| 8 | administrator | Delete user B. Run `dev/hosted/readback2.sql`. | rows 0 and 0, everything else as before |
| 9 | script | `node dev/hosted/recovery-check.js cleanup-check --dir "$EV"` | 2 PASS, exit 0 |

36 checks in all. Each line is `PASS <what> — <numbers>` or `FAIL ...`; each stage ends with
`STAGE <name>: PASS` or `FAIL` and the kind of key used. The seed stage also prints two `INFO` lines: the clock
difference in seconds, and the reference (`count` 1604, `deletions` 153, a fingerprint, an XP total). The
fingerprint differs from run to run because the times are relative to the day of the run.

**It stops safely.** Exit 2 and `STOPPED: ...` with nothing further changed when: a stage is run before the one
it depends on; a stage that already passed is run again in the same folder; account A or B is not empty when it
must be; B turns out to be the same account as A; a test user cannot sign in. Exit 1 when a check fails. A
failed stage can be run again once the cause is fixed, except that a failed `restore` needs a new empty user B
(delete and re-add it). A whole new run needs a new evidence folder and new users.

**Report back, as text:** the full output of each stage, the two readback values, and whether one or both kinds
of key were used. The evidence folder holds `state.json` (the outputs, no secrets) and `backup-A.json` (made-up
records only); keep or delete it.

Pass for B1: all nine steps as expected on the hosted development project. A second run with the other kind of
key is recommended, with new users and a new folder.

#### B1 hosted results

Run by the administrator on the checkout pinned at commit `2bf54f62bd5d683a865bb36e8cdf4977550c0ea0`, on the free
development project, with the publishable key only. The project had no users; two new, auto-confirmed, made-up
`example.com` password users were created by hand; no mail was sent. Both frozen migration fingerprints were
unchanged. Every stage exited 0.

`readback2.sql` before the run and after clean-up, both exactly:
`{"rows":{"sync_records":0,"sync_accounts":0},"policies":0,"functions":["sync_canon","sync_compare","sync_pull","sync_pull_inner","sync_push","sync_push_inner","sync_session_uid"],"migration":"20261226000000","tables_rls":{"sync_records":true,"sync_accounts":true},"api_executable":["sync_pull:authenticated","sync_push:authenticated"],"api_table_grants":0,"definer_with_path":5}`

| Stage | Result as reported |
| --- | --- |
| seed | 7 PASS. Clock difference 1 s. 1,604 records created, the newest 28 days old. Uploaded in 9 batches: accepted 1,604, adjusted 0, invalid 0, stale 0. Outbox 0. Readback in 4 pages: missing 0, extra 0, different 0. The same records sent again: same 1,604, accepted 0, new versions 0. |
| reference | `{"base":1798128778000,"count":1604,"deletions":153,"sha256":"991cc1e061220f721cdc13603d77aeb9c814b4285b97a37f7f5eda2210e9885d","xp":27037}` |
| clean-device | 7 PASS. Fresh device started at zero; 1,604 of 1,604 records; 153 of 153 deletions; difference 0, 0, 0; same fingerprint (`991cc1e061220f72`); XP 27,037 of 27,037; outbox 0, no uploads. |
| export | 3 PASS. 1,604 records with the same fingerprint; the file on disk complete and unaltered (95 KB); the app's own store gives the same XP from it. |
| (administrator) | User A deleted in the dashboard; only B remained. |
| verify-gone | 2 PASS. A's sign-in refused; the file intact. |
| restore | 7 PASS. B empty. An altered file refused with nothing written, and a faulty restore undone exactly (both local). 1,604 restored; the same restore again changed nothing. Uploaded in 9 batches: accepted 1,604, adjusted 0, invalid 0, stale 0. Outbox 0. |
| verify-restore | 8 PASS. A new device received 4 pages and made no uploads; 1,604 records; difference 0, 0, 0; same fingerprint; 153 deletions; XP 27,037; outbox 0; A still gone. |
| (administrator) | User B deleted; no users left; readback as above, rows 0 and 0. |
| cleanup-check | 2 PASS. Neither A nor B can sign in. |

Total: 36 of 36 hosted checks in one run. The disposable environment and the generated backup file were removed.
No real data, no real email, no production change, no cost.

What this establishes on the real development backend: a wholly fresh device recovers an account exactly from
the service alone; and an independent file restores into a different, empty account exactly, with the original
account gone. Limits: one run, with the publishable key only (both kinds of key passed Gate A separately; no
second B1 run is claimed); the devices were Node processes with an in-memory store, not a browser or a phone;
the users signed in by password, not by email code.

### B2. One email code to the owner's own address

Status: **PASSED on the hosted development project on 25 December 2026**, with one real email to the owner's own
inbox. The results as reported are in "B2 hosted results" below; the sections after it are kept as the record
of how the route was chosen. Originally: blocked on a mail decision. A command-line script (`dev/hosted/otp-check.js`) and a browser page (`dev/b2/`) are written and
have passed only against the local stand-in with a made-up address.

#### B2 hosted results

Reported by the owner at 17:47 Honduras time on 25 December 2026 and checked independently on the same Mac page.
No personal address, key or code was given to this session or written anywhere in this repository.

**Route used:** option 1 below (free Resend as a temporary SMTP server) with the loopback page on the owner's Mac.

| Item | As reported |
| --- | --- |
| Code | Commit `6013b67f9a3d0590b552fa44b21b691654d6ad6d`, built with `--local-hosted` in a temporary checkout on the Mac. Exactly nine files, verified with `verify.sh`. |
| Page | `http://127.0.0.1:8791`, the expected project host, no planner data visible, `0 of 2` at the start. |
| Mail service | Resend free plan (3,000 a month, 100 a day), pay-as-you-go off, no trial, no domain. A temporary key with sending access only, created by the owner and typed privately into the development project's SMTP settings. |
| Project mail settings for the test | SMTP `smtp.resend.com:465` with Resend's test sender. Turning SMTP on unlocked template editing; the template was set to a subject and the code (`{{ .Token }}`), with no link. Code length changed from 8 to 6. The rate limit, which SMTP had raised to 30 an hour, was put back to 2 an hour before the run; minimum interval 60 seconds. Email sign-in on, sign-up and anonymous sign-up off, confirm email on. |
| User | One temporary test account, created by hand and auto-confirmed with no confirmation mail, at the owner's own exact address (the same address as the Resend account). |
| Request | `request 1 of 2: accepted by the project`. One email only. |
| Delivery | One real message, subject "Your Summit development sign-in code", in that exact inbox; shown as Opened in Resend's own list. The code was typed by the owner. |
| The six checks | PASS signed in with the six-digit code, entered 34 s after the request was accepted. PASS one made-up record uploaded; the account held 0 before. PASS an empty second store restored 1 record, identical. PASS the session renews and the renewed token works. PASS signed out. PASS the old session refused at once: HTTP 403, code 28000. |
| Clean-up on the device | VERIFIED: both databases deleted, 0 remaining, 0 storage keys other than the send counter, 0 session storage, 0 cookies. |
| Verdict | `RESULT: PASS` |
| On the service afterwards | 0 sessions for the test user; 1 temporary user; 1 made-up record. That user was then deleted: no users. |
| `readback2.sql`, before the run and at the end | Both exactly: `{"rows":{"sync_records":0,"sync_accounts":0},"policies":0,"functions":["sync_canon","sync_compare","sync_pull","sync_pull_inner","sync_push","sync_push_inner","sync_session_uid"],"migration":"20261226000000","tables_rls":{"sync_records":true,"sync_accounts":true},"api_executable":["sync_pull:authenticated","sync_push:authenticated"],"api_table_grants":0,"definer_with_path":5}` |
| Rollback, read back | Template reset to the default (subject "Your sign-in link", `ConfirmationURL`). Code length back to 8, saved. SMTP disabled. Rate limit 2 an hour and 60 seconds. Sign-up guards unchanged. The temporary Resend key deleted (none remain); the free Resend account remains. |
| Mac | Server stopped and the address no longer reachable; the page closed; the two temporary folders removed. |
| Elsewhere | No production deployment or data; main unchanged at `54771dd`; no charges. |

**What this establishes:** against the real development service, the app's own adapter can request a code, the
code arrives as a real email, signing in with it issues a session, a record syncs and is restored into a second
empty store, the session renews, and after sign-out the old session is refused immediately.

**Limits, which still stand:**

- **One inbox.** The message went to the owner's own address, which is also the Resend account's address.
  Resend's test sender reaches no one else, so this does not show that mail can be sent to any other person.
  There is still no mail route for other users (B6).
- **One browser.** The Mac's in-app browser. Not Safari, not an iPhone, not an installed app.
- **The second store was not a second device.** It was a second empty database in the same page, using the same
  session. Recovery on a separate device with no shared state was shown in B1, by password sign-in.
- **The page cannot be installed**, so nothing about the Home Screen app was tested.
- **The mail setup was temporary and has been removed.** The project is back on its built-in mailer, whose
  sign-in email is a link, not a code, and cannot be edited on the free plan. Sign-in by code will not work
  again until a mail route is put in place.
- The code length was 6 only for the test; the project's own setting is 8. The app's code field accepts exactly
  six digits, so the two must be made to agree when a mail route is chosen.

#### What the real project showed, and the decision it forces

Reported by the administrator from the development project's dashboard; nothing was changed:

- Users: none.
- The "Magic link or OTP" email template is the default and contains **only a link** (`ConfirmationURL`). It
  does not show the six-digit code.
- **Editing the template is disabled on this free project.** The dashboard offers three ways to unlock it: the
  paid plan, a custom SMTP server, or a send-email hook. This is a platform restriction on new free projects
  (changelog entry 46599, "changes to email template customisation on free tier").

So with the built-in mailer, the email the owner would receive has no code in it, and sign-in by code cannot
be tested. Three ways forward. **The owner has not chosen; nothing below has been done.**

| Option | What it is | What it would and would not prove | Cost and risk |
| --- | --- | --- | --- |
| 1. Free Resend as custom SMTP, same-inbox preflight | A free Resend account, its test sender, a send-only key typed privately into the development project's SMTP settings; the template can then be edited to show the code. | Would prove the code path end to end for the owner's own inbox. **It is an unverified preflight**: Resend's own guide for this setup requires a verified domain, and its test sender delivers only to the Resend account's own address. It would not show that mail can reach anyone else, and is not a production mail route. | Free if it works as hoped. **Stop at once if a verified domain is required**: no domain purchase, no trial, no billing, no other provider. A new third-party account and one more secret to remove afterwards. |
| 2. Use the default magic link instead | Request the email as it is and follow the link. | Would prove that the built-in mailer delivers and that a session is issued. **It would not prove the code path the app is built around.** The link opens a browser, not an installed app, which is why the design uses a code; and the link hands the session back in the page address, which this project has so far never allowed. | Free, no new account. Needs new page code to receive the link and a redirect address allowed in the project. Tests something the app will not use. |
| 3. Pause B2 | Leave sign-in by code unproven on the real service until a mail route is decided (already an open decision in B6). | Nothing new. B1 and Gate A stand. | None. B3 can still be planned; anything needing a real sign-in waits. |

Recommendation: option 1 as a strictly bounded preflight, with option 3 as the immediate fallback the moment it
asks for a domain, money or a trial. Option 2 is not a substitute for B2, because it exercises a different
sign-in from the one the app will ship.

**Rules for option 1, if chosen**

- The Resend account is the owner's own, on the free plan, with no payment method. If sign-up asks for one, stop.
- The key is created as **sending access only**, named for this test, and is typed by the owner or the
  administrator directly into the development project's SMTP settings. It is never put in code, a file, a chat,
  a command line or a log, and this session never sees it.
- No personal mailbox password or app password is used for SMTP, ever.
- The sender is Resend's test sender; the only recipient is the exact address of the Resend account, which must
  also be the address added as the project's one user.
- If the dashboard or Resend says a verified domain is needed, or a send is refused for that reason: stop, roll
  back (below), and record B2 as paused.
- **Accepted is not delivered.** The page and the project can report that a request was accepted while no email
  arrives. Evidence of delivery is the owner seeing the message in that exact inbox, plus Resend's own log for
  that message showing it delivered. Both are recorded, separately from the page's result.
- At most two requests in total, including any that fail. The page enforces this; the administrator does not
  send test emails from the dashboard on top of them.

**Rollback for option 1, exact and complete** (do it whether the test passed, failed or was abandoned)

1. Project, Authentication, email settings: switch custom SMTP **off** and save. Confirm the page shows the
   built-in mailer in use again.
2. Project, email templates: reset the "Magic link or OTP" template to its default. Confirm it reads as it did
   before (link only, editing disabled).
3. Project, Authentication rate limits: restore any value that was changed for the test to what it was
   (write the original values down before changing anything).
4. Confirm unchanged: email sign-in on, public sign-up off, anonymous sign-up off, confirm email on, access
   token lifetime 3,600 seconds, reuse detection on.
5. Delete the one user; `dev/hosted/readback2.sql` must show rows 0 and 0, everything else as recorded.
6. Resend: delete the API key made for the test. Confirm it no longer appears. Deleting the Resend account as
   well is the owner's choice.
7. Take down the test page (steps below) if one was published.
8. Report: each step done, with the settings as read back. Never the key, the address or a code.

This is the first use of the app's adapter for sign-in by code against the real service (everything hosted so
far signed test users in by password), and the first real email. The owner's address is personal data: it goes
only into the dashboard and into one environment variable on the machine that runs the script. The script never
prints or stores it, the code, or any token.

**Administrator, before the run**

1. `dev/hosted/readback2.sql`: rows 0 and 0, the rest as recorded.
2. Authentication settings unchanged: email sign-in on, public sign-up off, anonymous sign-up off.
3. The email template must show the six-digit code (`{{ .Token }}`). On this free project it shows only a link
   and cannot be edited with the built-in mailer; see "What the real project showed" above. Do not go further
   until the owner has chosen an option and, for option 1, the template has been edited to show the code.
4. Add the owner's address as a user in Authentication, Users, confirmed. Because the built-in mailer is
   limited and may only deliver to the project's own team, use the address the owner's Supabase account itself
   uses. Do not invite anyone to the dashboard.
5. Note the built-in mailer's limit shown in the dashboard (about two emails an hour): there is one attempt,
   with one spare.

**The run** (on the cloud computer or any machine with the pinned checkout; the owner reads the code from
their own mailbox and supplies it)

    export SUPABASE_URL=https://<project>.supabase.co
    export SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>      # or SUPABASE_ANON_KEY
    export OWNER_EMAIL=<the owner's address>                  # not printed, not stored
    node dev/hosted/otp-check.js request                      # expect: 1 PASS, STAGE request: PASS. Sends ONE email.

6. Owner: note how long the email took, and whether it shows a six-digit code, a link, or both. Do not click
   a link. Do not write the code anywhere but the next command's environment.

        OTP_CODE=<the six digits> node dev/hosted/otp-check.js verify

   Expect 6 PASS and `STAGE verify: PASS`: signed in with the code; one made-up record uploaded; an empty second
   device restores it; the session renews and the renewed token works; signed out; the signed-out session is
   refused at once (`denied-session`, code 28000).
7. Afterwards: `unset OWNER_EMAIL OTP_CODE` and close the shell.

**Administrator, after the run**

8. Confirm in the dashboard that the user has no session left.
9. Delete that user (its one made-up record goes with it) and run `readback2.sql`: rows 0 and 0. Re-adding the
   owner as a user later is a separate step.

**Report back, as text:** the two stage outputs; the arrival time; what the email contained (code, link or
both), without the code; any error's code word. Never the address, the code, or a token.

**If it fails:** `invalid_code` means the code was wrong, expired or already used; do not request another
within the mailer's limit without checking. `rate_limited` means wait. `bad_request` or an unexpected status
means the adapter's request shape may be wrong for the real service: stop and report, that is what this step is
for. Nothing needs undoing: a failed sign-in writes nothing.

Pass for B2: both stages as expected, on the hosted development project, with the owner's own address. That
still leaves the on-screen sign-in in a browser and on a phone, which is B3.

#### B2 on the owner's Mac, served from loopback only (the route that was used)

Status: **used for the real test, which passed**; see "B2 hosted results". The steps are kept for the record and
for any repeat.

**What was verified, as reported by the administrator on the owner's Mac:** the checkout pinned at commit
`72be94743146855f685229dc530a6da8e2f62cc3` was cloned into a temporary folder and served at
`http://127.0.0.1:8765`, bound to loopback only. A browser on the Mac loaded `dev/account.html` with all its
scripts, and a simulated run was completed: a made-up user, a simulated six-digit code, a first restore of zero
records, sign-out, the pretend service emptied; the tab was closed and the server stopped. That shows a browser
on the Mac can reach a loopback page there. It involved no real service.

**So B2 needs no public page.** A page served from the Mac to the Mac's own browser is private to that machine:
no certificate, no warning to click through, nothing on the local network, no tunnel, nothing published. This is
still not B3: it is an ordinary browser tab on a Mac, not the installed app on the iPhone.

**The build mode for this:** `--local-hosted`. It accepts exactly a page address of `http://127.0.0.1:<port>`
(not `localhost`, not another interface, no path; ports 1024 to 65535, and not 8765, where the repository's own
demo data may live) and exactly an `https://<project>.supabase.co` endpoint. The package is the same nine files
with the same policy and the same safeguards. The adapter is **not** told to accept a plain-http endpoint: that
switch exists for the automated tests only.

**Steps on the Mac** (only once a mail option is chosen and in place; the owner is at the keyboard for 6 to 9)

1. Administrator: clone the commit named in the handoff into a new temporary folder, as before.
2. Build, choosing one port and keeping to it:

       node dev/b2/build.js --local-hosted --out ~/summit-b2-package \
         --endpoint https://<project>.supabase.co \
         --origin http://127.0.0.1:8791 \
         --planner-host <the host the planner is served from>

3. Serve only that folder, on loopback only: `bash dev/b2/serve.sh ~/summit-b2-package`. It checks the folder
   holds exactly the nine files and matches its manifest, then serves it at the package's own port, bound to
   `127.0.0.1`. Leave that terminal open.
4. In a second terminal: `bash dev/b2/verify.sh http://127.0.0.1:8791 ~/summit-b2-package` must end with
   `VERIFIED: the site serves exactly the 9 package files`.
5. Administrator: `readback2.sql` rows 0 and 0; the mail option in place; the template showing the six-digit
   code; the owner's exact address added as the one confirmed user.
6. Owner: open `http://127.0.0.1:8791/` in a browser on the Mac. Check the card: "This address" reads
   `http://127.0.0.1:8791`; "Talks only to" shows the development project's host; "Planner data visible here"
   reads `none`; "Codes requested so far" reads `0 of 2`. Anything else: stop.
7. Owner: paste the publishable key (the administrator supplies it; it is the public one). Type your own
   address. "Send one code".
8. Owner: read the code in your own mailbox, on whatever device you like, and type it into the page on the Mac
   yourself. Do not open a link in the email. Nobody else types, sees or is told the code or the address; they
   are not put in a chat, a file, a log or a command line. "Sign in and run the checks".
9. Owner: expect six PASS lines, `CLEAN-UP on this device: VERIFIED`, the session line, and `RESULT: PASS`.
   "Copy the result". That text is safe to hand over. Close the tab.
10. Administrator: stop the server with Ctrl-C in its terminal and confirm the page no longer loads. Then the
    mail rollback above (all eight steps), and delete the temporary folder and `~/summit-b2-package`.

**Things to know**

- **Use one port for the whole test.** The limit of two code requests is kept per address, and a different port
  is a different address with a fresh count. Changing the port to get more requests defeats the limit; do not.
- If the tab is closed or reloaded part-way, two small databases of made-up records stay in that browser until
  the page is opened again at the same address, which removes them first and says so. If the server has already
  been stopped, start it again and open the page once to let it clean up, or clear the site data for
  `127.0.0.1` in that browser.
- The page being reachable only from the Mac is a property of `serve.sh` binding to `127.0.0.1`. Do not serve
  the folder any other way.
- Not checked from here: that the hosted project answers a browser on a loopback address the same way it
  answered the command-line scripts. If the first request fails with "No connection" while the Mac is online,
  stop and report it; that would be a finding, and it uses one of the two requests.

**If the owner later chooses the magic link instead of a code,** that is a different test with a different
page: the link has to come back to an address the project allows, and the session arrives in that address.
Nothing for it has been designed or built, and this page must not be bent to do it.

#### B2 on a separate public HTTPS page (alternative, only if the Mac route is not possible)

Status: **nothing deployed, no infrastructure created.** Kept as a fallback. The page and its build are the
same; only the address differs.

**Why a page is needed.** The owner types the address and the code themselves, in their own browser, so that
neither is ever given to anyone or put on a command line. The development page only runs on `localhost`, and
the cloud computer's browser cannot reach the shell's `localhost` (connection refused on both `localhost` and
`127.0.0.1`), so there is no private browser path inside this session or that machine. The owner's browser
needs an HTTPS address it can open.

**What was built:** a B2-only page in `dev/b2/` (`index.html`, `b2.css`, `b2.js`), `dev/b2/build.js`, which
assembles the static package, and `dev/b2/verify.sh`, which checks what a site actually serves. The package is
**exactly nine files**: `index.html`, `b2.css`, `b2.js`, the four sync files it uses unchanged
(`sync-core.js`, `sync-idb.js`, `sync-account.js`, `sync-supabase.js`), a generated `config.js`, and
`MANIFEST.txt`, which lists the fingerprints of the other eight. The build stops if the folder holds anything
else. It is not the planner, shares no file with the planner's pages, and is not a general development page.

| Property | How |
| --- | --- |
| Pinned to the one project | The project address is written into `config.js` and into the page's policy at build time. It is not in this repository. |
| No secret, key or address in the package | The build refuses a package containing anything shaped like a key. The public key and the email address are typed into the page. |
| Runs in one place only | It refuses to run unless the address is exactly the one it was built for, refuses inside a frame, and the build refuses the planner's own host. |
| Cannot touch the planner | Different host, therefore different origin. The page also lists what storage it can see and stops if any of the planner's is visible. |
| At most two code requests, ever | Each request is counted before it is sent, so one that fails still counts. The count is kept in the page's storage (`summit-b2.sends`, times only), so a reload does not reset it; a damaged count is treated as "all used". The second request needs a deliberate tick and must go to the same address. There is no third, and nothing is ever re-sent automatically. |
| What is kept, said honestly | The session, key, address and code are in the page's memory only. During a run, a few made-up records are in two databases with fixed names. **A reload or a closed tab part-way leaves those databases on the device** until the page is opened again, which removes them first and says so. The send counter stays by design. |
| Clean-up is checked, not assumed | At the end the page deletes its databases and then looks: each deletion's actual outcome, any database still present, storage keys other than the counter, session storage, cookies. If any of that cannot be confirmed, the result is not a pass. If it cannot be confirmed on opening, the page blocks itself. |
| A failure part-way stops safely | If anything breaks after sign-in, the run is recorded as failed, the page still signs out, asks the project whether the session is now refused, cleans up, and says not to start again. |
| Result is safe to share | The page address, the project host with its name masked, each request's outcome, the six checks, a separate clean-up line, a separate session line, and one verdict. No address, code, key or token. |
| No analytics, no third parties | The policy allows this page's own files and the one project address. Nothing else can load or be contacted. |

**The verdict** is `PASS` only if all six checks passed **and** the clean-up was verified. Six passes with an
unverified clean-up is `INCOMPLETE`. Anything else is `FAIL`. Separately, the result always says that the
administrator must confirm in the dashboard that the user has no session: the page can show that its own
session was refused, not that no other exists.

**The page's policy, as built:** `default-src 'none'; script-src 'self'; style-src 'self'; connect-src <the one
project address>; img-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; manifest-src 'none';
worker-src 'none'; frame-src 'none'; child-src 'none'; base-uri 'none'; form-action 'none'`.
No `unsafe-inline`, no wildcard. `manifest-src 'none'` and `worker-src 'none'` are deliberate: this page has no
manifest and no service worker, so it cannot be installed. Limits of a policy in a meta tag, which is all a
static host allows: it cannot forbid being framed (the script refuses instead), and it cannot report violations.

**This is not B3.** B2 is one sign-in in an ordinary browser tab on any device, proving the email code path and
the adapter against the real service. B3 is the installed app on the real iPhone (Home Screen install, storage
surviving restarts, two copies, offline, delete and reinstall). The B2 page cannot be installed and tests none
of that. Passing B2 says nothing about B3. If the same organization host is later used for B3, that is a
separate package, a separate approval, and its own isolation check.

**Deploy (only when approved; each step is the owner's or the administrator's, none is done from this session)**

1. Owner: create a free GitHub organization for this test only. Confirm on the plan page that it is the free
   plan, with no trial and no payment method requested. If it asks for either, stop.
2. Owner: in that organization create one **public** repository named `<organization>.github.io`. That name
   makes its site the root of `https://<organization>.github.io`, a different host from the planner's.
3. Administrator, on the pinned checkout (the commit named in the handoff), and only after the mail option is
   chosen and in place:

       node dev/b2/build.js --out ~/summit-b2-package \
         --endpoint https://<project>.supabase.co \
         --origin https://<organization>.github.io \
         --planner-host <the host the planner is served from>

   It writes nine files (eight listed with fingerprints, plus `MANIFEST.txt`) and stops by itself if the address
   is on the planner's host, is not https, if the folder holds anything else, or if anything shaped like a key
   is in the package. Keep the folder.
4. Upload exactly those nine files to the repository's default branch (the web upload works; no computer needs
   to stay on) and turn on Pages for that branch, root folder. Add nothing else: no README, no licence file.

**Verify before any sign-in**

5. `bash dev/b2/verify.sh https://<organization>.github.io ~/summit-b2-package` must end with
   `VERIFIED: the site serves exactly the 9 package files`. It compares all eight listed files and the manifest
   byte for byte, and checks that no service worker, web manifest or planner file is served. Any `DIFF`: stop.
6. Open the page. "This address" reads `https://<organization>.github.io`. "Talks only to" shows the
   development project's host. "Planner data visible here" reads `none`. "Codes requested so far" reads
   `0 of 2`. If it shows anything else, stop.
7. In a browser where the planner is in use, open the page: it must still read `none`.
8. Open the planner: it works as before and shows nothing new.
9. Administrator: `readback2.sql` rows 0 and 0; the mail option in place and the template showing the
   six-digit code; the owner's exact address added as the one confirmed user.

**The test (owner, in their own browser, on the page)**

10. Paste the publishable key (the administrator supplies it; it is the public one). Continue.
11. Type the address. "Send one code". The page says the project accepted the request, which is not proof of
    delivery. Note the time.
12. Look in that exact mailbox. Note whether a message arrived, when, from which sender, and whether it shows a
    six-digit code, a link, or both. Do not open a link. Type the code into the page. "Sign in and run the checks".
13. Expect six PASS lines, `CLEAN-UP on this device: VERIFIED`, the session line saying the project refused the
    old session, and `RESULT: PASS`.
14. "Copy the result" and send that text, with the delivery notes from step 12. Close the tab.

If no message arrives, or the code is not used in time: one more request is possible, by ticking the box, to
the same address. There is no third. If the page shows `FAIL`, `INCOMPLETE` or an error word, copy the result
and stop; do not start again, and do not send test emails from the dashboard instead.

**Cleanup and rollback**

15. Administrator: confirm the user has no session; then the mail rollback above, all eight steps, which
    includes deleting the user and the readback.
16. Owner: delete the repository, then the organization. Confirm `https://<organization>.github.io` no longer
    serves the page (it can take a few minutes).
17. Nothing to undo in the planner, this repository or the migrations: none was changed. The project's mail
    settings and template are put back by the mail rollback. In the browser, the page has deleted and checked
    its own databases; the send counter remains at that address until the site data is cleared, and the address
    itself no longer exists once the repository is deleted.

**Local test of the page** (made-up address, a code read from the test database, no mail):
`node --test dev/tests/b2-build.test.js` checks which page addresses and endpoints each build mode accepts and
refuses (6 tests, about 45 combinations), and that `serve.sh` refuses anything but an intact local-hosted
package. `bash dev/tests/db/b2-page.sh` also builds a local-hosted package, serves it with `serve.sh`, confirms
it is not reachable on the machine's other address, and opens it in a real browser with every outbound request
intercepted (11 checks). And it builds the package for localhost, checks it is exactly nine files matching
its manifest, checks that `verify.sh` passes and catches a changed file, and drives the page in a real browser
against the local stand-in: 42 checks in five separate browser profiles (where it refuses to run; the whole run;
the limit of two requests with a failure and a reload; a failure after sign-in; a clean-up that fails and a
later visit that finds what was left).

### B3. iPhone, installed app (made-up account)

Not started. Nothing below has been built or deployed, and nothing will be without separate permission.

**The obstacle:** `dev/account.js` deliberately refuses to run anywhere but `localhost`, and an iPhone can only
install a web app from an HTTPS address. So the phone test needs its own HTTPS preview that cannot share storage
with the real planner.

**Correction to the earlier version of this section.** It proposed a second repository under the same personal
account with its own Pages site, and said that was a different address. That was wrong. Every project site of
one GitHub user is served from the same host, `<user>.github.io`, and differs only in its path. A browser
separates storage by **origin**, which is the scheme, the host and the port, not the path. A second repository
under the same account would therefore share `localStorage`, IndexedDB and service-worker reach with the
installed planner. It gives no isolation and must not be used.

**What is required:** an origin that differs from the planner's in host (the scheme stays `https`, the port
stays 443), at no cost and with no trial, that can be published from this cloud session without a Mac.

**B3 was approved on 25 December 2026. The package, the checklist and the status are in `dev/SYNC-GATE-B3.md`.
The proposal below is kept as the record of what was approved.**

**Decision proposal for B3 (as proposed)**

The question B3 answers is the one nothing so far can: does the app keep working as an installed Home Screen app
on the real iPhone, across restarts, offline, two open copies, and a delete and reinstall. B1 and B2 used Node
and a Mac browser tab.

*Proposed:* a separate, installable development preview on its own origin, using a made-up test user by default.

- **Hosting:** a free GitHub **organization** created by the owner for this purpose only, with one public
  repository named `<organization>.github.io`, so the site is the root of that host. Free plan, no trial, no
  payment method, no domain purchase, no DNS. If any of those is asked for, stop.
- **Distinct origin, verified not assumed:** the preview shows its `location.origin`; it must read
  `https://<organization>.github.io` and differ in host from the planner's. With the planner installed and in
  use on the same phone, the preview lists the storage it can see and must show none of the planner's. Also to
  be checked at that time: that `github.io` is on the public suffix list.
- **A different package from B2.** The B2 page is deliberately not installable (`manifest-src 'none'`,
  `worker-src 'none'`). B3 needs an installable page, so its policy allows its own manifest and its own service
  worker and nothing more: `manifest-src 'self'`, `worker-src 'self'`, `img-src 'self'` for the icon, everything
  else as now, `connect-src` only the development project. Its manifest has its own name ("Summit dev test"),
  its own icon, and `scope` and `start_url` at its own root. The service worker caches only its own files.
- **Publishing needs no Mac:** the package is built from a pinned commit and uploaded through the web interface,
  then checked with `verify.sh`.
- **Mail:** a sign-in by code on the phone needs the temporary mail setup from B2 again (same rules, same
  rollback), or a test user signed in another way decided at that time. That is part of the approval.

*What is checked on the phone, each written down with the iOS version:*

1. Install to the Home Screen from Safari; it opens as its own app, separate from the planner.
2. Sign in inside the installed app; whether the code field offers the code from Mail.
3. Records survive closing the app, restarting the phone, and several days without opening it.
4. Offline: changes made in airplane mode wait, and upload when the connection returns.
5. Two copies at once (the installed app and Safari on the same origin) do not lose each other's changes.
6. Delete the **preview** app and install it again; signing in restores everything.
7. Sign-out leaves nothing behind for the next person.

*What B3 must not do:* delete, reinstall or alter the existing installed planner on the phone; use production
data or the existing GitHub sync; use any path under the planner's own host; involve a trial, a card or a
charge; require a Mac to stay on.

*Clean-up:* delete the test user and run the readback; delete the preview app from the phone; delete the
repository and the organization; confirm the address no longer serves the page; mail rollback if mail was used.

*Alternatives considered:* another repository under the owner's own account (rejected: same origin as the
planner); a tunnel to a computer (rejected: third party, needs a machine on); a custom domain (rejected: costs
money); serving from the Mac to the phone over the home network (rejected: iOS needs HTTPS to install, and a
local certificate means a warning to click through).

**Proof of isolation, before any sign-in on the phone:**

1. The preview page shows its own `location.origin` on screen. It must read `https://<organization>.github.io`,
   and must differ from the planner's origin in host.
2. On the phone, with the planner installed and in use, the preview page lists the names of the `localStorage`
   keys and IndexedDB databases it can see. It must see none of the planner's (`summit.kv.v1`, `summit.sync`,
   `summit-photos`).
3. The preview registers no service worker that could reach another path, and its manifest has its own name,
   icon and scope.
4. After the test the organization's repository and Pages site are deleted, and the page is checked to be gone.

**The preview itself, when built:**

- only the development page and the sync files, from a pinned commit of this branch;
- the localhost check replaced, in the preview copy only, by an allow-list holding exactly that one origin; the
  copy in this repository keeps refusing everything but localhost;
- the same Content-Security-Policy, no inline script, `noindex`, and "development" on screen;
- no project address and no key in its files: both are typed on the phone and kept for that tab;
- only the hosted development project and a made-up test user, unless B2 has passed and the owner chooses to
  sign in as themselves.

**Not acceptable:** any path under the planner's own host, including another repository of the same account; a
tunnel to someone's computer; anything with a trial, a card or a charge; anything that needs a Mac to stay on.

Check on the phone, installed to the Home Screen:

- the six-digit code field offers the code from Mail, and sign-in completes inside the installed app;
- records survive closing the app, restarting the phone, and a week without opening it;
- two copies open at once (the installed app and Safari) do not lose each other's changes;
- offline changes wait and upload later;
- deleting the app and installing it again, then signing in, restores everything;
- sign-out leaves nothing behind for the next person.

Pass: each line observed and written down with the iOS version.

### B4. Pause and restore of the free project

Pause the development project from the dashboard, restore it, run `dev/hosted/anon-check.js`, and repeat the
sign-in. Note how long the restore took and whether anything was lost.

### B5. Recovery, written down and tried

One page, tried once each on the development project: a lost or replaced phone; a lost email address; a paused
project; a bad restore (use the rollback); the project being unavailable for a day (the app keeps working
offline and uploads later).

### B6. Decisions before any real record moves

- The free plan has no automatic backups and may pause. Is the export file, made on a schedule the owner
  chooses, enough? Where is it kept?
- A mail route for anyone other than the owner (the built-in mailer is limited). Separate approval.
- The app itself needs a Content-Security-Policy and a review of how it draws records before sign-in goes in.
- Journal photos stay on the device until there is private per-user file storage.

### B7. The real migration (not part of Gate B; listed so the order is clear)

Only after B1 to B6: export the existing data with the app's own backup, import it with the approved one-time
import, compare record by record and by XP, keep the GitHub copy untouched and switched off for 30 days.

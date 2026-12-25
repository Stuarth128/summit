# Gate B: real email, backup and recovery

Status: **not started on anything real.** What exists is a local recovery harness that runs on made-up records
against a pretend service. Gate A (lock-down, isolation and revocation on the hosted development project, with
made-up users) has passed; see `dev/SYNC-SESSIONS.md`.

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

Status: **approved; script written; NOT yet run on the hosted project.** It has passed only against a local
stand-in (`bash dev/tests/db/recovery-script.sh`), with both kinds of public key. Do not record B1 as passed
until the administrator's results are in this file.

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

### B2. One email code to the owner's own address (separate approval; the only real email)

The owner's address is personal data: it must not be typed into anything but the sign-in page and the
dashboard, and must not appear in any report.

1. Administrator: add the owner's address as a user in Authentication, Users (sign-up stays off). Check that
   the email template shows the six-digit code and not only a link.
2. Owner, on a computer: open the development page, choose the hosted project, enter the project address and
   the public key (kept for that tab only), request a code.
3. Report: did the email arrive, how long it took, did it contain a six-digit code. Do not report the code.
4. Sign in with the code. Add one made-up record, sync, reload (still signed in), sign out.
5. Request a second code straight away and report the wording of the rate-limit message.
6. Administrator: confirm in the dashboard that the session is gone after sign-out, then delete the made-up
   record's rows by deleting and re-adding the user, or leave the account empty.

Pass: sign-in by code works end to end; a signed-out session is refused; no secret was written down anywhere.

### B3. iPhone, installed app (made-up account)

Not started, and nothing below has been built or deployed.

**The obstacle:** `dev/account.js` deliberately refuses to run anywhere but `localhost`, and an iPhone can only
install a web app from an HTTPS address. So the phone test needs its own isolated HTTPS preview. It must not be
the production address and must not share storage with the real app.

**Design, to build when B3 is approved:**

- **A separate throwaway site on its own address**, not a path under the production site. A web app's storage
  and its service worker belong to the address it is served from, so a different address cannot read or disturb
  the installed planner. The simplest free route is a second, disposable repository under the personal account
  with its own Pages site, holding only the development page and the sync files, built from a pinned commit of
  this branch. It is deleted after the test.
- **The localhost check becomes an explicit allow-list** in the preview copy only: exactly that preview address
  and nothing else. The copy in this repository keeps refusing everything but localhost.
- **Same protections as the development page:** the Content-Security-Policy, no inline script, `noindex`, the
  "development" label on screen, its own manifest name and icon so it cannot be mistaken for the planner, and
  no service worker beyond what is needed to install.
- **No key in the preview's files.** The project address and the public key are typed on the phone and kept for
  that tab, as now. Only the hosted development project and a made-up test user are used.
- **Not acceptable:** serving it from the production site or its repository's Pages; a third-party tunnel to a
  computer; anything that needs a paid plan.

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

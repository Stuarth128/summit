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

Needs the development page to reach the project, so it runs on the administrator's or owner's own computer.

1. Serve the repository locally (`python3 -m http.server 8765`) at the commit named in the handoff, and open
   `http://localhost:8765/dev/account.html`.
2. Create one made-up confirmed test user in the dashboard, with a throwaway password. The page signs in by
   email code, so for this step use the owner-address test in B2 instead, **or** wait for a small script that
   signs a test user in by password and runs the drill from the command line (to be written when B1 is approved).
3. With the signed-in test account: add a few made-up records, sync, export the backup, note the count and
   fingerprint.
4. Delete the test user in the dashboard (its rows go with it), create a new one, sign in, confirm zero records.
5. Restore the file. The page must say the account matches the file exactly. Sync.
6. Sign out, sign in again: the same records, by count and fingerprint.
7. Delete the test user. `dev/hosted/readback2.sql` must show rows 0 and 0.

Pass: same count and fingerprint before and after, on the real backend.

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

The development page only runs on localhost, so this needs a deliberate, approved way to put a test page on the
phone. Options, to be chosen when B3 is approved: a temporary non-production branch page, or the phone opening
the computer's local server over the home network. Nothing is deployed to the production address for this.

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

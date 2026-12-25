# Account sync: sign-in and restore (M3 preparation)

Status: **simulated only.** Sign-in, session handling and restore are built and tested against a pretend sign-in
service that runs in memory or in the browser. **No real authentication has happened.** The adapter for the
hosted project has only ever talked to a pretend HTTP layer. The installed app (v12) loads none of this.

## What is here

| File | What it is |
| --- | --- |
| `js/sync-account.js` | Provider-neutral: the session (one storage key), token renewal, one database per signed-in user, sign-out. |
| `js/sync-supabase.js` | The adapter for a Supabase project: email code sign-in and the two sync functions, by plain HTTPS. No dependency. Given the project address and the public key at run time; neither is in the repository. Refuses a secret key. **Never run against a hosted project.** |
| `dev/sync-fake.js` | Adds `FakeAuth`, a pretend sign-in service with the same shape: six-digit codes that expire, five tries, one request a minute, access tokens that run out, renewal tokens that work once. |
| `dev/account.html`, `dev/account.js` | The opt-in development page. Localhost only. Simulated by default and says so on screen. |
| `dev/tests/account.test.js` | 10 tests (Node). Simulated. |
| `dev/tests/ui-account.js` | 24 checks of the page in a real browser. Simulated. |
| `dev/hosted/anon-check.js`, `dev/hosted/isolation-check.js` | Outside-in checks of the hosted development project. **Not run by anyone yet.** |

    node --test dev/tests/account.test.js
    python3 -m http.server 8765 &
    node dev/tests/ui-account.js
    # the page: http://localhost:8765/dev/account.html

## How it behaves

- **Sign-in** is an email address and a six-digit code typed into the app. The code's shape is checked before
  anything is sent. With the hosted adapter a code is only requested for an address that already has an account
  (`create_user: false`); the answer is the same either way, so the page cannot be used to find out who has one.
- **The session** is one JSON value under one storage key: user id and email, access token, renewal token,
  expiry. A stored value that does not look right is ignored.
- **Renewal** happens a minute before the access token runs out, once at a time across every open copy of the
  app: inside a shared lock the stored session is read again, because another copy may already have renewed it.
- **A token the server stops accepting** causes one renewal and one retry. If renewal is refused, the session is
  marked ended: the tokens are removed, the records and the outbox stay, and the page asks to sign in again.
- **One database per user**, named from the user id. A different user can never open it.
- **Sign-out** removes the session and that user's records from the device, and tells the server. It refuses
  while changes are waiting to upload unless told to discard them. It works offline.
- **A reinstalled app** is a new device id with nothing local; signing in pulls everything back. XP comes back by
  itself because it is worked out from the records.

## Security review

| Topic | What was done | What remains |
| --- | --- | --- |
| Where tokens live | One storage key. Never in an address, a message, an error or a log line; tests capture the console and every error and look for the tokens. | Web storage is readable by any script that runs on the page. The defence is that no outside script runs (below). A stricter option for later: keep only the renewal token, in IndexedDB. |
| Cross-site scripting | The page builds the screen with `textContent`, never HTML; a record holding `<img onerror>` and `<script>` is shown as text and runs nothing (tested). The page has a Content-Security-Policy: scripts from this site only, no inline script, requests only to this site or a project address. The account files contain no `innerHTML`. | The real app builds HTML strings and escapes them by hand. Before sign-in goes into it: add the same policy to `index.html` and review every place a record is drawn. That is an M3 integration task. |
| Stale or stolen session | Renewal tokens are single-use in the pretend service, and the client never uses one twice even with two copies open (tested). | **Found on the hosted project: an access token keeps working after sign-out until it expires (an hour).** A second migration makes the sync functions refuse a session that no longer exists; proven locally, not yet applied. See `dev/SYNC-SESSIONS.md`. Hosted settings as found: 3,600-second tokens, reuse detection on; no session time-box on the free plan. |
| Sign-out and shared devices | Records and session are removed; the next person finds nothing (tested in Node and in the browser, including across two open pages). | The device id stays, by design. Journal photos are a separate device-only store and are not covered. |
| Cross-account isolation on a device | One database per user id; user ids are checked against a strict pattern before being used in a name. | Nothing. |
| Cross-account isolation on the server | The database functions take the user from the sign-in alone; tested on local PostgreSQL (68 checks). | **Not tested on the hosted project.** That is the checklist below. |
| Keys | The adapter accepts only the public key and refuses a secret one by its role or prefix. A new publishable key is sent as `apikey` only, never as a bearer token; a legacy anon key as both when no user is signed in. The project address must be `https://<name>.supabase.co`. Neither is stored in the repository; the page keeps them for one tab only. | The public key will be visible in the app by design. It must stay harmless: that is what the lock-down is for. |
| Error text | The server's own error text is never shown or passed on, because it can repeat what was sent. Errors are mapped to a few plain messages. | Nothing. |
| Abuse | Code shape checked first; rate limits honoured. | The hosted project's rate limits and a bot check on code requests are dashboard settings, to be reviewed before any public use. |
| Backups | None yet. | The pre-migration gate stands: export from the dev project, wipe, import into an empty account, compare record by record and by XP. The free plan has no automatic backups and may pause. |

## Limits

- **Simulated.** Every result above comes from the pretend service or the pretend HTTP layer. The adapter's
  request and answer shapes were written from the public API's documented form and could be wrong in detail.
- **Not wired into the app.** The app still uses its own `Store`. Still to do in M3 proper: draw from an
  in-memory copy fed by `AccountStore`, move existing records in with `importRecords`, add the sign-in screen.
- **Chromium and Node only.** Safari and an installed iPhone web app are untested: IndexedDB, Web Locks,
  one-time-code autofill, and whether storage survives as expected.
- Email change, account deletion, a second sign-in method and export are later milestones.

## Hosted verification checklist (development project only)

**Gate B1 (recovery, made-up records) has also passed on the hosted development project**: `dev/SYNC-GATE-B.md`.

**Gate A has passed on the hosted development project** (lock-down, isolation, direct access and revocation, with
made-up users and both kinds of key): `dev/SYNC-SESSIONS.md`, section 5. Sign-in by email code is still
simulated only. What comes next is `dev/SYNC-GATE-B.md`.

**Earlier update:** steps 1 to 5 and 8 below were run by the administrator with the scripts at commit `ec20719`. The
results, what they do and do not prove, the one failure (an access token still working after sign-out), the fix
and the next steps are in `dev/SYNC-SESSIONS.md`. Steps 6 (owner email code) and 7 (pause and restore) were not
attempted. The scripts named below have since been rewritten; use `dev/SYNC-SESSIONS.md` for the current steps.

Done so far, by the administrator, from the dashboard:

- [x] **Catalog and DDL only:** the migration with fingerprint `0141886b…e057` (9,976 characters) was applied
  once to the empty development project, and `dev/hosted/readback.sql` returned exactly the expected value:
  row security on for both tables, no policies, no table privileges for the API roles, only `sync_pull` and
  `sync_push` executable and only when signed in, both pinned and owner-run, zero rows.

That shows the objects exist as written. **It does not show** that sign-in works, that the public API refuses
what it should, or that two users are kept apart. Those are the steps below, in order. Each uses only the free
plan and ordinary test users. No team invites, no paid mail, no real data.

1. **Settings (administrator, dashboard).** Confirm: Data API on; automatic grants on new tables off;
   automatic row-level security on. In Authentication: email sign-in on; new sign-ups off; note the access-token
   lifetime and whether renewal-token reuse detection is on.
2. **Anonymous refusals (anyone with the project address and the public key).**
   `SUPABASE_URL=... SUPABASE_ANON_KEY=... node dev/hosted/anon-check.js`. Expect every line `PASS`. It writes
   nothing when the lock-down works.
3. **Two ordinary test users (administrator).** In Authentication, Users, add two users with made-up addresses
   and throwaway passwords, marked as confirmed. These are app users, not dashboard members.
4. **Cross-account isolation (administrator's machine).** Run `dev/hosted/isolation-check.js` with those two
   users' details in the environment. It writes a few made-up records under those two users. Expect every line
   `PASS`. One line (the old token after sign-out) may fail until the token expires; report it as seen.
5. **Readback again.** Run `dev/hosted/readback.sql`. Policies, privileges and functions must be unchanged; the
   row counts will now be small and non-zero.
6. **One email code to the owner's own address** (the only real email in this phase). Open
   `dev/account.html` on a computer, choose the hosted project, type the address and the public key, request
   a code, sign in, add one made-up record, sync, reload, sign out. Report what happened at each step,
   including the exact wording of any error. This needs the owner's address to exist as a user and to be able
   to receive the built-in mailer's messages.
7. **Pause and restore, once.** Pause the development project from the dashboard, restore it, repeat step 2.
8. **Clean up.** Delete the two test users (their rows go with them) and run the readback: zero rows.

Report each step's output back as text. Do not send keys, passwords or tokens.

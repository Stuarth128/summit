# Hosted evidence so far, and making a signed-out session stop at once

Everything below about the hosted development project was done by the administrator from the dashboard and from
their own machine, with the scripts exactly as they were at commit `ec20719`. This session has never connected
to the project. No real data, no owner email code, no paid feature, no production release.

## 1. What has been verified on the hosted development project

**Settings as found:** Data API on. At project creation: automatic grants on new tables off, automatic row-level
security on. Email sign-in on; public sign-up off; anonymous sign-up off; email confirmation on. Access token
lifetime 3,600 seconds. Renewal-token reuse detection on, with a 10-second reuse interval. The free plan does not
offer a forced session time-box or an inactivity limit.

**Key used:** the documented legacy public anon key (a JWT). Not a service-role or secret key. The dashboard
warns that legacy keys will be retired in early 2027.

| Check (script at `ec20719`) | Result |
| --- | --- |
| `anon-check.js` | 7 of 7 passed: HTTP 401 for each anonymous read, insert, delete, function call and helper call. |
| `isolation-check.js`, two made-up auto-confirmed users, no mail sent | Exit 1: 17 passed, 1 failed. |
| ... user A push | 200; the same push again answered `same`. |
| ... user B | could not see A's record; naming A in the payload wrote only to B; A unchanged; B held its own deletion. |
| ... direct table access | all 8 attempts (read, insert, update, delete, from both users) answered 403; A's record still present. |
| ... no user / made-up token | pull without a user 401; push with a fabricated token 401. |
| ... **the one failure** | **user A's old access token still worked (200) immediately after sign-out.** |
| Readback after the tests | policies 0, table privileges 0, row security on, only `sync_pull` and `sync_push` executable when signed in, rows 2 and 2. |
| Both test users deleted, readback again | identical, rows 0 and 0. Disposable credentials destroyed. |

**Not attempted:** the owner's email code, and pause and restore.

### How far this evidence goes

- The 401 answers to the anonymous script were judged by status alone. A 401 can also mean "this token is
  malformed", which says nothing about privileges. With a legacy anon key the request does reach the database as
  the anonymous role, so the result is very likely a genuine refusal, but that version of the script did not
  prove it. The rewritten scripts below look at the database's own error code.
- The 403 answers for signed-in users came from requests carrying a valid user token, so they are refusals of an
  authenticated role. That is strong evidence for the direct-access lock-down.
- The cross-account results are real: two signed-in users, neither could read or change the other's records.
- The failure is real and expected for this kind of token: **sign-out does not cancel an access token that has
  already been issued.** It keeps working until it expires, up to an hour here. This must not be described as
  instant revocation.

## 2. The fix: check that the session still exists

**What the platform documents** (from its sessions and sign-out guides, read through a search summary because
this session cannot reach the site): every access token carries a `session_id` claim that is the primary key of
`auth.sessions`; signing out removes the affected rows; an already-issued access token stays valid until its
expiry. These are the only platform facts the design uses.

**The change** is a second migration, `supabase/migrations/20261226000000_summit_sync_sessions.sql`. The first
migration is frozen and untouched.

- A new owner-run function `sync_session_uid()` returns the signed-in user only if the token names a session
  that exists in `auth.sessions`, belongs to that user, and has not passed its end time. Otherwise: "not signed
  in" (code 28000), with no detail.
- The two tested functions keep their bodies exactly and are renamed `sync_push_inner` and `sync_pull_inner`.
  The API roles can no longer call them.
- Two thin functions with the original names check the session, then call the inner ones. The app-facing
  contract (names, arguments, answers) does not change.
- The migration **checks the platform first** and aborts without changing anything if `auth.sessions` lacks the
  expected columns, if `auth.jwt()` or `auth.uid()` is missing, or if the role running it cannot read
  `auth.sessions`. Tested: on a database without that table it stops with a plain message and the first
  migration's functions are left as they were.

**Considered and settled**

| Question | Answer |
| --- | --- |
| Race with sign-out | A request already running when the session is deleted finishes; it lasts milliseconds. The next request is refused. Locking the session row for every call was judged not worth it. |
| Renewal | A renewed token keeps the same session id, so it keeps working. Tested. |
| Sign-out of one device | Only that session's row goes; the user's other devices keep working. Tested. |
| Expiry | The token's own expiry is still checked by the API layer before the database is reached. A session end time (`not_after`) is honoured too, although the free plan does not set one. |
| Deleted user | Their sessions and records go together; the token is refused. Tested. |
| Someone else's session id | The session must belong to the token's user. Another user's live session id is refused. Tested. |
| Malformed or missing claim | Refused as "not signed in", never a database error. Tested. |
| Privileges | Owner-run, search path pinned to nothing, every name written in full. The API roles cannot execute the check or the inner functions, and cannot read `auth.sessions`. Tested. |
| Cost | One primary-key lookup per call. No new table, no trigger, no paid feature. |
| The client | No change needed. A refused call triggers one renewal; renewal fails for a signed-out session; the app shows "sign in again" and keeps the local records and outbox (already tested in `account.test.js`). |

**Limits, stated plainly**

- When this section was written it was proven locally and in a simulation only. The hosted project has since
  confirmed it: see section 5.
- It protects **only the two sync functions**. Any other part of the project that accepts the same token (other
  tables, storage, other functions, if added later) would still accept a signed-out token until it expires,
  unless it makes the same check.
- It does not help against a token that is stolen while its session is still live. Only sign-out (or deleting
  the session) ends it.
- If the platform ever changed the claim name or the table, the functions would refuse everyone (fail closed)
  rather than let anyone in. The readback and the scripts would show it.
- Before the second migration was applied, a signed-out token worked for up to an hour (section 1). Any project
  that has only the first migration still behaves that way.

## 3. The check scripts now look for a genuine refusal, with either kind of key

`dev/hosted/anon-check.js` and `dev/hosted/isolation-check.js` were rewritten (shared code in `lib.js`).

- **Either public key.** A legacy anon key is sent as `apikey` and, with no user, also as the bearer token. A
  new publishable key (`sb_publishable_...`) is sent as `apikey` **only**, because it is not a JWT and is
  rejected as a bearer token. With a user signed in, the bearer token is always the user's own. The app's
  adapter follows the same rule (tested against a pretend HTTP layer).
- **A control first:** the key must be accepted by the project at all, or nothing else means anything.
- **Each answer is classified:** `denied` (the database said this role may not: code 42501), `denied-session`
  (our function: code 28000), `token-rejected` (thrown out before the database), `allowed`, or `other`. Only
  `denied` counts as proof of the lock-down. A refusal that is not provably the database's is reported as
  `INCONCLUSIVE`, not as a pass.
- **A made-up token** is reported in its own gate and never counted as evidence about privileges.
- **Revocation** is tested properly: a second session for the same user, a renewal, then sign-out of one
  session; that session's tokens (old and renewed) must be refused for reading and writing, and the other
  session must still work.
- **Output:** one line per check with the HTTP status, the code and the classification, then one line per gate.
  Exit 0 all gates passed; 1 a gate failed; 3 something was refused but not provably by the database; 2 could
  not run.

These scripts have been run end to end only against a local stand-in for the project's API in front of the local
database (`bash dev/tests/db/hosted-scripts.sh`), with both kinds of key: with the first migration alone the
revocation gate fails, reproducing the hosted finding; with both migrations every gate passes. That shows the
scripts and the SQL agree. It is not hosted evidence.

## 4. Exact steps for the administrator (development project only)

Do them in order and send back each output as text. No keys, passwords or tokens in the report.

1. **Probe (read-only).** Paste and run `dev/hosted/sessions-probe.sql`. Proceed only if it shows
   `sessions_columns` 3, `jwt_function` and `uid_function` true, `owner_can_read` true, `api_roles_can_read`
   false. If not, stop and send the value.
2. **Fingerprint.** `sha256sum supabase/migrations/20261226000000_summit_sync_sessions.sql` must give
   `9e5143e797f79c549ea4fb6b18405fd52820e5bb9b48b59f19975690251b5bf2` (3,699 bytes). If it does not, stop.
3. **Apply.** Paste the whole second migration into the SQL editor and run it once. It is one transaction and
   stops by itself, changing nothing, if the platform is not as expected.
4. **Readback.** Run `dev/hosted/readback2.sql`; the expected value is at the top of that file.
5. **Anonymous checks, once per kind of key the project has.** `anon-check.js` with `SUPABASE_ANON_KEY`, and
   again with `SUPABASE_PUBLISHABLE_KEY` if a publishable key has been created. Expect exit 0.
6. **Two made-up users** in Authentication, Users, as before (confirmed, throwaway passwords, no mail).
7. **Isolation, direct access and revocation.** `isolation-check.js`, once per kind of key. Expect exit 0 and
   `GATE revocation: PASS`.
8. **Clean up.** Delete both users; run `readback2.sql` again: rows 0 and 0.

To undo the second migration only:
`drop function public.sync_push(jsonb), public.sync_pull(bigint, int), public.sync_session_uid(); alter function public.sync_push_inner(jsonb) rename to sync_push; alter function public.sync_pull_inner(bigint, int) rename to sync_pull; grant execute on function public.sync_push(jsonb), public.sync_pull(bigint, int) to authenticated;`

## 5. Hosted results after the second migration: Gate A passed

Done by the administrator on the development project with the scripts exactly as at commit `53d08c1`, no code
changes. No real email, no real records, no pause or restore, no production connection, no paid tool.

| Step | Result as reported |
| --- | --- |
| Probe (`sessions-probe.sql`) | `{"owner":"postgres","sessions_pk":"id","jwt_function":true,"session_rows":0,"uid_function":true,"owner_can_read":true,"sessions_columns":3,"api_roles_can_read":false,"first_migration_functions":["sync_canon","sync_compare","sync_pull","sync_push"]}` |
| Fingerprints | First migration unchanged. Second: `9e5143e797f79c549ea4fb6b18405fd52820e5bb9b48b59f19975690251b5bf2`, 3,699 bytes; the SQL editor's contents copied back matched exactly. |
| Apply | Once. Success, no rows returned. |
| Readback (`readback2.sql`), before the tests and again after clean-up | Both exactly: `{"rows":{"sync_records":0,"sync_accounts":0},"policies":0,"functions":["sync_canon","sync_compare","sync_pull","sync_pull_inner","sync_push","sync_push_inner","sync_session_uid"],"migration":"20261226000000","tables_rls":{"sync_records":true,"sync_accounts":true},"api_executable":["sync_pull:authenticated","sync_push:authenticated"],"api_table_grants":0,"definer_with_path":5}` |
| `anon-check.js`, legacy key | Exit 0. 13 passed: key accepted (200); 11 anonymous attempts refused by the database (401, code 42501); a made-up token rejected separately (401, PGRST301). |
| `anon-check.js`, publishable key | Exit 0. The same 13. |
| Test users | Two new made-up accounts, auto-confirmed, no mail sent. |
| `isolation-check.js`, legacy key | Exit 0. 24 passed: isolation 8, direct 10, revocation 5, malformed 1. No failure, nothing inconclusive. |
| `isolation-check.js`, publishable key | Exit 0. The same 24. |
| ... direct access when signed in | Tables and the inner functions refused by the database (403, code 42501). |
| ... revocation | A renewed token worked (200). After sign-out, both the old and the current token of that session could neither read nor write, at once (403, code 28000). The same user's other session still worked, and nothing was written by the refused calls. |
| Clean-up | Both users deleted; the dashboard shows no users; readback rows 0 and 0; disposable credentials discarded. |

Total: 74 checks passed across the four runs (two key kinds times 13 plus 24).

What this establishes on the real development backend: with either kind of public key, an unsigned caller is
refused by the database itself; two signed-in users cannot read or change each other's records by any route
tried; signed-in users cannot reach the tables or the inner functions directly; and a signed-out session is
refused by the two sync functions immediately, while the user's other sessions carry on. The limits in section 2
still hold. Sign-in by email code has still never been exercised: these runs signed test users in by password.

**Both migration files are now frozen.** They are applied to the development project and must never be edited.
Any further database change is a new, later file.

## 6. Acceptance gates

**Gate A: hosted lock-down, isolation and revocation (made-up users only). PASSED** (section 5), with both kinds
of key. Its definition, for the record: passed when steps 1 to 8 above are
reported with: the probe as required; readback as expected; `anonymous-lock-down`, `isolation`, `direct` and
`revocation` all `PASS` with at least one kind of key, and with the publishable key before legacy keys are
retired.

**Gate B: real email, backup and recovery. Separate, and not started.** The plan, the local recovery harness and
the checklists are in `dev/SYNC-GATE-B.md`. In short: Nothing real goes into any project until
all of these are done and written down:

1. One email code to the owner's own address through `dev/account.html` in hosted mode: request, sign in, one
   made-up record, sync, reload, sign out. Then confirm the signed-out session is refused.
2. A mail route for anyone other than the owner, approved separately (the built-in mailer is limited).
3. Export from the development project to the backup file format; wipe; import into an empty account; compare
   record by record and by XP total.
4. Pause the project and restore it; repeat the anonymous check.
5. Recovery written down and tried: what the owner does with a lost device, a lost email address, and a paused
   project.
6. A decision on the free plan's limits for real use: no automatic backups, possible pausing, no session
   time-box.

Until Gate B is passed, the app keeps its current GitHub sync and none of this is part of it.

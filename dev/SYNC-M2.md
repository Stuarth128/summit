# Account sync: database (M2 preparation)

Status: **tested on a local PostgreSQL; applied to the hosted development project, where only its catalog was
read back.** No real data was used, and no real sign-in has happened. The app (v12) is unchanged.

## Hosted record (catalog and DDL only)

The administrator checked the migration's fingerprint (`0141886b8c1b093834d24687b46bc3c2e8a1ef166f7712ec47bf41b910e8e057`,
9,976 characters), pasted exactly that file into the SQL editor of the empty development project on the free
plan, and ran it once: success, no rows returned. `dev/hosted/readback.sql` then returned:

    {"rows":{"sync_records":0,"sync_accounts":0},"policies":0,"migration":"20261225000000",
     "tables_rls":{"sync_records":true,"sync_accounts":true},
     "api_executable":["sync_pull:authenticated","sync_push:authenticated"],
     "api_table_grants":0,"definer_with_path":2}

This matches the expected value. It verifies that the objects exist as written: row security on, no policies, no
table privileges for the API roles, the two functions executable only when signed in. **It is not a test of
sign-in, of the public API refusing anything, or of two users being kept apart.** None of those has been done on
the hosted project. The remaining steps are the checklist in `dev/SYNC-M3.md`.

**Both migration files are frozen.** `20261225000000_summit_sync.sql` (`0141886b…e057`, 9,976 bytes) and
`20261226000000_summit_sync_sessions.sql` (`9e5143e7…5bf2`, 3,699 bytes) are applied to the development project
and must never be edited; any change is a new, later file. The second makes a signed-out session stop working
at once. The hosted test results for both, and Gate A passing, are in `dev/SYNC-SESSIONS.md`.

## What is here

| File | What it is |
| --- | --- |
| `supabase/migrations/20261225000000_summit_sync.sql` | The whole database side: two tables, the lock-down, the merge rule, `sync_push`, `sync_pull`, and who may call them. One transaction. |
| `dev/tests/db/shim.sql` | Local tests only. Stands in for what Supabase provides (the API roles, `auth.users`, `auth.uid()`) and seeds two made-up users. **Never run it on a hosted project.** |
| `dev/tests/db/access.test.sql` | 68 checks: lock-down shape, anonymous and signed-in direct access, forged user ids, retries, deletions, equal times, clock skew, bad input, paging, cascade on user removal. |
| `dev/tests/db/concurrency.sh` | Commit-order tests: a slow writer and a fast one, then eight writers with a reader following its cursor. |
| `dev/tests/db/contract.test.js` | The M1 engine talking to the real SQL functions, to show the database keeps the same contract as the pretend server. |
| `dev/tests/db/run.sh` | Runs all of the above on a local database it creates and drops. Refuses a non-local host. |

    bash dev/tests/db/run.sh       # needs a local PostgreSQL where you may create databases and roles

## The access model

- `sync_records` and `sync_accounts` have row-level security **on** and **no policies**. With no policy, no row
  is visible to any ordinary role. That is the deny-by-default.
- The migration also revokes every table privilege from `anon`, `authenticated` and `public`, so it does not
  depend on the project's "grant on new tables" setting. The tests run with that setting in its loose position
  on purpose.
- The only way in is `sync_push(records)` and `sync_pull(after, max_rows)`. Only `authenticated` may execute
  them. They run with the owner's rights, pin their search path, and take the account from `auth.uid()` alone.
  **There is no argument that names a user**, so a user id cannot be forged through them; a user id placed in
  the payload is ignored.
- Rows belong to `auth.users` rows (foreign key, delete cascades). A claim naming a user that does not exist
  cannot create rows.
- `service_role` is left alone. It bypasses row security by design and its key must never be in the app.

Project settings to choose when creating `summit-dev`: Data API **on**, automatic grants on new tables **off**,
automatic row-level security **on**. The migration is safe either way.

## The merge rule and the cursor

- `sync_compare` is the same total order as `compare()` in `js/sync-core.js`: later time; then larger device
  id; then a deletion over a value; then the larger canonical JSON text. `sync_canon` produces the same text as
  `canon()`. The contract test compares both on a set of values and on more than a hundred record pairs.
- Device ids are limited to letters, digits, dot, dash and underscore (up to 64) in both places, so they sort
  the same in JavaScript and in the database.
- **No skipped rows:** `sync_push` locks the account's row in `sync_accounts` for the length of its
  transaction and issues version numbers from it. Writers for one account therefore commit in the order their
  versions were issued, and a reader can never see version 6 before version 5 exists. Different accounts do not
  wait for each other.

## Known limits of this step

- **Local PostgreSQL 16, not a Supabase project.** The roles and `auth.uid()` are a stand-in. Everything in
  "Hosted checks still to do" below is unverified.
- **No Supabase CLI or local Supabase stack was used** (not installed here). No Mailpit either: sign-in email
  is not part of this step, so there was nothing to send.
- Canonical text can differ between JavaScript and the database for numbers that JavaScript prints with an
  exponent (1e21 and beyond, or smaller than 1e-6), and ordering can differ for characters outside the Basic
  Multilingual Plane. This only matters when two records share the same time **and** device id.
- A direct database connection as the project owner is not restricted by any of this. Only the public API is.
- No rate limit and no clean-up of old deletions yet. A value is limited to 65,536 bytes of canonical text.

## Applying it to the hosted dev project (the owner does this)

This cloud session cannot connect to the project; `dev/SYNC-ACCESS.md` explains why and gives the exact steps:
check the file's fingerprint, paste the migration once into the SQL editor of `summit-dev`, then run
`dev/hosted/readback.sql` (read-only) and send back the one JSON value it returns.

To undo: `drop function public.sync_push(jsonb), public.sync_pull(bigint, int), public.sync_compare(bigint, text, jsonb, bigint, text, jsonb), public.sync_canon(jsonb); drop table public.sync_records, public.sync_accounts;`

## Hosted checks still to do (only the catalog readback is done)

1. The migration applies cleanly in the SQL editor and `dev/hosted/readback.sql` returns the expected value.
2. Through the public API with the **anon key only**: `dev/hosted/anon-check.js` reports every attempt refused.
3. One sign-in with the owner's own address by six-digit email code (the single OTP smoke test). No second
   dashboard user is invited.
4. With that signed-in session: push two made-up records, pull them back, push them again and see `same`.
5. A second identity for the cross-account check, created as an ordinary test user (for example with the
   project's own admin tools from a trusted machine), not by inviting someone to the dashboard. Repeat the
   forged-id and direct-access attempts from `access.test.sql` through the public API.
6. Confirm that the hosted `auth.uid()` reads the user the same way as the stand-in, and that the function
   owner on the hosted project can still insert under row-level security (owners normally can).
7. Confirm the project settings: Data API on, automatic grants off, automatic row-level security on.

## The free plan: pausing and backups

The free plan may pause an idle project and has no automatic backups. So before any real data goes in:

- **Export is the backup.** A signed-in device can already rebuild the full set through `sync_pull`; M4 adds a
  one-tap export to the existing backup file format, written before every import.
- **A verified restore comes first.** The gate for real migration is: export from the dev project, wipe it,
  import the export into an empty account, and compare record by record and by XP total.
- **Keep the GitHub copy** switched off but intact for 30 days after the real import.
- A paused project is restored from the dashboard; devices keep working offline in the meantime and upload
  when it is back. This must be tried once on the dev project before relying on it.

## M3 integration gate

Found here, closed in the foundation: two open copies of the app on one account used to overwrite each other's
changes and outbox entries. `AccountStore` now does every change as one transaction and keeps nothing in memory.
See `dev/SYNC.md`. What remains for M3 is wiring the app to it.

## Still deferred

Journal photos and archives stay on the device. Putting them in the account waits for private, per-user file
storage with its own access rules and its own tests.

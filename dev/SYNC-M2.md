# Account sync: database (M2 preparation)

Status: **written and tested on a local PostgreSQL only.** Nothing has been applied to any hosted project, no
account was created, no real data was used, and sign-in does not exist yet. The app (v12) is unchanged.

## What is here

| File | What it is |
| --- | --- |
| `supabase/migrations/20261225000000_summit_sync.sql` | The whole database side: two tables, the lock-down, the merge rule, `sync_push`, `sync_pull`, and who may call them. One transaction. |
| `dev/tests/db/shim.sql` | Local tests only. Stands in for what Supabase provides (the API roles, `auth.users`, `auth.uid()`) and seeds two made-up users. **Never run it on a hosted project.** |
| `dev/tests/db/access.test.sql` | 67 checks: lock-down shape, anonymous and signed-in direct access, forged user ids, retries, deletions, equal times, clock skew, bad input, paging, cascade on user removal. |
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
- No rate limit, no size limit on a value, no clean-up of old deletions yet.

## Applying it to the hosted dev project (the owner does this, later)

Do this only on `summit-dev`, never on a project with real data.

1. In the dashboard open the SQL editor and start a new query.
2. Paste the whole of `supabase/migrations/20261225000000_summit_sync.sql` and run it once. It is one
   transaction: it either applies completely or not at all. Do **not** paste `shim.sql`.
3. Run these read-only checks and compare with the expected result:

       select relname, relrowsecurity from pg_class where relname in ('sync_records', 'sync_accounts');
       -- both true
       select count(*) from pg_policies where tablename like 'sync_%';
       -- 0
       select grantee, privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and table_name like 'sync_%' and grantee in ('anon', 'authenticated');
       -- no rows
       select p.proname, r.rolname from pg_proc p cross join pg_roles r
        where p.pronamespace = 'public'::regnamespace and p.proname like 'sync_%'
          and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute');
       -- exactly: sync_pull authenticated, sync_push authenticated

4. To undo: `drop function public.sync_push(jsonb), public.sync_pull(bigint, int), public.sync_compare(bigint, text, jsonb, bigint, text, jsonb), public.sync_canon(jsonb); drop table public.sync_records, public.sync_accounts;`

## Hosted checks still to do (none done)

1. The migration applies cleanly in the SQL editor and the four checks above match.
2. Through the public API with the **anon key only**: `GET /rest/v1/sync_records` is refused or empty, and
   calling `rpc/sync_push` without a signed-in user is refused.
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

## M3 integration gate (found now, fixed in M3)

Two copies of the app open on the same account in one browser (two tabs, or the installed app and Safari)
share one storage area. Each `LocalStore` keeps its own copy in memory and writes the whole state back, so the
second writer silently removes the first one's change **and its outbox entry**: that change is then never
uploaded. `dev/tests/sync.test.js` reproduces it as a test marked "to do" ("M3 gate").

Before the engine is wired into the real app, one of these must be in place and that test must pass:

- every change is a read-modify-write of records, outbox and cursor inside one IndexedDB transaction, or
- one tab is the only writer (a lock) and the others send their changes to it.

The M2 schema does not depend on this.

## Still deferred

Journal photos and archives stay on the device. Putting them in the account waits for private, per-user file
storage with its own access rules and its own tests.

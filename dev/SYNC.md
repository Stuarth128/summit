# Account sync: foundation (M1)

The database side is in `dev/SYNC-M2.md`. Sign-in, sessions and restore (simulated) are in `dev/SYNC-M3.md`.
Hosted evidence and the session check are in `dev/SYNC-SESSIONS.md`. Backup, recovery and what must happen before
anything real moves are in `dev/SYNC-GATE-B.md`.

Status: **foundation only.** There is no sign-in, no hosted service and no real account anywhere in this work.
The installed app does not load any of it; its `Store` and its GitHub sync are exactly as in v12.

## What is here

| File | What it is |
| --- | --- |
| `js/sync-core.js` | The provider-neutral engine: the merge rule, the bounds, one account's records and outbox on a device (`AccountStore`), and the push/pull exchange (`Engine`). No network code, no service names. |
| `js/sync-idb.js` | The IndexedDB driver for `AccountStore`, one database per account, and a Web Locks helper. Browser only. |
| `dev/sync-fake.js` | A pretend server, a pretend connection with fault switches, and an in-memory database with the same transaction promise as IndexedDB. Tests and the harness only. |
| `dev/sync-harness.html` | An opt-in page: two made-up accounts with two pretend devices each, on real IndexedDB. Runs on localhost only. |
| `dev/tests/sync.test.js` | 17 tests of the engine. No dependencies beyond Node. |
| `dev/tests/ui-sync-idb.js` | The same guarantees in a real browser: two open pages sharing one IndexedDB database. Needs Playwright. |
| `dev/tests/ui-regression.js`, `ui-tabs.js` | The UI and tab-switch checks on the demo plan. Need Playwright. |
| `dev/tests/db/`, `supabase/migrations/` | The database side. See `dev/SYNC-M2.md`. |
| `dev/hosted/`, `dev/SYNC-ACCESS.md` | What the owner runs on the development project, and why this session cannot connect to it. |

## Running it

    node --test dev/tests/sync.test.js
    bash dev/tests/db/run.sh                 # needs a local PostgreSQL
    python3 -m http.server 8765 &
    node dev/tests/ui-sync-idb.js
    node dev/tests/ui-regression.js
    node dev/tests/ui-tabs.js
    # harness: open http://localhost:8765/dev/sync-harness.html

## The contract

A record is `{ k, t, d, v }`: key, time in milliseconds, device id, value. `v: null` is a deletion and is kept.
On a device a record is stored as `[t, v, d]`, which the app's `Store` already reads as `[t, v]`.

**Merge rule** (`compare`), a total order, so merging is commutative, associative and idempotent:

1. the later time wins. This is the app's rule today, and for different times the result is identical;
2. equal times: the larger device id wins. Today each device keeps its own copy in that case and they can
   disagree; this is the one deliberate change;
3. same time and device: a deletion wins over a value, then the larger canonical JSON text.

**A device's state** lives in one database per account with three stores: records, the outbox (the keys that
changed) and two numbers (the pull cursor and a local clock). `AccountStore` keeps nothing in memory between
calls. Every operation is one transaction that reads what is there now and commits records, outbox, cursor and
clock together or not at all. Two open copies of the app on one account therefore cannot overwrite each other,
and one database per account means two accounts on one device never share data. The app's own storage
(`summit.kv.v1` and the rest) is never read or written.

**Bounds**, the same in the app and in the database functions: a key up to 200 characters; a device id of
letters, digits, dot, dash and underscore up to 64; a time of at most 15 digits; a value whose canonical text
is at most 65,536 bytes; at most 500 records in one push.

**Local changes** are stamped later than the wall clock, later than anything the device has seen, and later than
the record they replace.

**The server side of the contract** (the pretend server implements it; a real one must too):

- `push(token, records)` returns `{ results: [{ k, status, rec }] }`. The account comes from the token alone.
  `status` is `accepted`, `same` (already had exactly this), `stale` (had something newer, returned in `rec`),
  `adjusted` (its time was more than five minutes ahead of the server and was pulled back; `rec` is what was
  stored) or `invalid`.
- `pull(token, afterCursor, limit)` returns `{ records, cursor, more }`, ordered by a per-account version number
  that the server issues on every accepted change.

**How each failure is handled**

| Case | What happens |
| --- | --- |
| Offline | Changes stay in the outbox, which is saved with the records and survives a restart. Many edits of one record go out as one. |
| Request never arrives | Nothing changed anywhere; the next sync sends the same records. |
| Answer lost | The server has the records, the device does not know. The retry gets `same`; no new versions, no duplicates. |
| Change during a push | The key leaves the outbox only if it is unchanged since it was sent. |
| Sync cut off part-way | Batches and pages already done stay done. The cursor is saved in the same write as the records it covers. |
| Save fails (storage full) | The transaction is rolled back; nothing of the change is kept. |
| Two open copies of the app | Both write through transactions on one database; each sees the other's changes at once and is told to redraw. Only one talks to the server at a time (Web Locks), and overlapping syncs are harmless anyway. |
| Existing records brought in | `importRecords` keeps a record only if it beats what is there and queues it for upload. Running it again changes nothing. |
| Data saved by a newer app version | The database is refused and left exactly as it is. |
| Clock far ahead | The server pulls the time back and the device adopts it. |
| Clock behind | The device can still change anything it has already received. It loses only to newer records it has not seen. |

XP, level and streaks are not synced. They are worked out from the records by the app's own `G.tally()`; the tests
load `js/core.js` untouched and check that a reinstall and repeated sends give the same totals.

## Limits, stated plainly

- **The M3 gate is closed in the foundation, not in the app.** Two open copies no longer lose edits (tests in
  Node and in a real browser). The app itself still uses its own `Store`; wiring it to `AccountStore` is M3.
- **Not wired into the app.** Nothing a user does in v12 goes through this engine yet (that is M3).
- **The pretend server's account separation is not evidence about a real database.** It shows the client and the
  contract keep accounts apart. Real isolation is the database's row policies, tested in M2.
- **Two devices changing the same number offline keep the newer value, not the sum.** Same as today.
- **Plan seeds:** `seed()` adds time-0 records where none exist. The app's "remove seeds that left the plan" rule
  is not carried over yet.
- **The store is asynchronous; the app's `Store` is not.** M3 has to keep the app's in-memory copy for drawing
  and write through `AccountStore`, redrawing on `onChange`.
- **Old deletions are kept for ever.** No clean-up rule yet.
- **Tested in Node and headless Chromium only.** Not in Safari or on a phone. IndexedDB in an installed iPhone
  web app, and Web Locks there, are unverified.
- **Journal photos and archives are out of scope.** They stay on the device. The decision to put them in the
  account is deferred until there is private, per-user file storage with its own access rules (planned after M2).

## Commit order (handled in M2)

The pull cursor relies on version numbers becoming visible in order. The database function locks the account's
row while it issues them; see `dev/SYNC-M2.md`. Any other server must give the same guarantee.

## M2 setup: what the owner does (free plan, nothing paid)

Nothing below has been done. Menu names are from memory of Supabase's dashboard and may have moved.

1. Create a Supabase account at supabase.com with a personal email. No card is needed for the free plan.
2. Create an organization on the **Free** plan, then a project named `summit-dev`. Pick the region closest to
   you. Let it generate a database password and save it in a password manager. This project is for made-up
   test data only.
3. In the project's API settings, copy two things for the next session: the **project URL** and the **anon
   (public) key**. These two are safe to share. Do **not** share the service-role key or the database password.
4. In Authentication, under sign-in providers, keep **Email** on. Turn sign-up confirmation on. The email
   template must show the six-digit code (the `{{ .Token }}` field), because a link would open Safari instead
   of the installed app.
5. Know the limit of the built-in mailer: about two emails an hour, and it may only deliver to members of the
   project's own team. Use your own address for the one sign-in test. Do not invite a second person to the
   dashboard; the second test identity is created as an ordinary test user (see `dev/SYNC-M2.md`). A domain
   and a mail provider come later and only when approved. Free plans only: no trial, no card.
6. Do not create tables by hand. The SQL and the exact steps are in `dev/SYNC-M2.md`.
7. Leave the production data, the GitHub sync, the push key and the nudges exactly as they are.

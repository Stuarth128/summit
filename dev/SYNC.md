# Account sync: foundation (M1)

Status: **foundation only.** There is no sign-in, no hosted service and no real account anywhere in this work.
The installed app does not load any of it; its `Store` and its GitHub sync are exactly as in v12.

## What is here

| File | What it is |
| --- | --- |
| `js/sync-core.js` | The provider-neutral engine: the merge rule, one account's records and outbox on a device (`LocalStore`), and the push/pull exchange (`Engine`). No network code, no service names. |
| `dev/sync-fake.js` | A pretend server, a pretend connection with fault switches, and in-memory storage. Tests and the harness only. |
| `dev/sync-harness.html` | An opt-in page: two made-up accounts with two pretend devices each. Runs on localhost only and refuses anywhere else. |
| `dev/tests/sync.test.js` | 15 tests of the engine. No dependencies beyond Node. |
| `dev/tests/ui-regression.js`, `ui-tabs.js` | The existing UI and tab-switch checks on the demo plan, now kept in the repository. Need Playwright. |

## Running it

    node --test dev/tests/sync.test.js
    python3 -m http.server 8765 &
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

**A device's state** is one JSON text under one key, `summit.acct.v1.<account>`, written in a single `setItem`:
records, the outbox (the keys that changed), the pull cursor and a local clock. One key per account means two
accounts on one device never share data. The app's own keys (`summit.kv.v1`, `summit.sync`, `summit.theme`,
`summit.device`, `summit.lvl`) are never read or written.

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
| Save fails (storage full) | Memory is switched only after the write succeeds, so memory and disk still agree. |
| Clock far ahead | The server pulls the time back and the device adopts it. |
| Clock behind | The device can still change anything it has already received. It loses only to newer records it has not seen. |
| Saved data unreadable | The engine stops with an error and leaves the data as it is. |

XP, level and streaks are not synced. They are worked out from the records by the app's own `G.tally()`; the tests
load `js/core.js` untouched and check that a reinstall and repeated sends give the same totals.

## Limits, stated plainly

- **Not wired into the app.** Nothing a user does in v12 goes through this engine yet (that is M3).
- **The pretend server's account separation is not evidence about a real database.** It shows the client and the
  contract keep accounts apart. Real isolation is the database's row policies, tested in M2.
- **Two devices changing the same number offline keep the newer value, not the sum.** Same as today.
- **Plan seeds:** `seed()` adds time-0 records where none exist. The app's "remove seeds that left the plan" rule
  is not carried over yet.
- **Whole-state writes:** every change rewrites the account's JSON. Fine at this size; move to IndexedDB with one
  transaction per change before real use.
- **Old deletions are kept for ever.** No clean-up rule yet.
- **Tested in Node and headless Chromium only.** Not in Safari or on a phone.
- **Journal photos and archives are out of scope.** They stay on the device. The decision to put them in the
  account is deferred until there is private, per-user file storage with its own access rules (planned after M2).

## For M2: a note that must not be lost

The pull cursor relies on version numbers becoming visible in order. With a plain database sequence two
transactions can commit out of order, and a device that pulled in between would skip a row for ever. The real
`push` must serialise per account (for example a per-user advisory lock inside the function) or issue the
version from a per-user counter row locked in the same transaction.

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
   project's own team. For the first tests use your own address, and invite a second address you control as a
   team member so the second test user can receive a code. A domain and a mail provider come later.
6. Do not create tables by hand. The next session will provide the SQL (tables, row policies, the `push` and
   `pull` functions, and policy tests with two test users) for you to paste into the SQL editor, or to apply
   with the Supabase CLI if you prefer.
7. Leave the production data, the GitHub sync, the push key and the nudges exactly as they are.

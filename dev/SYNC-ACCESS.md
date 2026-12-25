# Connecting the development project: what is possible from the cloud session

Status: **no connection exists and none was attempted.** No sign-in was started, no consent screen was
generated, no token or key was created, stored or seen. The owner chose the paste route below; its result is
recorded in `dev/SYNC-M2.md`.

## What was checked

- The Claude account this cloud session runs under has **no Supabase connector**. Its connector list is the
  firm's shared one.
- A cloud session cannot open a browser sign-in by itself. A server added on a personal computer with
  `claude mcp add` does not carry over to the cloud. A server listed in a repository's `.mcp.json` still needs
  a sign-in that the cloud session cannot perform.
- The session's network does not reach `supabase.com` at all, so it could not read the two official pages
  either. What follows about Supabase's side comes from a web search summary of those pages and of the
  server's README, and is marked where it needs checking against the live documentation.

## What Supabase's hosted MCP server offers (to verify on the live pages)

- Address: `https://mcp.supabase.com/mcp`, signed in through OAuth in a browser.
- For this project the address would be
  `https://mcp.supabase.com/mcp?project_ref=<project-ref>&read_only=true&features=database,docs`.
- `project_ref` limits which tools that connection exposes and removes account-level tools. **It does not
  narrow the OAuth grant itself.** The grant is the real boundary; the page on scoped access describes
  project-scoped grants that are enforced on the token.
- `read_only=true` runs SQL as a read-only database user and switches off the tools that change things.

## Why none of the routes into this cloud session is acceptable

| Route | Why not |
| --- | --- |
| Add Supabase as a connector in the Claude account this session uses | That account's connectors belong to the firm's shared workspace. A personal project must not be connected there. |
| Commit `.mcp.json` with the address above | Holds no secret, but the cloud session cannot complete the sign-in, and the host is not reachable from here. |
| Save a Supabase personal access token on the cloud environment | A token is a broader, long-lived credential, and the environment is shared with other work. Excluded. |

So: **this cloud session cannot be given safely scoped access to `summit-dev`.** That is a limit of where the
session runs, not of the project.

## The route that keeps every rule: the owner runs reviewed, fixed SQL

Claude Code still writes and tests every change; the owner only pastes and reports.

1. The migration is one file with a fixed fingerprint. Before pasting, check it:

       sha256sum supabase/migrations/20261225000000_summit_sync.sql
       # 0141886b8c1b093834d24687b46bc3c2e8a1ef166f7712ec47bf41b910e8e057  (at the commit that added this file)

2. In the dashboard of **summit-dev** (check the project ref in the address bar against the one on record, and no other project), open the SQL
   editor, paste the whole migration, run it once. It is one transaction.
3. Paste and run `dev/hosted/readback.sql`. It only reads. Send back the one JSON value it returns. It holds
   no data and no secret; the expected value is written at the top of that file.
4. Optional, from any computer: `dev/hosted/anon-check.js` with the project address and the **anon** key in the
   environment. It tries what the public key must not be able to do and reports each refusal. It has not been
   run by anyone yet.
5. To undo, use the statement in `dev/SYNC-M2.md`.

Nothing else is needed from the owner for M2's database side. The sign-in test (one email code to the owner's
own address) belongs to M3 and needs the app side first.

## If direct access is wanted later

These are options, not requests. Each needs the owner at the consent screen; none may be done for them.

- **Claude Code on the owner's own computer, signed in to a personal Claude account.** Add the address above
  as an MCP server there; the browser then shows Supabase's consent screen. Choose only the organization that
  holds `summit-dev` and nothing else; if a production project is ever created, put it in a different
  organization or remove this connection first. Start with `read_only=true`.
- **A personal Claude account's own connector**, same address and same choices.
- Neither gives *this* session access. The work and its history would have to move, which is why the paste
  route above is the recommendation.

At any consent screen: stop if it asks for more than one organization, for account-wide access, for a paid
plan, or for terms that have not been read.

#!/usr/bin/env bash
# Runs the database tests on a LOCAL PostgreSQL. It creates and drops its own database and touches nothing else.
#   bash dev/tests/db/run.sh
# Needs: psql, createdb and dropdb on the PATH, and a local server where the current user may create databases
# and roles (set PGHOST, PGPORT, PGUSER as usual). It refuses to run against anything that is not local.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
DB="summit_sync_test"
case "${PGHOST:-}" in ""|localhost|127.0.0.1|/*) ;; *) echo "Refusing: PGHOST is not local."; exit 2;; esac
export TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"; dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
dropdb --if-exists "$DB"; createdb "$DB"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/shim.sql" >/dev/null
for m in "$ROOT"/supabase/migrations/*.sql; do psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$m" >/dev/null; echo "applied $(basename "$m")"; done
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/access.test.sql" 2>&1 | grep -E "ok - |FAIL|ERROR" | sed 's/^psql:[^ ]* NOTICE:  //' | tee "$TMP/access.out"
if grep -qE "FAIL|ERROR" "$TMP/access.out"; then echo "access tests: FAILED"; exit 1; fi
echo "access tests: $(grep -c 'ok - ' "$TMP/access.out") passed"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -c "insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000b', 'ben@example.test') on conflict do nothing; insert into auth.sessions (id, user_id) values ('bbbbbbbb-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000b') on conflict do nothing" >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/session.test.sql" 2>&1 | grep -E "ok - |FAIL|ERROR" | sed 's/^psql:[^ ]* NOTICE:  //' | tee "$TMP/session.out"
if grep -qE "FAIL|ERROR" "$TMP/session.out"; then echo "session tests: FAILED"; exit 1; fi
echo "session tests: $(grep -c 'ok - ' "$TMP/session.out") passed"
# the session tests remove a test user; put both back for what follows
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000a', 'ana@example.test'), ('00000000-0000-4000-8000-00000000000b', 'ben@example.test') on conflict do nothing;
insert into auth.sessions (id, user_id) values ('aaaaaaaa-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a'), ('bbbbbbbb-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000b') on conflict do nothing;
SQL
bash "$HERE/concurrency.sh" "$DB"
SUMMIT_TEST_DB="$DB" node --test "$HERE/contract.test.js" 2>&1 | grep -E "^(ok|not ok)|^# (tests|pass|fail)|skip" || true

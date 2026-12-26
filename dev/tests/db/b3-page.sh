#!/usr/bin/env bash
# Builds Summit Preview (Gate B3) for localhost and runs it in a real browser against a LOCAL stand-in for the
# project's API. SIMULATED: a made-up address, codes read from the test database, no mail, no phone.
#   bash dev/tests/db/b3-page.sh        needs a local PostgreSQL and Playwright
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; DB="summit_b3_sim"; KEY="sb_publishable_localmock"
TMPD="$(mktemp -d)"; PIDS=""; trap 'kill $PIDS 2>/dev/null; rm -rf "$TMPD"; dropdb --if-exists "$DB" >/dev/null 2>&1' EXIT
dropdb --if-exists "$DB"; createdb "$DB"; psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/shim.sql" >/dev/null
for m in "$ROOT"/supabase/migrations/*.sql; do psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$m" >/dev/null; done
psql -X -q -d "$DB" -c "delete from auth.users; insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'drill-owner@example.test')"
SUMMIT_TEST_DB="$DB" MOCK_KEY="$KEY" node "$HERE/mock-api.js" > "$TMPD/port" & PIDS="$PIDS $!"; for i in $(seq 1 50); do grep -q PORT "$TMPD/port" 2>/dev/null && break; sleep 0.1; done
API="http://127.0.0.1:$(awk '{print $2}' "$TMPD/port")"
node "$ROOT/dev/b3/build.js" --local-test --out "$TMPD/site" --endpoint "$API" --origin http://localhost:8781 --planner-host planner.invalid > "$TMPD/build.out" || { cat "$TMPD/build.out"; exit 1; }
python3 -m http.server --directory "$TMPD/site" 8781 >/dev/null 2>&1 & PIDS="$PIDS $!"
python3 -m http.server --directory "$TMPD/site" 8782 >/dev/null 2>&1 & PIDS="$PIDS $!"; sleep 1
[ "$(ls -A "$TMPD/site" | wc -l)" = 14 ] && ( cd "$TMPD/site" && tail -n +2 MANIFEST.txt | sha256sum -c --quiet ) && echo "ok - the package is exactly 14 files and matches its manifest" || { echo "FAIL package contents"; exit 1; }
bash "$ROOT/dev/b3/verify.sh" http://localhost:8781 "$TMPD/site" | tail -1
echo "/* changed */" >> "$TMPD/site/b3.css"; bash "$ROOT/dev/b3/verify.sh" http://localhost:8781 "$TMPD/site" >/dev/null && { echo "FAIL the served-files check missed a changed file"; exit 1; } || echo "ok - the served-files check catches a changed file"
sed -i '$ d' "$TMPD/site/b3.css"; echo x > "$TMPD/site/extra.txt"; bash "$ROOT/dev/b3/verify.sh" http://localhost:8781 "$TMPD/site" >/dev/null && { echo "FAIL the check missed an extra file"; exit 1; } || echo "ok - the served-files check catches an extra file in the package"; rm "$TMPD/site/extra.txt"
B3_PAGE=http://localhost:8781/ B3_OTHER=http://localhost:8782/ B3_API="$API" B3_SITE="$TMPD/site" SUMMIT_TEST_DB="$DB" MOCK_KEY="$KEY" node "$ROOT/dev/tests/ui-b3.js"; RC=$?
[ "$(psql -X -q -At -d "$DB" -c "select count(*) from public.sync_records where k not like 'b3:%'")" = "0" ] && echo "ok - the database holds only the preview's made-up records" || { echo "FAIL unexpected records"; RC=1; }
exit $RC

#!/usr/bin/env bash
# Builds the Gate B2 browser page for localhost and runs it in a real browser against a LOCAL stand-in for the
# project's API (mock-api.js in front of the local test database). SIMULATED: made-up address, no mail.
#   bash dev/tests/db/b2-page.sh        needs a local PostgreSQL and Playwright
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; DB="summit_b2_sim"; KEY="sb_publishable_localmock"
TMPD="$(mktemp -d)"; PIDS=""; trap 'kill $PIDS 2>/dev/null; rm -rf "$TMPD"; dropdb --if-exists "$DB" >/dev/null 2>&1' EXIT
dropdb --if-exists "$DB"; createdb "$DB"; psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/shim.sql" >/dev/null
for m in "$ROOT"/supabase/migrations/*.sql; do psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$m" >/dev/null; done
psql -X -q -d "$DB" -c "delete from auth.users; insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'drill-owner@example.test')"
SUMMIT_TEST_DB="$DB" MOCK_KEY="$KEY" node "$HERE/mock-api.js" > "$TMPD/port" & PIDS="$PIDS $!"; for i in $(seq 1 50); do grep -q PORT "$TMPD/port" 2>/dev/null && break; sleep 0.1; done
API="http://127.0.0.1:$(awk '{print $2}' "$TMPD/port")"
node "$ROOT/dev/b2/build.js" --local-test --out "$TMPD/site" --endpoint "$API" --origin http://localhost:8771 --planner-host planner.invalid > "$TMPD/build.out" || { cat "$TMPD/build.out"; exit 1; }
python3 -m http.server --directory "$TMPD/site" 8771 >/dev/null 2>&1 & PIDS="$PIDS $!"
python3 -m http.server --directory "$TMPD/site" 8772 >/dev/null 2>&1 & PIDS="$PIDS $!"; sleep 1
[ "$(ls -A "$TMPD/site" | wc -l)" = 9 ] && ( cd "$TMPD/site" && tail -n +2 MANIFEST.txt | sha256sum -c --quiet ) && echo "ok - the package is exactly 9 files and matches its manifest" || { echo "FAIL package contents"; exit 1; }
bash "$ROOT/dev/b2/verify.sh" http://localhost:8771 "$TMPD/site" | tail -1
echo "tampered" >> "$TMPD/site/b2.css"; bash "$ROOT/dev/b2/verify.sh" http://localhost:8771 "$TMPD/site" >/dev/null && { echo "FAIL the served-files check missed a changed file"; exit 1; } || echo "ok - the served-files check catches a changed file"
sed -i '$ d' "$TMPD/site/b2.css"
B2_PAGE=http://localhost:8771/ B2_OTHER=http://localhost:8772/ B2_API="$API" SUMMIT_TEST_DB="$DB" MOCK_KEY="$KEY" node "$ROOT/dev/tests/ui-b2.js"; RC=$?
[ "$(psql -X -q -At -d "$DB" -c "select count(*) from public.sync_records where k like 'gateb2:%' and v is not null")" = "1" ] && echo "ok - the database holds exactly the one made-up record" || { echo "FAIL record count"; RC=1; }
[ "$(psql -X -q -At -d "$DB" -c "select count(*) from auth.sessions")" = "0" ] && echo "ok - no session is left on the service" || { echo "FAIL a session is left"; RC=1; }
# ---- a --local-hosted package, served by serve.sh on the loopback address only ----
EP="https://abcdefghijklmnopqrst.supabase.co"; LP=8773
node "$ROOT/dev/b2/build.js" --local-hosted --out "$TMPD/local" --endpoint "$EP" --origin "http://127.0.0.1:$LP" --planner-host planner.invalid > "$TMPD/build2.out" || { cat "$TMPD/build2.out"; exit 1; }
bash "$ROOT/dev/b2/serve.sh" "$TMPD/local" > "$TMPD/serve.out" 2>&1 & PIDS="$PIDS $!"; sleep 1.5
bash "$ROOT/dev/b2/verify.sh" "http://127.0.0.1:$LP" "$TMPD/local" | tail -1
for ip in $(hostname -I 2>/dev/null); do case "$ip" in 127.*|::1) ;; *) if curl -s -m 3 -o /dev/null "http://$ip:$LP/"; then echo "FAIL the page is reachable on $ip, not only on loopback"; RC=1; else echo "ok - not reachable on this machine's other address, only on loopback"; fi; break;; esac; done
B2_LOCAL_PORT=$LP B2_LOCAL_ENDPOINT="$EP" node "$ROOT/dev/tests/ui-b2-local.js" | grep -E "FAIL|failed of|STOPPED" || true
[ "${PIPESTATUS[0]}" = 0 ] || RC=1
exit $RC

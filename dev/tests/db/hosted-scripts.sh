#!/usr/bin/env bash
# Runs the hosted check scripts (dev/hosted/*.js) end to end against a LOCAL stand-in for the project's API,
# with both kinds of public key, before and after the second migration. SIMULATED: see mock-api.js.
#   bash dev/tests/db/hosted-scripts.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; DB="summit_hosted_sim"
LEGACY="hdr.$(printf '{"role":"anon"}' | base64 | tr -d '=\n' | tr '+/' '-_').sig"; PUB="sb_publishable_localmock"
FAILS=0; expect() { if [ "$2" = "$3" ]; then echo "ok - $1 (exit $2)"; else echo "FAIL $1: exit $2, wanted $3"; FAILS=$((FAILS+1)); fi; }
setup() { dropdb --if-exists "$DB"; createdb "$DB"; psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$HERE/shim.sql" >/dev/null; for m in "$@"; do psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/migrations/$m" >/dev/null; done; }
serve() { SUMMIT_TEST_DB="$DB" MOCK_KEY="$1" node "$HERE/mock-api.js" > "$TMPD/port" & MOCK=$!; for i in $(seq 1 50); do grep -q PORT "$TMPD/port" 2>/dev/null && break; sleep 0.1; done; URL="http://127.0.0.1:$(awk '{print $2}' "$TMPD/port")"; }
run() { local script="$1" keyvar="$2" key="$3"; env SUMMIT_LOCAL_MOCK=1 SUPABASE_URL="$URL" "$keyvar=$key" TEST_A_EMAIL=ana@example.test TEST_A_PASSWORD=x TEST_B_EMAIL=ben@example.test TEST_B_PASSWORD=x node "$ROOT/dev/hosted/$script" > "$TMPD/out" 2>&1; local c=$?; grep -E "^(GATE|FAIL|INCONCLUSIVE)" "$TMPD/out" | sed 's/^/    /'; return $c; }
TMPD="$(mktemp -d)"; trap 'kill $MOCK 2>/dev/null; rm -rf "$TMPD"; dropdb --if-exists "$DB" >/dev/null 2>&1' EXIT
for kind in legacy publishable; do
  if [ "$kind" = legacy ]; then KV=SUPABASE_ANON_KEY; K="$LEGACY"; else KV=SUPABASE_PUBLISHABLE_KEY; K="$PUB"; fi
  echo "== first migration only, $kind key"; setup 20261225000000_summit_sync.sql; serve "$K"
  run anon-check.js "$KV" "$K"; expect "anonymous lock-down, $kind key" $? 0
  run isolation-check.js "$KV" "$K"; expect "isolation with the first migration only: revocation gate fails, as on the hosted run" $? 1
  kill $MOCK; wait $MOCK 2>/dev/null
  echo "== both migrations, $kind key"; setup 20261225000000_summit_sync.sql 20261226000000_summit_sync_sessions.sql; serve "$K"
  run anon-check.js "$KV" "$K"; expect "anonymous lock-down, $kind key" $? 0
  run isolation-check.js "$KV" "$K"; expect "isolation, direct access and revocation, $kind key" $? 0
  kill $MOCK; wait $MOCK 2>/dev/null
done
echo "hosted scripts against the local stand-in: $FAILS unexpected result(s)"; exit $FAILS

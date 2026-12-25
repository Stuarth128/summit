#!/usr/bin/env bash
# Runs dev/hosted/recovery-check.js through all its stages against a LOCAL stand-in for the project's API
# (mock-api.js in front of the local test database), with both kinds of public key, deleting the made-up users
# between stages as the administrator would. Also checks that the script stops when it should. SIMULATED.
#   bash dev/tests/db/recovery-script.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; DB="summit_recovery_sim"
LEGACY="hdr.$(printf '{"role":"anon"}' | base64 | tr -d '=\n' | tr '+/' '-_').sig"; PUB="sb_publishable_localmock"
FAILS=0; TMPD="$(mktemp -d)"; MOCK=""; trap 'kill $MOCK 2>/dev/null; rm -rf "$TMPD"; dropdb --if-exists "$DB" >/dev/null 2>&1' EXIT
expect() { if [ "$2" = "$3" ]; then echo "ok - $1 (exit $2)"; else echo "FAIL $1: exit $2, wanted $3"; sed 's/^/      /' "$TMPD/out" | tail -12; FAILS=$((FAILS+1)); fi; }
q() { psql -X -q -At -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
for kind in legacy publishable; do
  if [ "$kind" = legacy ]; then KV=SUPABASE_ANON_KEY; K="$LEGACY"; else KV=SUPABASE_PUBLISHABLE_KEY; K="$PUB"; fi
  dropdb --if-exists "$DB"; createdb "$DB"; q -f "$HERE/shim.sql" >/dev/null; for m in "$ROOT"/supabase/migrations/*.sql; do q -f "$m" >/dev/null; done
  q -c "delete from auth.users; insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000a1', 'drill-a@example.test'), ('00000000-0000-4000-8000-0000000000b1', 'drill-b@example.test')"
  SUMMIT_TEST_DB="$DB" MOCK_KEY="$K" node "$HERE/mock-api.js" > "$TMPD/port" & MOCK=$!; for i in $(seq 1 50); do grep -q PORT "$TMPD/port" 2>/dev/null && break; sleep 0.1; done
  URL="http://127.0.0.1:$(awk '{print $2}' "$TMPD/port")"; EV="$TMPD/evidence-$kind"
  st() { env SUMMIT_LOCAL_MOCK=1 SUPABASE_URL="$URL" "$KV=$K" TEST_A_EMAIL=drill-a@example.test TEST_A_PASSWORD=x TEST_B_EMAIL=drill-b@example.test TEST_B_PASSWORD=x node "$ROOT/dev/hosted/recovery-check.js" "$1" --dir "${2:-$EV}" > "$TMPD/out" 2>&1; local c=$?; grep -E "^(FAIL|STAGE|STOPPED)" "$TMPD/out" | sed 's/^/    /'; return $c; }
  echo "== $kind key"
  st clean-device; expect "a stage run before the one it depends on stops" $? 2
  st seed; expect "seed" $? 0
  [ "$(q -c "select count(*) || ':' || count(*) filter (where v is null) from public.sync_records")" = "1604:153" ] && echo "ok - the database holds 1,604 rows, 153 of them deletions" || { echo "FAIL row count"; FAILS=$((FAILS+1)); }
  st seed; expect "seed a second time in the same folder stops" $? 2
  st seed "$TMPD/other-$kind"; expect "seed into an account that is not empty stops" $? 2
  st clean-device; expect "clean-device" $? 0
  st export; expect "export" $? 0
  st verify-gone; expect "verify-gone while A still exists fails" $? 1
  q -c "delete from auth.users where email = 'drill-a@example.test'"
  [ "$(q -c "select count(*) from public.sync_records")" = "0" ] && echo "ok - deleting user A removed every row" || { echo "FAIL rows remain"; FAILS=$((FAILS+1)); }
  st verify-gone; expect "verify-gone" $? 0
  st restore; expect "restore" $? 0
  st restore "$TMPD/again-$kind"; expect "a stage in a folder without the earlier stages stops" $? 2
  st verify-restore; expect "verify-restore" $? 0
  [ "$(q -c "select count(*) || ':' || count(distinct user_id) || ':' || (select rev from public.sync_accounts) from public.sync_records")" = "1604:1:1604" ] && echo "ok - account B holds 1,604 rows, each uploaded once" || { echo "FAIL B rows"; FAILS=$((FAILS+1)); }
  st cleanup-check; expect "cleanup-check while B still exists fails" $? 1
  q -c "delete from auth.users where email = 'drill-b@example.test'"
  st cleanup-check; expect "cleanup-check" $? 0
  [ "$(q -c "select (select count(*) from public.sync_records) || ':' || (select count(*) from public.sync_accounts) || ':' || (select count(*) from auth.sessions)")" = "0:0:0" ] && echo "ok - nothing is left: 0 records, 0 accounts, 0 sessions" || { echo "FAIL leftovers"; FAILS=$((FAILS+1)); }
  # Gate B2's script, with a made-up address standing in for the owner's
  q -c "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'drill-owner@example.test')"
  otp() { env SUMMIT_LOCAL_MOCK=1 SUPABASE_URL="$URL" "$KV=$K" OWNER_EMAIL=drill-owner@example.test OTP_CODE="${2:-}" node "$ROOT/dev/hosted/otp-check.js" "$1" > "$TMPD/out" 2>&1; local c=$?; grep -E "^(FAIL|STAGE|STOPPED)" "$TMPD/out" | sed 's/^/    /'; return $c; }
  otp request; expect "email code: request" $? 0
  CODE="$(q -c "select code from auth.mock_otp where email = 'drill-owner@example.test'")"
  otp verify 000000; expect "email code: a wrong code fails" $? 1
  otp verify "$CODE"; expect "email code: verify, upload, restore, renew, sign out, refused" $? 0
  grep -qE "drill-owner|$CODE|mock\." "$TMPD/out" && { echo "FAIL the email-code script printed an address, the code or a token"; FAILS=$((FAILS+1)); } || echo "ok - the email-code script printed no address, code or token"
  otp verify "$CODE"; expect "email code: the same code does not work twice" $? 1
  q -c "delete from auth.users where email = 'drill-owner@example.test'"
  grep -rlE "drill-a|drill-b|mock\.|\"x\"" "$EV" >/dev/null 2>&1 && { echo "FAIL the evidence folder holds an address or a token"; FAILS=$((FAILS+1)); } || echo "ok - the evidence folder holds no address, password or token"
  kill $MOCK; wait $MOCK 2>/dev/null
done
echo "recovery script against the local stand-in: $FAILS unexpected result(s)"; exit $FAILS

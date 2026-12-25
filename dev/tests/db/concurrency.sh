#!/usr/bin/env bash
# Commit-order tests for sync_push, against the local test database named in $1.
# 1. A slow writer holds its transaction open; a second writer for the same account must wait for it, and a reader
#    in between must see neither. 2. Many writers at once while a reader follows with its cursor: the reader must
#    end up with every row, having never skipped one.
set -euo pipefail
DB="$1"; A='{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated","session_id":"aaaaaaaa-0000-4000-8000-000000000001"}'
q() { psql -X -q -At -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
as_ana() { q -v claims="$A" <<SQL
begin; select set_config('request.jwt.claims', :'claims', true) \gset x_
set local role authenticated;
$1
commit;
SQL
}
fail() { echo "FAIL $1"; exit 1; }
NOW=$(q -c "select floor(extract(epoch from clock_timestamp())*1000)::bigint - 60000")
q -c "delete from public.sync_records; delete from public.sync_accounts;"

# ---- 1. a slow writer and a fast one
( as_ana "select public.sync_push('[{\"k\":\"slow\",\"t\":$NOW,\"d\":\"dev-a\",\"v\":1}]') \gset r_
select pg_sleep(2);" ; date +%s.%N > "$TMP/slow.done" ) &
sleep 0.6
( as_ana "select public.sync_push('[{\"k\":\"fast\",\"t\":$NOW,\"d\":\"dev-b\",\"v\":2}]') \gset r_" ; date +%s.%N > "$TMP/fast.done" ) &
sleep 0.6
MID=$(as_ana "select public.sync_pull(0, 100);")
wait
[ "$(echo "$MID" | grep -c '"records": \[\]')" = 1 ] || fail "a reader saw an uncommitted row: $MID"
awk -v s="$(cat "$TMP/slow.done")" -v f="$(cat "$TMP/fast.done")" 'BEGIN { exit !(f >= s) }' || fail "the second writer finished before the first"
[ "$(q -c "select string_agg(k || '=' || rev, ',' order by rev) from public.sync_records")" = "slow=1,fast=2" ] || fail "versions out of order"
echo "ok - a second writer waits; versions commit in the order they were issued; a reader in between sees neither"

# ---- 2. eight writers, 25 pushes each, one reader following with its cursor
q -c "delete from public.sync_records; delete from public.sync_accounts;"
for w in 1 2 3 4 5 6 7 8; do
  ( for i in $(seq 1 25); do as_ana "select public.sync_push('[{\"k\":\"w$w:$i\",\"t\":$NOW,\"d\":\"dev-$w\",\"v\":$i},{\"k\":\"shared\",\"t\":$((NOW + i)),\"d\":\"dev-$w\",\"v\":$i}]') \gset r_" ; done ) &
done
: > "$TMP/seen"; CUR=0
reader() { local out; out=$(as_ana "select public.sync_pull($CUR, 7);"); echo "$out" | grep -o '"k": "[^"]*"' >> "$TMP/seen" || true; CUR=$(echo "$out" | sed -E 's/.*"cursor": ([0-9]+).*/\1/'); MORE=$(echo "$out" | grep -c '"more": true' || true); }
while [ "$(jobs -rp | wc -l)" -gt 0 ]; do reader; done
MORE=1; while [ "$MORE" = 1 ]; do reader; done
wait
WANT=$(q -c "select count(*) from public.sync_records")
GOT=$(sort -u "$TMP/seen" | wc -l)
[ "$WANT" = 201 ] || fail "expected 201 rows, found $WANT"
[ "$GOT" = 201 ] || fail "the reader ended with $GOT of $WANT rows: a row was skipped"
[ "$(q -c "select rev from public.sync_accounts")" = "$CUR" ] || fail "the reader's cursor is not the account's last version"
[ "$(q -c "select count(distinct rev) = count(*) and max(rev) = (select rev from public.sync_accounts) from public.sync_records")" = t ] || fail "duplicate or lost versions"
echo "ok - 8 writers x 25 pushes with a reader following: all 201 rows seen, none skipped, no duplicate versions (cursor $CUR)"

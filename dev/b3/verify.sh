#!/usr/bin/env bash
# Checks that a site serves exactly the Summit Preview package that was built: every file in MANIFEST.txt byte
# for byte, the MANIFEST itself, the root address, and nothing of the planner. It only reads.
#   bash dev/b3/verify.sh https://<organization>.github.io ~/summit-b3-package
# Run it after uploading and before anyone signs in, and again whenever the result needs confirming.
set -uo pipefail
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
SITE="${1%/}"; PKG="${2:-}"; [ -n "$SITE" ] && [ -f "$PKG/MANIFEST.txt" ] || { echo "usage: verify.sh <site address> <package folder>"; exit 2; }
BAD=0; N=0; Q="?verify=$(date +%s)"
head -1 "$PKG/MANIFEST.txt"
while read -r want name; do
  [ -n "$name" ] || continue; N=$((N+1))
  got="$(curl -fsS "$SITE/$name$Q" | sum | cut -d' ' -f1)" || got="(not served)"
  mine="$(sum "$PKG/$name" | cut -d' ' -f1)"
  if [ "$got" = "$want" ] && [ "$mine" = "$want" ]; then echo "ok   $name"; else echo "DIFF $name  served $got  local $mine  manifest $want"; BAD=$((BAD+1)); fi
done < <(tail -n +2 "$PKG/MANIFEST.txt")
[ "$(curl -fsS "$SITE/MANIFEST.txt$Q" | sum | cut -d' ' -f1)" = "$(sum "$PKG/MANIFEST.txt" | cut -d' ' -f1)" ] && echo "ok   MANIFEST.txt" || { echo "DIFF MANIFEST.txt"; BAD=$((BAD+1)); }
[ "$(curl -fsS "$SITE/$Q" | sum | cut -d' ' -f1)" = "$(sum "$PKG/index.html" | cut -d' ' -f1)" ] && echo "ok   / (the root address serves index.html)" || { echo "DIFF the root address does not serve index.html"; BAD=$((BAD+1)); }
[ "$N" = 13 ] || { echo "DIFF the manifest lists $N files, not 13"; BAD=$((BAD+1)); }
[ "$(ls -A "$PKG" | wc -l | tr -d ' ')" = 14 ] || { echo "DIFF the package folder does not hold exactly 14 files"; BAD=$((BAD+1)); }
for extra in js/core.js js/main.js css/app.css widget.js b2.js README.md dev/account.html; do code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE/$extra")"; [ "$code" = 404 ] || { echo "DIFF $extra is served (HTTP $code); nothing but the package should be"; BAD=$((BAD+1)); }; done
[ "$BAD" = 0 ] && echo "VERIFIED: the site serves exactly the 14 package files (13 listed plus MANIFEST.txt)" || echo "NOT VERIFIED: $BAD difference(s). Do not use the app."
exit "$BAD"

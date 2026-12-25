#!/usr/bin/env bash
# Checks that what a site serves is exactly the package that was built: every file listed in MANIFEST.txt, byte
# for byte, and the MANIFEST itself. It only reads. Run it from any machine after uploading and before any sign-in.
#   bash dev/b2/verify.sh https://<organization>.github.io ~/summit-b2-package
#   bash dev/b2/verify.sh http://127.0.0.1:8791 ~/summit-b2-package          (a --local-hosted package being served)
set -uo pipefail
sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
SITE="${1%/}"; PKG="${2:-}"; [ -n "$SITE" ] && [ -f "$PKG/MANIFEST.txt" ] || { echo "usage: verify.sh <site address> <package folder>"; exit 2; }
BAD=0; N=0
while read -r want name; do
  [ -n "$name" ] || continue; N=$((N+1))
  got="$(curl -fsS "$SITE/$name" | sum | cut -d' ' -f1)" || got="(not served)"
  local_sum="$(sum "$PKG/$name" | cut -d' ' -f1)"
  if [ "$got" = "$want" ] && [ "$local_sum" = "$want" ]; then echo "ok   $name"; else echo "DIFF $name  served $got  local $local_sum  manifest $want"; BAD=$((BAD+1)); fi
done < <(tail -n +2 "$PKG/MANIFEST.txt")
[ "$(curl -fsS "$SITE/MANIFEST.txt" | sum | cut -d' ' -f1)" = "$(sum "$PKG/MANIFEST.txt" | cut -d' ' -f1)" ] && echo "ok   MANIFEST.txt" || { echo "DIFF MANIFEST.txt"; BAD=$((BAD+1)); }
[ "$N" = 8 ] || { echo "DIFF the manifest lists $N files, not 8"; BAD=$((BAD+1)); }
for extra in sw.js manifest.webmanifest .nojekyll js/core.js; do code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE/$extra")"; [ "$code" = 404 ] || { echo "DIFF $extra is served (HTTP $code); nothing but the package should be"; BAD=$((BAD+1)); }; done
[ "$BAD" = 0 ] && echo "VERIFIED: the site serves exactly the 9 package files (8 listed plus MANIFEST.txt)" || echo "NOT VERIFIED: $BAD difference(s). Do not use the page."
exit "$BAD"

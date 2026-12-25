#!/usr/bin/env bash
# Serves a package built with `build.js --local-hosted` from this computer ONLY, for the Gate B2 test.
#   bash dev/b2/serve.sh ~/summit-b2-package
# It serves that one folder and nothing else, on the loopback address 127.0.0.1 and the port the package was built
# for. Other devices on the network cannot reach it. It is plain http on loopback, which browsers treat as a
# secure place: there is no certificate and no warning to click through. Stop it with Ctrl-C when the test is done.
set -euo pipefail
PKG="${1:-}"; [ -f "$PKG/MANIFEST.txt" ] && [ -f "$PKG/config.js" ] || { echo "usage: serve.sh <package folder built with --local-hosted>"; exit 2; }
grep -q '"mode":"local-hosted"' "$PKG/config.js" || { echo "STOPPED: this package was not built with --local-hosted."; exit 2; }
PORT="$(grep -o '"origin":"http://127\.0\.0\.1:[0-9]*"' "$PKG/config.js" | grep -o '[0-9]*"$' | tr -d '"')"
[ -n "$PORT" ] || { echo "STOPPED: the package's address is not http://127.0.0.1:<port>."; exit 2; }
[ "$(ls -A "$PKG" | wc -l | tr -d ' ')" = 9 ] || { echo "STOPPED: the folder does not hold exactly the nine package files."; exit 2; }
( cd "$PKG" && tail -n +2 MANIFEST.txt | shasum -a 256 -c --quiet 2>/dev/null || tail -n +2 MANIFEST.txt | sha256sum -c --quiet ) || { echo "STOPPED: a file does not match MANIFEST.txt."; exit 2; }
echo "Serving the nine package files at http://127.0.0.1:$PORT/ from this computer only. Stop with Ctrl-C."
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$PKG"

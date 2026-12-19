#!/bin/sh
# check-linux-app.sh <out/Capy-linux-<arch>/resources/app>: the Linux app as built. Its worker
# boots from the packaged, pruned node_modules (a module missing there kills it at boot) and answers
# over the pipe; its native libraries are listed when they link one the
# runner doesn't have (a warning only: a desktop has libraries a build server lacks). An addon
# linking another addon (qvac__fabric-linux-x64@0.bare) isn't one: Bare loads that one itself
set -e
app="$1"
node .github/scripts/smoke-worker.js "$app" '{"type":"get-feedback"}' feedback-reports
missing=$(find "$app" \( -name '*.bare' -o -name '*.node' \) -exec ldd {} \; 2>/dev/null | grep 'not found' | grep -v '\.bare => not found' | sort -u || true)
if [ -n "$missing" ]; then
  echo "::warning::Native libraries the runner doesn't have:"
  echo "$missing"
fi

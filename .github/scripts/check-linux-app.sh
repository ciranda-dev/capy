#!/bin/sh
set -e
app="$1"
node .github/scripts/smoke-worker.js "$app" '{"type":"get-feedback"}' feedback-reports
missing=$(find "$app" \( -name '*.bare' -o -name '*.node' \) -exec ldd {} \; 2>/dev/null | grep 'not found' | grep -v '\.bare => not found' | sort -u || true)
if [ -n "$missing" ]; then
  echo "::warning::Native libraries the runner doesn't have:"
  echo "$missing"
fi

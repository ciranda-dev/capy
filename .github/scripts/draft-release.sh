#!/bin/sh
# draft-release.sh <label> <file...>: keeps what a build job made on a draft release of this
# repository (ci-<run id>-<label>), for the maintainer to check and publish. A release asset
# doesn't count against the account's artifact storage, which a few installers fill
set -e
label="$1"
shift
[ "$#" -gt 0 ] || { echo "nothing to keep for $label"; exit 1; }
gh release create "ci-$GITHUB_RUN_ID-$label" "$@" --draft --target "$GITHUB_SHA" \
  --title "CI build $GITHUB_RUN_ID ($label)" --notes "Built by run $GITHUB_RUN_ID from $GITHUB_SHA"

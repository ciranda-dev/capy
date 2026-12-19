#!/bin/sh
# draft-asset.sh <tag> <name> <dir>: downloads the asset <name> of this repository's release
# <tag> into <dir>, a draft one too (draft-release.sh's ci-<run id>-<label>): a draft has no tag
# yet, so it's found in the releases list, which shows drafts to a token that can write
set -e
tag="$1"
name="$2"
dir="$3"
mkdir -p "$dir"
id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" \
  --jq ".[] | select(.tag_name == \"$tag\") | .assets[] | select(.name == \"$name\") | .id" | head -n 1)
[ -n "$id" ] || { echo "no $name on the release $tag"; exit 1; }
gh api -H 'Accept: application/octet-stream' "repos/$GITHUB_REPOSITORY/releases/assets/$id" >"$dir/$name"
ls -l "$dir/$name"

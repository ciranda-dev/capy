#!/bin/sh
# Capy Enterprise ships in every build but is not in package.json: its private repository is read with a deploy key
set -e
if [ -z "$DEPLOY_KEY" ]; then
  echo "::error::CAPY_ENTERPRISE_DEPLOY_KEY is not set: no build ships without Capy Enterprise"
  exit 1
fi
dir="${RUNNER_TEMP:-$(mktemp -d)}"
key="$dir/capy-enterprise-key"
trap 'rm -f "$key"' EXIT
(umask 077 && printf '%s\n' "$DEPLOY_KEY" >"$key")
GIT_SSH_COMMAND="ssh -i '$key' -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new" \
  git clone --depth 1 --branch v0.2.2 git@github.com:ciranda-dev/capy-enterprise.git "$dir/capy-enterprise"
npm pack "$dir/capy-enterprise" --pack-destination "$dir"
npm install --no-save --ignore-scripts "$dir"/capy-enterprise-*.tgz

#!/bin/sh
# one run at a time: concurrent Electron apps made the audio checks flaky
LOCK=/tmp/capy-e2e.lock
said=
while ! mkdir "$LOCK" 2>/dev/null; do
  pid=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
    rm -rf "$LOCK"
    continue
  fi
  if [ -z "$said" ]; then
    echo "waiting for another e2e run (pid ${pid:-?}) to finish..."
    said=1
  fi
  sleep 2
done
echo $$ >"$LOCK/pid"
release() {
  [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"
}
trap release EXIT
trap 'release; exit 130' INT TERM

unset ELECTRON_RUN_AS_NODE
export CAPY_TEST_HIDDEN="${CAPY_TEST_HIDDEN:-1}"
node "$(dirname "$0")/lib/run.js" "$@"

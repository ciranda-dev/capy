#!/bin/sh
# e2e/run.sh <scenario...|all> [appDir]: runs Capy's end-to-end scenarios (see e2e/README.md).
# One run at a time on this machine: concurrent Electron apps made the audio checks flaky, so
# a run waits for /tmp/capy-e2e.lock (a lock left by a run that died is taken over)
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
# Only this run's lock goes, never one another run took over
release() {
  [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"
}
trap release EXIT
trap 'release; exit 130' INT TERM

unset ELECTRON_RUN_AS_NODE
# The apps run off the screen (e2e/lib/hidden.js); CAPY_TEST_HIDDEN=0 shows them
export CAPY_TEST_HIDDEN="${CAPY_TEST_HIDDEN:-1}"
node "$(dirname "$0")/lib/run.js" "$@"

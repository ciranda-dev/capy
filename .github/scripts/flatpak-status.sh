#!/bin/sh
# flatpak-status.sh [app id]: what the strip at the bottom of the Flatpak video shows while Capy
# runs (.github/workflows/flatpak-video.yml): the installed app and its running sandboxes, as
# `flatpak list` and `flatpak ps` print them, again every 2 seconds (cut to the terminal's
# height, so the commands stay on top)
id="${1:-dev.ciranda.Capy}"
while :; do
  out=$(
    echo "\$ flatpak list --app --columns=application,version,branch,installation"
    flatpak list --user --app --columns=application,version,branch,installation | grep -F "$id"
    echo "\$ flatpak ps --columns=instance,pid,application,runtime"
    flatpak ps --columns=instance,pid,application,runtime
  )
  rows=$(tput lines 2>/dev/null || echo 10)
  printf '\033[H\033[2J%s' "$(printf '%s\n' "$out" | head -n "$rows")"
  sleep 2
done

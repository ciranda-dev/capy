#!/bin/sh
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

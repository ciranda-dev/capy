#!/bin/sh
# e2e/flatpak/prepare.sh <dir> [app id]: sets up the installed Flatpak's files for the e2e harness
# (CAPY_E2E_FLATPAK_APP=<dir>, see e2e/README.md). Each role is then
# `flatpak run --app-path=<dir> dev.ciranda.Capy …` (e2e/lib/run.js): the app's own sandbox,
# permissions and command (/app/bin/Capy, zypak-wrapper.sh, the packaged Electron), with <dir>
# mounted on /app in place of the deployment's files.
#
# <dir> is the installed deployment's files/, hard-linked (the same files, byte for byte), with one
# change: resources/app/package.json's main is resources/app/entry.js, which requires the
# harness's entry (e2e/snap/entry.js, the snap's too). A packaged Electron always loads the
# resources/app next to its binary, so this is how the harness becomes its entry; the harness then
# requires the app's own electron/main.js (CAPY_E2E_APP, /app/lib/<id>/resources/app). Only
# package.json is a new file: it is removed first, never written through its link
set -e
dir="$1"
id="${2:-dev.ciranda.Capy}"
[ -n "$dir" ] || { echo "usage: e2e/flatpak/prepare.sh <dir> [app id]"; exit 2; }
deploy=$(flatpak info --user --show-location "$id")
files="$deploy/files"
[ -x "$files/lib/$id/Capy" ] || { echo "no $files/lib/$id/Capy: install the flatpak first"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)

rm -rf "$dir"
mkdir -p "$(dirname "$dir")"
cp -al "$files" "$dir" 2>/dev/null || { rm -rf "$dir" && cp -a "$files" "$dir"; }
app="$dir/lib/$id/resources/app"
chmod u+w "$app"
rm -f "$app/package.json"
node -e '
  const fs = require("fs")
  const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
  pkg.main = "entry.js"
  fs.writeFileSync(process.argv[2], JSON.stringify(pkg, null, 2))
' "$files/lib/$id/resources/app/package.json" "$app/package.json"
printf 'require(%s)\n' "$(node -p 'JSON.stringify(process.argv[1])' "$here/../snap/entry.js")" \
  >"$app/entry.js"
echo "prepared $dir from $deploy ($(node -p 'require(process.argv[1]).version' "$files/lib/$id/resources/app/package.json"))"

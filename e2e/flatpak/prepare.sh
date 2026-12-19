#!/bin/sh
# a packaged Electron always loads the resources/app next to its binary, so the harness's entry goes there
# package.json is removed first, never written through its hard link to the installed files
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

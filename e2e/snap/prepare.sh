#!/bin/sh
# <dir> is in the real home outside ~/snap: the snap's home interface reads, writes and runs files only there
# a packaged Electron loads the resources/app next to its binary, so <dir> gets a copy of the snap's binary
set -e
dir="$1"
name="${2:-capy}"
snap="/snap/$name/current"
[ -n "$dir" ] || { echo "usage: e2e/snap/prepare.sh <dir> [snap]"; exit 2; }
[ -x "$snap/Capy" ] || { echo "no $snap/Capy: install the snap first"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)

rm -rf "$dir"
mkdir -p "$dir/resources/app"
for file in "$snap"/* "$snap"/.[!.]*; do
  [ -e "$file" ] || continue
  case "$(basename "$file")" in
    Capy | resources) ;;
    *) ln -s "$file" "$dir/$(basename "$file")" ;;
  esac
done
cp "$snap/Capy" "$dir/Capy"
chmod 755 "$dir/Capy"
node -e '
  const fs = require("fs")
  const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
  pkg.main = "entry.js"
  fs.writeFileSync(process.argv[2], JSON.stringify(pkg, null, 2))
' "$snap/resources/app/package.json" "$dir/resources/app/package.json"
printf 'require(%s)\n' "$(node -p 'JSON.stringify(process.argv[1])' "$here/entry.js")" \
  >"$dir/resources/app/entry.js"
echo "prepared $dir from $snap ($(node -p 'require(process.argv[1]).version' "$snap/resources/app/package.json"))"

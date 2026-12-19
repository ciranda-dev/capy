#!/bin/sh
# e2e/snap/prepare.sh <dir> [snap]: sets up the installed snap's Electron for the e2e harness
# (CAPY_E2E_SNAP_BIN=<dir>/Capy, see e2e/README.md). <dir> must be in the real home, outside
# ~/snap and its hidden folders: the snap's home interface reads, writes and runs files there.
#
# A packaged Electron loads the resources/app next to its binary (what /proc/self/exe names), so
# <dir> gets a byte-for-byte copy of the snap's binary, a link to every other file of the snap
# (its libraries, paks, locales, crash handler), and a resources/app of its own: the snap's
# package.json with e2e/snap/entry.js as its main. Every file the app runs is the snap's own,
# read from /snap/<snap>/current inside the snap's confinement; only the entry is the harness's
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

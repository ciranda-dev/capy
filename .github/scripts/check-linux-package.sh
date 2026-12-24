#!/bin/sh
# Installs the .deb in a clean Ubuntu, or the .rpm in a clean Fedora, as a person would, then checks what it put
# where: the app in /usr/lib/capy, capy on the PATH, the desktop entry and icons, the licenses, the
# libraries it needs, Capy Enterprise, and the worker booting from the installed app
set -ex
kind="$1"
if [ "$kind" = installed ]; then
  test -x /usr/lib/capy/Capy
  test "$(readlink -f /usr/bin/capy)" = /usr/lib/capy/Capy
  test "$(stat -c %a /usr/lib/capy/chrome-sandbox)" = 4755
  desktop-file-validate /usr/share/applications/capy.desktop
  grep -qx 'Exec=capy %U' /usr/share/applications/capy.desktop
  grep -qx 'MimeType=x-scheme-handler/capy;' /usr/share/applications/capy.desktop
  for size in 16 32 64 128 256 512; do test -f "/usr/share/icons/hicolor/${size}x${size}/apps/capy.png"; done
  grep -q 'GNU AFFERO GENERAL PUBLIC LICENSE' /usr/share/doc/capy/copyright
  test -f /usr/lib/capy/LICENSE.electron
  test -f /usr/lib/capy/LICENSES.chromium.html
  test -s /usr/lib/capy/resources/app/THIRD-PARTY-NOTICES.txt
  libs=$(ldd /usr/lib/capy/Capy /usr/lib/capy/*.so*)
  missing=$(echo "$libs" | grep 'not found' || true)
  [ -z "$missing" ] || { echo "::error::Capy needs libraries the package doesn't pull in: $missing"; exit 1; }
  case $(uname -m) in x86_64) arch=x64 ;; *) arch=arm64 ;; esac
  # a library an addon finds beside itself, or another addon (.bare), is no system library
  find /usr/lib/capy/resources/app -path "*/prebuilds/linux-$arch/*" \( -name '*.bare' -o -name '*.node' \) |
    while read -r addon; do
      for lib in $(ldd "$addon" | awk '/not found/ { print $1 }'); do
        case $lib in *.bare) continue ;; esac
        [ -n "$(find /usr/lib/capy/resources/app -name "$lib" | head -n 1)" ] ||
          { echo "::error::$addon needs $lib, which the package doesn't pull in"; exit 1; }
      done
    done
  sh .github/scripts/check-linux-app.sh /usr/lib/capy/resources/app
  node .github/scripts/check-enterprise.js /usr/lib/capy/resources/app
  exit 0
fi
[ -f "$2" ] || { echo "::error::no .$kind in out/make"; ls -R out/make; exit 1; }
file=$(realpath "$2")
version=$(jq -r .version package.json)
if [ "$kind" = deb ]; then
  dpkg-deb -f "$file" Package Version Architecture Depends
  test "$(dpkg-deb -f "$file" Version)" = "$version"
  image=ubuntu:24.04
  install='apt-get update && apt-get install -y /tmp/capy.deb desktop-file-utils'
else
  rpm -qip "$file"
  test "$(rpm -qp --qf '%{VERSION}' "$file")" = "$version"
  image=fedora:latest
  # the fedora image installs no docs by default, and the copyright is one
  install='dnf install -y --setopt=tsflags= /tmp/capy.rpm desktop-file-utils findutils gawk'
fi
node=$(realpath "$(command -v node)")
# a clean system, so the libraries the package doesn't pull in show as missing
docker run --rm -e DEBIAN_FRONTEND=noninteractive -v "$PWD:/src:ro" -v "$file:/tmp/capy.$kind:ro" \
  -v "$node:/opt/node/node:ro" -w /src "$image" \
  sh -c "$install && PATH=/opt/node:\$PATH sh .github/scripts/check-linux-package.sh installed"
echo "the .$kind installs and its worker boots"

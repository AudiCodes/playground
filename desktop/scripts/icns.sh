#!/bin/sh
# assets/icon.png (1024x1024) to assets/icon.icns, with the macOS tools sips and iconutil.
set -e
cd "$(dirname "$0")/../assets"
rm -rf icon.iconset && mkdir icon.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s icon.png --out icon.iconset/icon_${s}x${s}.png >/dev/null
  d=$((s * 2)); sips -z $d $d icon.png --out icon.iconset/icon_${s}x${s}@2x.png >/dev/null
done
iconutil -c icns icon.iconset -o icon.icns
echo "wrote $(pwd)/icon.icns"

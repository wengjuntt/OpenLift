#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d "$PWD/build-mac.XXXXXX")"
app="$out/OpenLift.app"
res="$app/Contents/Resources"
bin="$app/Contents/MacOS/OpenLift"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' mac/Info.plist)"
mkdir -p "$res/reader/fonts" "$res/licenses" "$(dirname "$bin")" "$out/OpenLift.iconset" build/release
cp mac/Info.plist "$app/Contents/"
cp release/public.json "$res/"
cp src/{index.html,home.css,lift.css,theme.css,alipay.jpg} "$res/reader/"
cp node_modules/mermaid/dist/mermaid.min.js node_modules/katex/dist/katex.min.css "$res/reader/"
cp node_modules/katex/dist/fonts/*.woff2 "$res/reader/fonts/"
node build.mjs "$res"
sips -c 374 374 src/openlift.png --out "$res/reader/openlift.png" >/dev/null
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" "$res/reader/openlift.png" --out "$out/OpenLift.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z "$((s*2))" "$((s*2))" "$res/reader/openlift.png" --out "$out/OpenLift.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$out/OpenLift.iconset" -o "$res/OpenLift.icns"
args=(-swift-version 5 -framework WebKit -framework Cocoa -framework Security -framework CryptoKit)
if [[ "${OPENLIFT_SMOKE:-0}" == 1 ]]; then
  swiftc "${args[@]}" -D SMOKE mac/*.swift -o "$bin"
  codesign -f -s - "$app"
  "$bin"
fi
for arch in arm64 x86_64; do
   swiftc "${args[@]}" -O -target "$arch-apple-macosx13.0" mac/*.swift -o "$out/$arch"
done
lipo -create "$out/arm64" "$out/x86_64" -output "$bin"
lipo -verify_arch arm64 x86_64 "$bin"
codesign -f -s - "$app"
codesign --verify --strict --deep --verbose=2 "$app"
ditto -c -k --keepParent --norsrc "$app" "build/release/OpenLift-$version-macOS-universal.zip"

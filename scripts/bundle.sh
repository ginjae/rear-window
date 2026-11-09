#!/usr/bin/env bash
# 릴리스 빌드 후 build/Rear Window.app 번들을 만든다. --install 을 주면 /Applications 에 복사한다.
set -euo pipefail
cd "$(dirname "$0")/.."

swift build -c release
APP="build/Rear Window.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$(swift build -c release --show-bin-path)/RearWindow" "$APP/Contents/MacOS/"
cp Info.plist "$APP/Contents/"
cp -R Resources/ "$APP/Contents/Resources/"
codesign --force --sign - "$APP"
echo "Built $APP"

if [[ "${1:-}" == "--install" ]]; then
  rm -rf "/Applications/Rear Window.app"
  cp -R "$APP" /Applications/
  echo "Installed /Applications/Rear Window.app"
fi

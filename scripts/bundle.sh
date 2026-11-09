#!/usr/bin/env bash
# 릴리스 빌드 후 build/Rear Window.app 번들을 만든다. --install 을 주면 /Applications 에 복사한다.
set -euo pipefail
cd "$(dirname "$0")/.."

# macOS 26 부터는 바이너리에 찍힌 SDK 버전이 26 이상인 앱만 Liquid Glass 모양으로 그린다.
# SwiftPM 은 링크할 때 SDK 를 --sysroot 로만 넘겨서 clang 이 SDK 버전을 못 읽고 최소 지원 버전(14.0)을
# 대신 찍는다. 링커에도 SDK 를 -isysroot 로 알려 줘 실제 SDK 버전이 찍히게 한다.
SDK_PATH="$(xcrun --sdk macosx --show-sdk-path)"
SDK_FLAGS=(-Xswiftc -Xclang-linker -Xswiftc -isysroot -Xswiftc -Xclang-linker -Xswiftc "$SDK_PATH")

swift build -c release "${SDK_FLAGS[@]}"
APP="build/Rear Window.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$(swift build -c release "${SDK_FLAGS[@]}" --show-bin-path)/RearWindow" "$APP/Contents/MacOS/"
cp Info.plist "$APP/Contents/"
cp -R Resources/ "$APP/Contents/Resources/"
codesign --force --sign - "$APP"

LINKED_SDK="$(otool -l "$APP/Contents/MacOS/RearWindow" | awk '$1 == "sdk" { print $2; exit }')"
if [[ ! "$LINKED_SDK" =~ ^[0-9]+ ]] || ((${LINKED_SDK%%.*} < 26)); then
  echo "warning: linked against the macOS ${LINKED_SDK:-unknown} SDK, so macOS 26 and later show the app without Liquid Glass. Build with Xcode 26 or newer." >&2
fi
echo "Built $APP (macOS $LINKED_SDK SDK)"

if [[ "${1:-}" == "--install" ]]; then
  rm -rf "/Applications/Rear Window.app"
  cp -R "$APP" /Applications/
  echo "Installed /Applications/Rear Window.app"
fi

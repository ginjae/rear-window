#!/usr/bin/env bash
# 릴리스 빌드 후 build/Rear Window.app 번들을 만든다. --install 을 주면 설치된 앱을 이것으로 바꾼다.
set -euo pipefail
cd "$(dirname "$0")/.."

# --install also installs the app; forward the remaining arguments to swift build.
INSTALL=0
for arg in "$@"; do
  shift
  if [[ "$arg" == --install ]]; then INSTALL=1; else set -- "$@" "$arg"; fi
done

# macOS 26 부터는 바이너리에 찍힌 SDK 버전이 26 이상인 앱만 Liquid Glass 모양으로 그린다.
# SwiftPM 은 링크할 때 SDK 를 --sysroot 로만 넘겨서 clang 이 SDK 버전을 못 읽고 최소 지원 버전(14.0)을
# 대신 찍는다. 링커에도 SDK 를 -isysroot 로 알려 줘 실제 SDK 버전이 찍히게 한다.
SDK_PATH="$(xcrun --sdk macosx --show-sdk-path)"
SDK_FLAGS=(-Xswiftc -Xclang-linker -Xswiftc -isysroot -Xswiftc -Xclang-linker -Xswiftc "$SDK_PATH")

swift build -c release "$@" "${SDK_FLAGS[@]}"
APP="build/Rear Window.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$(swift build -c release "$@" "${SDK_FLAGS[@]}" --show-bin-path)/RearWindow" "$APP/Contents/MacOS/"
cp Info.plist "$APP/Contents/"
# 아이콘 원본 PNG 는 앱에 넣지 않는다 (아래에서 AppIcon.icns 로 만든다).
rsync -a --exclude "AppIcon*.png" Resources/ "$APP/Contents/Resources/"
cp LICENSE "$APP/Contents/Resources/"

# 앱 아이콘: Resources/AppIcon.png (1024px, Apple 아이콘 그리드) 로 크기별 이미지를 만들어 AppIcon.icns 로 묶는다.
ICONSET="$(mktemp -d)/AppIcon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" Resources/AppIcon.png --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) Resources/AppIcon.png --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf "$(dirname "$ICONSET")"
codesign --force --sign - "$APP"

LINKED_SDK="$(otool -l "$APP/Contents/MacOS/RearWindow" | awk '$1 == "sdk" { print $2; exit }')"
if [[ ! "$LINKED_SDK" =~ ^[0-9]+ ]] || ((${LINKED_SDK%%.*} < 26)); then
  echo "warning: linked against the macOS ${LINKED_SDK:-unknown} SDK, so macOS 26 and later show the app without Liquid Glass. Build with Xcode 26 or newer." >&2
fi
echo "Built $APP (macOS $LINKED_SDK SDK)"

# 설치된 앱을 바꾸고, Launch Services 에는 그 사본만 등록해 둔다. 같은 번들 ID 의 다른 사본(build/ 의 것,
# 백업, 테스트용 사본, 지웠지만 등록이 남은 사본)이 있으면 macOS 가 그 사본으로 파일을 열거나 그 사본의
# 문서 타입 선언을 쓸 수 있다. 설치 위치는 INSTALL_DIR, 없으면 이미 설치된 곳(~/Applications 에만 있으면
# 그곳), 처음이면 /Applications 이다.
install_app() {
  local lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
  local name dir dest id executable
  name="$(basename "$APP")"
  dir="${INSTALL_DIR:-/Applications}"
  if [[ -z "${INSTALL_DIR:-}" && ! -e "$dir/$name" && -e "$HOME/Applications/$name" ]]; then
    dir="$HOME/Applications"
  fi
  dest="$dir/$name"
  id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist")"
  executable="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Contents/Info.plist")"
  mkdir -p "$dir"
  rm -rf "$dest"
  cp -R "$APP" "$dest"
  "$lsregister" -dump Bundle | awk -v id="$id" -v keep="$dest" '
    function flush() { if (same && path != "" && path != keep) print path; same = 0; path = "" }
    /^-+$/ { flush() }
    /^identifier:/ { same = ($2 == id) }
    /^path:/ { sub(/^path:[ \t]+/, ""); sub(/ \(0x[0-9a-f]+\)$/, ""); path = $0 }
    END { flush() }' | sort -u | while IFS= read -r copy; do
    "$lsregister" -u "$copy"
    echo "Unregistered $copy"
  done
  "$lsregister" -f "$dest"
  echo "Installed $dest"
  if pgrep -qx "$executable"; then
    echo "note: ${name%.app} is still running the previous build. Quit and reopen it to use this one."
  fi
}

if ((INSTALL)); then
  install_app
fi

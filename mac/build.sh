#!/bin/sh
# Build Outcome Factory.app with swiftc (Xcode command line tools). No Xcode project.
# Renders the app icon from the same mark code, then signs the bundle ad hoc and checks the signature.
set -eu
cd "$(dirname "$0")"
APP="build/Outcome Factory.app"
rm -rf "$APP" build/icon build/AppIcon.iconset
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

swiftc -O -o build/icon mark.swift icon/main.swift -framework Cocoa
build/icon build/AppIcon.iconset
iconutil -c icns -o "$APP/Contents/Resources/AppIcon.icns" build/AppIcon.iconset

SRC="main.swift mark.swift core.swift notice.swift faults.swift page.swift monitor.swift statusitem.swift notify.swift updater.swift update.swift settings.swift cleandata.swift runtime.swift pagestore.swift onboarding.swift permissions.swift importsetup.swift dictate.swift whisper.swift"
FW="-framework Cocoa -framework WebKit -framework UserNotifications -framework ServiceManagement -framework AVFoundation -framework Speech"
ARCHS="$(uname -m)"
[ "${UNIVERSAL:-0}" != 1 ] || ARCHS="arm64 x86_64" # both Apple silicon and Intel, for the download
# Each arch with its debug symbols (-g), from which symbols.mjs makes the code places a crash or a slowdown is reported
# with (Resources/symbols-<arch>.txt: our own files, lines and function names only); the binary itself ships without them.
for A in $ARCHS; do
  rm -rf "build/OutcomeFactory-$A.dSYM"
  # shellcheck disable=SC2086 # SRC and FW are lists of words for the compiler
  swiftc -O -g -target "$A-apple-macos13.0" -o "build/OutcomeFactory-$A" $SRC $FW
  node symbols.mjs "build/OutcomeFactory-$A" > "$APP/Contents/Resources/symbols-$A.txt"
  strip -S "build/OutcomeFactory-$A"
done
# shellcheck disable=SC2046 # one word for each file name, none holds a space
lipo -create -output "$APP/Contents/MacOS/OutcomeFactory" $(for A in $ARCHS; do echo "build/OutcomeFactory-$A"; done)
# The Whisper helper (Voice settings), a Swift package on WhisperKit pinned in whisper/Package.resolved.json, beside the app's binary.
cp whisper/Package.resolved.json whisper/Package.resolved # SwiftPM reads the pins under this name; git ignores the copy
for A in $ARCHS; do
  swift build -c release --package-path whisper --triple "$A-apple-macosx13.0" --product of-whisper
  cp "$(swift build -c release --package-path whisper --triple "$A-apple-macosx13.0" --show-bin-path)/of-whisper" "build/of-whisper-$A"
done
# shellcheck disable=SC2046 # one word for each file name, none holds a space
lipo -create -output "$APP/Contents/MacOS/of-whisper" $(for A in $ARCHS; do echo "build/of-whisper-$A"; done)

# The setup guide, and the page the engine serves (the guide points the config's "web" at this copy).
cp -R onboarding "$APP/Contents/Resources/onboarding"
cp ../web/app.css "$APP/Contents/Resources/onboarding/app.css"
cp ../web/ui/mark.js "$APP/Contents/Resources/onboarding/mark.js" # the one shared copy of the brand mark
cp -R ../web "$APP/Contents/Resources/web"
node ../scripts/page-pack.mjs --stamp "$APP/Contents/Resources/web/page.json" # its build, so a download replaces it only when newer; its version is OF_VERSION, the app's

# The engine rides inside the app, so a person installs only the app. Source: OF_ENGINE_DIR (a checkout of the engine),
# else a sibling folder named outcome-factory next to this repository (or next to the main checkout, when this is a
# worktree), else the engine file on its latest GitHub release. Only the files the package lists are copied. No source: warn, bundle nothing.
# The engine's repository: OF_ENGINE_REPO, else outcome-factory under the same owner as this checkout's GitHub remote.
ENGINE_REPO="${OF_ENGINE_REPO:-$(git remote get-url origin 2>/dev/null | sed -nE 's#.*github\.com[:/]([^/]+)/.*#\1#p')/outcome-factory}"
ENGINE_SRC="${OF_ENGINE_DIR:-}"
if [ -z "$ENGINE_SRC" ]; then
  TOP="$(git rev-parse --show-toplevel 2>/dev/null || (cd .. && pwd))"
  MAIN="$(cd "$(git rev-parse --git-common-dir 2>/dev/null || echo "$TOP/.git")/.." 2>/dev/null && pwd || echo "$TOP")"
  for d in "$TOP/../outcome-factory" "$MAIN/../outcome-factory"; do
    if [ -f "$d/package.json" ] && [ -f "$d/bin/of.mjs" ]; then ENGINE_SRC="$(cd "$d" && pwd)"; break; fi
  done
fi
ENGINE_TMP=""
if [ -z "$ENGINE_SRC" ] || [ ! -f "$ENGINE_SRC/package.json" ]; then
  ENGINE_TMP="$(mktemp -d)"
  # The engine's latest GitHub release carries outcome-factory-<version>.tgz (the engine is not on npm).
  TGZ_URL="$(curl -fsSL "https://api.github.com/repos/$ENGINE_REPO/releases/latest" 2>/dev/null |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=(JSON.parse(s).assets||[]).find(a=>/^outcome-factory-[0-9.]+\.tgz$/.test(a.name));if(a)process.stdout.write(a.browser_download_url)})' 2>/dev/null || true)"
  if [ -n "$TGZ_URL" ] && (cd "$ENGINE_TMP" && curl -fsSL -o engine.tgz "$TGZ_URL" && tar -xzf engine.tgz); then
    ENGINE_SRC="$ENGINE_TMP/package"
  else
    ENGINE_SRC=""
  fi
fi
if [ -n "$ENGINE_SRC" ] && [ -f "$ENGINE_SRC/bin/of.mjs" ]; then
  ENGINE_DST="$APP/Contents/Resources/engine"
  mkdir -p "$ENGINE_DST"
  (cd "$ENGINE_SRC" && npm pack --dry-run --json 2>/dev/null | node -e 'for (const f of JSON.parse(require("fs").readFileSync(0))[0].files) console.log(f.path)') |
    while IFS= read -r f; do mkdir -p "$ENGINE_DST/$(dirname "$f")"; cp "$ENGINE_SRC/$f" "$ENGINE_DST/$f"; done
  node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(p.version)' "$ENGINE_SRC/package.json" > "$ENGINE_DST/VERSION"
  if node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1]));process.exit(Object.keys(p.dependencies||{}).length?0:1)' "$ENGINE_SRC/package.json"; then
    (cd "$ENGINE_DST" && npm install --omit=dev --ignore-scripts --no-audit --no-fund --silent)
  fi
  echo "bundled engine $(cat "$ENGINE_DST/VERSION") from $ENGINE_SRC"
else
  echo "warning: no engine to bundle (set OF_ENGINE_DIR); the app downloads it on first start" >&2
fi
[ -z "$ENGINE_TMP" ] || rm -rf "$ENGINE_TMP"
# The telemetry allowlist: the app checks every event against the engine's copy (engine/src/), else this one.
cp telemetry-allowlist.json "$APP/Contents/Resources/telemetry-allowlist.json"
# The fault thresholds, the same way: the engine's copy first, then this one for the app's own kinds.
cp fault-thresholds.json "$APP/Contents/Resources/fault-thresholds.json"
# Nothing private goes in the disk image: no picture metadata, machine leftovers or home paths in what the app carries (scripts/release-clean.mjs).
# It runs before the signing below, so the signature covers the cleaned files. With OF_PRIVATE_WORDS_FILE set it also stops the build on a private word.
node ../scripts/release-clean.mjs "$APP/Contents/Resources"

# PostHog project key for anonymous metrics (a public, write-only key). Empty: the app sends nothing.
# The public keys that accept a front-end release (scripts/page-pack.mjs --keygen): the current one and, when a key change is under
# way, the next one, one for each line of page-key.txt. The list the app holds goes to build/page-keys.txt for the page release's check.
# shellcheck disable=SC2020 # a set of separator characters, not a word: tr turns each one into a newline
PAGEKEY="$(printf '%s\n' "${OF_PAGE_KEY:-$(cat page-key.txt 2>/dev/null || true)}" | tr -s ' ,\t\n' '\n\n\n\n' | sed '/^$/d' | tr '\n' ' ' | sed 's/ $//')"
printf '%s\n' "$PAGEKEY" | tr ' ' '\n' > build/page-keys.txt
PHKEY="${OF_POSTHOG_KEY:-$(cat posthog-key.txt 2>/dev/null || true)}"
PHHOST="${OF_POSTHOG_HOST:-https://us.i.posthog.com}"
VERSION="${OF_VERSION:-${VERSION:-0.3.0}}"
BUILD="${BUILD:-$VERSION}"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Outcome Factory</string>
<key>CFBundleDisplayName</key><string>Outcome Factory</string>
<key>CFBundleIdentifier</key><string>${OF_BUNDLE_ID:-dev.outcome-factory.app}</string>
<key>CFBundleExecutable</key><string>OutcomeFactory</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$BUILD</string>
<key>OFEngineRepo</key><string>$ENGINE_REPO</string>
<key>OFPageKey</key><string>$PAGEKEY</string>
<key>OFPostHogKey</key><string>$PHKEY</string>
<key>OFPostHogHost</key><string>$PHHOST</string>
<key>OFRelease</key><$([ "${OF_RELEASE:-0}" = 1 ] && echo true || echo false)/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSRequiresAquaSystemAppearance</key><false/>
<key>NSMicrophoneUsageDescription</key><string>The mic in the answer and new-goal boxes turns your speech into text. The audio stays on this Mac.</string>
<key>NSSpeechRecognitionUsageDescription</key><string>Your speech is turned into text on this Mac. It is never sent anywhere.</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --options runtime --sign - "$APP/Contents/MacOS/of-whisper" # the Whisper helper: no microphone of its own, the app feeds it
cp app-entitlements.txt build/app.entitlements # codesign reads the file under this name; the text copy is what git keeps
codesign --force --deep --options runtime --entitlements build/app.entitlements --sign - "$APP" # the hardened runtime opens the microphone only with this
codesign --verify --strict --verbose=1 "$APP"
echo "built $APP"

#!/bin/sh
# Make a downloadable OutcomeFactory.dmg: a universal app signed with a Developer ID, notarized by Apple and stapled,
# so Gatekeeper opens it with no warning.
#
# Needs these environment variables (CI sets them from the release secrets; locally, point them at your own files):
#   MACOS_SIGN_P12_BASE64, MACOS_SIGN_P12_PASSWORD   the Developer ID Application certificate and its password
#   ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID            an App Store Connect API key for notarization
# Locally, release-local.sh reads them from 1Password and runs this.
set -eu
cd "$(dirname "$0")"
: "${MACOS_SIGN_P12_BASE64:?}" "${MACOS_SIGN_P12_PASSWORD:?}" "${ASC_KEY_P8:?}" "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}"

APP="build/Outcome Factory.app"
DMG="build/OutcomeFactory.dmg"
WORK="$(mktemp -d)"
KC="$WORK/sign.keychain-db"
KCPW="$(openssl rand -hex 16)"
cleanup() { security delete-keychain "$KC" 2>/dev/null || true; rm -rf "$WORK"; }
trap cleanup EXIT

# A throwaway keychain that holds only the signing certificate.
printf '%s' "$MACOS_SIGN_P12_BASE64" | base64 -D > "$WORK/cert.p12"
security create-keychain -p "$KCPW" "$KC"
security set-keychain-settings -lut 3600 "$KC"
security unlock-keychain -p "$KCPW" "$KC"
security import "$WORK/cert.p12" -k "$KC" -P "$MACOS_SIGN_P12_PASSWORD" -T /usr/bin/codesign >/dev/null
openssl base64 -d -in DeveloperIDG2CA.b64.txt -out "$WORK/DeveloperIDG2CA.cer"
security import "$WORK/DeveloperIDG2CA.cer" -k "$KC" >/dev/null # Apple's Developer ID G2 intermediate, so the chain reaches Apple's root
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KCPW" "$KC" >/dev/null
# shellcheck disable=SC2046 # the keychain names are a list of words, each already free of spaces
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')
ID="$(security find-identity -v -p codesigning "$KC" | awk '/Developer ID Application/ {print $2; exit}')"
[ -n "$ID" ] || { echo "no Developer ID Application identity in the certificate" >&2; exit 1; }

printf '%s' "$ASC_KEY_P8" > "$WORK/key.p8"
notarize() { xcrun notarytool submit "$1" --key "$WORK/key.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID" --wait --timeout 30m; }

# Build a universal binary, then sign the bundle with the hardened runtime and a secure timestamp.
UNIVERSAL=1 OF_RELEASE=1 sh build.sh
codesign --force --options runtime --timestamp --sign "$ID" "$APP/Contents/MacOS/of-whisper" # the Whisper helper first: notarization checks every binary
codesign --force --options runtime --timestamp --entitlements build/app.entitlements --sign "$ID" "$APP"
codesign --verify --strict --verbose=2 "$APP"

# Notarize the app and staple it, so a copy taken out of the disk image opens offline too.
ditto -c -k --keepParent "$APP" "$WORK/app.zip"
notarize "$WORK/app.zip"
xcrun stapler staple "$APP"

# The disk image: the app and a link to Applications. Sign, notarize and staple it as well.
mkdir "$WORK/dmg"
ditto "$APP" "$WORK/dmg/Outcome Factory.app"
ln -s /Applications "$WORK/dmg/Applications"
rm -f "$DMG"
hdiutil create -volname "Outcome Factory" -srcfolder "$WORK/dmg" -ov -format UDZO "$DMG" >/dev/null
codesign --force --timestamp --sign "$ID" "$DMG"
notarize "$DMG"
xcrun stapler staple "$DMG"

# The update feed the app reads: the version, the build and the checksum of the disk image.
VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
BLD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Contents/Info.plist")"
SUM="$(shasum -a 256 "$DMG" | awk '{print $1}')"
printf '{"version": "%s", "build": "%s", "sha256": "%s"}\n' "$VER" "$BLD" "$SUM" > build/OutcomeFactory.json

spctl -a -vv -t open --context context:primary-signature "$DMG"
spctl -a -vv -t exec "$APP"
echo "made $DMG and build/OutcomeFactory.json"

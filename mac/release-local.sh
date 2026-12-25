#!/bin/sh
# Run release.sh on this Mac with the signing secrets read from 1Password (the `op` CLI, signed in).
# The item and vault come from APPLE_SIGNING_ITEM and APPLE_SIGNING_VAULT.
set -eu
cd "$(dirname "$0")"
: "${APPLE_SIGNING_ITEM:?set APPLE_SIGNING_ITEM to the 1Password item}" "${APPLE_SIGNING_VAULT:?set APPLE_SIGNING_VAULT}"
r() { op read --no-newline "op://$APPLE_SIGNING_VAULT/$APPLE_SIGNING_ITEM/$1"; }
MACOS_SIGN_P12_BASE64="$(r p12_base64)" MACOS_SIGN_P12_PASSWORD="$(r p12_password)" \
ASC_KEY_P8="$(r asc_key_p8)" ASC_KEY_ID="$(r asc_key_id)" ASC_ISSUER_ID="$(r asc_issuer_id)" \
  exec sh release.sh

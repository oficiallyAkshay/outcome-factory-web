#!/bin/sh
# Prints mac=true when a change in the given git range can break the Mac app's build or its tests, else mac=false.
# Its inputs (mac/build.sh): mac/, the page stamp script, the page manifest, and the web files it copies, where only a
# removed or renamed one can break the copy. A range git cannot read prints mac=true.
set -u
changed="$(git diff --name-status --no-renames "$1")" || { echo mac=true; exit 0; }
if printf '%s\n' "$changed" | grep -qE '^.\s+(mac/|scripts/(page-pack\.mjs|mac-scope\.sh)$|web/page\.json$|\.github/workflows/mac\.yml$)|^D\s+web/'; then
  echo mac=true
else
  echo mac=false
fi

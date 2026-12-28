#!/bin/sh
# Serves the site/ folder, so its looks open at http://localhost:4100/ (set PORT for another port).
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
exec python3 -m http.server "${PORT:-4100}" --bind 127.0.0.1 --directory "$here/site"

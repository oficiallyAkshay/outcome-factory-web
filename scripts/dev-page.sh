#!/bin/sh
# Shows a local web/ folder in the installed macOS app, so a page reload (Shift-Cmd-R) shows edits at once.
#
#   scripts/dev-page.sh link [web folder]   copy the folder in, point the app at it, and keep it in step
#   scripts/dev-page.sh unlink              stop, and put the downloaded page back
#   scripts/dev-page.sh status              say which page the app shows
#
# How: the app serves the folder that <Application Support>/Outcome Factory/web/current points at, when its
# page.json names a version newer than the app's own page. `link` copies the local folder to web/dev with a
# page.json of the highest version, so no page release replaces it and no engine version blocks it. When that
# source folder is gone (a deleted worktree), the app drops the link and shows the released page again. The files
# are copied, not linked: a checkout under ~/Desktop or ~/Documents would need the app to ask for folder access.
# A background loop copies changes once a second until `unlink`.
set -eu

HOME_WEB="$HOME/Library/Application Support/Outcome Factory/web"
DEV="$HOME_WEB/dev"
PREV="$HOME_WEB/dev.previous"
PID="$HOME_WEB/dev.pid"
here=$(cd "$(dirname "$0")/.." && pwd)

MIRROR="$HOME_WEB/dev.mirror"
# Copy the folder in when it changed, and add ?v=<time> to every local script and style address, because the
# app's web view keeps scripts it loaded once even across a reload. The app serves the file and ignores the query.
copy() {
  changed=$(rsync -ai --delete --exclude page.json --exclude waiting.json "$1/" "$MIRROR/")
  [ -n "$changed" ] || [ "${2:-}" = force ] || return 0
  rsync -a --delete --exclude page.json --exclude waiting.json "$MIRROR/" "$DEV/"
  v=$(date +%s)
  find "$DEV" -type f \( -name '*.js' -o -name '*.html' \) -exec perl -pi -e \
    "s#((?:from|import)\s*\(?\s*['\"]\.{1,2}/[^'\"?]+\.js)(['\"])#\$1?v=$v\$2#g; s#((?:href|src)=\"(?![a-z]+:|/)[^\"?]+\.(?:js|css))\"#\$1?v=$v\"#g" {} +
}
# Stop the copy loop and wait until it has ended, so no copy still writes into the page folder after `unlink`.
stop() {
  [ -f "$PID" ] || return 0
  p=$(cat "$PID"); kill "$p" 2>/dev/null || true
  n=0; while kill -0 "$p" 2>/dev/null && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n + 1)); done
  rm -f "$PID"
}

# True when the linked folder's branch adds nothing to main: every commit is in main (merged, or no newer commit), or main
# holds a commit under the folder newer than the branch's last one (the work was rebuilt on main in other commits).
# Then the released page is the right one to show, and the link is dropped.
stale() {
  [ -d "$1" ] || return 1
  git -C "$1" rev-parse --git-dir >/dev/null 2>&1 || return 1
  for ref in origin/main main; do
    git -C "$1" rev-parse -q --verify "$ref" >/dev/null 2>&1 || continue
    git -C "$1" merge-base --is-ancestor HEAD "$ref" && return 0
    [ -z "$(git -C "$1" cherry "$ref" HEAD 2>/dev/null | grep '^+' || true)" ] && return 0
    # Work rebuilt on main in other commits: main has a commit under this folder newer than the branch's last commit.
    m=$(git -C "$1" log -1 --format=%ct "$ref" -- . 2>/dev/null || true); h=$(git -C "$1" log -1 --format=%ct HEAD 2>/dev/null || true)
    [ -n "$m" ] && [ -n "$h" ] && [ "$m" -gt "$h" ] && return 0
    return 1
  done
  return 1
}
# The source folder of the dev link, when `current` points at one.
linked() { [ "$(readlink "$HOME_WEB/current" 2>/dev/null || true)" = "$DEV" ] && sed -n 's/.*"dev":"\([^"]*\)".*/\1/p' "$DEV/page.json" 2>/dev/null; }

case "${1:-status}" in
  link)
    src=$(cd "${2:-$here/web}" && pwd)
    [ -f "$src/index.html" ] || { echo "no index.html in $src" >&2; exit 1; }
    stop
    mkdir -p "$DEV"
    cur=$(readlink "$HOME_WEB/current" 2>/dev/null || true)
    if [ -n "$cur" ] && [ "$cur" != "$DEV" ]; then printf '%s\n' "$cur" > "$PREV"; fi
    find "$DEV" -type l -delete
    mkdir -p "$MIRROR"; copy "$src" force
    printf '{"version":"99999999999999","minEngineApi":"0.0.0","dev":"%s"}\n' "$src" > "$DEV/page.json"
    ln -sfn "$DEV" "$HOME_WEB/current"
    # A load that broke (for example while files were half copied) marks the version as failed; clear it.
    defaults delete dev.outcome-factory.app page.failed >/dev/null 2>&1 || true
    nohup "$0" sync "$src" >/dev/null 2>&1 &
    echo $! > "$PID"
    echo "app page: $src, kept in step (reload the window with Shift-Cmd-R)"
    ;;
  sync) # the background loop that `link` starts; a stop ends it between copies, never in the middle of one
    trap 'exit 0' TERM
    while [ -d "$2" ] && [ -d "$DEV" ]; do
      if stale "$2"; then "$0" unlink >/dev/null 2>&1 & exit 0; fi
      copy "$2"; sleep 1
    done
    ;;
  unlink)
    # The copy loop and `status` can both find the link stale at once: the second one waits for the first and stops.
    LOCK="$HOME_WEB/dev.unlinking"
    if ! mkdir "$LOCK" 2>/dev/null; then
      n=0; while [ -d "$LOCK" ] && [ "$n" -lt 100 ]; do sleep 0.1; n=$((n + 1)); done
      exit 0
    fi
    trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT
    # The other unlink may have finished while this one waited for the lock: nothing is linked then, and the saved page is gone.
    [ -d "$DEV" ] || exit 0
    stop
    prev=$(cat "$PREV" 2>/dev/null || true)
    # The app writes `current` as a folder name relative to its page folder, so check it there, not here.
    case "$prev" in ''|/*) ;; *) prev="$HOME_WEB/$prev" ;; esac
    if [ -z "$prev" ] || [ ! -d "$prev" ]; then # saved page gone: the newest installed page (names are versions)
      prev=""; for p in "$HOME_WEB"/*/page.json; do d=${p%/page.json}; [ -f "$p" ] && [ "$d" != "$DEV" ] && [ ! -L "$d" ] && prev=$d; done
    fi
    if [ -n "$prev" ]; then ln -sfn "$prev" "$HOME_WEB/current"; else rm -f "$HOME_WEB/current"; fi
    rm -rf "$DEV" "$PREV" "$MIRROR"
    echo "app page: ${prev:-the page inside the app} (reload the window with Shift-Cmd-R)"
    ;;
  status)
    src=$(linked || true)
    if [ -n "$src" ] && stale "$src"; then "$0" unlink >/dev/null; fi
    t=$(readlink "$HOME_WEB/current" 2>/dev/null || true)
    if [ "$t" = "$DEV" ]; then
      run=no; [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null && run=yes
      echo "dev: $(sed -n 's/.*"dev":"\([^"]*\)".*/\1/p' "$DEV/page.json") (copying: $run)"
    else echo "release: ${t:-none}"; fi
    ;;
  *) echo "usage: $0 link [web folder] | unlink | status" >&2; exit 2 ;;
esac

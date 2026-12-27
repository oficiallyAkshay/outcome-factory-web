#!/bin/sh
# Keeps one open issue on this repository while a release workflow is red on main, so the owner sees it: a failed run
# opens it (once, however many runs fail) with the failing step's last error line as its reason, the next green run closes it.
#
# The owner's app hears of it too: with PROBLEM_REPO (the engine repository) and PROBLEM_TOKEN (Contents write there) set, a failed run
# uploads release-problem-<page|app>.json to the engine repository's "app" release, which the app reads for its update notice
# (mac/update.swift), and the next green run deletes it.
#
#   scripts/publish-alert.sh failure|success [page|app]     needs GH_TOKEN, REPO (owner/name) and RUN_URL; RUN_ID for the reason
set -eu
case "${2:-page}" in
  page) title="The front-end publish is failing on main"; what="page"; effect="installs keep the front end they have and a merged change does not reach them" ;;
  app) title="The app release is failing on main"; what="app"; effect="installs keep the app they have and a merged change to the app does not reach them" ;;
  record) title="The merge record is failing on main"; what="record"; effect="a merged change is not counted in the engine's release" ;;
  *) echo "usage: $0 failure|success [page|app|record]" >&2; exit 2 ;;
esac
open=$(gh issue list -R "$REPO" --state open --search "\"$title\" in:title" --json number,title \
  -q ".[] | select(.title == \"$title\") | .number" | head -n 1)
asset="release-problem-$what.json"
case "$1" in
  failure)
    # What broke, from the failed jobs' logs: the last failed test with its error, else the last line that says what broke, else the
    # bare exit line; none found is said so, never left out. Read job by job: this runs inside the failed run, and
    # `gh run view --log-failed` gives no log while its run is still open.
    reason=""
    problem=""
    if [ -n "${PROBLEM_REPO:-}" ] && [ -n "${PROBLEM_TOKEN:-}" ]; then problem=1; fi
    if [ -n "${RUN_ID:-}" ] && { [ -z "$open" ] || [ -n "$problem" ]; }; then
      log=$(mktemp)
      for job in $(gh api "repos/$REPO/actions/runs/$RUN_ID/jobs" -q '.jobs[] | select(.conclusion == "failure") | .id' || true); do
        gh api "repos/$REPO/actions/jobs/$job/logs" | sed -E 's/^[0-9]{4}-[0-9T:.-]+Z //' >> "$log" || true
      done
      reason=$(awk '/^ *not ok /{t=$0; sub(/^ *not ok [0-9]+ - /, "", t); e=""} /^ *error: /&&t!=""&&e==""{e=$0; sub(/^ *error: /, "", e)} END{if(t!="")print t (e==""?"":": " e)}' "$log" | cut -c1-300)
      said=$(grep -i -E 'error|fail|disagree|not set|missing' "$log" | grep -v -E '^ *(ok [0-9]|# )' || true)
      [ -n "$reason" ] || reason=$(printf '%s\n' "$said" | grep -v 'Process completed with exit code' | tail -n 1 | cut -c1-300 || true)
      [ -n "$reason" ] || reason=$(printf '%s\n' "$said" | tail -n 1 | cut -c1-300)
      rm -f "$log"
    fi
    [ -n "$reason" ] || reason="no error line was found in the failed step's log"
    if [ -n "$problem" ]; then
      dir=$(mktemp -d)
      # shellcheck disable=SC2016 # the script is for node, so its template literals must reach node unexpanded
      node -e 'process.stdout.write(JSON.stringify({what:process.argv[1],text:`The ${process.argv[1]} release is failing on main, so ${process.argv[2]}. Reason: ${process.argv[3]}`.slice(0,300)}))' "$what" "$effect" "$reason" > "$dir/$asset"
      GH_TOKEN="$PROBLEM_TOKEN" gh release upload app "$dir/$asset" -R "$PROBLEM_REPO" --clobber || echo "the notice for the app could not be published"
      rm -rf "$dir"
    fi
    [ -z "$open" ] || { echo "already open: #$open"; exit 0; }
    gh issue create -R "$REPO" --title "$title" --body "The \`$what\` workflow failed on main, so $effect.

Reason: $reason

Run: $RUN_URL

This issue closes by itself when a later run on main succeeds."
    ;;
  success)
    if [ -n "${PROBLEM_REPO:-}" ] && [ -n "${PROBLEM_TOKEN:-}" ]; then
      GH_TOKEN="$PROBLEM_TOKEN" gh release delete-asset app "$asset" -R "$PROBLEM_REPO" -y 2>/dev/null || true
    fi
    [ -z "$open" ] || gh issue close "$open" -R "$REPO" --comment "Released again: $RUN_URL"
    ;;
  *) echo "usage: $0 failure|success [page|app]" >&2; exit 2 ;;
esac

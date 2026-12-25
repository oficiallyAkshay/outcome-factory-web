#!/bin/sh
# Prints tested=<sha> when the commit $1 on main came from a pull request whose head a passed mac run tested, and that
# head is in the local clone. Prints nothing when it cannot tell. Needs GH_TOKEN and GITHUB_REPOSITORY (gh).
set -u
for number in $(gh api "repos/$GITHUB_REPOSITORY/commits/$1/pulls" --jq '.[].number' 2>/dev/null); do
  head="$(gh api "repos/$GITHUB_REPOSITORY/pulls/$number" --jq .head.sha 2>/dev/null)" || continue
  passed="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/mac.yml/runs?event=pull_request&status=success&head_sha=$head" --jq .total_count 2>/dev/null)" || continue
  [ "${passed:-0}" -gt 0 ] || continue
  git cat-file -e "$head^{commit}" 2>/dev/null || git fetch -q --depth=1 --filter=blob:none origin "$head" 2>/dev/null || continue
  echo "tested=$head"
  exit 0
done

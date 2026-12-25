# Every ticket cell state, in groups, with fixes to pick

Pictures of `docs/design/cell-states.html`, which draws `docs/design/cell-states.json` with the app's own cell.

- `all-states.png`: the shared grammar, then every reachable combination in its group, each with today's cell, its hover word,
  when it happens and the code lines; the cancelled group, which has no cell; then the combinations the code rules out, each with its line.
- `<group>.png`: one group before (today) and after (its picked fix, or its fixes to pick from) in dark and light:
  resumes, check, stopped, blocked (picked), held and yours (to pick).

Rebuild: serve the repository root, open the study in a 1200 wide window (or `?view=pair&g=<id>`).

The owner's picks are in `docs/design/cell-picks.md`, written by hand from his answer.

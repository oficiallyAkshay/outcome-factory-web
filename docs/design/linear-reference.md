# The Linear reference

Linear is the reference for the page's whole design system: colors, borders, radius,
spacing, motion, icons and type. Linear publishes no design system. The values here come from a community file pulled
from linear.app's public site (https://www.shadcn.io/design/linear, raw at /design/linear/raw, Google Labs DESIGN.md
format, 2026-05-12). It can be wrong in places; check a value against linear.app before you rely on it.

## Rules

- Take the look only. Do not take Linear's data model (teams, projects, cycles, labels, priority, estimates, issue
  states): the app must plug into other trackers or run with none.
- Keep ember (#E0A458) as the one accent, for "yours to act on". Linear's lavender (#5e6ad2) is its brand; we do not use it.
- Hierarchy comes from the surface ladder and hairlines, not drop shadows. Only floating layers (menus, tips) get a shadow.

## Mapping (web/app.css tokens)

| Linear token | Value | Ours |
|---|---|---|
| canvas | #010102 | --bg (chrome, rails) |
| surface-1 | #0f1011 | --win (page) |
| surface-2 | #141516 | --surf (cards) |
| surface-3 | #18191a | --hover |
| surface-4 | #191a1b | --surf2 (selected, raised) |
| hairline / strong / tertiary | #23252a / #34343a / #3e3e44 | --line / --line2 / --line3 |
| ink / muted / subtle / tertiary | #f7f8f8 / #d0d6e0 / #8a8f98 / #62666d | --text / --dim / --faint / --edge |
| rounded xs..lg, pill | 4, 6, 8, 12, 9999 | --r-xs, --r-sm, --r, --r-lg, --r-pill |
| spacing | 4, 8, 12, 16, 24, 32, 48 | --s1..--s6 (4, 8, 12, 16, 24, 40) |

Type: Inter (vendored, OFL) stands in for Linear's own sans: 13px app body, weights 400, 510, 590, slight negative
tracking on titles. --muted (#A4A9B2) has no Linear twin; it sits between ink-muted and ink-subtle for labels.

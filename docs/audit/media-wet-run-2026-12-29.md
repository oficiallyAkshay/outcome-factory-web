# Media wet run, 2026-12-29

A walk of every seeded question shape on an empty board of its own (never the live engine or board), with the app commit
`631f3cd` and the engine commit `226e8987`. It ran as one pass of `scripts/media-run.mjs` in Chrome and WebKit, then `--merge`.

## What was walked

| Part | Result |
| -- | -- |
| All 14 shapes, 12 cases, Chrome and WebKit | 68 case rows ran: 29 pass, 39 fail. 38 of the 39 fails are cases already on `WAITING`. |
| Window sizes 1440 x 900, 1280 x 720, 390 x 800 | Read by `options-in-reach` in both browsers: pass. |
| A slow engine, an engine that stops and returns, a missing file | Read by `slow-engine`, `engine-away`, `file-missing`: the waiting cases fail as listed (placeholders late, pictures never reload, no "missing" text). |
| 70 open questions with 100 pictures | Chrome: on the waiting list. WebKit: the median read is 31 ms with the pictures loading against 1 ms without. |

## What was not reached

| Part | Why |
| -- | -- |
| The built Mac app, all 34 rows | Not run on this machine in this step: the rows are `skipped`. The `media-mac` job runs them. |
| Dark mode on and off, browser zoom | Not driven. |
| Sleep and wake of the Mac app, restart of the app | Not driven: needs the installed app. |
| Window resize while a question is open | Only the three fixed sizes were read. |
| 30 minutes of hand use of the released app | Not done. The pass above took about 14 minutes of machine time. |

## Faults

| Fault | Cases | Where it is tracked |
| -- | -- | -- |
| Pictures and videos are not in the first frame, the first option moves when they land, no placeholder per item | `loaded-before-click`, `opened-at-once`, `slow-engine` | On `WAITING`, line `questions-read-and`. |
| The page does not draw a question that lands while another is open | `lands-while-open.four` | On `WAITING`. |
| Pictures never reload after the engine returns | `engine-away` | On `WAITING`. |
| A missing picture does not say so in its place | `file-missing` | On `WAITING`. |
| The first open's pictures are asked for again on the second open | `second-open.options` | On `WAITING`. |
| WebKit reads 31 ms against 1 ms with the pictures loading | `many-questions.none` (webkit) | New: the waiting entry does not cover WebKit. |

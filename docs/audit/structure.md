# Structure audit of the page and the Mac app

One row for each source file, one result for each of the four topics: structure, dead code, copies and oversized. "clean" means the audit found nothing.
Made by `node scripts/structure-audit.mjs record` then `table`; `node scripts/front-end-check.mjs audit` (it records first when no file is named) prints how many file-and-topic results hold a finding (999 when it cannot read the saved result, when it is over an hour old, or when a planted bad case is missed).
A CSS class is dead when no other file names it; a JS export is dead when only its definition names it; a Swift type or function is dead when it is named once.

| file | lines | structure | dead code | copies | oversized |
|---|---|---|---|---|---|

| mac/build.sh | 123 | clean | clean | clean | clean |
| mac/core.swift | 2202 | 258 top-level declarations | clean | clean | 2202 lines, limit 600 |
| mac/dictate.swift | 339 | clean | clean | clean | clean |
| mac/faults.swift | 271 | 1 lines over 300 characters | clean | clean | clean |
| mac/icon/main.swift | 28 | clean | clean | clean | clean |
| mac/importsetup.swift | 58 | clean | clean | clean | clean |
| mac/main.swift | 898 | 66 top-level declarations; 1 lines over 300 characters | clean | clean | 898 lines, limit 600 |
| mac/mark.swift | 62 | clean | clean | clean | clean |
| mac/monitor.swift | 216 | clean | clean | clean | clean |
| mac/notify.swift | 40 | clean | clean | clean | clean |
| mac/onboarding.swift | 854 | 66 top-level declarations | clean | clean | 854 lines, limit 600 |
| mac/onboarding/appui.css | 681 | clean | diving; qrec; qwhy | clean | 681 lines, limit 400 |
| mac/onboarding/film.js | 565 | clean | clean | clean | 565 lines, limit 400 |
| mac/onboarding/index.html | 88 | clean | clean | clean | clean |
| mac/onboarding/logos.js | 10 | 5 lines over 300 characters | clean | clean | clean |
| mac/onboarding/motion.js | 128 | clean | boxIn | 4 repeated 6-line runs with web/ui/motion.js | clean |
| mac/onboarding/onboarding.css | 316 | clean | su-more | clean | clean |
| mac/onboarding/onboarding.js | 163 | clean | clean | clean | clean |
| mac/onboarding/permissions.js | 43 | clean | clean | clean | clean |
| mac/onboarding/setup-import.js | 32 | clean | clean | clean | clean |
| mac/onboarding/setup.js | 525 | 4 lines over 300 characters | clean | clean | 525 lines, limit 400 |
| mac/onboarding/stage.js | 270 | clean | clean | clean | clean |
| mac/onboarding/standin.js | 57 | clean | clean | clean | clean |
| mac/onboarding/steps.js | 218 | clean | stepIndex | clean | clean |
| mac/onboarding/stories.js | 109 | clean | clean | clean | clean |
| mac/page.swift | 77 | clean | clean | clean | clean |
| mac/pagestore.swift | 110 | clean | clean | clean | clean |
| mac/permissions.swift | 121 | clean | clean | clean | clean |
| mac/release-local.sh | 10 | clean | clean | clean | clean |
| mac/release.sh | 65 | clean | clean | clean | clean |
| mac/runtime.swift | 199 | clean | clean | clean | clean |
| mac/settings.swift | 178 | clean | clean | clean | clean |
| mac/statusitem.swift | 185 | clean | clean | clean | clean |
| mac/symbols.mjs | 84 | clean | clean | clean | clean |
| mac/test.sh | 15 | clean | clean | clean | clean |
| mac/tests/main.swift | 1563 | 1 lines over 300 characters | clean | clean | 1563 lines, limit 600 |
| mac/update.swift | 469 | 45 top-level declarations | clean | clean | clean |
| mac/updater.swift | 119 | clean | clean | clean | clean |
| mac/whisper.swift | 99 | clean | clean | clean | clean |
| mac/whisper/Package.swift | 11 | clean | clean | clean | clean |
| mac/whisper/Sources/of-whisper/main.swift | 109 | clean | clean | clean | clean |
| web/app.css | 521 | clean | kv; rn-ol; nq | clean | 521 lines, limit 400 |
| web/app.js | 78 | 1 lines over 300 characters | clean | clean | clean |
| web/attach.css | 65 | clean | clean | clean | clean |
| web/card.css | 313 | clean | clean | clean | clean |
| web/card/hover.js | 263 | clean | clean | clean | clean |
| web/card/proof-drawer.js | 160 | 9 lines over 300 characters | clean | clean | clean |
| web/card/proof-facts.js | 38 | clean | clean | clean | clean |
| web/card/scribble.js | 51 | 1 lines over 300 characters | clean | clean | clean |
| web/card/steps.js | 29 | clean | clean | clean | clean |
| web/card/tick.js | 19 | clean | clean | clean | clean |
| web/card/view.js | 378 | 85 top-level declarations; 12 lines over 300 characters | clean | clean | clean |
| web/card/wires.js | 67 | clean | clean | clean | clean |
| web/cells.css | 22 | clean | clean | clean | clean |
| web/chart.js | 49 | clean | clean | clean | clean |
| web/chat.css | 7 | clean | clean | clean | clean |
| web/chat.js | 28 | clean | clean | clean | clean |
| web/core/api.js | 138 | clean | clean | clean | clean |
| web/core/bridge.js | 35 | clean | clean | clean | clean |
| web/core/did.js | 23 | clean | clean | clean | clean |
| web/core/dispatch.js | 86 | clean | clean | clean | clean |
| web/core/live.js | 56 | clean | clean | clean | clean |
| web/core/model.js | 74 | 1 lines over 300 characters | clean | clean | clean |
| web/core/morph.js | 53 | clean | clean | clean | clean |
| web/core/mount.js | 68 | clean | clean | clean | clean |
| web/core/persist.js | 85 | clean | clean | clean | clean |
| web/core/router.js | 122 | clean | clean | clean | clean |
| web/core/save.js | 74 | clean | clean | clean | clean |
| web/core/store.js | 227 | 1 lines over 300 characters | clean | clean | clean |
| web/core/times.js | 153 | 2 lines over 300 characters | clean | clean | clean |
| web/core/timing.js | 57 | 44 top-level declarations | clean | clean | clean |
| web/core/vm.js | 185 | clean | clean | clean | clean |
| web/ctl/answer.js | 220 | clean | clean | clean | clean |
| web/ctl/attach.js | 127 | clean | clean | clean | clean |
| web/ctl/chrome.js | 49 | clean | clean | clean | clean |
| web/ctl/dictate.js | 57 | clean | clean | clean | clean |
| web/ctl/fresh.js | 88 | clean | clean | clean | clean |
| web/ctl/graph.js | 532 | 56 top-level declarations | clean | clean | 532 lines, limit 400 |
| web/ctl/home.js | 111 | clean | clean | clean | clean |
| web/ctl/keys.js | 130 | clean | clean | clean | clean |
| web/ctl/lanes.js | 108 | clean | clean | clean | clean |
| web/ctl/layout.js | 195 | clean | clean | clean | clean |
| web/ctl/lessons.js | 40 | clean | clean | clean | clean |
| web/ctl/load.js | 367 | 52 top-level declarations | clean | clean | clean |
| web/ctl/native.js | 43 | clean | clean | clean | clean |
| web/ctl/nav.js | 96 | clean | clean | clean | clean |
| web/ctl/new.js | 112 | clean | clean | clean | clean |
| web/ctl/notes.js | 53 | clean | clean | clean | clean |
| web/ctl/pause.js | 86 | clean | clean | clean | clean |
| web/ctl/preview.js | 45 | clean | clean | clean | clean |
| web/ctl/proof.js | 200 | clean | clean | clean | clean |
| web/ctl/push.js | 53 | clean | clean | clean | clean |
| web/ctl/setup.js | 106 | clean | clean | clean | clean |
| web/ctl/sleep.js | 29 | clean | clean | clean | clean |
| web/ctl/statuses.js | 32 | clean | clean | clean | clean |
| web/ctl/tour.js | 410 | clean | clean | clean | 410 lines, limit 400 |
| web/ctl/update.js | 65 | clean | clean | clean | clean |
| web/ctl/voice.js | 93 | clean | clean | clean | clean |
| web/ctl/whatsnew.js | 173 | clean | clean | clean | clean |
| web/ctl/whisper.js | 35 | clean | clean | clean | clean |
| web/demo.js | 702 | 4 lines over 300 characters | clean | clean | 702 lines, limit 400 |
| web/draw.js | 290 | 9 lines over 300 characters | clean | clean | clean |
| web/fixtures/lessons.js | 68 | clean | clean | clean | clean |
| web/fixtures/notes/feed.js | 18 | clean | clean | clean | clean |
| web/graph.css | 683 | clean | clean | clean | 683 lines, limit 400 |
| web/graph/camera.js | 169 | clean | clean | clean | clean |
| web/graph/input.js | 374 | clean | clean | clean | clean |
| web/graph/lanes.js | 29 | 2 lines over 300 characters | clean | clean | clean |
| web/graph/layout.js | 477 | clean | clean | clean | 477 lines, limit 400 |
| web/graph/render.js | 372 | 12 lines over 300 characters | clean | clean | clean |
| web/home.css | 171 | clean | hpulse | clean | clean |
| web/index.html | 56 | clean | clean | clean | clean |
| web/keep.js | 34 | clean | clean | clean | clean |
| web/learning.css | 31 | clean | clean | clean | clean |
| web/model/activity.js | 38 | clean | clean | clean | clean |
| web/model/attach.js | 44 | clean | clean | clean | clean |
| web/model/card.js | 266 | 3 lines over 300 characters | clean | clean | clean |
| web/model/cells.js | 56 | clean | clean | clean | clean |
| web/model/dictate.js | 26 | clean | clean | clean | clean |
| web/model/expected-extra.js | 51 | clean | clean | clean | clean |
| web/model/frames.js | 95 | clean | clean | clean | clean |
| web/model/graph-data.js | 290 | 3 lines over 300 characters | clean | clean | clean |
| web/model/graph-edit.js | 126 | clean | clean | clean | clean |
| web/model/held.js | 67 | clean | clean | clean | clean |
| web/model/home-data.js | 148 | 5 lines over 300 characters | clean | clean | clean |
| web/model/home-plan.js | 230 | 3 lines over 300 characters | clean | clean | clean |
| web/model/home.js | 40 | clean | clean | clean | clean |
| web/model/lanes.js | 124 | clean | clean | clean | clean |
| web/model/lessons.js | 59 | clean | clean | clean | clean |
| web/model/lists.js | 33 | clean | clean | clean | clean |
| web/model/meters.js | 178 | clean | clean | clean | clean |
| web/model/outcomes.js | 198 | 1 lines over 300 characters | clean | clean | clean |
| web/model/owner-settings.js | 29 | clean | clean | clean | clean |
| web/model/pace.js | 8 | clean | clean | clean | clean |
| web/model/pane.js | 158 | clean | clean | clean | clean |
| web/model/plan.js | 234 | clean | clean | clean | clean |
| web/model/prompt.js | 29 | clean | clean | clean | clean |
| web/model/proof-draft.js | 87 | clean | clean | clean | clean |
| web/model/proof-edit.js | 50 | clean | clean | clean | clean |
| web/model/proof-preview.js | 189 | clean | clean | clean | clean |
| web/model/proof-time.js | 21 | clean | clean | clean | clean |
| web/model/push.js | 37 | clean | clean | clean | clean |
| web/model/questions.js | 358 | 1 lines over 300 characters | clean | clean | clean |
| web/model/report.js | 100 | clean | clean | clean | clean |
| web/model/route.js | 44 | clean | clean | clean | clean |
| web/model/runs.js | 220 | clean | runWord | clean | clean |
| web/model/self-filed.js | 19 | clean | clean | clean | clean |
| web/model/setup.js | 161 | clean | clean | clean | clean |
| web/model/sharing.js | 122 | clean | clean | clean | clean |
| web/model/signs.js | 64 | clean | clean | clean | clean |
| web/model/status.js | 33 | clean | clean | clean | clean |
| web/model/statuses.js | 57 | clean | clean | clean | clean |
| web/model/stream-layout.js | 45 | clean | clean | clean | clean |
| web/model/text.js | 31 | clean | clean | clean | clean |
| web/model/tickets.js | 229 | clean | clean | clean | clean |
| web/model/tour.js | 79 | clean | clean | clean | clean |
| web/model/tree.js | 35 | clean | clean | clean | clean |
| web/model/update.js | 73 | clean | clean | clean | clean |
| web/model/urgent.js | 45 | clean | clean | clean | clean |
| web/model/usage-plan.js | 63 | clean | clean | clean | clean |
| web/model/voice.js | 66 | clean | clean | clean | clean |
| web/model/whatsnew.js | 91 | clean | clean | clean | clean |
| web/model/whisper.js | 28 | clean | clean | clean | clean |
| web/model/why.js | 13 | clean | clean | clean | clean |
| web/model/words.js | 107 | clean | clean | clean | clean |
| web/new.css | 101 | clean | clean | clean | clean |
| web/pane.css | 19 | clean | clean | clean | clean |
| web/plan-hover.js | 36 | clean | clean | clean | clean |
| web/plan.css | 96 | clean | clean | clean | clean |
| web/proof-drawer.css | 57 | clean | clean | clean | clean |
| web/report.css | 86 | clean | clean | clean | clean |
| web/resize.js | 37 | clean | clean | clean | clean |
| web/runs.css | 32 | clean | clean | clean | clean |
| web/setup.css | 206 | clean | clean | clean | clean |
| web/slot-cells.js | 114 | clean | clean | clean | clean |
| web/sw.js | 30 | clean | clean | clean | clean |
| web/tour.css | 102 | clean | clean | clean | clean |
| web/ui/cells.js | 42 | clean | clean | clean | clean |
| web/ui/dev-hooks.js | 16 | clean | clean | clean | clean |
| web/ui/fy.js | 7 | clean | clean | clean | clean |
| web/ui/html.js | 12 | clean | clean | clean | clean |
| web/ui/icons.js | 23 | clean | clean | clean | clean |
| web/ui/mark.js | 13 | clean | clean | clean | clean |
| web/ui/markdown.js | 88 | 1 lines over 300 characters | clean | clean | clean |
| web/ui/marks.js | 24 | clean | clean | clean | clean |
| web/ui/motion.js | 62 | clean | clean | 4 repeated 6-line runs with mac/onboarding/motion.js | clean |
| web/ui/pause.js | 19 | clean | stateIcon | clean | clean |
| web/ui/time.js | 31 | clean | clean | clean | clean |
| web/ui/timescale.js | 53 | clean | clean | clean | clean |
| web/ui/urgent-mark.js | 7 | 1 lines over 300 characters | clean | clean | clean |
| web/ui/zoom.js | 142 | clean | clean | clean | clean |
| web/uistream.js | 73 | clean | clean | clean | clean |
| web/urgent.css | 41 | clean | hdesc; heta; hidea | clean | clean |
| web/views/attach.js | 45 | 2 lines over 300 characters | clean | clean | clean |
| web/views/dictate.js | 29 | clean | clean | clean | clean |
| web/views/graph-chrome.js | 160 | 3 lines over 300 characters | clean | clean | clean |
| web/views/help.js | 23 | clean | clean | clean | clean |
| web/views/home.js | 225 | 41 top-level declarations; 31 lines over 300 characters | clean | clean | clean |
| web/views/learning.js | 71 | 3 lines over 300 characters | clean | clean | clean |
| web/views/meters.js | 44 | clean | clean | clean | clean |
| web/views/new.js | 161 | 2 lines over 300 characters | clean | clean | clean |
| web/views/outcome.js | 294 | 42 top-level declarations; 1 lines over 300 characters | clean | clean | clean |
| web/views/pane.js | 86 | clean | clean | clean | clean |
| web/views/plan.js | 131 | 3 lines over 300 characters | clean | clean | clean |
| web/views/question.js | 393 | 52 top-level declarations | clean | clean | clean |
| web/views/rail.js | 48 | clean | clean | clean | clean |
| web/views/report.js | 130 | 2 lines over 300 characters | clean | clean | clean |
| web/views/runs.js | 54 | clean | clean | clean | clean |
| web/views/setup.js | 297 | 10 lines over 300 characters | clean | clean | clean |
| web/views/shared.js | 19 | clean | clean | clean | clean |
| web/views/sheet.js | 199 | clean | clean | clean | clean |
| web/views/slots.js | 35 | 1 lines over 300 characters | clean | clean | clean |
| web/views/status.js | 84 | clean | clean | clean | clean |
| web/views/tour.js | 35 | clean | clean | clean | clean |
| web/views/update.js | 27 | clean | clean | clean | clean |
| web/views/urgent.js | 41 | 2 lines over 300 characters | clean | clean | clean |
| web/views/voice.js | 53 | clean | clean | clean | clean |
| web/views/whatsnew.js | 99 | clean | clean | clean | clean |
| web/views/whisper.js | 58 | clean | clean | clean | clean |
| web/whatsnew.css | 70 | clean | clean | clean | clean |
# Media cases

Every shape of question media runs in Chrome, WebKit and the built Mac app, against a real engine on an empty board of its own. The
run never touches the live engine or the live board.

- The list: `tests/media-cases-list.mjs` holds the 14 shapes, the 12 cases, and `WAITING`, the cases that wait for another ticket.
- The board: `scripts/media/board.mjs` starts the newest main of the engine in memory and seeds one open question for each shape
  (`scripts/media/seed.mjs`). A case that needs a fresh question asks for one through the server's `land` hook, with new picture bytes.
- The server: `scripts/media/proxy.mjs` serves the app's web folder and passes the engine's routes through. It holds the stored files
  back, delays them, drops them, hides one, and lists every file asked for. The browsers and the Mac app reach the engine through it.
- The cases: `scripts/media/checks.js` runs in the page, in every place. `scripts/media-browser.mjs` (Chrome, WebKit) and
  `scripts/media/mac-run.mjs` (the built app, one launch for each case) start it. The Mac app keeps its window size, so
  `options-in-reach` reads one size there; the browsers read 1440 x 900, 1280 x 720 and 390 x 800.
- The result: `scripts/media-run.mjs --merge` writes `media-results.json`: a row for each case in each place, the commit of both
  repositories, and the faults. A waiting case that passes is a fault (the list is stale). A case off the list that fails is a fault.
  The ticket that fixes a case takes it off `WAITING`.
- The planted faults: `scripts/media-plants.mjs` puts a late picture, a missing placeholder and a squeezed option in a Chrome run;
  each must turn its case red.
- It runs on each change to the question views, their styles, the loader, the Mac page code and the engine's file route, and once a day
  on main (`.github/workflows/media-cases.yml`).

To run one case here: `MEDIA_CHROME=<chromium> MEDIA_ONLY=one-scroll node scripts/media-browser.mjs <engine folder> <out folder>`.

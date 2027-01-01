# Front end architecture

The page in `web/` is plain ES modules with no framework and no build step. This file is the contract that every change to the page follows, and below it a list of where the code does not yet follow it.


```
                 ┌────────────────── Engine API ──────────────────┐
                 │   reads and writes            live stream      │
                 └───────┬──────────────────────────────┬─────────┘
                  ┌──────▼──────┐                ┌──────▼──────┐
                  │    api      │                │    live     │
                  └──────▲──────┘                └──────┬──────┘
 ┌──────────┐     ┌──────┴──────┐   actions      ┌──────▼──────┐
 │ dispatch ├────►│ controllers ├───────────────►│    store    │
 └────▲─────┘     └─────────────┘                │ raw │ model │ ui
      │           ┌─────────────┐                └──────┬──────┘
      │           │   router    ├───────────────►┌──────▼──────┐
      │           └─────────────┘                │ view model  │
      │                                          └──────┬──────┘
      │                                          ┌──────▼──────┐
      │                                          │    views    │
      │                                          └──────┬──────┘
      │                                          ┌──────▼──────┐
      │                                          │    mount    │
      │                                          └──────┬──────┘
      └────────────── page events ───────────────┤ page + graph│
                                                 └─────────────┘
      side parts:  persist (saved settings)   bridge (Mac app)
```

## Modules

| Part | Files | Owns | Never does |
|---|---|---|---|
| boot | `web/app.js` | Wires the parts together once: restores the saved snapshot, route and accent, installs the dispatcher, the one route listener (`routeListener`: `hashchange`, `popstate`, `go` and `replace` all apply the address once, read its ticket fresh and close the card pops), the Mac window API, then reads and starts the live connection. The lessons fixture is installed only for `?demo`, `?samples` or `?fixture`. `index.html` is the shell it draws into | Holds feature logic |
| api | `web/core/api.js` | Every engine route: `get`, `post`, `optional`, `allTickets`, the planner stream, the token; `missing` remembers routes an older engine lacks; `configure` lets a test give its own base and `fetch` | Touches state or the DOM |
| live | `web/core/live.js` | The event stream, the poll fallback with backoff, one calm wait after a burst of events. It only calls back | Draws, or holds page state |
| timing | `web/core/timing.js` | Every named wait on the page (`POLL_MS`, `CALM_MS`, `RETRY_MS`, the card and fresh-read waits), with the reason for its size | — |
| meters | `web/model/meters.js`, `web/views/meters.js`; `readMeters` in `ctl/load.js` | The machine figures in the footer card (load, memory, disk free for Dev Mac and Prod Mac; Railway has its squares only), from `GET /api/meters`, read every `METERS_MS` while the page is in sight. Before the first read the footer holds its place and says Reading…; a machine whose read failed shows Not read; meters with no other machine show the one machine only. A hot machine turns its driving figures into red pills whose hover card holds the heat time, slots and history; there is no Heat figure, flame or CPU. An engine without the route keeps the footer on Reading… | Reads more than the engine sends; the values stay out of `vm.key`, so a reading redraws the strip only |
| store | `web/core/store.js` | `S`, declared field by field in groups (`raw` what the engine said, `model` derived once per load, `ui` what the person is doing); a version counter; `invalidate()` schedules one draw per animation frame, `afterDraw`, `flush` | Calls the API |
| page model | `web/core/model.js` | `derive()` (the one place the derived part of `S` is written, called only by the load controller, from `web/model/`) and read-only questions over state: graph scope, the saved accent and name, rail order, ticket rows, the lesson list, `askState`, `nextAskAfter`, and the picked options (`pickOf`, `setPick`: a pick belongs to one question, a ticket's round, and is read and written nowhere else). A list the view model already has is read as `viewModel().asks` and the like, never through a wrapper | Touches the DOM or the engine |
| view model | `web/core/vm.js` | One pure object per store version, parts built on first read: asks, answered, graph data, sums, pause model, overlay, per-outcome runs, the card `ctx`, hits, a `key` that signs everything the page shows (`load()` redraws when it changes) | Reads the DOM or storage; it has one `now` |
| router | `web/core/router.js` | Hash and `S.r`: `resolveRoute` (pure), `go`, `replace`, `settleRoute` (a redirect the loaded outcomes make possible), `routeListener` (the one route listener), `keepRoute` (what a reload restores; returns the tab addresses for the caller to store), `restore`, `still` | Draws, or writes `S` |
| dispatch | `web/core/dispatch.js` | One listener per event type (`click`, `input`, `change`, `submit`, `keydown`, `pointerdown`); `data-act="name:arg"` or `data-act` with `data-*` looked up in the action registry (`register`), plus `on` hooks and fallbacks. A `'call'` action is a named callback a drawer hands to what it draws (`call('graph:pick', n)`): the controller registers it, so the drawer imports no controller | Holds feature logic |
| controllers | `web/ctl/*.js`: `load`, `nav`, `fresh`, `answer`, `graph`, `new`, `setup`, `lanes`, `lessons`, `notes`, `pause`, `chrome`, `keys`, `native` | Each registers its named actions. `load` is the one reader of the engine for the page (full read, per-ticket reads, stream wiring, saved snapshot); `fresh` reads the ticket just acted on and its parents, and `chase` is the one loop that rereads a ticket until a condition holds (`settle`: a question leaves Needs); `nav` turns the address into `S.r`; `native` is `window.of` for the Mac app; `chrome` and `keys` hold the machine menu, the keys dialog and the keyboard map as store state (`S.mm`, `S.help`). The card link click is `graph`'s (`router.go`) | Builds the page's HTML, writes to the DOM, or imports a view or the drawer |
| draw | `web/draw.js` | The drawer the store calls once a frame (it sits above `core/`): picks the view from `S.r`, calls the views with the view model, writes the result through mount, then runs the after-draw steps (graph draw, the Find ring from `S.findMark`, charts, card flip, running-light phase sync, the card ticker wake, the bar report to the Mac app) | Navigates, reads the address, changes `S`, or imports a controller (the graph's pick, open, link and arrange come from `call`) |
| model | `web/model/*.js`: `words`, `cells` (`cellOf`, `CELL_WORD`, `forYou`), `outcomes`, `tree` (the one walk over outcomes inside outcomes), `questions`, `text` (`unlink`: the one place a tracker link becomes words; views write tracker text with `prose`), `tickets`, `route`, `status`, `activity`, `graph-data`, `lanes`, `lists`, `card`, `home`, `lessons`, `plan`, `runs`, `setup` | Every decision the page makes apart from drawing: data in, data out, the clock as `now` | Imports anything outside `web/model/` except the time constants (`core/timing.js`); reads the DOM, storage or the clock |
| views | `web/views/*.js` (`shared`, `rail`, `outcome`, `question`, `plan`, `runs`, `home`, `learning`, `setup`, `sheet`, `status`, `help`, `new`, `graph-chrome`) | Pure functions from view model to HTML; they import only `ui/*`, `model/*` and sibling views | Read globals, the clock, `window` or the DOM |
| ui | `web/ui/*` | Markup helpers every view shares: escaping (`html.js`), the cell, a row of cells and the running light (`cells.js`), the "For you" badge (`fy.js`), icons, times in markup (`time.js`: `rel`, the ticker's `timeText`), and the one Markdown renderer (`markdown.js`: source escaped, only http and https links) for a report a question carries | Decides anything; imports outside `ui/` and `model/` |
| card | `web/model/card.js` and `web/card/view.js` (pure), `hover.js` (the hover chain and click routing, as `dispatch.on` hooks), `steps.js`, `scribble.js`, `tick.js` (one 1 s scheduler that runs only while the page holds something it works on: a time, a rotating step, an open pop) | The outcome card; its page state comes in as `ctx = { asking, reading, paused }`. Card models and the running set are built once per outcome map | `model` and `view` read the DOM or module state |
| graph | `web/graph/layout.js` (pure), `render.js` (cards, wires, minimap), `camera.js`, `input.js`, `lanes.js` (draws the lane rows `web/model/lanes.js` lays out) | The canvas. `drawGraph` writes into `#graph-canvas` (marked `data-own`, so the page's patcher leaves it alone and the world survives other draws) and skips a draw whose signature has not changed; Move cards (Arrange) is store state (`S.garr`) drawn by the graph tools bar; the hand edits of an outcome graph (draw or click off a line, reorder a column) are decided in `web/model/graph-edit.js` and sent by `ctl/graph.js`, with their Undo in `S.gundo` | Calls the API; it reaches the controller only through the callbacks `draw.js` hands it |
| mount | `web/core/mount.js`, `web/core/morph.js`, `web/keep.js` | `setHtml` writes only on change and patches in place (`morph`): children match by `id`/`data-id`/`data-key`, then in order; an element marked `data-own` (the graph canvas) is the page's own and its inside is never touched. After every write, and on the card ticker, `fillTimes` gives each `[data-since]` span its words. `keepUi` and `restoreUi` keep focus, caret and scroll; `keep.js` keeps an open question's node across a redraw | Decides what to draw |
| persist | `web/core/persist.js` | Every browser storage key (`of.<name>`), one registry, safe `kept`, `set`, `remove`, `getJson`, pruning, saved layouts and routes | — |
| bridge | `web/core/bridge.js`, `web/ctl/native.js`, `web/ctl/setup.js`, `web/ctl/update.js`, `mac/bridge.json` | Page to Mac messages (`bar`, `guide`, `app:get`, `app:set`, `app:op`, `save`) from one named list; Mac to page calls (`window.of.view`, `refresh`, `filter`, `help`, `window.ofApp(settings)`, `window.ofUpdate(state)` for the update window, and the flag `window.ofSaves`). The list of both directions is `mac/bridge.json` | — |
| other | `web/resize.js`, `chart.js`, `uistream.js`, `plan-hover.js`, `demo.js`, `fixtures/lessons.js` | Pane resizing; the one chart kind; the AI SDK stream reader; the plan's hover chain; the `?demo` data; sample lessons installed while the engine has no lesson route | — |

## Rules

1. No time-derived value in markup. Animation phase comes from CSS; rotating text is rotated in the DOM after a draw.
2. Layers: `model/` <- `ui/` <- `views/` <- `core/` <- `draw.js` <- `ctl/` <- `app.js`. Views are pure: same input, same HTML; they import only `ui/*`, `model/*` and sibling views. `core/` imports no view, no controller and not the drawer; a controller imports no view; only `app.js` and controllers import a controller; no import cycle (`tests/layers.test.mjs` reads the import lines). The outcome map (`byOut`), the clock (`now`), the order-numbers switch (`nums`) and the card context (`ctx`) come in as options.
3. Only controllers call `api` and change `S`. A change calls `invalidate()`, never `draw()`.
4. One `cellOf()` decides a ticket's cell everywhere (`web/model/cells.js`), and one `cellHtml` (`web/ui/cells.js`) draws it with one CSS family (`web/cells.css`, `.c.<letter>`) and one running light (`.trace`, drawn by every running cell; on a logo cell it turns round the logo and touches it, in the room `--trace-room` that `.cells` and `.wscells` keep). One word table, `CELL_WORD` in `web/model/cells.js`, names each letter everywhere (`cellWord`, `stageWord`). Every z-index is a `--z-*` token from `app.css`; a test fails on any other. A running cell with a known holder is that holder's real logo tile, with no tint or ring and a logo kept at least 2 s (`stickHolders`); one with none is the accent colour; a done cell is the one grey done look.
5. After an `await`, a controller checks the route it started on before it navigates.
6. Tests test behaviour: pure modules by import, the page by the test DOM (`tests/helpers/dom.mjs`) and the fake engine (`tests/fe-env.mjs`), and the Mac app's side of the bridge by matching the exact handler lines against `mac/bridge.json`. A source scan is allowed only where it enforces a rule that cannot be run: the import rules, the purity rule (below) and the CSS rules the DOM double cannot compute.

## Tests that enforce a rule by reading source

| Test | Rule |
|---|---|
| `tests/page-views.test.mjs` | Every module under `web/` that builds HTML is found by scanning, and none reads the clock; those that only render read no global (`graph/render.js` may use `document` to build the canvas) |
| `tests/layers.test.mjs` | The layer order: what each part of `web/` may import, and no import cycle |
| `tests/bridge.test.mjs` | The Mac sources (`main.swift`, `statusitem.swift`) match `mac/bridge.json` in both directions |
| CSS tests (`card`, `cell-agree`, `marks`, `spacing`, `no-growing-pulse`, others) | Owner's look rules that the DOM double cannot compute |

## Where the code departs from the rules

The contract above is the target; these are known departures. Check the code before relying on this list.

| Rule | Departure |
|---|---|
| 2 | `card/view.js` and `graph/render.js` are not under `views/` but render HTML (they are held to the clock rule by the purity test) |
| One listener per event type | `graph/input.js` puts pointer listeners on the canvas itself; `card/scribble.js` listens for `of:accent` on the document |

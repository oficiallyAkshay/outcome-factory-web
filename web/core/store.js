// The page's one state object, `S`, and the one way to ask for a redraw.
// Every field is declared here, in a group, with what it is. Nothing else adds a field (a controller that needs a new one adds it here first).
// The groups are a flat list on purpose: a few shared functions (setup.setupAct) read S.config, S.stats and the like by name.
//   raw    what the engine said (and what the browser or the Mac app said), kept as it came
//   model  derived from raw once per load (core/model.js derive)
//   ui     what the person is doing: the route, open boxes, drafts, messages
// Only controllers (web/ctl) change S, and they call invalidate(); nothing calls draw().
import { KEYS, kept, getJson, session } from './persist.js';
import { missing } from './api.js';
import { HOLD_MAX_MS } from './timing.js';

export const blankForm = () => ({ title: '', repo: '', ongoing: false, lines: [''], plan: [{ text: '' }], lessons: [],
  limits: ['Ask before anything that costs money', 'Stop a ticket after 3 failed runs'] });

export const makeState = () => ({
  // ---- raw: the engine ------------------------------------------------------------------------------------
  tickets: null, // every ticket (cancelled ones marked), null until the first read or the saved snapshot
  lanesRaw: undefined, // the lanes route as the engine sent it
  next: [], // what the router starts next, in order
  runs: [], // recent runs
  cut: false, // the ticket list stopped at its 20,000-row cap: the bar says so
  runsOld: null, // when the last good read of the runs was, while the latest read of them failed; null while they are current
  stats: null, // the stats route: slots, pause, machine, claim-to-done
  meters: null, // the meters route: the engine's machine, null before the first read or with an engine that has none
  meterHist: [], // the last two minutes of those reads, for the charts (model/meters.js)
  chatPlant: false, // the page was opened by the chat press (?chatPlant): it draws two planted questions (model/chat-plant.js)
  qrows: null, // the engine's open questions (rows), null when the route is missing
  config: undefined, // the config route: undefined not read yet, null missing
  roles: undefined, // the roles route (Setup): undefined not read yet, null missing
  integrations: undefined, // the integrations route (Setup): undefined not read yet, null missing
  machines: null, // each Mac's name, busy slots and slots, from the header's read of the cells (slot-cells.js): a waiting ticket's hover says them
  cells: undefined, // the cells route (Settings > Capacity, the Cells row): undefined not read yet, null missing or failed
  cellsWant: null, // the cell counts a Cells save sends, shown while it is on its way: { local, remote }
  statuses: undefined, // the statuses route (Settings > Statuses): undefined not read yet, null missing, { error } a failed read
  lessons: undefined, // the lessons route: undefined not read yet, null failed
  engine: undefined, // the version route: undefined not read yet, null older than the route
  detail: {}, // one ticket's read by id (entries, body); { id, error } when it could not be read
  detailAt: {}, // what a ticket's list row looked like when its detail was read (stage, updated ...), so a read is repeated only when the row changed
  ci: {}, // a ticket's pull request and checks by id ({ stale: true } when the last read failed)
  metrics: {}, // an outcome's done-when line values by id
  ciAt: {}, // when each ticket's pull request and checks were read (ms); read again after a minute (ctl/load.js)
  metricsAt: {}, // when each outcome's values were read (ms); they are read again after a minute
  reports: {}, // a finished outcome's done report by id: { state: loading | ok | none | error, data, error }
  reportOpen: null, // the finished outcome whose pane is open: its report is read once each time the pane opens
  waitWhy: {}, // why a run waits on a check, by ticket, from step events on the stream
  why: {}, // the sentence that says why a ticket is where it is, by id (null: none)
  whyKey: {}, // the stage and entry count a ticket's why was read at; it is read again when they change
  missing, // routes the engine answered 404 or 405 for (api.js owns the set; it empties when the engine's version changes)
  app: undefined, // the Mac app's own settings, sent through window.ofApp
  live: 'loading', // the connection: 'loading', 'live', 'polling' or 'offline' (never a message)
  readDone: false, // a full read has finished: the graph may say it is empty only after it
  lastOk: null, // when the last full read worked (ms)
  error: null, // why the last full read failed

  // ---- model: derived from raw ----------------------------------------------------------------------------
  lanes: null, // the lanes in the older shape (normalizeLanes legacy)
  laneCfg: null, // the lanes in the new shape (normalizeLanes cfg)
  tv: null, // tickets with held and waiting told apart (splitWaits), cancelled left out
  outs: null, // the outcomes built from tv
  asking: null, // Set of ticket ids the engine says ask you (null when it does not say)

  // ---- ui: the page you are on -----------------------------------------------------------------------------
  r: { view: 'home', id: null, tab: null, ticket: null }, // the route, copied from the hash by the router and nowhere else
  outcomesPage: false, // true only while the tour runs: it is the one place the Outcomes page still shows
  needsFrom: null, // the top tab a question page was opened from, so the bar marks it
  origin: null, // the address a ticket was opened from, so Esc goes back there
  lastOut: undefined, // the last outcome you looked at (Settings goes back to its pane)
  tabRoutes: undefined, // { tab: address } each top tab remembers
  railFollow: 0, // counts the route changes that ask the rail to scroll to the open outcome (the draw scrolls once per new count)
  railQ: '', // the rail's search text
  railDone: false, // the rail shows the reached outcomes
  tfilter: 'all', // the Tickets tab filter
  afilter: 'all', // the Activity tab filter
  seen: {}, // when each outcome was last opened before this visit, by id
  tmodal: false, // the wide ticket view is open
  redo: {}, // the ticket's redo form: { round, draft, state, msg, open }
  note: {}, // the ticket's note form: { draft, state, msg }
  mm: false, // the machine menu is open
  ug: false, // the urgent fixes list, opened from the bar's slot meter, is open
  help: false, // the keys dialog is open
  pcard: {}, // a question's web page card: ticket id -> { at, picks, send } (model/page-card.js); gone once the answer is sent
  pcardElse: {}, // ticket ids whose card was set aside by Something else: the question shows in its ordinary form
  split: undefined, // the compare line position (percent) in a question picture
  shareOpen: false, // Settings > Updates and privacy: the last share's exact data is shown
  goalEmpty: false, // New outcome: Copy prompt or Enter was refused on the empty goal box (cleared as you type)
  copied: null, // the command text a Copy button just copied (its button says Copied for a moment)
  wn: null, // What's new after an update: { plan, open, tab } (ctl/whatsnew.js), null when nothing shows
  upd: null, // the update window: { phase, version, from, progress, error, hidden } from the Mac app (ctl/update.js), null when none shows
  updNotes: null, // what changed in that update: { key, lines } (lines undefined while they load)

  // ---- ui: the graph ---------------------------------------------------------------------------------------
  gfilter: 'open', // which outcomes the graph shows
  hideDone: getJson(KEYS.hideDone, {}), // { workstream: true } each workstream's graph that hides its done outcomes, kept per workstream
  gnest: false, // outcomes drawn as frames holding their tickets
  nums: kept(KEYS.cellNums) !== '0', // the cards show their run-order numbers
  short: kept(KEYS.cardShort) === '1', // the cards draw their ticket rows shorter
  meterRemote: kept(KEYS.meterRemote) || '', // the other machine's name in the last read, '' with one machine
  lightRows: kept(KEYS.light) === '1' || globalThis.ofLight === true, // the app sets ofLight only while its guard holds a passed trial record; closed tickets are read as short rows; one opened or searched is read in full (ctl/load.js). Off by default
  meterOn: kept(KEYS.meters) !== '0', // the graph shows the machine meters (and reads them)
  snote: null, // the work stream note being typed in the graph header: { id, fresh, text?, err? }
  cnote: null, // the outcome card (graph id) whose note is being typed on a work stream's graph
  garr: { scope: null, on: false, undo: [] }, // Move cards: the graph level the mode is on for, the layout before each change on that level (Cmd+Z, ctl/layout.js rememberLayout), newest last: [{ prev | snap, at, scope }]
  layouts: {}, // stream -> its graph's layout as the engine keeps it (ctl/layout.js), or null: the engine has none, so this browser keeps it
  gclosed: {}, // question boxes closed on the graph, keyed by ticket and round
  gshut: null, // the ticket whose question box was closed with Esc or its button
  gtab: undefined, // the graph pane's tab
  gq: undefined, // the question the graph pane shows
  ghTap: null, // the wait handle on the title card whose summary a tap shows (a phone has no hover); its link
  gfind: null, // the Find box text (null: closed)
  gshow: null, // the outcome Find went to: its card stays on the graph though Hide done or the open filter would hide it
  gfindAt: 0, // the Find result the arrow keys have highlighted (Enter picks it); typing starts it on the first again
  gsign: false, // the graph's Stop sign mode: the next click on an outcome card puts a sign there
  signs: {}, // id -> { signed, holdsWork } of each sign write on its way: a full read keeps it until the engine has answered
  askOnly: null, // the outcome whose question shows beside its card with no pane
  askCard: null, // the card whose question badge opened the box: its count and Previous, Next cover that card's questions only
  findMark: null, // the ticket Find opened to: its line and cell carry a ring for a few seconds (drawn from here on every draw)
  linkErr: null, // why the last Link was refused
  linkWhy: null, // the fixed word of the step that set linkErr: the app's fault report names it (data-why), never the text
  gmsgWhy: null, // the same for gmsg
  gundo: null, // the last change made on the graph, with the requests that undo it: { id, text, undo }
  gnow: false, // the next draw draws the graph at once, not a frame later: an edit on it was just made (ctl/graph.js, draw.js)
  gheld: {}, // id -> { fields, n, until } of each line or order change on its way: every read keeps it until the engine shows it (model/graph-edit.js holdEdits)
  gmsg: null, // a notice over the graph ("Answered somewhere else first")

  // ---- ui: questions and answers ---------------------------------------------------------------------------
  fcard: {}, // the markdown card of a question by ticket and round: { whole, more, change, empty, opened } (views/filecard.js)
  docs: {}, // a question's documents by hash: { open, text, error, said } (read once; the bytes of a hash never change)
  pick: {}, // the options picked, by ticket (read and written only through core/model.js pickOf and setPick)
  pickRound: {}, // the question round each pick was made for: another round of the ticket does not inherit it
  draft: {}, // the answer being typed, by ticket
  noteOpen: {}, // the answer's note field is open, by ticket
  attach: {}, // the files waiting in an answer box or the goal box, by box key (model/attach.js)
  attachMenu: null, // the box key whose + menu is open
  attachDrag: null, // the box key a file is dragged over
  attachMsg: {}, // why a file was not added or not sent, by box key
  voice: null, // the voice note a box records: { key, state: 'rec' | 'writing', at, stopped, levels } (ctl/voice.js)
  play: null, // the voice note that plays: { id, t, dur, on } (ctl/voice.js)
  roundTab: getJson(KEYS.roundTab, {}, session()), // the round tab looked at on a question with earlier rounds, by ticket (none: the open round)
  whisperSetup: null, // Voice settings' open Whisper setup (ctl/whisper.js): { pick, getting }; null when closed
  dict: null, // dictation into one field (ctl/dictate.js): { fid, owner, at: { value, start, end }, state: 'on'|'denied'|'error', why }
  sent: null, // the answer's send state: { id, err, msg }
  answered: [], // what you answered on this page (newest first, 8 at most)
  sending: null, // the question being answered, { t, d } as it was drawn: it stays drawn so until the page after it is ready (no raw text between)
  preview: {}, // a question's preview, by ticket: { busy: 'starting' | 'stopping', err } while the page starts or stops it (ctl/preview.js)
  reading: new Map(), // answers sent and not yet read by the engine, by ticket

  // ---- ui: Home, Setup, Learning ---------------------------------------------------------------------------
  saveWaits: {}, // key -> true of each save that waits for the engine to come back (core/save.js): the control says so and the save goes once
  pending: {}, // controls waiting for the engine (a write in flight), by name
  smsg: null, // the result of the last Setup write
  lorder: null, // the work stream order a Home drag shows before the engine keeps it (ctl/lanes.js), every lane id
  hdrag: null, // the Home row being dragged: { id }
  hmsg: null, // the result of the last Home pause or resume
  home: { runs: null, finished: null, tp: undefined, cells: null, meters: null, stale: false, try: null, tab: 'timeline', busy: false, slotErr: null, kick: null }, // Home's reads: the engine's throughput answer (undefined until read, null on an engine without it), the machines' slots, the usage meters, whether a change was missed while hidden, the slot count the pace is tried at, the open tab, a slot write in flight, its error; kick asks for a read (ctl/home.js)
  pcheck: {}, // each Check now asked, by `outcome:line`: { busy, msg } (ctl/proof.js)
  pchat: null, // the proof card's chat while it is open (ctl/pchat.js): { of, n, from, ask }
  qchat: null, // a question's chat while it is open (ctl/qchat.js): { id, from }; the answer is locked meanwhile
  pedit: null, // the proof in the Edit proof drawer (ctl/proof.js): { of, n, now, stored, draft, touched, attempted, confirm, srcOpen, sending, msg, faults }
  setup: 'engine', // the Setup page open
  push: null, // the phone alerts page: { phase, key, count, msg, busy } (ctl/push.js); null until Settings > Phone alerts is opened
  ldraft: null, // the lane editor's draft
  sdraft: null, // the statuses editor's draft (model/statuses.js)
  lesson: null, // the selected lesson
  ltab: 'proposed', // the lessons tab
  lscope: 'all', // the lessons scope
  ledit: null, // the lesson being edited: { id, text }
  lmsg: null, // the result of the last lesson change
  lbusy: null, // the lesson whose keep, retire or change is being sent

  // ---- ui: New outcome -------------------------------------------------------------------------------------
  form: blankForm(), // the outcome being written
  msgs: [], // the planner chat
  peek: null, // which New outcome prompt is shown to read
  pmenu: false, // the New outcome split button's menu is open
  newMsg: null, // the form's message ("Saving…", an error)
  busy: false, // the planner or the save is working
  chatLive: null, // the planner's message while it streams (not S.live)
  planner: null, // the engine has a planner: null unknown, true, false
});

export const S = makeState();

// ---- One draw per frame ---------------------------------------------------------------------------------------
// invalidate() says the page is out of date; the drawer runs once on the next animation frame however often it was said.
// 'meters' redraws only the graph's meters strip (each second), 'bar' only the top bar, 'all' the bar and the page. afterDraw(fn) runs fn once, after the next draw.
let drawer = null, dirty = null, token = 0, after = [], ver = 0;
// The store's version: it moves on every invalidate() and every derive(), and the view model (core/vm.js) is memoized on it.
export const version = () => ver;
export const touch = () => { ver++; };
export const onDraw = fn => { drawer = fn; };
// The next frame, or 100 ms, whichever comes first: a covered or hidden window gets no frames, and the page (and the tour on it) still
// draws on real time.
const frame = fn => {
  let done = false, t = null; const go = () => { if (!done) { done = true; clearTimeout(t); fn(); } }; // the frame that comes first takes the 100 ms timer away: one timer for each draw is not left to wait
  (globalThis.requestAnimationFrame ?? (f => setTimeout(f, 16)))(go);
  t = setTimeout(go, 100); t.unref?.();
};
// A draw never happens while the pointer is down: a redraw that swaps or moves the pressed element between the press and the release
// loses the click, and the control looks dead. The waiting draw runs after the release (or after HOLD_MAX_MS, if no release arrives).
let held = null, sleeping = false;
const schedule = () => { if (sleeping) return; const t = ++token; frame(() => { if (t === token && !held && !sleeping) run(); }); };
// A hidden window asleep (ctl/sleep.js) draws nothing: what is asked for waits, and is drawn once when it wakes.
export const asleep = () => sleeping;
export function setAsleep(on) { sleeping = !!on; if (!sleeping && !held && (dirty || after.length)) schedule(); }
// Whether the pointer is down (a drag may be under way): a layout read from the engine waits for its release.
export const pressed = () => held !== null;
export function holdDraw() { clearTimeout(held); held = setTimeout(releaseDraw, HOLD_MAX_MS); held.unref?.(); }
export function releaseDraw() {
  if (!held) return;
  clearTimeout(held); held = null;
  if (dirty || after.length) schedule();
}
// Wired once by the page: the primary button holds, its release (or a cancelled or lost press) lets go one task later, after the click.
export function holdWhilePressed(win = globalThis.window) {
  const let_go = () => setTimeout(releaseDraw, 0);
  win.addEventListener('pointerdown', e => { if (!e.button) holdDraw(); }, true);
  for (const type of ['pointerup', 'pointercancel', 'dragend', 'blur']) win.addEventListener(type, e => { if (type !== 'blur' || e.target === win) let_go(); }, true);
}
function run() {
  const what = dirty; dirty = null;
  const todo = after; after = [];
  if (what) drawer?.(what);
  for (const fn of todo) fn();
}
export function invalidate(what = 'all') {
  if (what !== 'meters') ver++; // the figures are read from the state, so the view model stays as it is
  const was = dirty;
  dirty = [was, what].includes('all') ? 'all' : [was, what].includes('bar') ? 'bar' : what === 'meters' ? 'meters' : 'bar';
  if (was) return;
  schedule();
}
export function afterDraw(fn) { after.push(fn); if (!dirty) invalidate('bar'); }
// Draw now if a draw is waiting (a test, or a step that must see the page).
export function flush() { if (dirty || after.length) { token++; run(); } }
export const drawWaiting = () => dirty;
// Forget a waiting draw and the drawer (a test starting clean).
export function resetDraw() { clearTimeout(held); held = null; sleeping = false; dirty = null; after = []; token++; drawer = null; }

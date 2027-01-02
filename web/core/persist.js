// Everything the page keeps in the browser, in one place: the key registry and safe get, set and remove.
// A key string here is what users already have stored, so it never changes (the snapshot's colon is on purpose).
// Every call is safe: a missing, full or blocked store answers with the fallback and never throws.

const SEEN = 'of.seen.', LAYOUT = 'of.layout:';

export const KEYS = Object.freeze({
  snapshot: 'of:snapshot', // the last good read of the engine, so a restart shows data at once
  route: 'of.route', // the page you were on, restored on a reload (kept in both stores)
  tabRoutes: 'of.tabroutes', // { tab: address } the top tabs remember (both stores)
  roundTab: 'of.roundtab', // { ticket: round } the round tab looked at on a question, kept for the session (session store)
  accent: 'of.accent', // the owner's accent colour, when not the default
  name: 'of.name', // the owner's name for their factory
  cellNums: 'of.cellnums', // '0' hides the numbers in the cells
  cardShort: 'of.cardshort', // '1' draws the cards with shorter ticket rows
  light: 'of.light',
  meters: 'of.meters', // '0' hides the machine meters on the graph
  meterRemote: 'of.meterremote', // the other machine's name, when the last read of the meters had one: its row is held before the first read
  hideDone: 'of.hidedone', // { workstream: true } the graphs that hide done outcomes ('' is All outcomes)
  paneW: 'of.paneW', // { view: share } a resized pane's width as a share of the window (old px values are converted)
  lastVersion: 'of.lastversion', // the engine version this install last opened, so What's new shows once per update
  lastWs: 'of.lastws', // the work stream whose graph was opened last, for a graph address with none
  tourFrom: 'of.tour.from', // where a tour started from a real page goes back to: the page's search and hash (session store)
  pauseAll: 'of.pauseall', // [lane ids] the workstreams Pause all stopped, so Resume all brings back only those (ctl/pause.js)
  kept: 'of.kept', // { draft, noteOpen } kept just before the app reloads an unused page to free its memory, read once (ctl/recycle.js; session store)
  saveQueue: 'of.savequeue', // [{ id, path, body, method }] the saves that wait for the engine, sent once when it is back (core/save.js)
  windowTimes: 'of.window-times', // the timing rows not yet sent to the engine (core/times.js)
  seen: id => `${SEEN}${id}`, // when an outcome was last opened, one key each (pruned, see pruneSeen)
  layout: scope => `${LAYOUT}${scope}`, // the arranged positions of one graph
  textSizes: 'of.textsizes', // { workstream: { frames: { id: size }, notes: { outcomeId: size } } } kept by an older page; moved to the engine once (ctl/layout.js)
});

// The stores, looked up when used so a test can put its own on globalThis. No store at all gives an inert one.
const NONE = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
// (Reading the property itself can throw in a sandboxed frame.)
const store = name => { try { return globalThis[name] ?? NONE; } catch { return NONE; } };
export const local = () => store('localStorage');
export const session = () => store('sessionStorage');

// The demo, the samples mode and the tour show made-up data, so they never write what the real page reads (the saved board, the last
// workstream, the route, the tab addresses and the layouts) and never read it back. Only the tour's way home stays (tourFrom).
let apart = false;
export const isolate = (on = true) => { apart = !!on; };
export const isolated = () => apart;
const REAL = key => key === KEYS.snapshot || key === KEYS.route || key === KEYS.tabRoutes || key === KEYS.lastWs || key.startsWith(LAYOUT);
const closed = key => apart && key !== KEYS.tourFrom;
export const kept = (key, store = local()) => { if (apart && REAL(key)) return null; try { return store.getItem(key) ?? null; } catch { return null; } };
export const set = (key, value, store = local()) => { if (closed(key)) return false; try { store.setItem(key, String(value)); return true; } catch { return false; } };
export const remove = (key, store = local()) => { if (closed(key)) return; try { store.removeItem(key); } catch { /* a blocked store */ } };

// A value kept as JSON; a missing or broken one, or one of another kind than the fallback (list, plain object, string, number,
// boolean), is the fallback. A null fallback takes any kind.
const kind = v => (Array.isArray(v) ? 'array' : typeof v);
export const getJson = (key, fallback = null, store = local()) => {
  if (apart && REAL(key)) return fallback;
  try { const v = JSON.parse(store.getItem(key) ?? 'null'); return v == null || (fallback != null && kind(v) !== kind(fallback)) ? fallback : v; } catch { return fallback; }
};
export const setJson = (key, value, store = local()) => set(key, JSON.stringify(value), store);

// The page you were on. The app's webview keeps no local storage across a restart and the page keeps session storage across a
// reload, so both hold it. Home is the default and is not kept.
export const saveRoute = (hash, stores = [session(), local()]) => { for (const st of stores) hash ? set(KEYS.route, hash, st) : remove(KEYS.route, st); };
export const loadRoute = (stores = [session(), local()]) => { for (const st of stores) { const h = kept(KEYS.route, st); if (h) return h; } return null; };

// The top tabs' addresses: both stores keep the map, and the newer (session) one wins.
export const loadTabRoutes = (stores = [session(), local()]) => {
  let out = {};
  for (const st of [...stores].reverse()) { out = { ...out, ...getJson(KEYS.tabRoutes, {}, st) }; }
  return out;
};
export const saveTabRoutes = (map, stores = [session(), local()]) => { for (const st of stores) setJson(KEYS.tabRoutes, map, st); };

// The arranged positions of a graph level kept in this browser (per scope); a work stream's graph keeps its layout in the engine. The store comes in so a test can pass its own.
export const readLayout = (store, scope) => { return getJson(KEYS.layout(scope), {}, store); };
export const writeLayout = (store, scope, pos) => { if (Object.keys(pos).length) setJson(KEYS.layout(scope), pos, store); else remove(KEYS.layout(scope), store); };
// The graph levels this browser keeps a layout for (a work stream's is moved to the engine once: ctl/layout.js).
export const layoutScopes = (store = local()) => { const out = []; try { for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith(LAYOUT)) out.push(k.slice(LAYOUT.length)); } } catch { /* a blocked store */ } return out; };

// When an outcome was last opened (ms), 0 when never.
export const seenAt = (id, store = local()) => Number(kept(KEYS.seen(id), store) ?? 0) || 0;
export const markSeen = (id, at = Date.now(), store = local()) => set(KEYS.seen(id), at, store);
// One key per outcome ever opened would grow for ever: keep the newest `keep`, drop the rest. Run once per page load.
export const SEEN_KEEP = 200;
export function pruneSeen(store = local(), keep = SEEN_KEEP) {
  const found = [];
  try { for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith(SEEN)) found.push([k, Number(store.getItem(k)) || 0]); } } catch { return 0; }
  const drop = found.sort((a, b) => b[1] - a[1]).slice(keep);
  for (const [k] of drop) remove(k, store);
  return drop.length;
}

// The text sizes of a work stream's frame names and card notes an older page kept in this browser; they now live in the engine's
// layout. Read once to move them there (ctl/layout.js), then dropped. A bad or missing store reads as none.
const allSizes = store => getJson(KEYS.textSizes, {}, store);
export const oldTextSizes = (ws, store = local()) => { const o = allSizes(store)[ws]; return { frames: { ...o?.frames }, notes: { ...o?.notes } }; };
export function dropTextSizes(ws, store = local()) {
  const { [ws]: _, ...rest } = allSizes(store);
  if (Object.keys(rest).length) setJson(KEYS.textSizes, rest, store); else remove(KEYS.textSizes, store);
}

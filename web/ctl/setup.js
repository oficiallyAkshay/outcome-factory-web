// Setup: the writes (slots, pause, roles), the accent colour and the owner's name, and the Mac app's own settings.
import { S, invalidate } from '../core/store.js';
import { post, optional } from '../core/api.js';
import { register, on } from '../core/dispatch.js';
import { savedAccent } from '../core/model.js';
import { KEYS, set as keep, remove as forget } from '../core/persist.js';
import { send, TYPES, inApp } from '../core/bridge.js';
import { NAME_MAX } from '../model/status.js';
import { ACCENT, accentOk, accentInk, setupAct, setupMsg, typedCount } from '../model/setup.js';
import { load } from './load.js';
import { readCells, watchCells } from '../slot-cells.js';
import { readPush } from './push.js';

// ---- The accent colour --------------------------------------------------------------------------------------------------
export function applyAccent(c = savedAccent()) { const r = document.documentElement.style; r.setProperty('--acc', c); r.setProperty('--acc-ink', accentInk(c)); document.dispatchEvent(new Event('of:accent')); }
export function setAccent(c) { if (!accentOk(c)) return; c.toUpperCase() === ACCENT ? forget(KEYS.accent) : keep(KEYS.accent, c.toUpperCase()); applyAccent(c.toUpperCase()); }

// ---- Writes ---------------------------------------------------------------------------------------------------------------
// Mark the control busy, post, show the result in place, then read the engine again.
export async function setupWrite(act, el) {
  const pausing = act === 'set:pause'; // the why the owner typed beside the switch, and which device this is
  const w = setupAct(act, pausing ? { device: inApp() ? 'this Mac' : 'this browser', why: document.getElementById('st-pause-why')?.value } : el, S);
  if (!w) return invalidate();
  if (S.pending[w.id]) return; // one write of a control at a time: a key held on a count waits for the save before it
  S.pending[w.id] = true; if (w.want) S.cellsWant = w.want; invalidate();
  try { await post(w.path.replace(/^\/api\//, ''), w.body, w.method); S.smsg = setupMsg(w); }
  catch (err) { S.smsg = setupMsg(w, err); }
  // The cells are read again before the row stops showing the counts sent: a refused save shows the old counts, a saved one the new.
  if (w.id === 'cells') S.cells = await readCells().catch(() => S.cells);
  delete S.pending[w.id]; S.cellsWant = null;
  const [c, i, ro] = await Promise.allSettled([optional('config'), optional('integrations'), optional('roles')]);
  if (c.status === 'fulfilled') S.config = c.value;
  if (i.status === 'fulfilled') S.integrations = i.value;
  if (ro.status === 'fulfilled') S.roles = ro.value;
  await load();
  invalidate();
}

// ---- The Mac app's own settings -----------------------------------------------------------------------------------------
// A switch flips at once and is sent to the app; when the app cannot take it the switch goes back (SM5). The app's own answer
// (window.ofApp) replaces the settings whenever it sends one.
function setApp(key, value, flip, unflip) {
  flip(value);
  let ok = false;
  try { ok = send(TYPES.appSet, { key, value }); } catch { ok = false; }
  if (!ok) unflip();
  invalidate();
}
export function toggleApp(key) {
  if (!inApp() || !S.app) return;
  const note = key.startsWith('notify.') ? S.app.notes.find(n => `notify.${n.key}` === key) : null;
  const was = note ? note.on : S.app[key], value = !was;
  setApp(key, value, v => { if (note) note.on = v; else S.app[key] = v; }, () => { if (note) note.on = was; else S.app[key] = was; });
}
export function changeApp(k, raw, el) {
  if (!inApp()) return;
  const v = k === 'port' ? Number(raw) : raw;
  if (k === 'port' && !(v >= 1 && v <= 65535)) { if (el) el.value = S.app?.port ?? ''; return; }
  const was = S.app?.[k];
  if (S.app) setApp(k, v, x => { S.app[k] = x; }, () => { S.app[k] = was; if (el) el.value = was ?? ''; });
  else send(TYPES.appSet, { key: k, value: v });
}
export function installNative() {
  globalThis.ofApp = app => { S.app = app; if (S.r.view === 'setup') invalidate(); };
}

// ---- Actions ---------------------------------------------------------------------------------------------------------------
register('set', ({ e, el, act }) => { if (el.tagName === 'SELECT') return false; e.preventDefault(); return setupWrite(act, el); }); // a drop-down writes on change
register('set', ({ el, act }) => { if (el.tagName !== 'SELECT' || !act.startsWith('set:role:')) return false; return setupWrite(act, el); }, 'change');
// A cell count's spin button: the up and right arrows add a cell, the down and left arrows take one away, each a save (views/setup.js);
// Enter saves a typed count.
// The strip reads the cells every 5 seconds: while Settings is open the Cells row takes each changed read, so its Railway line
// says what is up now. A save on its way keeps the counts it sent; its own read follows it.
watchCells(cells => { if (S.r?.view !== 'setup' || S.pending.cells || JSON.stringify(cells) === JSON.stringify(S.cells)) return; S.cells = cells; invalidate(); });
// Enter in a count saves the number typed there (set:<what>:=N), kept in the stepper's range by setupAct; a typed text that is no
// number, or the same count, puts the count back. The field shows the count it sends at once.
function typedWrite(e, el, act) {
  e.preventDefault();
  const n = typedCount(el.value), w = n == null ? null : setupAct(`${act}:=${n}`, null, S);
  if (!w) { el.value = el.getAttribute('value') ?? ''; return; }
  el.value = String(w.body.slots ?? w.want?.[act.split(':')[2]] ?? n);
  return setupWrite(`${act}:=${n}`, null);
}
register('cellkey', ({ e, el, arg }) => {
  if (e.key === 'Enter') return typedWrite(e, el, `set:cells:${arg}`);
  const by = { ArrowUp: '+1', ArrowRight: '+1', ArrowDown: '-1', ArrowLeft: '-1' }[e.key]; if (!by) return false;
  e.preventDefault(); return setupWrite(`set:cells:${arg}:${by}`, null);
}, 'keydown');
register('slotkey', ({ e, el }) => (e.key === 'Enter' ? typedWrite(e, el, 'set:slots') : false), 'keydown');
register('setup', ({ e, arg }) => { e.preventDefault(); S.setup = arg; invalidate(); if (arg === 'phone') readPush(); });
register('accent', ({ arg }) => { setAccent(arg); invalidate(); });
register('app', ({ arg }) => {
  if (arg === 'exact') { S.shareOpen = !S.shareOpen; return invalidate(); } // the last share's exact data, shown or hidden
  if (arg === 'copy') return void navigator.clipboard?.writeText(S.app?.lastSent ?? ''); // the saved bytes, not the drawn text
  if (arg.startsWith('set:') && inApp() && S.app) return toggleApp(arg.slice(4)); // a switch of the app's own settings
  if (arg.startsWith('op:') && inApp()) { send(TYPES.appOp, { op: arg.slice(3) }); return; }
  return false;
});
on('input', e => {
  if (e.target.id === 'st-accent') { setAccent(e.target.value); invalidate(); } // the swatches show the saved accent (views/setup.js); the focused picker keeps its value
  if (e.target.id === 'st-name') { keep(KEYS.name, e.target.value.slice(0, NAME_MAX)); invalidate('bar'); }
});
on('change', e => {
  if (e.target.id === 'st-accent') invalidate();
  const k = e.target.dataset?.appKey; if (k && inApp()) changeApp(k, e.target.value, e.target);
});

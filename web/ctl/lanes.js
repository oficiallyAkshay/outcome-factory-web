// The lane editor on Setup: it works on a draft; Save sends it whole.
import { S, invalidate, releaseDraw } from '../core/store.js';
import { send } from '../core/save.js';
import { register, on } from '../core/dispatch.js';
import { laneDraft, laneEdit, lanesSave, lanesMsg, typedCount, clamp } from '../model/setup.js';
import { load } from './load.js';
import { inOrder, moveIn, streamSlots } from '../model/lanes.js';
import { NOTICE_MS } from '../core/timing.js';

export const draftNow = () => (S.ldraft ??= laneDraft(S.laneCfg));

export async function lanesWrite(act) {
  if (act === 'lanes:save') {
    const req = lanesSave(S.ldraft); S.pending.lanes = true; S.smsg = null; invalidate();
    try { await send('lanes', req.body, 'PUT'); S.ldraft = null; S.smsg = { id: 'lanes', ...lanesMsg(null) }; }
    catch (err) { S.smsg = { id: 'lanes', ...lanesMsg(err) }; }
    delete S.pending.lanes; await load(); return invalidate();
  }
  laneEdit(draftNow(), act.slice(6), null); S.smsg = null; invalidate();
}

// One work stream's slot count, from its graph or Settings (POST /api/lanes/:id { slots }, which changes that lane alone: a whole-lanes
// save would drop each lane's outcome lists). The new count shows at once in both places, and goes back with the reason when the engine
// refuses. An open Settings draft takes the same count, so its Save never sends the old one back.
const setSlots = (id, n) => {
  S.laneCfg = { ...S.laneCfg, lanes: S.laneCfg.lanes.map(l => (l.id === id ? { ...l, slots: n } : l)) };
  const d = S.ldraft?.lanes.find(l => l.id === id); if (d) d.slots = String(n);
};
export async function slotsWrite(id, n) {
  const was = S.laneCfg?.lanes?.find(l => l.id === id), key = `slot:${id}`;
  if (!was || !Number.isInteger(n) || n < 0 || n === was.slots || S.pending[key]) return;
  setSlots(id, n); S.pending[key] = true; S.hmsg = null; invalidate();
  try { await send(`lanes/${encodeURIComponent(id)}`, { slots: n }, 'POST'); }
  catch (err) {
    if (S.laneCfg?.lanes?.find(l => l.id === id)?.slots === n) setSlots(id, was.slots);
    const msg = `Could not set the slots of ${id}: ${err?.message ?? 'no reason given'}`;
    S.hmsg = msg;
    if (S.r.view === 'setup') S.smsg = { id: 'lanes', text: `${msg.replace(/[.\s]+$/, '')}.`, err: true };
    else { S.gmsg = msg; S.gmsgWhy = 'slots_failed'; setTimeout(() => { if (S.gmsg === msg) { S.gmsg = null; invalidate(); } }, NOTICE_MS); }
  }
  delete S.pending[key]; invalidate(); // the button is free once the engine has answered; the full read that follows can take long on a big board
  await load(); invalidate();
}

register('lslot', ({ e, args }) => { e.preventDefault(); const n = Number(args.at(-1)); return slotsWrite(args.slice(0, -1).join(':'), n); });
// Enter in a stream's count saves the number typed there, from 0 to the most the stepper's + reaches; text that is no number puts the count back.
register('lslotin', ({ e, el, arg }) => {
  if (e.key !== 'Enter') return false;
  e.preventDefault();
  const ss = streamSlots(S.laneCfg, arg, S.stats), n = typedCount(el.value);
  if (!ss || n == null) { el.value = ss ? String(ss.slots) : el.getAttribute('value') ?? ''; return; }
  const to = clamp(n, 0, ss.max); el.value = String(to);
  return slotsWrite(arg, to);
}, 'keydown');
register('lanes', ({ e, act }) => { e.preventDefault(); return lanesWrite(act); });
on('input', e => {
  const el = e.target.closest('[data-lane]'); if (!el || !S.laneCfg) return;
  laneEdit(draftNow(), el.dataset.lane, el.value); invalidate(); // the editor (and its Save, shown while the draft differs: lanesDirty) is drawn from S.ldraft
});

// ---- The owner's order of the work streams ----------------------------------------------------------
// Home's grip moves a row: a drag shows the new order as it moves, the drop sends it, and the up or down arrow on the focused grip
// moves the row one place. PUT /api/lanes/order { ids } keeps it in the engine (every lane id once), so a reload, the graph's
// workstream picker and every other app read the same order. A refused write puts the old order back and says why.
const laneIds = () => S.laneCfg?.lanes?.map(l => l.id) ?? [];
const shownIds = () => [...(globalThis.document?.querySelectorAll('.hx-rows .hx-row[data-ws]') ?? [])].map(el => el.dataset.ws);
const show = ids => { S.lorder = ids; S.laneCfg = inOrder(S.laneCfg, ids); invalidate(); };
export async function orderWrite(ids, was) {
  if (ids.join('\n') === was.join('\n')) { if (!S.hdrag) S.lorder = null; return invalidate(); }
  show(ids); S.hmsg = null;
  const key = 'lorder', mine = (S.pending[key] ?? 0) + 1; S.pending[key] = mine;
  try { await send('lanes/order', { ids }, 'PUT'); }
  catch (err) { if (S.pending[key] === mine && !S.hdrag) { S.laneCfg = inOrder(S.laneCfg, was); S.hmsg = `Could not keep the new order: ${err?.message ?? 'no reason given'}`; } }
  if (S.pending[key] !== mine) return; // a newer move is on its way: its answer reads the engine
  delete S.pending[key];
  if (!S.hdrag) S.lorder = null; // a drag that began while this save was on its way keeps its order: a read of the engine must not undo it
  await load(); invalidate();
}
// Up or down one place among the rows Home shows; streams with no outcome keep their place.
export function orderStep(id, by, shown = shownIds()) {
  const was = laneIds(), at = shown.indexOf(id);
  if (at < 0 || at + by < 0 || at + by >= shown.length) return;
  return orderWrite(moveIn(was, shown, id, at + by), was);
}
// The drag: the row goes to the place of the rows whose middle the pointer passed.
function dragFrom(e, id) {
  const doc = globalThis.document, was = laneIds(); if (!doc || !was.includes(id)) return;
  e.preventDefault(); // no text selection while it drags
  S.hdrag = { id }; S.lorder = was; invalidate(); releaseDraw(); // the held order is kept from the press: every read of the engine (load) draws it again // the page holds its draws while the pointer is down; this drag draws as it moves
  const move = ev => {
    const rows = [...doc.querySelectorAll('.hx-rows .hx-row[data-ws]')], shown = rows.map(el => el.dataset.ws);
    const to = rows.filter(el => el.dataset.ws !== id).filter(el => { const r = el.getBoundingClientRect(); return ev.clientY > r.top + r.height / 2; }).length;
    const ids = moveIn(laneIds(), shown, id, to);
    if (ids.join('\n') !== laneIds().join('\n')) show(ids);
  };
  const end = ev => {
    doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', end); doc.removeEventListener('pointercancel', end);
    S.hdrag = null;
    if (ev.type === 'pointercancel') { S.lorder = null; S.laneCfg = inOrder(S.laneCfg, was); return invalidate(); }
    return orderWrite(laneIds(), was);
  };
  doc.addEventListener('pointermove', move); doc.addEventListener('pointerup', end); doc.addEventListener('pointercancel', end);
}
register('hmove', ({ e, el }) => { if (e.button === 0) dragFrom(e, el.dataset.id); }, 'pointerdown');
register('hmove', ({ e }) => { e.preventDefault(); e.stopPropagation(); }); // a click on the grip opens nothing
register('hmove', ({ e, el }) => {
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!by) return false;
  e.preventDefault(); return orderStep(el.dataset.id, by);
}, 'keydown');

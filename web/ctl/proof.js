// The proof editor: Edit on a line opens the Edit proof drawer (card/proof-drawer.js) on that line's typed proof. The form edits a draft,
// and the preview beside it is drawn from the engine's own rules (model/proof-preview.js) over the line's stored check-ins, so the person
// sees the new count, the next check and the earliest met time before Save. Save sends the whole proof through the engine's edit route,
// PUT /api/tickets/:id/lines/:line/proof { proof, by } (the person using the app, so a looser target or window is their own edit). A
// refused save keeps the draft and shows the engine's named fault; a saved one lays the engine's answer (the line recounted from its
// check-ins) on the line at once, then the ticket is read again. The edit lives in S.pedit.
import { S, invalidate, afterDraw } from '../core/store.js';
import { post } from '../core/api.js';
import { localHtml } from '../model/local-time.js';
import { register, on } from '../core/dispatch.js';
import { derive } from '../core/model.js';
import { useDetailReader, refreshLineCard, keepLineCard } from '../card/hover.js';
import { faultsOf } from '../model/proof-edit.js';
import { plain } from '../model/outcomes.js';
import { cap } from '../model/words.js';
import { draftOf, FAMILY, PRESETS, SOURCE_FIELDS } from '../model/proof-draft.js';
import { SOURCES } from '../model/proof-preview.js';
import { shellHtml, drawerHtml, pvHtml, footHtml, calc, nextProof, dirty, chartHtml, CH, shownFaults, faultLine, GRP } from '../card/proof-drawer.js';
import { freshen } from './fresh.js';
import { CHECK_WAIT_MS, READ_POLL_MS } from '../core/timing.js';

const enc = encodeURIComponent;
const recOf = (of, n) => (S.tickets?.find(t => t.id === of)?.lines ?? S.detail?.[of]?.lines ?? []).find(l => l.line === n) ?? null;
const root = () => document.getElementById('pedrawer');
const $ = (s, r = root()) => r?.querySelector(s);
const $$ = (s, r = root()) => [...(r?.querySelectorAll(s) ?? [])];
// The charts of the preview, drawn at the width of their box (so the text stays 12 px), again when the window changes size.
const fillCharts = () => { for (const el of $$('[data-chart]')) { const a = CH[el.dataset.chart]; if (a) el.innerHTML = chartHtml(a, el.clientWidth || 320); } };
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => fillCharts()).observe(document.documentElement);
const reduce = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const live = t => { const el = $('#pe-live'); if (!el) return; el.textContent = ''; setTimeout(() => { el.textContent = t; }, 30); };

// The line's check-ins as the preview reads them: when, the value, and whether each counts.
const checksOf = r => (r?.typedProof?.checkIns ?? []).map(c => ({ made: c.made, value: c.value, counts: c.counts !== false, manual: c.kind === 'manual' }));
// Opens the drawer on line n of outcome `of`. false when the line has no typed proof.
export function openEdit(of, n, now = Date.now()) {
  const r = recOf(of, n), was = r?.typedProof?.proof ?? r?.proof;
  if (!was || typeof was !== 'object') return false;
  const lines = S.tickets?.find(t => t.id === of)?.lines ?? [];
  S.pedit = { of, n, now, others: lines.filter(l => l.line !== n && l.key && l.proof).map(l => ({ key: l.key, text: cap(plain(l.text)) })), stored: { proof: was, checks: checksOf(r), edits: r?.typedProof?.edits ?? r?.edits ?? [] }, draft: draftOf(was, now),
    touched: new Set(), attempted: false, confirm: false, srcOpen: false, sending: false, msg: '', faults: [], from: document.activeElement };
  mount(); return true;
}
function mount() {
  let el = root();
  if (!el) { el = document.createElement('div'); el.id = 'pedrawer'; document.body.append(el); }
  el.innerHTML = shellHtml();
  for (const c of document.body.children) if (c !== el) c.inert = true;
  update(); setTimeout(() => $('#dlg-t')?.focus(), reduce() ? 0 : 60);
}
// Draws the form again (a choice changed its shape), keeping the scroll and the focus.
function redraw(focus) {
  const dr = $('.ep-drawer'), sc = $('.ep-sc', dr)?.scrollTop ?? 0;
  dr.innerHTML = drawerHtml(); const n = $('.ep-sc', dr); if (n) n.scrollTop = sc;
  update(); if (focus) dr.querySelector(focus)?.focus();
}
function update() {
  const ed = S.pedit, dr = $('.ep-drawer'); if (!ed || !dr) return;
  const P = calc();
  $('[data-pv]', dr).innerHTML = localHtml(pvHtml(P));
  $('[data-foot]', dr).innerHTML = localHtml(footHtml(P));
  const shown = [...shownFaults(P), ...ed.faults.filter(f => !P.faults.some(x => x.field === f.field))], by = {};
  for (const f of shown) (by[GRP(f.field)] ??= []).push(f);
  $$('.ep-fault', dr).forEach(el => { const fs = by[el.dataset.fault] ?? []; el.textContent = fs.map(faultLine).join('. '); el.closest('.ep-f')?.classList.toggle('bad', !!fs.length); });
  $$('.ep-fault[data-fault="type"]', dr).forEach(el => { el.textContent = ''; });
  const w = $('[data-srcwarn]', dr); if (w) w.hidden = !P.srcChanged;
  $$('[data-k]', dr).forEach(el => el.removeAttribute('aria-invalid'));
  for (const g of Object.keys(by)) $$(`[data-grp="${g}"] .ep-in`, dr).forEach(el => el.setAttribute('aria-invalid', 'true'));
  fillCharts();
}
function close({ force = false } = {}) {
  const ed = S.pedit; if (!ed || ed.sending) return;
  if (!force && dirty() && !ed.confirm) { ed.confirm = true; update(); $('[data-act="pedit:keep"]')?.focus(); live('Throw away your changes? Choose Keep editing or Discard.'); return; }
  const from = ed.from; S.pedit = null; root()?.remove();
  for (const c of document.body.children) c.inert = false;
  (from?.isConnected ? from : null)?.focus?.(); refreshLineCard();
}
export const endEdit = () => close({ force: true });

// One control sets one key of the draft. The proof field a key belongs to is "touched": its fault shows only after that.
const TOUCH = { family: 'target', cmp: 'target', number: 'target', unit: 'target', measure: 'measure', win: 'window', wcount: 'window', wunit: 'window', wreason: 'window',
  rk: 'trigger', every: 'trigger', eunit: 'trigger', at: 'trigger', day: 'trigger', event: 'trigger', line: 'trigger', stype: 'source', readOn: 'readOn' };
export function setField(k, v) {
  const ed = S.pedit; if (!ed) return;
  const d = ed.draft;
  if (k === 'win') d.win = v === 'on';
  else if (k === 'rk') { if (v === 'event') d.trig = 'event'; else { d.trig = 'clock'; d.clock = v; } }
  else if (k === 'family') { d.family = v; if (v !== 'yes' && !FAMILY[v].includes(d.unit)) d.unit = FAMILY[v][0]; }
  else if (k === 'stype') {
    const old = d.source, s = { type: v };
    for (const f of SOURCE_FIELDS(v)) s[f] = old[f] ?? (f === 'select' ? (v === 'command' ? 'number' : 'field:value') : '');
    if (v === 'judged-text') { s.evidence = old.evidence ?? []; delete s.select; }
    d.source = s; if (SOURCES[v].local && d.readOn === 'anywhere') d.readOn = 'engine Mac';
  } else if (k.startsWith('s.')) d.source = { ...d.source, [k.slice(2)]: v };
  else d[k] = v;
  const g = TOUCH[k] ?? (k.startsWith('s.') ? 'source' : null);
  if (g) ed.touched.add(g);
  ed.msg = ''; ed.faults = [];
  update();
}
const STRUCT = new Set(['family', 'win', 'rk', 'stype']);

// The engine's answer laid on the line at once: its proof, its state and its check-ins and edits (typedView), in the list and the read.
function applySaved(of, n, r) {
  const { line: _l, key: _k, ...tp } = r;
  const lay = l => (l.line === n ? { ...l, proof: tp.proof, typedProof: tp, state: tp.state === 'met' ? 'met' : l.state === 'met' ? 'wait' : l.state } : l);
  S.tickets = S.tickets?.map(t => (t.id === of && Array.isArray(t.lines) ? { ...t, lines: t.lines.map(lay) } : t)) ?? S.tickets;
  if (Array.isArray(S.detail?.[of]?.lines)) S.detail[of] = { ...S.detail[of], lines: S.detail[of].lines.map(lay) };
}
const redrawAll = () => { derive(); invalidate(); refreshLineCard(); afterDraw(refreshLineCard); };
// Saves the draft through the engine's edit route. Returns true when the engine took it.
export async function saveEdit() {
  const ed = S.pedit; if (!ed || ed.sending) return false;
  ed.attempted = true; ed.msg = ''; ed.faults = [];
  const P = calc();
  if (P.faults.length) { ed.msg = `Could not save: the engine would name ${P.faults.length} fault${P.faults.length === 1 ? '' : 's'}.`; update(); const g = GRP(P.faults[0].field); $(`[data-grp="${g}"] .ep-in, [data-grp="${g}"] input`)?.focus(); live(ed.msg); return false; }
  ed.sending = true; update();
  try {
    const r = await post(`tickets/${enc(ed.of)}/lines/${ed.n}/proof`, { proof: nextProof(), by: 'owner' }, 'PUT');
    if (S.pedit !== ed) return false;
    ed.sending = false; applySaved(ed.of, ed.n, r); close({ force: true }); redrawAll(); keepLineCard();
    freshen([ed.of], { force: true }).then(redrawAll, () => {});
    return true;
  } catch (err) {
    if (S.pedit !== ed) return false;
    ed.sending = false;
    if (err.status === 400 || err.status === 403) {
      const by = faultsOf(err), all = Object.entries(by).flatMap(([f, xs]) => xs.map(x => ({ field: x.sub ? `${f}.${x.sub}` : f, reason: x.reason })));
      ed.faults = all.filter(f => f.field !== 'save'); ed.msg = by.save?.length ? by.save.map(x => x.reason).join('; ') : 'Could not save: the engine refused the edit.';
    } else ed.msg = err.status === 404 || err.status === 405 ? 'Could not save: this engine cannot edit a proof yet.' : `Could not save: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.`;
    update(); live(ed.msg);
    return false;
  }
}

// Check now: POST /api/tickets/:id/lines/:line/check. The engine answers at once. 200 { read, proof }: code read the proof there and then (its
// manual check-in is the last of proof.checkIns). 202: it stored the press and a read follows, so the line's `next` is `running` (manual)
// and its press record, not this window, says the check runs: a reload or a second window shows the same. Until the result lands the card
// says the check runs and Check now is off; the ticket is read again every READ_POLL_MS (at most `wait`, CHECK_WAIT_MS) and the card shows
// the new reading, or the real reason the source could not be read, with no reload. A slow read is never "engine away": a read that
// outlasts `wait` is shown by the next normal read. 409 is the engine's refusal (met, locked, closed, paused), said in its words. An engine
// without the route (404 "no route", or 405) cannot check on demand yet.
const OLD_ENGINE = 'This engine cannot check a proof on demand yet.';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pending = (of, n) => { const c = recOf(of, n)?.typedProof ?? {}, x = c.next ?? recOf(of, n)?.next; return x?.kind === 'running' && x.manual === true; };
// Reads the ticket again until the pressed check has left the line, or `wait` has passed.
async function watchCheck(of, n, wait) {
  const k = `${of}:${n}`, end = Date.now() + wait;
  S.pcheck[k] = { busy: true, since: S.pcheck[k]?.since ?? Date.now() }; refreshLineCard();
  try {
    while (pending(of, n) && Date.now() < end) {
      await sleep(READ_POLL_MS);
      await freshen([of], { force: true }).catch(() => {});
      redrawAll();
    }
  } finally { delete S.pcheck[k]; redrawAll(); keepLineCard(); }
}
export async function checkNow(of, n, wait = CHECK_WAIT_MS) {
  const k = `${of}:${n}`;
  if (!of || !Number.isInteger(n) || S.pcheck[k]?.busy) return false;
  S.pcheck[k] = { busy: true, since: Date.now() }; refreshLineCard();
  try {
    const r = await post(`tickets/${enc(of)}/lines/${n}/check`, {});
    if (r?.proof) applySaved(of, n, r.proof);
    redrawAll(); keepLineCard();
    if (pending(of, n)) { await watchCheck(of, n, wait); return true; }
    delete S.pcheck[k];
    freshen([of], { force: true }).then(redrawAll, () => {});
    return true;
  } catch (err) {
    const old = err.status === 405 || (err.status === 404 && /^no route$/i.test(err.message ?? ''));
    S.pcheck[k] = { msg: old ? OLD_ENGINE : `Could not check: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.` };
    refreshLineCard();
    return false;
  }
}
register('pcheck', ({ e, el }) => {
  e.preventDefault();
  const box = el.closest('.oc-lt');
  return checkNow(box?.dataset.of, +box?.dataset.n);
});

// A card opened (or a window loaded) while a pressed check runs: the engine's press record says so, so this window watches it too.
const resume = ids => { for (const of of ids) for (const l of S.tickets?.find(t => t.id === of)?.lines ?? S.detail?.[of]?.lines ?? []) if (pending(of, l.line) && !S.pcheck[`${of}:${l.line}`]?.busy) watchCheck(of, l.line, CHECK_WAIT_MS); };
useDetailReader(ids => freshen(ids).then(changed => { if (changed) { refreshLineCard(); afterDraw(refreshLineCard); } resume(ids); }, () => {}));
register('pedit', ({ e, args, el, data }) => {
  e.preventDefault();
  const what = args[0], ed = S.pedit;
  if (what === 'open') { const box = el.closest('.oc-lt'); return openEdit(box?.dataset.of, +box?.dataset.n); }
  if (!ed) return false;
  if (what === 'close') return close();
  if (what === 'keep') { ed.confirm = false; update(); return $('[data-act="pedit:save"]')?.focus(); }
  if (what === 'discard') return close({ force: true });
  if (what === 'save') return saveEdit();
  if (what === 'reset') { ed.draft = draftOf(ed.stored.proof, ed.now); ed.touched = new Set(); ed.attempted = false; ed.msg = ''; ed.faults = []; ed.confirm = false; redraw(); return live('Your changes are undone.'); }
  if (what === 'src') { ed.srcOpen = !ed.srcOpen; return redraw(); }
  if (what === 'copy') { navigator.clipboard?.writeText(data.t ?? el.dataset.t).catch(() => {}); return live('Copied the suggested title.'); }
  if (what === 'preset') {
    const set = PRESETS.find(x => x.id === el.dataset.id)?.set ?? {};
    Object.assign(ed.draft, set); ed.touched.add('target'); if (set.win) ed.touched.add('window');
    if (set.family && set.family !== 'yes' && !ed.draft.measure) ed.draft.measure = 'items';
    return redraw();
  }
  return false;
});
const inDrawer = e => (S.pedit ? e.target?.closest?.('#pedrawer [data-k]') : null);
on('input', e => { const el = inDrawer(e); if (!el || el.type === 'radio' || el.tagName === 'SELECT') return; setField(el.dataset.k, el.value); });
on('change', e => {
  const el = inDrawer(e); if (!el || (el.type === 'radio' && !el.checked)) return;
  const k = el.dataset.k; setField(k, el.value);
  if (STRUCT.has(k)) redraw(`[data-k="${k}"]:checked, select[data-k="${k}"]`);
});
on('keydown', e => {
  if (!S.pedit) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (S.pedit.confirm) { S.pedit.confirm = false; update(); } else close(); }
  else if (e.key === 'Enter' && e.target.matches?.('#pedrawer input.ep-in') && e.target.type !== 'radio') { e.preventDefault(); saveEdit(); }
}, { capture: true });

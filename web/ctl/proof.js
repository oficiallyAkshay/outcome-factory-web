// The proof editor of the line card: Edit opens the line's typed proof as a draft in its card (card/proof-form.js),
// its target, window and trigger each picked from a fixed list (the source stays read only); Save sends it through the engine's edit route, PUT /api/tickets/:id/lines/:line/proof
// { proof, by } (the person using the app, so a looser target or window is their own edit). A refused save shows the engine's
// named fault beside its field and keeps the draft. A saved one lays the engine's answer (the line recounted from its check-ins) on the
// line at once, so the card shows the new count, and met when the edit closes the line; then the ticket is read again.
// The edit lives in S.pedit = { of, n, was, draft, faults, msg, sending, others }.
import { S, invalidate, afterDraw } from '../core/store.js';
import { post } from '../core/api.js';
import { register, on } from '../core/dispatch.js';
import { derive } from '../core/model.js';
import { useLineEditor, useDetailReader, refreshLineCard, lineBox, keepLineCard } from '../card/hover.js';
import { draftOf, proofFrom, faultsOf } from '../model/proof-edit.js';
import { proofFormHtml, ownWords } from '../card/proof-form.js';
import { plain } from '../model/outcomes.js';
import { cap } from '../model/words.js';
import { freshen } from './fresh.js';
import { CHECK_WAIT_MS } from '../core/timing.js';

const enc = encodeURIComponent;
const recOf = (of, n) => (S.tickets?.find(t => t.id === of)?.lines ?? S.detail?.[of]?.lines ?? []).find(l => l.line === n) ?? null;
// Opens the editor on line n of outcome `of`. false when the line has no typed proof.
export function openEdit(of, n, now = Date.now()) {
  const r = recOf(of, n), was = r?.typedProof?.proof ?? r?.proof;
  if (!was || typeof was !== 'object') return false;
  const lines = S.tickets?.find(t => t.id === of)?.lines ?? [];
  S.pedit = { of, n, was, draft: draftOf(was, now), faults: {}, msg: null, sending: false,
    others: lines.filter(l => l.line !== n && l.key && l.proof).map(l => ({ key: l.key, text: cap(plain(l.text)) })) };
  refreshLineCard();
  return true;
}
export function endEdit() { S.pedit = null; refreshLineCard(); }

// The draft key a control sets, and the proof field it belongs to (its fault goes when it is edited).
const TOP = { kind: 'target', comparison: 'target', number: 'target', unit: 'target', win: 'window', count: 'window', wunit: 'window', reason: 'window',
  trig: 'trigger', clock: 'trigger', at: 'trigger', day: 'trigger', every: 'trigger', eunit: 'trigger', event: 'trigger', line: 'trigger' };
export const fieldOf = key => TOP[key] ?? null;
// Sets one choice of the draft. A choice that changes the form's shape (a switch, a list) draws the card again; a typed value does not
// (the focus stays in its box) and only the "your own edit" words follow it.
export function setField(key, value, { redraw = true } = {}) {
  const ed = S.pedit; if (!ed) return;
  const d = ed.draft, f = fieldOf(key);
  if (!f) return;
  if (key === 'win') d.win = value === 'on'; else d[key] = value;
  if (ed.faults[f]) { delete ed.faults[f]; if (!redraw) clearFault(f); }
  if (redraw) return drawKeepingFocus();
  const own = ownWords(ed, Date.now()), box = lineBox();
  for (const k of ['target', 'window']) { const el = box?.querySelector(`[data-own="${k}"]`); if (el) { el.textContent = own[k] ?? ''; el.hidden = !own[k]; } }
}
const clearFault = f => {
  const el = lineBox()?.querySelector(`[data-fld="${f}"]`); if (!el) return;
  el.classList.remove('bad'); el.querySelectorAll('.pe-fault').forEach(x => x.remove()); el.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
};
function drawKeepingFocus() {
  const key = document.activeElement?.closest?.('.oc-lt') ? document.activeElement.dataset?.pe ?? null : null;
  refreshLineCard();
  if (key) lineBox()?.querySelector(`[data-pe="${key}"]`)?.focus?.();
}

// The engine's answer laid on the line at once: its proof, its state and its check-ins and edits (typedView), in the list and the read.
function applySaved(of, n, r) {
  const { line: _l, key: _k, ...tp } = r;
  const lay = l => (l.line === n ? { ...l, proof: tp.proof, typedProof: tp, state: tp.state === 'met' ? 'met' : l.state === 'met' ? 'wait' : l.state } : l);
  S.tickets = S.tickets?.map(t => (t.id === of && Array.isArray(t.lines) ? { ...t, lines: t.lines.map(lay) } : t)) ?? S.tickets;
  if (Array.isArray(S.detail?.[of]?.lines)) S.detail[of] = { ...S.detail[of], lines: S.detail[of].lines.map(lay) };
}
const redrawAll = () => { derive(); invalidate(); refreshLineCard(); afterDraw(refreshLineCard); };
// Saves the draft through the engine's edit route. Returns true when the engine took it.
export async function saveEdit(now = Date.now()) {
  const ed = S.pedit; if (!ed || ed.sending) return false;
  ed.sending = true; ed.msg = null; drawKeepingFocus();
  try {
    const r = await post(`tickets/${enc(ed.of)}/lines/${ed.n}/proof`, { proof: proofFrom(ed.draft, now), by: 'owner' }, 'PUT');
    if (S.pedit === ed) S.pedit = null;
    applySaved(ed.of, ed.n, r); redrawAll(); keepLineCard();
    freshen([ed.of], { force: true }).then(redrawAll, () => {});
    return true;
  } catch (err) {
    if (S.pedit !== ed) return false;
    ed.sending = false;
    if (err.status === 400 || err.status === 403) ed.faults = faultsOf(err);
    else ed.msg = err.status === 404 || err.status === 405 ? 'Could not save: this engine cannot edit a proof yet.' : `Could not save: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.`;
    drawKeepingFocus();
    return false;
  }
}

// Check now: POST /api/tickets/:id/lines/:line/check. The engine reads an unmet, unlocked proof once, as
// a manual check-in that never counts for or against the target, moves no schedule and files nothing. It answers { read, proof }:
// 200 when code read it at once (its manual check-in is the last of proof.checkIns: the new cell, labelled manual), 202 when a proof
// check run reads it (its next check is `running`, so the button says Checking… until the run's check-in arrives on the next read); 409 is its refusal (met, locked, closed,
// paused), said in its words. An engine without the route (404 "no route", or 405) cannot check on demand yet.
// A check the engine never answers ends after `wait` (CHECK_WAIT_MS: past the engine's own limit on a command read), so the button is
// never stuck at Checking…; an answer after that is shown by the next read.
const OLD_ENGINE = 'This engine cannot check a proof on demand yet.';
export async function checkNow(of, n, wait = CHECK_WAIT_MS) {
  const k = `${of}:${n}`;
  if (!of || !Number.isInteger(n) || S.pcheck[k]?.busy) return false;
  S.pcheck[k] = { busy: true, since: Date.now() }; refreshLineCard();
  let timer;
  try {
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the engine did not answer')), wait); });
    const r = await Promise.race([post(`tickets/${enc(of)}/lines/${n}/check`, {}), late]);
    delete S.pcheck[k];
    if (r?.proof) applySaved(of, n, r.proof);
    redrawAll(); keepLineCard();
    freshen([of], { force: true }).then(redrawAll, () => {});
    return true;
  } catch (err) {
    const old = err.status === 405 || (err.status === 404 && /^no route$/i.test(err.message ?? ''));
    S.pcheck[k] = { msg: old ? OLD_ENGINE : `Could not check: ${String(err.message ?? err).replace(/[.\s]+$/, '')}.` };
    refreshLineCard();
    return false;
  } finally { clearTimeout(timer); }
}
register('pcheck', ({ e, el }) => {
  e.preventDefault();
  const box = el.closest('.oc-lt');
  return checkNow(box?.dataset.of, +box?.dataset.n);
});

useDetailReader(ids => freshen(ids).then(changed => { if (changed) { refreshLineCard(); afterDraw(refreshLineCard); } }, () => {}));
useLineEditor({ at: () => (S.pedit ? { of: S.pedit.of, n: S.pedit.n } : null), html: l => proofFormHtml(l, S.pedit, Date.now()), end: () => { S.pedit = null; } });
register('pedit', ({ e, args, el, data }) => {
  e.preventDefault();
  const box = el.closest('.oc-lt'), what = args[0];
  if (what === 'open') return openEdit(box?.dataset.of, +box?.dataset.n);
  if (what === 'cancel') return endEdit();
  if (what === 'save') return saveEdit();
  if (what === 'set') return setField(data.k, data.v);
  return false;
});
const peOf = e => (e.target?.closest?.('.oc-lt.editing') ? e.target.closest('[data-pe]') : null);
on('input', e => { const el = peOf(e); if (el && el.tagName !== 'SELECT') setField(el.dataset.pe, el.value, { redraw: false }); });
on('change', e => { const el = peOf(e); if (el?.tagName === 'SELECT') setField(el.dataset.pe, el.value); });
on('keydown', e => { if (e.key === 'Enter' && !e.metaKey && peOf(e)?.tagName === 'INPUT') { e.preventDefault(); saveEdit(); } });

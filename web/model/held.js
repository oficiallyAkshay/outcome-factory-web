// The held board: the rows of the last full read, with each `ticket` message of the stream applied on top.
// An engine with its `changes` memory change on sends a `ticket` message for each row of the full list that moved, so a window that
// applies them holds the full list. Pure: no state, no DOM.

import { mergeFresh } from './tickets.js';

// The lowest engine API that can send moved rows: an older engine sends a raw row and a `board` signal, and the window reads in full.
export const HELD_API = '0.13.0';
const parts = v => String(v ?? '').split('.').map(n => Number.parseInt(n, 10) || 0);
export function canHold(engine) {
  if (!engine?.api) return false; // no version route, or one that names no API: an older engine
  const [a, b] = [parts(engine.api), parts(HELD_API)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

// A moved row: a ticket row of the list's shape (an id and a stage). Anything else is no row to apply.
export const isRow = d => !!d && typeof d === 'object' && typeof d.id === 'string' && typeof d.stage === 'string';

// The held rows with one moved row applied: the row of that ticket is replaced, or added at the end when the board had none.
export function applyRow(rows, row) {
  const i = rows.findIndex(t => t.id === row.id);
  if (i < 0) return [...rows, row];
  const out = rows.slice(); out[i] = row; return out;
}

// The rows that differ between the held board and a full read, by id: a row only one side has, or one whose fields differ. A short
// row of the full read (a closed ticket sent without its text) is compared on the fields it carries.
// Equal fields: texts and numbers are compared as they are (a ticket's text is never copied into a new string to be compared); only a list or an object is compared by its JSON.
const same = (a, b) => a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
export function differing(held, full) {
  const by = new Map(held.map(t => [t.id, t])), seen = new Set(), ids = [];
  for (const f of full) {
    seen.add(f.id);
    const h = by.get(f.id);
    if (!h) { ids.push(f.id); continue; }
    const keys = f.short ? Object.keys(f).filter(k => k !== 'short') : [...new Set([...Object.keys(h), ...Object.keys(f)])];
    if (keys.some(k => !same(h[k], f[k]))) ids.push(f.id);
  }
  for (const h of held) if (!seen.has(h.id)) ids.push(h.id);
  return ids;
}

// The held board's state: the rows of the last full read with each moved row applied, and its tally against the full reads. A full
// read is compared only when the board was whole as it began and took no row while it ran, and only then does it become the held
// board: a row that came during the read may be newer than the read or older, so the board waits for the next full read (a gap).
export function heldBoard() {
  let rows = null, seq = 0;
  const tally = { changes: 0, checks: 0, differences: 0, first: null };
  return {
    tally,
    get rows() { return rows; },
    whole: () => rows !== null,
    // A row that comes while the board is gapped is not applied, but it still counts as a row that came: a read already running may not hold it.
    apply(row) { if (!isRow(row)) return false; seq++; if (rows === null) return false; rows = applyRow(rows, row); tally.changes++; return true; },
    // Tickets read on their own (`details`, by id) put right each held row they are newer than. A full read cut from an older list holds such a
    // row, and the engine sends it no more: each rebuild put the old stage back, and a question came and went (2026-12-31).
    newer(details) {
      const old = (rows ?? []).filter(t => details[t.id]?.updated > t.updated);
      for (const t of mergeFresh(old, details)) { rows = applyRow(rows, t); seq++; }
      return old.length > 0;
    },
    // A gap also counts as a change of the board: a read that began before it is not the held board.
    gap() { rows = null; seq++; },
    begin: () => seq,
    // The ids that differ, or null when no comparison ran; `hold` false keeps no board (an older engine).
    full(list, began, hold = true) {
      const quiet = began === seq;
      let ids = null;
      if (rows !== null && quiet) {
        ids = differing(rows, list); tally.checks++; tally.differences += ids.length;
        if (ids.length && !tally.first) tally.first = { check: tally.checks, changes: tally.changes, ids: ids.slice(0, 20) };
      }
      rows = hold && quiet ? list : null;
      return ids;
    },
  };
}

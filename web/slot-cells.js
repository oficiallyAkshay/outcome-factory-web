// The header's cell strip, a plain helper until the home page shows where each session runs: one square for each cell a run can
// take, local cells first, then the cells on the other machine (the engine's remote slots). A filled square holds a run; the list
// under the strip (on hover or focus) names each cell's ticket and the step that runs now. The engine's GET /api/cells gives the
// data; an engine without that route, or without remote slots, shows no strip and the slots count beside it stays as it is.
// Each machine's meters (GET /api/meters: this machine, and `remote` when the engine has a source for the other one) are one
// line under its heading in the list. A cell that holds a run shows its ticket's state mark, the same cell as that ticket on the
// outcome cards (model/card.js ticketCell, drawn by ui/cells.js cellHtml): running, CI, a question and the other states. The strip is
// drawn again on each draw of the top bar, so a mark follows its card as the board changes.
// With a burst block the route also gives the Railway cells that are up or starting (burstCells); they are a third group, Railway,
// shown only while there is one. Its squares run busy first, then free, then starting (a starting square looks like a free one, and
// its hover says Starting); its total is the Railway limit (limits.burst) while a burst is open, so the strip adds up to the header.
import { optional } from './core/api.js';
import { viewModel } from './core/vm.js';
import { ticketCell } from './model/card.js';
import { cellWord } from './model/cells.js';
import { asleep } from './core/store.js';
import { cellHtml, syncTracesSoon } from './ui/cells.js';

const ago = (since, now) => {
  const t = typeof since === 'number' ? since : Date.parse(since ?? '');
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

// One machine's meters as a line, or '' when they are not read: "Processor 40% · load 3.2 of 10 cores · memory 37% free".
export function meterLine(m) {
  if (!m || m.error || m.reading || !m.host?.cores || !m.memory?.total) return '';
  const pct = Math.round((m.memory.free / m.memory.total) * 100);
  return [m.cpu?.busy == null ? '' : `Processor ${m.cpu.busy}%`, m.load?.one == null ? '' : `load ${Math.round(m.load.one * 10) / 10} of ${m.host.cores} cores`, `memory ${pct}% free`].filter(Boolean).join(' · ');
}

// The strip as data: null when there is nothing to tell apart (no remote cells), else
// { groups: [{ id, name, used, total, held, meter, cells: [{ label, state: 'free' | 'busy' | 'held' | 'starting', line, mark? }] }] }.
// A remote cell is 'held' when it is free and the engine places no run there now (its last job was not taken).
// cellFor(ticket id) is the cell letter of that ticket on its card (model/cells.js); a busy cell takes it as its mark, or 'r' (a run) when the
// board does not hold the ticket. A Railway cell that is not up yet is 'starting'.
export function cellRows(data, now = Date.now(), meters = null, cellFor = null) {
  const each = Number.isInteger(data?.limits?.['local']); // one count for each machine, no total
  if (!data || !Array.isArray(data.remote) || (!data.remote.length && !each)) return null;
  const held = Number(data.remoteDownUntil ?? 0) > now;
  const group = (id, name, list, mark, meter, wait = () => null) => {
    const cells = (list ?? []).map((c, i) => {
      const label = `${name} ${i + 1}`;
      if (!c) return wait(i) ? { label, state: 'starting', line: wait(i) } : mark ? { label, state: 'held', line: 'Free, but the other machine took no job: no run goes there for now' } : { label, state: 'free', line: 'Free' };
      const title = String(c.title ?? ''), what = [c.ticket, title.length > 48 ? `${title.slice(0, 47).trimEnd()}…` : title].filter(Boolean).join(' ');
      // The step is the last part of its id (build/make is the step make of the build job).
      return { label, state: 'busy', mark: (c.ticket && cellFor?.(c.ticket)) || 'r', line: [what || 'A run', c.step ? `step ${String(c.step).split('/').pop()}` : 'between steps', ago(c.since, now)].filter(Boolean).join(' · ') };
    });
    return { id, name, used: cells.filter(c => c.state === 'busy').length, total: cells.length, held: !!mark, meter: meterLine(meter), cells };
  };
  const rail = Array.isArray(data.burstCells) ? data.burstCells.filter(Boolean) : [];
  const limit = data.burst && Number.isInteger(data.limits?.burst) ? data.limits.burst : 0;
  // Busy cells first, then the free ones (padded up to the limit), then the starting ones.
  const rank = c => (c.state !== 'up' ? 2 : c.run ? 0 : 1);
  const slots = [...rail].sort((a, b) => rank(a) - rank(b));
  const free = slots.findIndex(c => rank(c) > 0), pad = Math.max(0, limit - slots.length);
  slots.splice(free < 0 ? slots.length : free, 0, ...Array.from({ length: pad }, () => ({ state: 'up', run: null })));
  const groups = [group('local', each ? 'This Mac' : 'Local', data['local'], false, meters), group('remote', each ? 'Production Mac' : 'Remote', data.remote, held, meters?.remote),
    ...(slots.length ? [group('burst', 'Railway', slots.map(c => c.run ?? null), false, null, i => (slots[i].state === 'up' ? null : 'Starting'))] : [])];
  // The engine's own sentence for each free slot (data.free: { kind, code, why }, in slot order for each kind) replaces the plain "Free"; an engine
  // that sends none leaves the strip as it was. The app writes no reason of its own.
  const freeWhy = Array.isArray(data.free) ? data.free.filter(e => e && typeof e.why === 'string' && e.why) : [];
  for (const g of groups) {
    const mine = freeWhy.filter(e => (e.kind ?? e.slot) === g.id);
    for (const c of g.cells) if ((c.state === 'free' || c.state === 'held') && mine.length) c.line = mine.shift().why;
  }
  // The ready tickets that do not run, each with the engine's sentence (data.waiting: { ticket, title, code, why }).
  const waiting = (Array.isArray(data.waiting) ? data.waiting : []).filter(w => w?.ticket && typeof w.why === 'string' && w.why).map(w => ({ ticket: w.ticket, title: String(w.title ?? ''), why: w.why }));
  return { groups, ...(waiting.length ? { waiting } : {}) };
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
// One square: a busy cell is the page's one cell with its ticket's letter; a free or held cell is the strip's own well.
const square = c => {
  if (c.state !== 'busy') return el('i', `tb-cell ${c.state}`);
  const box = document.createElement('span'); box.innerHTML = cellHtml(c.mark, { label: cellWord(c.mark), cls: 'tb-cell busy' });
  return box.firstChild;
};

export function drawCells(host, rows) {
  host.hidden = !rows;
  host.replaceChildren();
  if (!rows) return;
  const list = el('div', 'tb-cells-pop');
  for (const g of rows.groups) {
    const part = el('span', `tb-cells-g${g.held ? ' held' : ''}`);
    part.append(el('span', 'tb-cells-n', g.name));
    for (const c of g.cells) { const sq = square(c); sq.title = `${c.label}: ${c.mark ? `${cellWord(c.mark)} · ` : ''}${c.line}`; part.append(sq); }
    part.append(el('span', 'tb-cells-c', `${g.used}/${g.total}`));
    host.append(part);
    list.append(el('div', 'tb-cells-h', `${g.name}: ${g.used} of ${g.total} in use`));
    if (g.meter) list.append(el('div', 'tb-cells-m', g.meter));
    for (const c of g.cells) { const row = el('div', `tb-cells-r ${c.state}`); row.append(square(c), el('b', '', c.label), el('span', '', c.line)); list.append(row); }
  }
  if (rows.waiting?.length) {
    list.append(el('div', 'tb-cells-h', `Waiting: ${rows.waiting.length}`));
    for (const w of rows.waiting) {
      const row = el('a', 'tb-cells-r tb-cells-w'); row.href = `#/ticket/${encodeURIComponent(w.ticket)}`;
      row.append(el('b', '', w.ticket), el('span', '', [w.title, w.why].filter(Boolean).join(' · '))); list.append(row);
    }
  }
  host.append(list);
  syncTracesSoon(host.ownerDocument);
}

// The last read of the cells route and its meters, and what the strip shows now (so an unchanged strip is not drawn again).
let last = null, shown = null, strip = null, onRead = null;
// The other place that shows the cells (Settings > Capacity, ctl/setup.js) is told of each read, so its row follows the strip.
export const watchCells = fn => { onRead = fn; };
const cardCell = () => { const vm = viewModel(); return id => ticketCell(id, vm.outById, vm.ctx); };
// Draw the strip from the last read with the board as it is now; the top bar's draw calls it, so a busy cell's mark follows its card.
export function refreshCells() {
  if (!strip || !last) return;
  const rows = cellRows(last.cells, Date.now(), last.meters, cardCell()), key = JSON.stringify(rows);
  if (key !== shown) { shown = key; drawCells(strip, rows); }
}

// Read the cells and the meters now and draw the strip; gives the cells read (null from an engine without the route). Settings > Capacity
// reads its Cells row through it, so a save there redraws the strip at once.
export async function readCells() {
  const [cells, meters] = await Promise.all([optional('cells'), optional('meters').catch(() => null)]);
  last = { cells, meters }; refreshCells(); onRead?.(cells);
  return cells;
}

export function startCells(host = globalThis.document?.getElementById('cells'), every = 5000) {
  if (!host) return;
  host.tabIndex = 0; strip = host;
  const doc = host.ownerDocument, napping = () => doc?.visibilityState === 'hidden' || asleep(); // a hidden or sleeping window reads nothing
  const tick = () => { if (!napping()) readCells().catch(() => { /* the next read tries again */ }); };
  tick();
  const timer = setInterval(tick, every);
  doc?.addEventListener?.('visibilitychange', tick); // it reads once when it wakes
  return timer;
}

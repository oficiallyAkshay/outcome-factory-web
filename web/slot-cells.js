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
import { meters, metersReading } from './model/meters.js';
import { footMeter, footLimit } from './views/meters.js';
import { viewModel } from './core/vm.js';
import { localTimes } from './model/local-time.js';
import { ticketCell, ticketNow, stepName } from './model/card.js';
import { FAR } from './model/agent-act.js';
import { cellWord } from './model/cells.js';
import { clock, duration } from './model/words.js';
import { S, asleep } from './core/store.js';
import { localSet } from './model/home-data.js';
import { cellHtml, syncTracesSoon } from './ui/cells.js';
import { morph } from './core/morph.js';
import { reduced } from './ui/motion.js';

const ago = (since, now) => {
  const t = typeof since === 'number' ? since : Date.parse(since ?? '');
  if (!Number.isFinite(t)) return '';
  return duration(Math.max(0, now - t));
};

// One machine's meters as a line, or '' when they are not read: "Processor 40% · load 3.2 of 10 cores · memory 37% free".
export function meterLine(m) {
  if (!m || m.error || m.reading || !m.host?.cores || !m.memory?.total) return '';
  const pct = Math.round((m.memory.free / m.memory.total) * 100);
  return [m.cpu?.busy == null ? '' : `Processor ${m.cpu.busy}%`, m.load?.one == null ? '' : `load ${Math.round(m.load.one * 10) / 10} of ${m.host.cores} cores`, `memory ${pct}% free`].filter(Boolean).join(' · ');
}

// A busy cell's letter. The engine says the cell holds a run, and the page's copy of the ticket can be older than that (after an engine restart,
// or while the engine answers slowly). So a letter that says no run is there (not started, failed, done; waiting too, while a step runs) gives
// way to running: a cell in use never looks free. A question, an answer being read and a wait on GitHub stay.
const busyMark = (c, cellFor) => { const l = c.ticket ? cellFor?.(c.ticket) : null; return !l || 'nxd'.includes(l) || (l === 'p' && c.step) ? 'r' : l; };

// What a cell checks, when it makes no change: 'proof' (a proof's own check) or 'review' (the outcome review), from the step its run is on; else null.
// Its square shows that mark (the fingerprint or the infinity sign) in place of who works on it, in the running colour with the same light.
const CHECKS = { 'proof-check': 'proof', review: 'review' }, CHECK_WORD = { proof: 'Proof check', review: 'Outcome review' };
const checkOf = c => CHECKS[String(c?.step ?? '').split('/')[0]] ?? null;

// The strip as data: null when there is nothing to tell apart (no remote cells), else
// { groups: [{ id, name, used, total, held, meter, cells: [{ label, state: 'free' | 'busy' | 'held' | 'starting', line, ticket?, mark?, what?, info?, act? }] }] }.
// A remote cell is 'held' when it is free and the engine places no run there now (its last job was not taken).
// cellFor(ticket id) is the cell letter of that ticket on its card (model/cells.js); a busy cell takes it as its mark, or 'r' (a run) when the
// board does not hold the ticket. A Railway cell that is not up yet is 'starting'.
export function cellRows(data, now = Date.now(), meters = null, cellFor = null, nowFor = null, urgentIds = null) {
  const each = Number.isInteger(data?.limits?.['local']); // one count for each machine, no total
  if (!data || !Array.isArray(data.remote) || (!data.remote.length && !each)) return null;
  const held = Number(data.remoteDownUntil ?? 0) > now;
  const group = (id, name, list, mark, meter, wait = () => null) => {
    const cells = (list ?? []).map((c, i) => {
      const label = `${name} ${i + 1}`;
      if (!c) return wait(i) ? { label, state: 'starting', line: wait(i) } : mark ? { label, state: 'held', line: 'Free, but the other machine took no job: no run goes there for now' } : { label, state: 'free', line: 'Free' };
      const title = String(c.title ?? ''), cut = title.length > 48 ? `${title.slice(0, 47).trimEnd()}…` : title;
      // The board's words for the ticket count only while they are about the step the cell runs: an older copy would name the wrong worker.
      const n = c.ticket ? nowFor?.(c.ticket) : null, same = n && c.step && n.step === c.step ? n : null;
      const info = [c.step ? same?.label || stepName(c.step) : 'Between steps', ago(c.since, now), same?.who].filter(Boolean).join(' · ');
      const act = same?.act && same.act !== FAR ? same.act : null;
      const urgent = !!(c.ticket && urgentIds?.has(c.ticket)), check = checkOf(c), letter = check ? 'r' : busyMark(c, cellFor);
      return { label, state: 'busy', ...(urgent ? { urgent } : {}), ...(c.ticket ? { ticket: c.ticket } : {}), mark: letter, ...(check ? { check } : letter === 'r' && n?.holder ? { holder: n.holder } : {}), what: [c.ticket, title].filter(Boolean).join(' ') || 'A run', info,
        ...(act ? { act } : {}), line: [[c.ticket, cut].filter(Boolean).join(' ') || 'A run', info].join(' · ') };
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
  const groups = [group('local', 'Dev Mac', data['local'], false, meters), group('remote', 'Prod Mac', data.remote, held, meters?.remote),
    ...(slots.length ? [group('burst', 'Railway', slots.map(c => c.run ?? null), false, null, i => (slots[i].state === 'up' ? null : 'Starting'))] : [])];
  // The engine's own sentence for each free slot (data.free: { kind, code, why }, in slot order for each kind) replaces the plain "Free"; an engine
  // that sends none leaves the strip as it was. freeLine says the known ones in short words.
  const freeWhy = Array.isArray(data.free) ? data.free.filter(e => e && typeof e.why === 'string' && e.why) : [];
  for (const g of groups) {
    const mine = freeWhy.filter(e => (e.kind ?? e.slot) === g.id);
    for (const c of g.cells) if ((c.state === 'free' || c.state === 'held') && mine.length) c.line = freeLine(mine.shift(), data);
  }
  // The ready tickets that do not run, each with the engine's sentence (data.waiting: { ticket, title, code, why }).
  const waiting = (Array.isArray(data.waiting) ? data.waiting : []).filter(w => w?.ticket && typeof w.why === 'string' && w.why).map(w => ({ ticket: w.ticket, title: String(w.title ?? ''), why: w.why }));
  return { groups, ...(waiting.length ? { waiting } : {}) };
}

// A free slot's reason: the engine's own words, except for a machine that is too busy or paused.
// A full machine keeps the engine's words too, unless they are the long sentence of an older engine.
// A paused machine says until when and why: the engine's cause without its "[cell]" mark or a part said twice.
export function freeLine(e, data = {}) {
  if (e.code === 'over-load') return 'Paused: the machine is too busy';
  if (e.code !== 'machine-down' || !Number.isFinite(data.remoteDownUntil) || /^Full\b/.test(e.why)) return e.why;
  const parts = String(data.remoteDownReason ?? '').replace(/^\s*\[\w+\]\s*/, '').split(': ').filter(Boolean), cause = parts.filter((p, i) => !parts.slice(0, i).some(q => q.endsWith(p))).join(': ');
  return `Paused until ${clock(data.remoteDownUntil)}${/at capacity/.test(cause) ? ': the machine was full' : cause ? `: ${cause}` : ''}`;
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = localTimes(text); return n; };
// A row's words: the ticket on the first line; then the step, its time and who works on it (or what it waits for), and what it does now. Those wrap and are never cut.
const words = (what, info, act) => { const box = el('span', 'tb-cells-t'); if (what) box.append(el('span', 'tb-cells-what', what)); for (const t of [info, act]) if (t) box.append(el('span', 'tb-cells-info', t)); return box; };
// A busy cell's word: what it checks, or its ticket's state.
const markWord = c => CHECK_WORD[c.check] ?? cellWord(c.mark);
// One square: a busy cell is the page's one cell with its ticket's letter; a free or held cell is the strip's own well. An urgent fix is named on hover
// and in the list, never by a second ring round the light.
const square = c => {
  if (c.state !== 'busy') return el('i', `tb-cell ${c.state}`);
  const box = document.createElement('span'); box.innerHTML = cellHtml(c.mark, { label: markWord(c), cls: `tb-cell busy${c.check ? ` k-${c.check}` : ''}`, holder: c.holder });
  return box.firstChild;
};

// The slot a hovered or focused ticket cell on a card runs in stands out here and the other squares fade. A ticket with no slot now changes nothing.
let lit = null;
export function lightSlot(host, ticket = lit) {
  lit = ticket;
  const all = [...host.querySelectorAll('.tb-cells-g .tb-cell')], mine = all.filter(c => ticket && c.dataset.slotOf === ticket);
  for (const c of all) c.classList.toggle('lit', mine.includes(c));
  host.classList.toggle('finding', mine.length > 0);
  return mine.length;
}
// The ticket of the card cell under the pointer or the focus: a cell on a card, or a ticket's row on the card's step panel.
export const slotTicket = t => { const c = t?.closest?.('.oc-tk[data-tk], [data-tk-link]'); return c?.dataset.tk ?? c?.dataset.tkLink ?? null; };

// A square whose look changes (another logo, a mark, free to busy) dissolves into the new one: a copy of the old look fades out over the square while
// the new look fades in. Only opacity moves. A redraw that changes no look fades nothing, and reduced motion swaps at once.
const FADE = { duration: 220, easing: 'ease-in-out' };
const look = c => c.className.replace(/ (?:lit|urgent)\b/g, '');
const squares = host => [...host.querySelectorAll('.tb-cells-sq > .tb-cell:not(.was)')];
function dissolve(host, draw) {
  if (reduced.matches || !globalThis.Element?.prototype?.animate) return draw();
  const old = new Map(squares(host).map(c => [c, { look: look(c), copy: c.cloneNode(true) }]));
  draw();
  for (const c of squares(host)) {
    const o = old.get(c) ?? null;
    if (!o || o.look === look(c)) continue;
    const was = o.copy; was.classList.add('was'); was.removeAttribute('title'); was.removeAttribute('role'); was.removeAttribute('aria-label'); was.removeAttribute('data-slot-of'); was.setAttribute('aria-hidden', 'true');
    was.style.left = `${c.offsetLeft}px`; was.style.top = `${c.offsetTop}px`; c.parentNode.append(was);
    c.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
    was.animate([{ opacity: 1 }, { opacity: 0 }], { ...FADE, fill: 'forwards' }).finished.then(() => was.remove(), () => was.remove());
  }
}

// The strip is patched in place: a cell that stays keeps its node, so its light turns on through a redraw (a running time in the list changes
// the strip's data every minute for each run). The groups and the list have keys, so a third group leaves the others and the open list alone.
export function drawCells(host, rows) {
  host.hidden = !rows;
  if (!rows) return host.replaceChildren();
  const box = el('span');
  const figs = rows.figs ?? { machine: [], remote: [], limits: [] };
  if (rows.reading) box.append(el('span', 'tb-cells-rd', 'Reading…'));
  rows.groups.forEach((g, gi) => {
    // The meters have no other machine: the footer shows the one machine, unless a cell of the other one runs or is held.
    if (g.id === 'remote' && figs.one && !g.cells.some(c => c.state === 'busy' || c.state === 'held')) return;
    const part = el('span', `tb-cells-g${g.held ? ' held' : ''}`); part.dataset.key = `cells-${g.id}`;
    const list = el('div', 'tb-cells-pop'); list.dataset.key = `cells-list-${g.id}`; // each machine's list shows only its own cells
    const top = el('span', 'tb-cells-sq'); if (g.id === 'burst') top.setAttribute('style', `--half:${Math.ceil(g.cells.length / 2)}`);
    for (const c of g.cells) { const sq = square(c); sq.title = localTimes(`${c.label}: ${c.urgent ? 'Urgent fix · ' : ''}${c.mark ? `${markWord(c)} · ` : ''}${c.line}`); if (c.ticket) sq.dataset.slotOf = c.ticket; top.append(sq); }
    const low = el('span', 'tb-cells-lo'); low.append(el('span', 'tb-cells-n', `${g.name}${g.id === 'burst' ? '' : ':'}`));
    const raw = g.id === 'local' ? figs.machine : g.id === 'remote' ? figs.remote : null;
    const mine = raw && !raw.length ? [word('Not read')] : raw ?? [];
    if (mine.length) { const m = el('span', 'tb-cells-fig'); m.innerHTML = mine.join(''); low.append(m); }
    part.append(top, low);
    list.append(el('div', 'tb-cells-h', `${g.name}: ${g.used} of ${g.total} in use`));
    if (g.meter) list.append(el('div', 'tb-cells-m', g.meter));
    for (const c of g.cells) { const row = el('div', `tb-cells-r ${c.state}`); row.append(square(c), el('b', '', c.label), c.what ? words(c.what, [c.urgent ? 'Urgent fix' : '', c.info].filter(Boolean).join(' · '), c.act) : words('', c.line)); list.append(row); }
    if (gi === 0 && rows.waiting?.length) {
      list.append(el('div', 'tb-cells-h', `Waiting: ${rows.waiting.length}`));
      for (const w of rows.waiting) {
        const row = el('a', 'tb-cells-r tb-cells-w'); row.href = `#/ticket/${encodeURIComponent(w.ticket)}`;
        row.append(el('b', '', w.ticket), words(w.title, w.why)); list.append(row);
      }
    }
    part.append(list);
    box.append(part);
  });
  if (figs.limits.length) { const lim = el('span', 'tb-cells-lim'); lim.innerHTML = figs.limits.join(''); box.append(lim); }
  // How many squares share the width, in one row and with Railway's in two (app.css sizes a square from it, so the strip always fits the window).
  const count = f => rows.groups.reduce((a, g) => a + f(g), 0);
  host.style?.setProperty?.('--n', count(g => g.cells.length)); host.style?.setProperty?.('--n2', count(g => (g.id === 'burst' ? Math.ceil(g.cells.length / 2) : g.cells.length)));
  dissolve(host, () => morph(host, box.innerHTML));
  lightSlot(host);
  syncTracesSoon(host.ownerDocument);
}

// The last read of the cells route and its meters, and what the strip shows now (so an unchanged strip is not drawn again).
let last = null, shown = null, strip = null, onRead = null;
// The other place that shows the cells (Settings > Capacity, ctl/setup.js) is told of each read, so its row follows the strip.
export const watchCells = fn => { onRead = fn; };
// Which ticket the urgent fixes are: a cell that runs one is marked in the strip (there is no separate urgent meter).
const cardCell = () => { const vm = viewModel(), ug = vm.urgent; return [id => ticketCell(id, vm.outById, vm.ctx), id => ticketNow(id, vm.outById), ug ? new Set(ug.fixes.map(f => f.id)) : null]; };
// The figures of the footer. A hot machine has no flame: the figures that drive its heat (load over one per core, memory 85% used or more; the
// load when neither stands out) turn into red pills, and their hover card adds the heat (how long, the slots, what waits).
// A machine that has no figure yet says so in one word: Reading… before the first read, Not read when its read failed (every figure of it is unread).
const word = w => `<span class="fm faint"><b>${w}</b></span>`;
const figsOf = m => {
  const l = m ? meters(m) : metersReading(true), out = { machine: [], remote: [], limits: [], one: !!m && !m.remote };
  for (const [g, raw] of [['machine', m], ['remote', m?.remote]]) {
    const items = l.filter(x => x.group === g), heat = items.find(x => /thermal$/.test(x.key));
    const key = k => items.find(x => x.key.replace(/^remote-/, '') === k);
    let drivers = [];
    if (heat && raw?.memory) {
      const cores = raw.host?.cores || 1;
      if ((raw.load?.one ?? 0) / cores >= 1) drivers.push('load');
      if ((raw.memory.total - raw.memory.free) / raw.memory.total >= 0.85) drivers.push('ram');
      if (!drivers.length) drivers = ['load'];
    }
    const said = w => items.length && items.every(x => x.card?.head === w);
    if (said('Reading…') || said('Not read')) { out[g] = [word(items[0].card.head)]; continue; }
    out[g] = items.filter(x => !/thermal$/.test(x.key)).map(x => {
      const k = x.key.replace(/^remote-/, '');
      if (!heat || !drivers.includes(k)) return footMeter(x);
      return footMeter({ ...x, hot: true, card: { ...x.card, head: `${x.card?.head ?? ''}`, note: [heat.card?.head, x.card?.note].filter(Boolean).join(' · '), tables: [...(heat.card?.tables ?? []), ...(x.card?.tables ?? [])] } });
    });
  }
  out.limits = l.filter(x => x.group === 'limits').map(footLimit);
  return out;
};
// Draw the strip from the last read with the board as it is now; the top bar's draw calls it, so a busy cell's mark follows its card.
export function refreshCells() {
  if (!strip) return;
  if (!last) { const rows = { groups: [], figs: figsOf(null), reading: true }, key = JSON.stringify(rows); if (key !== shown) { shown = key; drawCells(strip, rows); } return; } // before the first read the footer holds its place
  const rows = cellRows(last.cells, Date.now(), last.meters, ...cardCell());
  if (rows) rows.figs = figsOf(last.meters);
  const key = JSON.stringify(rows);
  if (key !== shown) { shown = key; drawCells(strip, rows); }
}

// Each Mac's name, its busy slots and its slots, for the hover of a ticket that waits for one of them (model/machine-wait.js).
export const machinesOf = (cells, meters) => {
  if (!Array.isArray(cells?.remote)) return null;
  const busy = list => (list ?? []).filter(Boolean).length;
  return { local: { used: busy(cells['local']), total: localSet(cells) }, remote: { name: meters?.remote?.name ?? null, used: busy(cells.remote), total: cells.limits?.remote ?? cells.remote.length } };
};

// Read the cells and the meters now and draw the strip; gives the cells read (null from an engine without the route). Settings > Capacity
// reads its Cells row through it, so a save there redraws the strip at once.
export async function readCells() {
  const [cells, meters] = await Promise.all([optional('cells'), optional('meters').catch(() => null)]);
  last = { cells, meters }; S.machines = machinesOf(cells, meters); refreshCells(); onRead?.(cells);
  return cells;
}

export function startCells(host = globalThis.document?.getElementById('cells'), every = 5000) {
  if (!host) return;
  host.tabIndex = 0; strip = host; if (host.ownerDocument?.createElement) refreshCells(); // the footer shows Reading… from the first moment
  const doc = host.ownerDocument, napping = () => doc?.visibilityState === 'hidden' || asleep(); // a hidden or sleeping window reads nothing
  const point = e => { const id = slotTicket(e.target); if (id !== lit) lightSlot(host, id); }, clear = () => { if (lit) lightSlot(host, null); };
  for (const t of ['pointerover', 'focusin']) doc?.addEventListener?.(t, point, { capture: true });
  doc?.documentElement?.addEventListener?.('pointerleave', clear); doc?.addEventListener?.('focusout', clear, { capture: true });
  const tick = () => { if (!napping()) readCells().catch(() => { /* the next read tries again */ }); };
  tick();
  const timer = setInterval(tick, every);
  doc?.addEventListener?.('visibilitychange', tick); // it reads once when it wakes
  return timer;
}

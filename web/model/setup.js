// The setup page's data functions: pure, no clock (now comes in as an option), no markup. The view is web/views/setup.js.


export const MAX_SLOTS = 64;
export const LIMIT_WORD = { cores: 'cores', memory: 'memory' };

// ---- Pure helpers ---------------------------------------------------------------------------------------
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
// "+1" and "-1" are steps; anything else is not a step.
export const stepOf = s => (/^[+-]\d+$/.test(String(s)) ? Number(s) : null);
// A typed count: "12" -> 12; anything that is not a whole number -> null. "=12" in an act is a typed count (toOf).
export const typedCount = raw => (/^\s*\d{1,4}\s*$/.test(String(raw ?? '')) ? Number(raw) : null);
const toOf = s => (/^=\d+$/.test(String(s)) ? Number(String(s).slice(1)) : null);
// Bytes as whole gigabytes: 34359738368 -> "32 GB".
export const gb = b => (Number.isFinite(b) && b > 0 ? `${Math.round(b / 1024 ** 3)} GB` : null);
export const pausedOf = view => !!(view.config?.paused ?? view.stats?.paused);
export const totalOf = view => view.stats?.slots?.total ?? view.config?.slots ?? null;
// GET /api/cells as the counts the Cells row sets: { local, remote, total }, remote null when the engine has no remote slots;
// null until the cells are read, or from an engine without the route. With a burst block (the route's `limits`) also burst, the
// limit of the Railway cells now, and max, the most it may be (burst.maxCells); both null without the block.
export function cellCounts(cells) {
  if (!cells || !Array.isArray(cells['local'])) return null;
  const local = cells['local'].length, remote = Array.isArray(cells.remote) && cells.remote.length ? cells.remote.length : null;
  const L = cells.limits, railway = Number.isInteger(L?.burst) && Number.isInteger(L?.maxCells);
  // An engine that gives each machine its own count (a local limit is a number) has no total: each count is set by itself.
  if (Number.isInteger(L?.['local'])) return { each: true, local: L['local'], remote: Number.isInteger(L.remote) ? L.remote : remote ?? 0, total: null, burst: railway ? L.burst : null, max: railway ? L.maxCells : null };
  return { local, remote, total: local + (remote ?? 0), burst: railway ? L.burst : null, max: railway ? L.maxCells : null };
}
// What each count may be. This Mac may go to 0 while the other machine has cells; the other machine keeps at least 1, since the
// cells route lists no remote cells at 0 and the row could not show its stepper again. Railway goes from 0 (none starts) to max.
export const cellRange = (which, c) => (c?.each && which !== 'burst' ? [0, MAX_SLOTS] : which === 'burst' ? [0, c?.max ?? 0] : which === 'remote' ? [1, MAX_SLOTS] : [c?.remote ? 0 : 1, MAX_SLOTS]);
// The Railway cells now, as one line under their limit (the route's third row, burstCells: each cell up or starting, with its run
// or null): how many are up and how many of them run a ticket, or why none is up. '' without a burst block.
export function railwayLine(cells) {
  const c = cellCounts(cells);
  if (c?.burst == null) return '';
  const row = Array.isArray(cells.burstCells) ? cells.burstCells : [], up = row.filter(x => x?.state === 'up'), starting = row.length - up.length, busy = up.filter(x => x.run).length;
  if (!row.length) return c.burst === 0 ? 'No cell is up: the limit is 0, so none starts.' : cells.burst ? 'No cell is up: no ticket waits for one.' : 'No cell is up: no burst is open.';
  const runs = !up.length ? '' : busy === 0 ? ', none runs a ticket' : `, ${busy} ${busy === 1 ? 'runs' : 'run'} a ticket`;
  return `${up.length} ${up.length === 1 ? 'cell' : 'cells'} up${runs}${starting ? `, ${starting} starting` : ''}.`;
}

// The roles as a list, each tool with installed and install filled from the older integrations list where the roles route leaves them out.
export function rolesView(roles, integrations) {
  const list = Array.isArray(roles) ? roles : Object.entries(roles ?? {}).map(([role, r]) => ({ role, ...r }));
  const old = id => (Array.isArray(integrations) ? integrations.find(i => i.id === id) : null);
  // The live engine names a role by id and gives the tool in use (the default) as inUse; the pick shows what is in use.
  return list.map(r => ({ ...r, role: r.role ?? r.id, chosen: r.chosen ?? r.inUse ?? null, tools: (r.tools ?? []).map(t => {
    const o = old(t.id);
    return { ...t, installed: t.installed ?? (o ? o.installed !== false : undefined), install: t.install ?? t.command ?? o?.command ?? null };
  }) }));
}

const cliFor = {
  pause: paused => (paused ? 'of pause' : 'of resume'),
  slots: n => `of slots ${n}`,
};

// act is a data-act string. view is the page state: { stats, config, roles, integrations }.
// Returns null (nothing to send) or { method, path, body, id, cli }. A drop-down act carries no tool: el.value is the pick.
export function setupAct(act, el, view = {}) {
  if (!String(act).startsWith('set:')) return null;
  const [, what, a, ...rest] = String(act).split(':');
  const write = (body, id, cli) => ({ method: 'POST', path: '/api/config', body, id, cli });
  if (what === 'pause') {
    const paused = !pausedOf(view);
    return write({ paused, by: `Outcome Factory app on ${String(el?.device ?? '').trim() || 'this device'}`, why: String(el?.why ?? '').trim() }, 'pause', cliFor.pause(paused));
  }
  if (what === 'slots') {
    const total = totalOf(view) ?? 1;
    // A step, the advice, or a typed count (set:slots:=N), each kept between 1 and MAX_SLOTS as the stepper is.
    const n = a === 'advice' ? view.stats?.host?.advice?.slots : toOf(a) != null ? clamp(toOf(a), 1, MAX_SLOTS) : stepOf(a) == null ? null : clamp(total + stepOf(a), 1, MAX_SLOTS);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SLOTS || n === total) return null;
    return write({ slots: n }, 'slots', cliFor.slots(n));
  }
  // set:cells:(local|remote):(+1|-1): PUT /api/config/slots { total, remote }, total the two counts' sum.
  // set:cells:burst:(+1|-1): PUT /api/cells/limits { burst }, the Railway limit alone, never above burst.maxCells. An engine with a count for each
  // machine (cells.each) sends the same way for all three: PUT /api/cells/limits { local | remote | burst }, one count, 0 to the most.
  // set:cells:<which>:=N: a typed count, taken into the stepper's range (cellRange); the same count sends nothing.
  if (what === 'cells') {
    const c = cellCounts(view.cells), by = stepOf(rest[0]), to = toOf(rest[0]);
    if (!c || (by == null && to == null) || !['local', 'remote', 'burst'].includes(a) || c[a] == null) return null;
    const [lo, hi] = cellRange(a, c), n = to != null ? clamp(to, lo, hi) : c[a] + by;
    if (n < lo || n > hi || n === c[a]) return null;
    const want = { local: c['local'], remote: c.remote, burst: c.burst, [a]: n }, remote = want.remote ?? 0;
    if (c.each || a === 'burst') return { method: 'PUT', path: '/api/cells/limits', body: { [a]: n }, id: 'cells', cli: null, want };
    return { method: 'PUT', path: '/api/config/slots', body: { total: want['local'] + remote, remote }, id: 'cells', cli: null, want };
  }
  if (what === 'role') {
    const r = rolesView(view.roles, view.integrations).find(x => x.role === a), v = rest.length ? rest.join(':') : el?.value;
    if (!r || !r.tools.some(t => t.id === v) || v === r.chosen) return null;
    return { method: 'POST', path: `/api/roles/${encodeURIComponent(a)}`, body: { tool: v }, id: `role:${a}`, cli: null };
  }
  return null;
}

// The line shown under a control after a write. error is the thrown error (with .status) or null.
export function setupMsg(w, error = null) {
  if (!w) return null;
  if (!error) return { id: w.id, err: false, text: 'Saved.' };
  if (error.status === 404 || error.status === 405) return { id: w.id, err: true, status: error.status, cli: w.cli, text: `Outcome Factory cannot change this here yet.${w.cli ? ` Run: ${w.cli}` : ''}` };
  const why = String(error.message ?? 'no reason given').replace(/[.\s]+$/, '');
  return { id: w.id, err: true, status: error.status, cli: w.cli, text: `Could not save: ${why}.` };
}

// ---- The lane model (PUT /api/lanes) ---------------------------------------------------------------------
// Settings > Work streams edits each stream's repositories (or teams); the graph places outcomes with these helpers too.
// The draft is the engine's model with the lists as text, so a field can be typed into. Save sends it back whole, minus `used`.
export const laneDraft = cfg => (cfg ? {
  key: cfg.key === 'team' ? 'team' : 'repo',
  lanes: cfg.lanes.map(l => ({ id: l.id, values: (l.values ?? []).join(', '), slots: String(l.slots ?? 0), ...(l.catchAll ? { catchAll: true } : {}) })),
  pools: (cfg.pools ?? []).map(p => ({ id: p.id, jobs: (p.jobs ?? []).join(', '), slots: String(p.slots ?? 0) })),
} : null);
const list = t => String(t ?? '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
const count = v => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && String(v).trim() !== '' ? Math.max(0, n) : 0; };
// act: key:repo | key:team | add | remove:N | lane:N:(id|values|slots) | pool:N:(jobs|slots). Changes the draft in place.
export function laneEdit(d, act, val) {
  const [what, a, b] = String(act).split(':');
  if (what === 'key' && (a === 'repo' || a === 'team')) d.key = a;
  else if (what === 'add') {
    let n = d.lanes.length + 1; while (d.lanes.some(l => l.id === `L${n}`)) n++;
    const at = d.lanes.findIndex(l => l.catchAll);
    d.lanes.splice(at < 0 ? d.lanes.length : at, 0, { id: `L${n}`, values: '', slots: '1' });
  } else if (what === 'remove') d.lanes.splice(Number(a), 1);
  else if (what === 'lane' && d.lanes[Number(a)] && ['id', 'values', 'slots'].includes(b)) d.lanes[Number(a)][b] = String(val ?? '');
  else if (what === 'pool' && d.pools[Number(a)] && ['jobs', 'slots'].includes(b)) d.pools[Number(a)][b] = String(val ?? '');
  return d;
}
export function lanesSave(d) {
  return { method: 'PUT', path: '/api/lanes', body: {
    key: d.key,
    lanes: d.lanes.map(l => ({ id: l.id.trim(), values: l.catchAll ? [] : list(l.values), slots: count(l.slots), ...(l.catchAll ? { catchAll: true } : {}) })),
    pools: d.pools.map(p => ({ id: p.id, jobs: list(p.jobs), slots: count(p.slots) })),
  } };
}
// A repository (or team) in two streams, or twice in one, as one plain sentence; null when there is none. Save waits for it.
export function laneClash(d, name = x => x) {
  const kind = d.key === 'team' ? 'team' : 'repository', at = new Map();
  for (const l of d.lanes) if (!l.catchAll) for (const v of list(l.values)) {
    const was = at.get(v);
    if (was === l.id) return `${v} is listed twice in ${name(l.id)}.`;
    if (was) return `${v} is in ${name(was)} and ${name(l.id)}. A ${kind} can be in one work stream only.`;
    at.set(v, l.id);
  }
  return null;
}
export const lanesDirty = (d, cfg) => JSON.stringify(lanesSave(d).body) !== JSON.stringify(lanesSave(laneDraft(cfg)).body);
// The engine says why it refused (a value in two lanes, a mix of kinds); the page shows that reason as it is.
export function lanesMsg(error = null) {
  if (!error) return { err: false, text: 'Saved.' };
  if (error.status === 404 || error.status === 405) return { err: true, text: 'Could not save: Outcome Factory cannot save lanes yet.' };
  return { err: true, text: `Could not save: ${String(error.message ?? 'no reason given').replace(/[.\s]+$/, '')}.` };
}


// The factory's own settings come first; "This Mac" holds the app's settings and shows only inside the app.
// Appearance: the accent, the one colour for what waits on you, what you picked and what has focus. Kept on this
// machine (core/persist.js); more theme choices join this page later.
export const ACCENT = '#E0A458';
export const ACCENTS = [['#E0A458', 'Ember'], ['#78B778', 'Green'], ['#8FB4F0', 'Blue'], ['#B59CF0', 'Violet'], ['#E58FB4', 'Rose'], ['#5FC4BE', 'Teal'], ['#E6D36A', 'Gold'], ['#D0D6E0', 'Silver']];
export const accentOk = c => /^#[0-9a-f]{6}$/i.test(String(c ?? ''));
// The text colour on an accent fill: dark on a light accent, white on a dark one.
export const accentInk = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
  return .2126 * r + .7152 * g + .0722 * b > .18 ? '#14110A' : '#FFFFFF'; };

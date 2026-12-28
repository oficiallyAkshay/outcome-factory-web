// The trial of the light window: both readers on one board copy, and what they show compared.
// The old reader is the window and menu bar as they read today (every ticket whole); the new one reads closed tickets as short rows
// (GET /api/tickets?closed=short). Every page, count, wait, search result, menu bar number and notice is compared, and the first
// difference is named. The result is { checks, mismatches, first }, the shape the engine's trial record takes.
//
//   node scripts/window-compare.mjs <copy.json> [--tickets N] [--no-mac]     compare; exit 0 the same, 1 a difference, 2 not run
//   (add --record to keep the result in the guard's trial record, scripts/window-guard.mjs; --switch records and turns a pass on)
//   node scripts/window-compare.mjs --capture <engine url> <copy.json>       write a copy of a running engine's board (OF_TOKEN)
//
// A copy is the engine's answers at one time: { at, tickets, short, details, questions, runs, lanes, next, stats, config, version,
// metrics }. A copy without `short` gets the engine's own rule (src/api.mjs shortRow): a done or stopped ticket no run works on.
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, rmSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir, availableParallelism, freemem } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SECTIONS = ['pages', 'counts', 'waits', 'search', 'menubar', 'notices'];
const closed = t => t.stage === 'done' || t.stage === 'stopped';

// The short row of a closed ticket, as the engine sends it with ?closed=short.
export const shortRow = t => (!closed(t) || t.now || t.intent === 'outcome' ? t // a closed outcome is drawn from its Done-when lines (its body), so it stays whole
  : { id: t.id, title: t.title, stage: t.stage, intent: t.intent, parent: t.parent, line: t.line, rank: t.rank, blockers: t.blockers, lane: t.lane, repo: t.repo, labels: t.labels, created: t.created, opened: t.opened, updated: t.updated, short: true });
export const withShort = copy => (Array.isArray(copy.short) ? copy : { ...copy, short: copy.tickets.map(shortRow) });

// ---- The comparison ---------------------------------------------------------------------------------------------------------
// Walks both shows in the same order and counts each leaf compared. The first difference is named by its section and path, with
// what each reader showed there (a long page is cut to the part around the first character that differs).
const clip = (s, at) => (s.length > 160 ? `…${s.slice(Math.max(0, at - 60), at + 100)}…` : s);
export function compare(oldShow, newShow) {
  let checks = 0, mismatches = 0, first = null;
  const miss = (path, a, b) => { mismatches++; first ??= { section: path[0], path: path.join(' › '), old: a, new: b }; };
  const walk = (a, b, path) => {
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      const keys = Array.isArray(a) ? [...Array(Math.max(a.length, b.length)).keys()] : [...new Set([...Object.keys(a), ...Object.keys(b)])];
      if (Array.isArray(a) && a.length !== b.length) miss([...path, 'length'], a.length, b.length);
      for (const k of keys) walk(a[k], b[k], [...path, String(k)]);
      return;
    }
    checks++;
    if (a === b) return;
    if (typeof a === 'string' && typeof b === 'string') { let i = 0; while (a[i] === b[i]) i++; return miss(path, clip(a, i), clip(b, i)); }
    miss(path, a === undefined ? '(nothing)' : a, b === undefined ? '(nothing)' : b);
  };
  for (const s of SECTIONS) {
    if (!(s in oldShow) || !(s in newShow)) { mismatches++; first ??= { section: s, path: s, old: s in oldShow ? 'read' : 'not read', new: s in newShow ? 'read' : 'not read' }; continue; }
    walk(oldShow[s], newShow[s], [s]);
  }
  return { checks, mismatches, first };
}
export const firstLine = r => (r.mismatches === 0 ? `same: ${r.checks} checks, no difference`
  : `different: ${r.mismatches} of ${r.checks} checks; first in ${r.first.section}: ${r.first.path}: old ${JSON.stringify(r.first.old)}, new ${JSON.stringify(r.first.new)}`);

// ---- The menu bar and its notices: the app's own Swift code (mac/core.swift) -------------------------------------------------
// The monitor's read (mac/monitor.swift snapshot) of a ticket list, and the read before it: the same board with every closed ticket
// still open and no question asked, so the step to the copy sends every notice the copy can cause.
export function macRead(copy, list) {
  const qs = (copy.questions ?? []).map(q => q.ticket).filter(id => list.some(t => t.id === id && t.stage === 'waiting'));
  return { up: true, paused: !!(copy.config?.paused ?? copy.stats?.paused), tickets: list, runs: copy.runs ?? [],
    questions: qs.map(id => ({ ticket: id, entries: copy.details?.[id]?.entries ?? [] })),
    slotsUsed: copy.stats?.slots?.used ?? 0, slotsTotal: copy.stats?.slots?.total ?? 0, alarms: copy.stats?.alarms ?? [] };
}
export const macBefore = copy => ({ ...macRead(copy, copy.tickets.map(t => (closed(t) ? { ...t, stage: 'running' } : t))), questions: [] });

const run = (cmd, args, input) => new Promise((resolve, reject) => {
  const p = execFile(cmd, args, { maxBuffer: 1 << 28 }, (e, out, err) => (e ? reject(new Error(`${cmd}: ${err || e.message}`)) : resolve(out)));
  if (input != null) p.stdin.end(input);
});
// The compiled reader is kept beside the sources it came from and built again when either is newer.
export async function menubarTool() {
  const core = join(here, '../mac/core.swift'), src = join(here, 'window-menubar.swift'), out = join(here, '../mac/build/window-menubar');
  if (existsSync(out) && statSync(out).mtimeMs > Math.max(statSync(core).mtimeMs, statSync(src).mtimeMs)) return out;
  const dir = mkdtempSync(join(tmpdir(), 'of-menubar-'));
  try {
    copyFileSync(src, join(dir, 'main.swift')); // top-level code must sit in main.swift
    mkdirSync(dirname(out), { recursive: true });
    await run('swiftc', ['-O', '-o', out, core, join(dir, 'main.swift')]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return out;
}
export async function menubarShow(tool, copy, list) {
  const r = JSON.parse(await run(tool, [], JSON.stringify({ now: copy.at, before: macBefore(copy), after: macRead(copy, list) })));
  const { notices, ...menubar } = r;
  return { menubar, notices };
}

// ---- One reader of the window: its own process (scripts/window-read.mjs) -------------------------------------------------------
// Its pages are drawn by `parts` processes at once, each every parts-th page, and joined in the order of the pages. The readers run
// one after the other, so only one reader's processes are alive at a time, and the number of processes is set from the free memory.
export const PARTS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
// Measured on a copy of 131 MB with --tickets 200: the trial's own process holds the copy (about 8 times its size); a reader process
// holds about 25 times the size of its ticket list file (at least BASE). All of them together stay under BUDGET, and the free memory
// less KEEP (left for the engine and the rest of the Mac) is never used up; the least is one process.
export const BUDGET = 3 * 2 ** 30, KEEP = 2 * 2 ** 30, BASE = 300 * 2 ** 20, HOLD = 8, PER_BYTE = 25;
export const partsFor = (listBytes, copyBytes, free = freemem(), max = PARTS) =>
  Math.max(1, Math.min(max, Math.floor(Math.min(free - KEEP, BUDGET - copyBytes * HOLD) / Math.max(BASE, listBytes * PER_BYTE))));
export async function windowShow(file, reader, { tickets = 200, parts = PARTS } = {}) {
  const shows = await Promise.all([...Array(parts).keys()].map(async i => JSON.parse(await run(process.execPath, [join(here, 'window-read.mjs'), file, reader, '--tickets', String(tickets), '--part', `${i}/${parts}`]))));
  const { order, rss: _r, ...show } = shows[0], all = Object.assign({}, ...shows.map(s => s.pages));
  const out = { ...show, pages: Object.fromEntries(order.map(h => [h, all[h]])) };
  Object.defineProperty(out, 'rss', { value: Math.max(...shows.map(x => x.rss ?? 0)) }); // not enumerable: a measure, never compared
  return out;
}

// Both readers of one copy, side by side. `mac: false` leaves the menu bar out; the comparison then counts it as not read.
// Each reader gets a file of its own ticket list, and the ticket pages sit in a folder, one file each; the copy given is never written.
export async function trial(copyFile, { tickets = 200, mac = true, free = freemem } = {}) {
  const copyBytes = statSync(copyFile).size, copy = withShort(JSON.parse(readFileSync(copyFile, 'utf8')));
  const dir = mkdtempSync(join(tmpdir(), 'of-window-')), detailsDir = join(dir, 'details'), files = { full: join(dir, 'full.json'), short: join(dir, 'short.json') };
  try {
    mkdirSync(detailsDir);
    for (const [id, d] of Object.entries(copy.details ?? {})) writeFileSync(join(detailsDir, `${encodeURIComponent(id)}.json`), JSON.stringify(d));
    const { tickets: all, short, details, ...rest } = copy;
    writeFileSync(files.full, JSON.stringify({ ...rest, tickets: all, detailsDir }));
    writeFileSync(files.short, JSON.stringify({ ...rest, short, detailsDir }));
    // What the menu bar reads of the pages is the questions' own entries only.
    const asked = Object.fromEntries((copy.questions ?? []).map(q => [q.ticket, details?.[q.ticket]]).filter(([, d]) => d));
    copy.details = asked;
    const tool = mac ? await menubarTool() : null;
    // Both readers draw their pages in the same number of processes: a process draws every n-th page, so what it has visited before a
    // page (what a page reads depends on it) is the same for the same page in each reader. The count is the least either reader allows.
    const parts = Math.min(...['full', 'short'].map(r => partsFor(statSync(files[r]).size, copyBytes, free())));
    const show = async reader => windowShow(files[reader], reader, { tickets, parts });
    const o = await show('full'), n = await show('short');
    const om = tool && await menubarShow(tool, copy, copy.tickets), nm = tool && await menubarShow(tool, copy, copy.short);
    // The memory of the biggest reader process before (every ticket whole) and after (closed tickets short), in bytes.
    return { ...compare({ ...o, ...om }, { ...n, ...nm }), memory: { before: o.rss, after: n.rss } };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ---- A copy of a running engine's board ----------------------------------------------------------------------------------------
export async function capture(url, { token = process.env.OF_TOKEN ?? '', fetch = globalThis.fetch } = {}) {
  const get = async p => { const r = await fetch(`${url.replace(/\/$/, '')}/api/${p}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }); return r.ok ? r.json() : undefined; };
  const pages = async q => { const out = []; for (let off = 0; ; off += 500) { const p = await get(`tickets?limit=500&offset=${off}${q}`); if (!p) return off ? out : undefined; out.push(...p); if (p.length < 500) return out; } };
  const at = Date.now(), tickets = await pages('');
  if (!tickets) throw new Error(`no ticket list at ${url}`);
  const [short, questions, runs, lanes, next, stats, config, version] = await Promise.all([pages('&closed=short'), get('questions?state=open&limit=1000'), get('runs?limit=500'), get('lanes'), get('next'), get('stats'), get('config'), get('version')]);
  const details = {};
  for (let i = 0; i < tickets.length; i += 16) await Promise.all(tickets.slice(i, i + 16).map(async t => { details[t.id] = await get(`tickets/${encodeURIComponent(t.id)}`); }));
  const copy = { at, tickets, details, questions, runs, lanes, next, stats, config, version };
  if (short?.some(t => t.short)) copy.short = short; // an engine that gives short rows; else the rule above makes them
  return copy;
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), opt = k => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  try {
    if (a[0] === '--capture') { writeFileSync(a[2], JSON.stringify(await capture(a[1]))); console.log(`copy written: ${a[2]}`); process.exit(0); }
    const t0 = Date.now(), r = await trial(a[0], { tickets: Number(opt('--tickets') ?? 200), mac: !a.includes('--no-mac') });
    console.log(firstLine(r));
    const line = { checks: r.checks, mismatches: r.mismatches, first: r.first, memory: r.memory, seconds: Math.round((Date.now() - t0) / 100) / 10 };
    console.log(JSON.stringify(line));
    if (a.includes('--record') || a.includes('--switch')) { const g = (await import('./window-guard.mjs')).windowGuard(); console.log(`light record: ${(a.includes('--switch') ? g.recordAndSwitch('light', line) : g.record('light', line)).result}`); } // --switch also turns a pass on
    process.exit(r.mismatches ? 1 : 0);
  } catch (e) { console.error(`not run: ${e.message}`); process.exit(2); }
}

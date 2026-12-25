// The trial of the light window (scripts/window-compare.mjs): both readers on one board copy, every page, count, wait, search
// result, menu bar number and notice compared, the first difference named, and a planted difference in each of them caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECTIONS, BUDGET, compare, firstLine, shortRow, withShort, windowShow, menubarTool, menubarShow, trial, capture, partsFor } from '../scripts/window-compare.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/window-board.json', import.meta.url));
const copy = withShort(JSON.parse(readFileSync(FIXTURE, 'utf8')));
// The app's Swift code needs macOS (CryptoKit): a Linux swiftc cannot build it, so the gate on Linux reads the menu bar stand-in.
const hasSwift = process.platform === 'darwin' && (() => { try { execFileSync('swiftc', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const noSwift = !hasSwift && 'needs swiftc: the menu bar and its notices are the app\'s own Swift code (the mac check runs on macOS)';

// One show of the old reader, read once; the planted cases change a deep copy of it.
let shown = null;
const show = async () => {
  if (shown) return structuredClone(shown);
  const w = await windowShow(FIXTURE, 'full');
  const m = hasSwift ? await menubarShow(await menubarTool(), copy, copy.tickets) : { menubar: { number: 1 }, notices: [{ id: 'q:OF-4:1' }] };
  shown = { ...w, ...m };
  return structuredClone(shown);
};

test('a short row keeps what the board draws a closed card from, and an open or worked-on ticket stays whole', () => {
  const t = { id: 'A', title: 'T', stage: 'done', intent: 'build', parent: 'P', line: 2, created: 1, opened: 2, updated: 3, body: 'long', blockers: ['B'] };
  assert.deepEqual(shortRow(t), { id: 'A', title: 'T', stage: 'done', intent: 'build', parent: 'P', line: 2, rank: undefined, blockers: ['B'], lane: undefined, repo: undefined, labels: undefined, created: 1, opened: 2, updated: 3, short: true });
  assert.equal(shortRow({ ...t, stage: 'running' }).body, 'long');
  assert.equal(shortRow({ ...t, now: 'r1' }).body, 'long');
  assert.equal(copy.short.filter(r => r.short).length, copy.tickets.filter(r => (r.stage === 'done' || r.stage === 'stopped') && r.intent !== 'outcome').length);
  // What the plan order, the rows and the Done-when counts read of a closed ticket stays: rank, blockers, lane, repo, labels, and a closed outcome's body.
  const full = { ...t, rank: 40, blockers: ['B'], lane: 'main', repo: 'web', labels: ['x'] };
  assert.deepEqual(['rank', 'blockers', 'lane', 'repo', 'labels'].map(k => shortRow(full)[k]), [40, ['B'], 'main', 'web', ['x']]);
  assert.equal(shortRow({ ...t, intent: 'outcome' }).body, 'long');
});

test('the light window and the old one read the same pages, counts, waits and search results from one board copy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-test-')), file = join(dir, 'copy.json');
  try {
    writeFileSync(file, JSON.stringify(copy));
    const [o, n] = await Promise.all([windowShow(file, 'full'), windowShow(file, 'short')]);
    const app = { menubar: { number: 1 }, notices: [] }; // the menu bar is the app's own Swift code: the test above this one reads it on macOS
    const r = compare({ ...o, ...app }, { ...n, ...app });
    assert.equal(r.mismatches, 0, firstLine(r));
    assert.ok(r.checks > 100, `${r.checks} checks`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the same reader twice on one copy: every section is read and compared, and nothing differs', async () => {
  const a = await show(), b = await show();
  for (const s of SECTIONS) assert.ok(a[s] && Object.keys(a[s]).length, `${s} is read`);
  assert.ok(Object.keys(a.pages).length >= 20, 'every page: home, needs, graph, each outcome tab, settings and the ticket pages');
  const r = compare(a, b);
  assert.equal(r.mismatches, 0, firstLine(r));
  assert.ok(r.checks > 100, `${r.checks} checks`);
});

// One planted difference in each part of what the window shows; each fails the comparison and is named first.
const PLANTS = {
  pages: s => { s.pages['#/home'] = s.pages['#/home'].replace('Learning', 'Learnings'); },
  counts: s => { s.counts.byOutcome['OF-1'].kids += 1; },
  waits: s => { s.waits['OF-5'].waitsOn = []; },
  search: s => { s.search.widget.rail = []; },
  menubar: s => { s.menubar.number += 1; },
  notices: s => { s.notices.pop(); },
};
for (const [section, plant] of Object.entries(PLANTS)) {
  test(`a planted difference in ${section} fails the comparison and is named`, async () => {
    const a = await show(), b = await show();
    plant(b);
    const r = compare(a, b);
    assert.ok(r.mismatches >= 1, `${section}: caught`);
    assert.equal(r.first.section, section);
    assert.match(firstLine(r), new RegExp(`^different: .*first in ${section}: ${section} › `));
  });
}

test('a part that one reader did not read is a difference, never a pass', async () => {
  const a = await show(), b = await show();
  delete b.menubar;
  const r = compare(a, b);
  assert.equal(r.first.section, 'menubar');
  assert.equal(r.first.new, 'not read');
});

test('the whole trial on a copy whose light rows say the same: no difference; a planted one in the copy is named on its page', { skip: noSwift }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-test-'));
  try {
    const same = join(dir, 'same.json'), planted = join(dir, 'planted.json');
    writeFileSync(same, JSON.stringify({ ...copy, short: copy.tickets }));
    const ok = await trial(same);
    assert.equal(ok.mismatches, 0, firstLine(ok));
    writeFileSync(planted, JSON.stringify({ ...copy, short: copy.tickets.map(t => (t.id === 'OF-2' ? { ...t, title: 'Habit lists' } : t)) }));
    const bad = await trial(planted);
    assert.ok(bad.mismatches > 0);
    assert.equal(bad.first.section, 'pages');
    assert.match(bad.first.new, /Habit lists/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the menu bar and its notices come from the app\'s Swift code: a closed ticket read short changes nothing it counts', { skip: noSwift }, async () => {
  const tool = await menubarTool();
  const full = await menubarShow(tool, copy, copy.tickets), light = await menubarShow(tool, copy, copy.short);
  assert.equal(full.menubar.number, 1, 'one question waits: the number is the questions, in ember');
  assert.equal(full.menubar.ember, true);
  assert.deepEqual(full.notices.map(n => n.kind).sort(), ['outcomeDone', 'outcomeDone', 'question', 'stopped']);
  const planted = await menubarShow(tool, copy, copy.short.map(t => (t.id === 'OF-6' ? { ...t, stage: 'done' } : t)));
  assert.notDeepEqual(planted.notices, full.notices, 'a stopped ticket read as done loses its notice');
  assert.deepEqual(light, full);
  // A top-level outcome with no ticket under it, closed today: read short it has no body, and its intent still names it.
  const lone = { id: 'OF-99', title: 'Lone outcome', body: '## Done when\n- [x] it ships', stage: 'done', intent: 'outcome', parent: null, line: null, created: copy.at, opened: copy.at, updated: copy.at };
  const plus = withShort({ ...copy, tickets: [...copy.tickets, lone], short: undefined });
  const [fullPlus, lightPlus] = [await menubarShow(tool, plus, plus.tickets), await menubarShow(tool, plus, plus.short)];
  assert.ok(fullPlus.notices.some(n => n.id === 'o:OF-99'), 'the whole read says the outcome is done');
  assert.deepEqual(lightPlus, fullPlus, 'the short read says it once too, with the same counts');
});

test('a capture reads every route the readers answer from, and keeps the engine\'s own short rows when it gives them', async () => {
  const asked = [];
  const fetch = async url => {
    const p = String(url).replace(/^.*?\/api\//, ''); asked.push(p);
    const [path, q = ''] = p.split('?'), qs = new URLSearchParams(q);
    const list = qs.get('closed') === 'short' ? copy.short : copy.tickets;
    const body = path === 'tickets' ? list.slice(Number(qs.get('offset')), Number(qs.get('offset')) + Number(qs.get('limit')))
      : path.startsWith('tickets/') ? copy.details[decodeURIComponent(path.slice(8))]
      : { questions: copy.questions, runs: copy.runs, lanes: copy.lanes, next: copy.next, stats: copy.stats, config: copy.config, version: copy.version }[path];
    return { ok: body !== undefined, json: async () => body };
  };
  const got = await capture('http://engine.test', { fetch, token: '' });
  assert.deepEqual(got.tickets, copy.tickets);
  assert.deepEqual(got.short, copy.short);
  assert.equal(Object.keys(got.details).length, copy.tickets.length);
  for (const k of ['questions', 'runs', 'lanes', 'next', 'stats', 'config', 'version']) assert.deepEqual(got[k], copy[k], k);
  assert.ok(asked.includes('tickets?limit=500&offset=0&closed=short'));
});

test('with little free memory the trial uses fewer processes, down to one, and a big copy never goes over the budget', () => {
  const MB = 2 ** 20, GB = 2 ** 30;
  assert.equal(partsFor(1 * MB, 3 * MB, 64 * GB, 4), 4, 'a small copy with room uses every process it may');
  assert.equal(partsFor(1 * MB, 3 * MB, 2.2 * GB, 4), 1, 'little free memory: one process');
  assert.equal(partsFor(1 * MB, 3 * MB, 0, 4), 1, 'no free memory: still one process, never none');
  assert.ok(partsFor(1 * MB, 3 * MB, 2.8 * GB, 4) < partsFor(1 * MB, 3 * MB, 64 * GB, 4), 'less free memory, fewer processes');
  // The copy of 131 MB in the ticket (its list file 42 MB): the trial's own process and every reader process together stay under the budget.
  const copy = 131 * MB, list = 42 * MB;
  for (const free of [0, 4 * GB, 8 * GB, 64 * GB]) {
    const n = partsFor(list, copy, free, 4);
    assert.ok(copy * 8 + n * list * 25 <= BUDGET || n === 1, `${n} processes at ${free / GB} GB free`);
  }
  assert.equal(partsFor(list, copy, 64 * GB, 4), 1);
});

test('the trial finds the same differences however many processes it uses, and reads the ticket pages from files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-test-'));
  try {
    const planted = join(dir, 'planted.json'), plain = join(dir, 'plain.json');
    const light = copy.tickets.map(t => (t.id === 'OF-2' ? { ...t, title: 'Habit lists' } : t));
    writeFileSync(planted, JSON.stringify({ ...copy, short: light }));
    writeFileSync(plain, JSON.stringify(copy));
    const GB = 2 ** 30;
    const one = await trial(planted, { mac: false, free: () => 0 }), many = await trial(planted, { mac: false, free: () => 64 * GB });
    assert.deepEqual(one.first, many.first, "the first difference is the same page, whatever the number of processes");
    assert.ok(one.mismatches > 0 && one.first.section === 'pages', 'the planted title is named on its page');
    assert.match(one.first.new, /Habit lists/);
    // The same board with the ticket pages in a folder reads the same as with them inside the copy.
    const detailsDir = join(dir, 'details');
    mkdirSync(detailsDir);
    for (const [id, d] of Object.entries(copy.details)) writeFileSync(join(detailsDir, `${encodeURIComponent(id)}.json`), JSON.stringify(d));
    const { details, ...rest } = copy, folder = join(dir, 'folder.json');
    writeFileSync(folder, JSON.stringify({ ...rest, detailsDir }));
    const [inside, beside] = [await windowShow(plain, 'full', { parts: 1 }), await windowShow(folder, 'full', { parts: 1 })];
    assert.deepEqual(beside, inside);
    const same = await trial(plain, { mac: false, free: () => 0 });
    assert.equal(same.mismatches, 2, `only the menu bar and notices, left out here, differ: ${firstLine(same)}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a page reads the same whatever pages the process drew before it (one part or three)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-window-order-')), file = join(dir, 'copy.json');
  try {
    writeFileSync(file, JSON.stringify(copy));
    const [a, b] = await Promise.all([windowShow(file, 'full', { parts: 1 }), windowShow(file, 'full', { parts: 3 })]);
    const bad = Object.keys(a.pages).filter(h => a.pages[h] !== b.pages[h]);
    assert.deepEqual(bad, [], `pages that differ: ${bad.join(', ')}`);
    assert.ok(Object.keys(a.pages).length >= 20);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

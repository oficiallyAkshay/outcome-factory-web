// The front-end check prints one number: the differences between the page now and the page as recorded. A planted moved button and a
// planted dead button each count one; unchanged code reads 0; anything it could not read, an old result or a planted case it did not
// count reads 999, never 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PART_APPS, PART_CLASSES, partCopies, plants, plantsCounted, parts, readApp, clickable, compare, plantsCaught, same, needsFetch, stable, record, findChrome, openChrome, STATE, ASSETS, agreed, FAIL, SIZES, SCREENS, inShard, joinShards } from '../scripts/front-end-check.mjs';

const model = () => ({ sizes: {
  desktop: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 10, w: 80, h: 30 }, { k: 'a||Docs#0', x: 100, y: 10, w: 50, h: 30 }], actions: { 'key ?': { changed: true }, 'key Escape': { changed: false }, 'click button|go|Go#0': { changed: true } } } },
  phone: { home: { controls: [{ k: 'button|go|Go#0', x: 10, y: 60, w: 300, h: 40 }], actions: { 'key ?': { changed: false } } } },
} });
const at = (count, m = model(), now = Date.now()) => JSON.stringify({ at: now, count, first: [], model: m });
const run = (...a) => execFileSync(process.execPath, ['scripts/front-end-check.mjs', ...a], { encoding: 'utf8' });

test('an unchanged page counts 0 differences', () => assert.equal(compare(model(), model()).count, 0));

test('a planted moved button counts one', () => {
  const now = model(); now.sizes.desktop.home.controls[0].x += 40;
  const r = compare(model(), now);
  assert.equal(r.count, 1);
  assert.match(r.first[0], /moved/);
});

test('a planted dead button counts one', () => {
  const now = model(); now.sizes.desktop.home.actions['click button|go|Go#0'] = { changed: false };
  const r = compare(model(), now);
  assert.equal(r.count, 1);
  assert.match(r.first[0], /does nothing/);
});

test('a control that is gone, a new one, a screen not drawn and a key that now acts each count', () => {
  const gone = model(); gone.sizes.desktop.home.controls.pop();
  assert.equal(compare(model(), gone).count, 1);
  const added = model(); added.sizes.desktop.home.controls.push({ k: 'button||New#0', x: 1, y: 1, w: 1, h: 1 });
  assert.equal(compare(model(), added).count, 1);
  const noScreen = model(); delete noScreen.sizes.phone.home;
  assert.equal(compare(model(), noScreen).count, 1);
  const other = model(); other.sizes.phone.home.actions['key ?'].changed = true;
  assert.equal(compare(model(), other).count, 1);
  assert.equal(compare(model(), { sizes: {} }).count, 2);
});

test('a shift of 2 px or less is not a move', () => {
  const now = model(); now.sizes.desktop.home.controls[0].y += 2;
  assert.equal(compare(model(), now).count, 0);
});

test('same reads the count of a fresh result', () => {
  assert.equal(same(at(0)), 0);
  assert.equal(same(at(7)), 7);
});

test('same prints 999 for a result it cannot read', () => {
  for (const text of ['', 'not json', '{}', '{"at":1}', at(-1), at(1.5), JSON.stringify({ at: Date.now(), count: 0 }), JSON.stringify({ at: 'now', count: 0, model: model() })])
    assert.equal(same(text), FAIL, text.slice(0, 40));
});

test('same prints 999 for a result over an hour old, 0 for one just under', () => {
  const now = Date.now();
  assert.equal(same(at(0, model(), now - 36e5 - 1000), { now }), FAIL);
  assert.equal(same(at(0, model(), now - 36e5 + 5000), { now }), 0);
  assert.equal(same(at(0, model(), now + 36e5), { now }), FAIL);
});

test('same prints 999 when its own planted cases are not counted', () => {
  assert.ok(plantsCaught(model()));
  const blind = () => ({ count: 0, first: [] }); // a compare that sees nothing
  assert.equal(same(at(0), { count: blind }), FAIL);
  const noActions = model(); for (const s of Object.values(noActions.sizes)) for (const c of Object.values(s)) c.actions = {};
  assert.equal(same(at(0, noActions)), FAIL, 'a model with no click that does something cannot show a dead button');
  assert.equal(plantsCaught({ sizes: {} }), false);
});

test('the command prints one number and nothing else, also for a missing file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fec-'));
  try {
    const good = join(dir, 'r.json'), old = join(dir, 'old.json');
    writeFileSync(good, at(3)); writeFileSync(old, at(0, model(), Date.now() - 2 * 36e5));
    assert.equal(run('same', good), '3\n');
    assert.equal(run('same', old), '999\n');
    assert.equal(run('same', join(dir, 'none.json')), '999\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('stable reads again until the answer stops changing, and gives up after the most reads', async () => {
  const seq = [[1], [2], [3], [3], [3], [3], [3]]; let i = 0;
  const waits = [];
  assert.deepEqual(await stable(async () => seq[Math.min(i++, seq.length - 1)], { wait: ms => waits.push(ms) }), [3]);
  assert.equal(i, 6, 'three equal reads in a row after the last change');
  let n = 0;
  await stable(async () => [n++], { max: 4, wait: () => {} });
  assert.equal(n, 5, 'one first read and at most four more');
});

test('a form is never clicked: only buttons and links the page acts on, in view, not leading out', () => {
  const c = k => ({ k, act: true, ext: false, inView: true });
  assert.equal(clickable(c('button|go|Go#0')), true);
  assert.equal(clickable(c('form|ganswer|Where?#0')), false);
  assert.equal(clickable({ ...c('a|x|X#0'), ext: true }), false);
  assert.equal(clickable({ ...c('a|x|X#0'), inView: false }), false);
});

test('a pick that moves from one option to another reads as a changed state', () => {
  // Two options, A picked then B picked: the same words, and the same classes once sorted, so only each control's own name tells them apart.
  const read = picked => {
    const opt = key => ({ dataset: { act: `gpick:T:${key}` }, id: '', name: '', className: key === picked ? 'op pick' : 'op', getAttribute: n => (n === 'aria-checked' ? String(key === picked) : null), checked: undefined });
    const opts = [opt('A'), opt('B')], main = { innerText: 'One\nTwo', scrollHeight: 10 };
    const document = { getElementById: () => main, body: main, documentElement: { scrollHeight: 10 }, querySelectorAll: sel => (sel.startsWith('[data-act]') ? opts : opts) };
    return new Function('document', 'location', `return ${STATE}`)(document, { hash: '#/x' });
  };
  assert.notEqual(read('A'), read('B'));
  assert.equal(read('A'), read('A'));
});

test('the recorded sizes and screens are the three sizes and the page screens', () => {
  assert.deepEqual(Object.keys(SIZES), ['desktop', 'phone', 'mac']);
  assert.ok(Object.keys(SCREENS).length >= 6);
});

// Without this the page ran on the real clock with its animations on, so two recordings read what the runner's speed made of them.
test('the recorded page has its clock stopped and its animations off', { skip: !findChrome() && 'no Chrome here' }, async () => {
  const b = await openChrome(findChrome());
  try {
    await b.s('Page.navigate', { url: 'data:text/html,<!doctype html><head></head><body><p style="transition: all 9s">x</p>' });
    for (let i = 0; i < 50 && !(await b.evalIn(`document.readyState === 'complete' && !!document.querySelector('p')`)); i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(await b.evalIn('new Date().toISOString()'), '2026-01-15T12:00:00.000Z');
    assert.equal(await b.evalIn(`getComputedStyle(document.querySelector('p')).transitionDuration`), '0s');
  } finally { b.close(); }
});

test('two recordings of the real page in Chrome read the same, and a planted bad case is counted in the real model', { skip: !findChrome() && 'no Chrome here', timeout: 240000 }, async () => {
  const opts = { sizes: { desktop: SIZES.desktop }, screens: { home: SCREENS.home, outcome: SCREENS.outcome }, keys: ['?'], clicks: 2 };
  const [a, b] = await Promise.all([record(opts), record(opts)]); // side by side: each in its own Chrome
  const cells = Object.values(a.sizes.desktop);
  assert.ok(cells.every(c => c.controls.length > 3), 'the page draws its controls');
  assert.equal(compare(a, b).count, 0, compare(a, b).first.join('; '));
  assert.ok(plantsCaught(a), 'a moved and a dead button are counted in the real model');
});

test('the shards hold every cell once and join into the model of one recording', () => {
  const cells = Object.keys(SIZES).flatMap(size => Object.keys(SCREENS).map(screen => [size, screen]));
  const part = i => ({ sizes: Object.fromEntries(Object.keys(SIZES).map(size => [size, Object.fromEntries(Object.keys(SCREENS).filter(screen => inShard(size, screen, [i, 8])).map(screen => [screen, `${size}/${screen}`]))])) });
  const parts8 = [1, 2, 3, 4, 5, 6, 7, 8].map(part);
  for (const [size, screen] of cells) assert.equal(parts8.filter(p => p.sizes[size][screen]).length, 1, `${size}/${screen}`);
  assert.deepEqual(Object.values(joinShards(parts8).sizes).flatMap(Object.values), cells.map(c => c.join('/')));
  assert.throws(() => joinShards(parts8.slice(1)), /no shard recorded/);
});

// A shard records a screen with other screens before it than a single recording does, so nothing an earlier screen leaves may show.
test('a screen reads the same whatever was recorded before it', { skip: !findChrome() && 'no Chrome here', timeout: 240000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'fec-root-')) + '/';
  // The page shows one more button for each thing left behind: storage by any earlier load, a cookie by an earlier screen.
  writeFileSync(join(root, 'index.html'), `<!doctype html><body><div id="main"></div><script>
    const left = { local: localStorage.getItem('k'), session: sessionStorage.getItem('k'), cookie: document.cookie && document.cookie !== 'k=' + location.hash.slice(2) };
    localStorage.setItem('k', '1'); sessionStorage.setItem('k', '1'); if (!document.cookie) document.cookie = 'k=' + location.hash.slice(2); // the first screen's cookie stays
    document.getElementById('main').innerHTML = '<button data-act="go">Go</button>' + Object.keys(left).filter(n => left[n]).map(n => '<button>' + n + '</button>').join('');
  </script>`);
  try {
    const opts = { root, sizes: { desktop: SIZES.desktop }, keys: ['?'], clicks: 1 };
    const after = await record({ ...opts, screens: { first: '#/a', second: '#/b' } });
    const alone = await record({ ...opts, screens: { first: '#/a', second: '#/b' }, shard: [2, 2] });
    assert.deepEqual(after.sizes.desktop.second, alone.sizes.desktop.second);
    for (const cell of Object.values(after.sizes.desktop)) assert.deepEqual(cell.controls.map(c => c.k), ['button|go|Go#0']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a recording waits for the page fonts and pictures before it measures any control', async () => {
  const seen = [];
  const doc = { fonts: { ready: new Promise(r => setTimeout(() => { seen.push('fonts'); r(); }, 20)) }, images: [{ complete: true }, { complete: false, set onload(f) { setTimeout(() => { seen.push('image'); f(); }, 20); }, set onerror(f) {} }] };
  await new Function('document', 'return ' + ASSETS)(doc);
  assert.deepEqual(seen.sort(), ['fonts', 'image']);
});

test('a screen reads as the places two loads in a row agree on', async () => {
  const run = async seq => { let n = 0; const got = await agreed(async () => seq[n++], { tries: 4 }); return [got, n]; };
  assert.deepEqual(await run(['a', 'b', 'b', 'c']), ['b', 3]);
  assert.deepEqual(await run(['a', 'a']), ['a', 2]);
  assert.deepEqual(await run(['a', 'b', 'c', 'd']), ['d', 4]);
});

test('the page draws again once its font has arrived, so a box is not left at the height it had in the fallback font, and the graph opens its first view again', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /st\.view = null; invalidate\(\);[\s\S]*fonts\?\.ready\?\.then\(again\)[\s\S]*addEventListener\?\.\('loadingdone', again\)/);
});

test('a graph view nobody has moved is placed again when the floating tools change height, and a moved view stays', async () => {
  const { readFileSync } = await import('node:fs');
  const render = readFileSync(new URL('../web/graph/render.js', import.meta.url), 'utf8');
  assert.match(render, /if \(st\.view && !st\.touched && st\.edge !== edge\) st\.view = null;/);
  assert.match(render, /st\.touched = false; st\.edge = edge;/);
  const input = readFileSync(new URL('../web/graph/input.js', import.meta.url), 'utf8');
  assert.equal((input.match(/st\.touched = true/g) ?? []).length, 4, 'every pan, drag and zoom marks the view as moved');
});

test('a click is judged against the page read right before it, so a late redraw is not counted as the click', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../scripts/front-end-check.mjs', import.meta.url), 'utf8');
  assert.match(src, /const was = await act\(\); if \(was !== false/);
  assert.match(src, /const was = await settled\(b\.evalIn\);\s*await clickAt\(b\.s, now\.cx, now\.cy\);\s*return was;/);
});

// ---- the parts check: one copy of each button, card, row, dialog and badge in each app ----
const files = app => [{ path: app.home, text: 'export const button = () => `<button class="btn">`;' }, { path: `${app.dir}/a.js`, text: 'import x from "./parts.js";' }, { path: `${app.dir}/b.js`, text: '' }, { path: `${app.dir}/c.js`, text: '' }, { path: `${app.dir}/s.css`, text: '.keep { color: red }' }];

test('parts: the page and the Mac app hold no second copy of any part', () => {
  assert.equal(run('parts').trim(), '0');
  for (const app of Object.values(PART_APPS)) assert.equal(partCopies(readApp(app), app).count, 0, app.dir);
});

test('parts: a planted restyled copy of each of the five parts, in each app, markup and style, is counted', () => {
  assert.deepEqual(Object.keys(PART_CLASSES), ['button', 'badge', 'dialog', 'row', 'card']);
  for (const app of Object.values(PART_APPS)) {
    assert.equal(plants(app).length, 10);
    for (const p of plants(app)) assert.equal(partCopies([...files(app), p], app).count, 1, `${app.dir} ${p.path}`);
    assert.ok(plantsCounted(files(app), app));
  }
});

test('parts: the part\'s own file and its variants are not copies; a second drawing is', () => {
  const app = PART_APPS.page;
  const css = (path, text) => ({ path, text });
  assert.equal(partCopies([...files(app), css('web/home.css', '.btn.lg { height: 40px } .garr .tbtn { gap: 2px }')], app).count, 0);
  assert.equal(partCopies([...files(app), css('web/home.css', '.btn { height: 40px }')], app).count, 1);
  assert.equal(partCopies([...files(app), css('web/app.css', '.btn { height: 40px } .btn:hover { x: 1 }')], app).count, 0, 'the part\'s own style file');
  assert.equal(partCopies([...files(app), { path: 'web/views/x.js', text: 'const a = `<div class="st-card"><div class="st-row">`;' }], app).count, 2);
  const mac = PART_APPS.mac;
  assert.equal(partCopies([...files(mac), css('mac/onboarding/onboarding.css', '.btn { height: 40px }')], mac).count, 1);
  assert.equal(partCopies([...files(mac), css('mac/onboarding/appui.css', '.appui.appui .btn { height: 40px }')], mac).count, 0);
});

test('parts: prints 999, never 0, when an app cannot be read or a planted copy is not counted', () => {
  const read = app => files(app);
  assert.equal(parts(read), 0);
  assert.equal(parts(() => []), FAIL);
  assert.equal(parts(() => { throw new Error('unreadable'); }), FAIL);
  assert.equal(parts(read, { count: () => ({ count: 0, first: [] }) }), FAIL, 'a counter that misses the planted copies');
  assert.equal(parts(app => files(app).filter(f => f.path !== app.home)), FAIL, 'no parts file');
});

test('same fetches first when the saved result is missing, unreadable or over an hour old', () => {
  const d = mkdtempSync(join(tmpdir(), 'fe-fetch-')), f = join(d, 'r.json'), now = Date.now();
  try {
    assert.equal(needsFetch(f, now), true, 'missing');
    writeFileSync(f, 'not json'); assert.equal(needsFetch(f, now), true, 'unreadable');
    writeFileSync(f, JSON.stringify({ at: now - 36e5 - 1000 })); assert.equal(needsFetch(f, now), true, 'old');
    writeFileSync(f, JSON.stringify({ at: now - 60e3 })); assert.equal(needsFetch(f, now), false, 'fresh');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

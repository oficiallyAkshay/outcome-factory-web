// The list of media cases: every case has a check in the page script, every shape is seeded, the pictures are real PNG files, and the
// waiting list names only known cases and open tickets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { CASES, SHAPES, PLACES, WAITING, buildMediaCases } from './media-cases-list.mjs';
import { seedShapes, seedMany, png } from '../scripts/media/seed.mjs';
import { PLANTS } from '../scripts/media/plants.mjs';
import { TICKET } from '../scripts/media/judge.mjs';
import { macCases, probeScript } from '../scripts/media/mac-run.mjs';
import { sizesOf, phasesOf } from '../scripts/media-browser.mjs';

const body = readFileSync(new URL('../scripts/media/checks.js', import.meta.url), 'utf8');

test('[list] the table of the ticket is whole: 12 cases, each on shapes that exist, in three places', () => {
  assert.equal(CASES.length, 12);
  assert.deepEqual(PLACES, ['chrome', 'webkit', 'mac-app']);
  const shapes = SHAPES.map(s => s.key);
  assert.equal(shapes.length, 14);
  for (const [key, , on] of CASES) { assert.ok(on.length, key); for (const s of on) assert.ok(shapes.includes(s), `${key} names the shape ${s}`); }
  const all = buildMediaCases();
  assert.equal(new Set(all.map(c => `${c.key}|${c.place}`)).size, all.length);
  for (const [key, , on] of CASES) assert.equal(all.filter(c => c.case === key).length, on.length * PLACES.length);
});

test('[list] every case has a check in the page script, and no check is for an unknown case', () => {
  const checks = [...body.matchAll(/^ {2}async '([a-z-]+)'\(\)/gm)].map(m => m[1]);
  assert.deepEqual(checks.sort(), CASES.map(c => c[0]).sort());
  new (Object.getPrototypeOf(async function () {}).constructor)('CASE', 'SHAPE', 'PHASE', 'SIZE', body); // it parses as the body of an async function
});

test('[list] each shape is seeded as one open question, with the pictures it names', () => {
  const asked = [], blobs = [];
  const db = { upsertTicket() {}, putBlob: (data, type) => { blobs.push(type); return `h${blobs.length}`.padEnd(64, '0'); } };
  const m = seedShapes({ db, ask: (_d, id, q) => asked.push({ id, q }) });
  assert.deepEqual(m.map(x => x.shape), SHAPES.map(s => s.key));
  assert.deepEqual(asked.map(a => a.id), SHAPES.map(s => `M-${s.key}`));
  for (const s of SHAPES) {
    const x = m.find(y => y.shape === s.key), q = asked.find(a => a.id === `M-${s.key}`).q;
    assert.equal(x.drawn, s.pair ? 2 : s.optionPictures ?? s.pictures ?? 0, s.key);
    assert.equal(q.choices.filter(c => c.images).length, s.optionPictures ?? 0, s.key);
    assert.ok(q.text.includes(`M-${s.key}`), 'the question names its own id, so a page can tell it from another');
    assert.equal(q.attachments.filter(a => a.type === 'video/mp4').length, s.videos ?? 0);
    if (s.multi) assert.equal(q.multi, true);
  }
  assert.ok(asked.find(a => a.id === 'M-long').q.text.length > 3000);
  const one = seedShapes({ db, ask: () => {} }, { prefix: 'L1-', only: 'four', salt: 5 });
  assert.deepEqual(one.map(x => x.id), ['L1-four']);
});

test('[list] the board of many questions holds 70 open questions and 100 pictures', () => {
  const asked = [];
  const db = { upsertTicket() {}, putBlob: () => 'x'.repeat(64) };
  const ids = seedMany({ db, ask: (_d, id, q) => asked.push(q) });
  assert.equal(ids.length, 70);
  assert.equal(asked.reduce((n, q) => n + q.attachments.length, 0), 100);
});

test('[list] a picture is a PNG file whose chunks check out, and a tall one is tall', () => {
  const b = png(40, 6000, 3);
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(b.readUInt32BE(16), 40); assert.equal(b.readUInt32BE(20), 6000);
  const idat = b.subarray(b.indexOf('IDAT') + 4, b.indexOf('IEND') - 8 + 4);
  assert.equal(inflateSync(b.subarray(b.indexOf('IDAT') + 4, b.indexOf('IDAT') + 4 + b.readUInt32BE(b.indexOf('IDAT') - 4))).length, 6000 * (1 + 40 * 3));
  assert.ok(idat.length > 0);
  assert.notDeepEqual(png(4, 4, 1), png(4, 4, 2));
});

test('[list] the waiting list names known cases and open tickets, and the cases of the Mac app are all in the list', () => {
  const keys = buildMediaCases().map(c => c.key);
  for (const w of WAITING) { assert.ok(keys.includes(w.key), `${w.key} is no case`); assert.match(w.ticket, TICKET); assert.ok(w.why); }
  assert.equal(macCases().length, CASES.reduce((n, c) => n + c[2].length, 0));
  const script = probeScript(macCases()[0], '1');
  assert.match(script, /const CASE = "loaded-before-click"/);
  assert.match(script, /return JSON\.stringify/);
  new (Object.getPrototypeOf(async function () {}).constructor)(script);
});

test('[list] the options case runs at three sizes and the second open in two phases', () => {
  const by = k => buildMediaCases().find(c => c.case === k);
  assert.deepEqual(sizesOf(by('options-in-reach')), ['1440x900', '1280x720', '390x800']);
  assert.deepEqual(phasesOf(by('second-open')), ['1', '2']);
  assert.deepEqual(sizesOf(by('one-scroll')), ['1440x900']);
});

test('[list] each planted fault names a case, changes the page or the faults, and keeps the page whole', () => {
  const html = '<html><head></head><body></body></html>';
  for (const [name, p] of Object.entries(PLANTS)) {
    assert.ok(CASES.some(c => c[0] === p.case), name);
    assert.ok(p.says instanceof RegExp, `${name} says what its red row must say`);
    assert.ok(p.html(html).includes('</head>'), name);
  }
  assert.notEqual(PLANTS.squeezed.html(html), html);
  const s = { gate: false, clicked: true, delay: 0 };
  PLANTS.late.state(s); assert.equal(s.gate, true); assert.equal(s.clicked, false);
  PLANTS['no-placeholder'].state(s); assert.equal(s.delay, 600);
});

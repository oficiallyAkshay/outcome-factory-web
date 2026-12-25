// The tour's script, keys, geometry and markup: pure data in, data or markup out. How it looks and moves is checked on the served
// page (?demo&tour) by eye; these hold the words, the order, and the rules that keep it on screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_STOPS, TOUR_END, TOUR_TOTAL, TOUR_HOME, clampStop, stopAt, buttonsFor, keyAct, cameraFor, reframe, placeCaption } from '../web/model/tour.js';
import { tourLayerHtml, tourCapHtml, tourErrorHtml } from '../web/views/tour.js';

test('four stops and an end, in order and words', () => {
  assert.equal(TOUR_TOTAL, 4);
  assert.deepEqual(TOUR_STOPS.map(s => [s.n, s.title, s.words]), [
    [1, 'Say what done looks like.', 'Start an outcome here. It is worked on until every Done when line is true.'],
    [2, 'Every turn ends with a verdict.', 'This shows how close it is to done.'],
    [3, 'It asks when it needs you.', 'Only what only you can decide.'],
    [4, 'It learns you.', 'Keep or drop anything it learned.'],
  ]);
  assert.equal(TOUR_END.title, 'Start an outcome whenever you\'re ready.');
  assert.equal(TOUR_END.n, 5); assert.ok(TOUR_END.end);
  assert.equal(TOUR_HOME, '#/outcomes/OF-40');
});

test('each stop points at one real part of the page, and that part comes alive', () => {
  assert.deepEqual(TOUR_STOPS.map(s => s.anchors[0]), ['#main .rail-new', '#main .rail .cd[data-out="OF-40"]', '#main .needs-sum', '#tabs a[href="#/learning"]']);
  assert.deepEqual(TOUR_STOPS.map(s => s.alive), ['press', 'fill', 'pulse', 'land']);
  assert.equal(TOUR_END.anchors[0], '#main .rail-new'); // the end goes back to where you start one
  for (const s of TOUR_STOPS) assert.ok(s.anchors.length >= 1 && s.names, `stop ${s.n}`);
});

test('a stop number is kept inside 1 to 5, and 5 is the end', () => {
  for (const [n, want] of [[0, 1], [-3, 1], ['x', 1], [undefined, 1], [null, 1], [1, 1], ['3', 3], [2.9, 2], [5, 5], [9, 5], [Infinity, 5]]) assert.equal(clampStop(n), want, String(n));
  assert.equal(stopAt(5), TOUR_END); assert.equal(stopAt(99), TOUR_END); assert.equal(stopAt(2), TOUR_STOPS[1]); assert.equal(stopAt(0), TOUR_STOPS[0]);
});

test('the buttons carry their keys: Return goes on, the left arrow goes back, the end has Start again and Done', () => {
  assert.deepEqual(buttonsFor(1), [{ act: 'next', label: 'Next', key: '↵', main: true }]);
  assert.deepEqual(buttonsFor(3).map(b => [b.act, b.label, b.key]), [['back', 'Back', '←'], ['next', 'Next', '↵']]);
  assert.deepEqual(buttonsFor(4).map(b => b.label), ['Back', 'Next']);
  assert.deepEqual(buttonsFor(5).map(b => [b.act, b.label, b.key, !!b.main]), [['again', 'Start again', 'R', false], ['end', 'Done', '↵', true]]);
  assert.deepEqual(buttonsFor(42), buttonsFor(5));
});

test('the keys: Return and the right arrow go on, the left arrow goes back, Esc ends, R starts again at the end only', () => {
  assert.equal(keyAct('Enter', 1), 'next'); assert.equal(keyAct('ArrowRight', 2), 'next'); assert.equal(keyAct(' ', 4), 'next');
  assert.equal(keyAct('ArrowLeft', 1), null); assert.equal(keyAct('ArrowLeft', 2), 'back'); assert.equal(keyAct('ArrowLeft', 5), 'back');
  assert.equal(keyAct('Escape', 1), 'end'); assert.equal(keyAct('Escape', 5), 'end');
  assert.equal(keyAct('Enter', 5), 'end'); assert.equal(keyAct('ArrowRight', 5), null);
  assert.equal(keyAct('r', 5), 'again'); assert.equal(keyAct('R', 5), 'again'); assert.equal(keyAct('r', 2), null);
  assert.equal(keyAct('c', 1), null); assert.equal(keyAct('t', 3), null);
});

test('the camera grows the page round the part, and a box measured under one camera is found under another', () => {
  assert.deepEqual(cameraFor(null), { k: 1, x: 0, y: 0 });
  const box = { left: 100, top: 200, width: 40, height: 20 }, cam = cameraFor(box);
  assert.ok(cam.k > 1 && cam.x < 0 && cam.y < 0);
  const under = reframe(box, { k: 1, x: 0, y: 0 }, cam);
  // The part's centre stays where it was: the page grows round it.
  assert.ok(Math.abs(under.left + under.width / 2 - 120) < 0.01 && Math.abs(under.top + under.height / 2 - 210) < 0.01);
  const back = reframe(under, cam, { k: 1, x: 0, y: 0 });
  for (const k of Object.keys(box)) assert.ok(Math.abs(back[k] - box[k]) < 1e-9, k);
});

test('the words go beside the part with room, and never leave the window', () => {
  const view = { width: 1200, height: 800 }, cap = { width: 460, height: 160 };
  assert.equal(placeCaption({ left: 10, top: 120, width: 180, height: 60 }, cap, view).side, 'right');
  assert.equal(placeCaption({ left: 900, top: 120, width: 280, height: 200 }, cap, view).side, 'below');
  assert.equal(placeCaption({ left: 900, top: 500, width: 280, height: 200 }, cap, view).side, 'left');
  assert.equal(placeCaption({ left: 200, top: 30, width: 80, height: 30 }, cap, view).side, 'below'); // a tab in the bar: under it
  const inside = p => p.left >= 24 && p.top >= 24 && p.left + Math.min(cap.width, view.width - 48) <= view.width - 24 && p.top + cap.height <= view.height - 24;
  for (const b of [{ left: 0, top: 0, width: 1200, height: 800 }, { left: -50, top: 790, width: 30, height: 30 }, { left: 1190, top: -20, width: 10, height: 10 }, { left: 10, top: 760, width: 180, height: 60 }, null]) {
    const p = placeCaption(b, cap, view);
    assert.ok(inside(p), `${JSON.stringify(b)} -> ${JSON.stringify(p)}`);
  }
  const tiny = placeCaption({ left: 10, top: 10, width: 20, height: 20 }, cap, { width: 300, height: 200 });
  assert.equal(tiny.left, 24); assert.ok(tiny.top >= 24);
});

test('a step\'s markup: the line word by word, the quiet line, the buttons with keys inside', () => {
  const s1 = tourCapHtml(TOUR_STOPS[0]);
  assert.match(s1, /<span class="w">Say<\/span> <span class="w">what<\/span>/);
  assert.match(s1, /id="tour-title"/); assert.match(s1, /class="tour-say" id="tour-words">Start an outcome here\./);
  assert.match(s1, /Step 1 of 4/);
  assert.match(s1, /data-tour="next" data-main>Next<kbd>↵<\/kbd>/);
  assert.doesNotMatch(s1, /data-tour="back"/);
  assert.match(tourCapHtml(TOUR_STOPS[1]), /data-tour="back">Back<kbd>←<\/kbd>/);
  const end = tourCapHtml(TOUR_END);
  assert.match(end, /class="tour-t big"/); assert.match(end, /you&#39;re|you're/);
  assert.match(end, /data-tour="again">Start again<kbd>R<\/kbd>/); assert.match(end, /data-tour="end" data-main>Done<kbd>↵<\/kbd>/);
  assert.doesNotMatch(end, /Step 5/);
});

test('the layer holds one spotlight of four corners and four edges, five dots, and End tour with its key', () => {
  const html = tourLayerHtml();
  assert.equal((html.match(/class="tour-c /g) ?? []).length, 4);
  assert.equal((html.match(/class="tour-e /g) ?? []).length, 4);
  assert.equal((html.match(/class="tour-halo"/g) ?? []).length, 1);
  assert.equal((html.match(/<i><\/i>/g) ?? []).length, TOUR_TOTAL + 1);
  assert.match(html, /data-tour="end">End tour <kbd>esc<\/kbd>/);
});

test('every string is escaped, and a failed sample says why with the way out', () => {
  const err = tourErrorHtml('<b>no answer</b>');
  assert.doesNotMatch(err, /<b>no/); assert.match(err, /&lt;b&gt;no answer/); assert.match(err, /data-tour="end"/);
  assert.doesNotMatch(tourCapHtml({ ...TOUR_STOPS[0], title: '<i>x</i>', words: '<u>y</u>' }), /<i>x|<u>y/);
});

// A covered or hidden window draws no frames, so an animation's finished never comes. A move still ends on real time, at its end state.
test('a move ends on real time when no frame comes', async () => {
  const { play } = await import('../web/ui/motion.js');
  let finished = false;
  const anim = { finished: new Promise(() => {}), finish() { finished = true; }, cancel() {} };
  const el = { animate: () => anim };
  const t0 = Date.now();
  await play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 60 });
  assert.ok(finished, 'the move was finished, not dropped');
  assert.ok(Date.now() - t0 < 1000);
});

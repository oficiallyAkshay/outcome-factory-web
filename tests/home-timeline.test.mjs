// Home's time line: proof waits in the plan, a proof drawn as one line with one fingerprint (bending into the lane it holds, up or down),
// the day and hour under the pointer, and zoom and pan that keep their place (model/home-plan.js, model/proof-time.js, ui/timescale.js).
process.env.TZ = 'America/New_York'; // before any Date is made: the reader's own zone, here the engine's too
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homePlan, HOURS } from '../web/model/home-plan.js';
import { lineProof } from '../web/model/proof-time.js';
import { homeHtml } from '../web/views/home.js';
import { demoData } from '../web/model/home-data.js';
import { attachTimescale, view, clampView, zoomView } from '../web/ui/timescale.js';

const HOUR = 36e5, now = Date.UTC(2026, 11, 22, 15, 0), B = HOURS.build;
const T = (id, lane, o = {}) => ({ id, lane, job: 'build', intent: 'open', stage: 'ready', rank: 0, blockers: [], ...o });
const lanes = [{ id: 'a', slots: 1, off: false }, { id: 'b', slots: 1, off: false }];
// Outcome O has no open tickets; its one line waits for its proof. X, in lane b, waits for the outcome O.
const plan = (line, extra = {}) => homePlan([T('O', 'a', { job: 'outcome', title: 'Parent: O', lines: [line] }), T('X', 'b', { blockers: ['O'], ...extra }), T('Y', 'a')], { lanes, total: 2, now });
const start = p => Math.max(...p.spans.map(s => s[0]));

test('a ticket that waits for an outcome starts at the earliest end of its proof: a window, a clock time, an event, a held-until mark', () => {
  const window = plan({ text: 'Stays green', proof: { window: { count: 2, unit: 'days' }, trigger: { type: 'event' } } });
  assert.ok(Math.abs(start(window) - 48) < 1e-6, 'a 2 day window from its first passing check');
  const clock = plan({ text: 'Nightly', at: now - 2 * HOUR, proof: { trigger: { type: 'clock', every: 6, unit: 'hours' } } });
  assert.ok(Math.abs(start(clock) - 4) < 1e-6, 'the next check of a 6 hour clock, 2 hours after the last');
  const event = plan({ text: 'Owner signs off', proof: { trigger: { type: 'event' } } });
  assert.ok(start(event) < 1e-6, 'an awaited event comes at once');
  const held = plan({ text: 'Held', proof: { window: { count: 9, unit: 'days' }, trigger: { type: 'event' } }, mark: { state: 'waiting', reason: 'held since 2026-12-22 09:00 until 2026-12-24 15:00' } });
  assert.ok(Math.abs(start(held) - 48) < 1e-6, 'the exact end of the mark wins over the window');
  const own = plan({ text: 'Held', proof: { window: { count: 9, unit: 'days' }, trigger: { type: 'event' } }, mark: { state: 'waiting', reason: 'held since 4:00 AM on 22 Dec, until 10:00 AM on 24 Dec' } });
  assert.ok(Math.abs(start(own) - 48) < 1e-6, "the same end in the engine's own zone");
  assert.equal(lineProof({ state: 'met', proof: {} }, now, false).after, 0, 'a met line waits for nothing');
});

test('an outcome with a blocker of its own holds its tickets too', () => {
  const ts = [T('Z', 'a', { job: 'outcome', title: 'Parent: Z', lines: [{ text: 'z', proof: { window: { count: 1, unit: 'days' }, trigger: { type: 'event' } } }] }),
    T('P', 'b', { job: 'outcome', title: 'Parent: P', blockers: ['Z'], lines: [{ text: 'p' }] }), T('K', 'b', { parent: 'P' })];
  const p = homePlan(ts, { lanes, total: 2, now });
  assert.ok(Math.abs(start(p) - 24) < 1e-6, 'K starts when the proof of Z is met');
});

test('"without you" ends at the first hour nothing can run; all done counts the proof wait; answers free agent-hours', () => {
  const p = plan({ text: 'Stays green', proof: { window: { count: 2, unit: 'days' }, trigger: { type: 'event' } } });
  assert.ok(Math.abs(p.dry - B) < 1e-6, 'only Y runs before the wait');
  assert.ok(Math.abs(p.hours - (48 + B)) < 1e-6, 'all done is after the proof');
  const q = homePlan([T('a1', 'a'), T('q', 'a', { job: 'owner', stage: 'waiting' }), T('a2', 'a', { blockers: ['q'] })], { lanes, total: 2, asking: new Set(['q']), now });
  assert.ok(Math.abs(q.freed - B) < 1e-6 && q.add > 0, 'the work an answer frees is counted in agent-hours');
});

// ---- the drawing -----------------------------------------------------------------------------------------------------------------
function drawn(i, j) {
  const D = demoData(now), streams = D.streams.map(s => ({ ...s, waits: [], held: s.held ?? [] })), proof = { id: 'P', title: 'Parent: Pay', lane: streams[j].id, line: 'Stays green', built: 1 };
  streams[i].waits = [{ from: 1, to: 30, after: null, proof }];
  return homeHtml({ ...D, streams }, { now });
}
test('a proof draws as one line with one fingerprint; one that holds work in another workstream bends into that lane, up or down', () => {
  const up = drawn(0, 2), down = drawn(2, 0), own = drawn(1, 1);
  for (const h of [up, down, own]) { assert.equal(h.match(/class="hx-proof/g).length, 1, 'one line'); assert.equal(h.match(/class="hx-print"/g).length, 1, 'one fingerprint'); assert.match(h, /Done [^<]* at the earliest/); }
  assert.match(up, /class="hx-bend up"/); assert.match(down, /class="hx-bend"/);
  assert.doesNotMatch(down, /class="hx-bend up"/); assert.doesNotMatch(own, /hx-bend/, 'a proof in its own lane has no bend');
  assert.match(up, /Holds work in/, 'its card names what it holds');
});
test('the figures read in minutes under an hour, and all done is dated', () => {
  const D = demoData(now), h = homeHtml({ ...D, dry: 0.5, hours: 60, freed: 0.25 }, { now });
  assert.match(h, /<b>30 min<\/b>/); assert.match(h, /all done <b>[A-Z][a-z]{2} \d+<\/b> at the earliest/); assert.match(h, /<b>\+15 min<\/b><span>agent-hours if you answer/);
});

// ---- zoom, pan and the hour under the pointer --------------------------------------------------------------------------------------
function page(span = 100) {
  const on = {}, root = { style: { v: {}, setProperty(k, x) { this.v[k] = x; } }, classList: new Set(), addEventListener() {} };
  root.classList.add = x => Set.prototype.add.call(root.classList, x); root.classList.remove = x => root.classList.delete(x); root.classList.contains = x => root.classList.has(x);
  const chip = { textContent: '', offsetWidth: 80, style: {} }, flags = new Set();
  const el = { dataset: { span: String(span), now: String(now) }, style: {}, firstElementChild: chip, parentElement: { getBoundingClientRect: () => ({ left: 100, right: 1112, width: 1012 }) },
    classList: { toggle: (k, on) => (on ? flags.add(k) : flags.delete(k)), remove: k => flags.delete(k) } };
  const doc = { documentElement: root, querySelector: () => el, addEventListener: (k, f) => (on[k] ??= []).push(f) };
  let redraws = 0; const zoom = attachTimescale(doc, () => redraws++);
  const target = { closest: s => (/hx-rows|hx-axis/.test(s) ? target : null) }, page = { closest: () => null };
  const fire = (k, e) => { const ev = { target, preventDefault() { this.stopped = true; }, stopPropagation() {}, ...e }; for (const f of on[k] ?? []) f(ev); return ev; };
  return { fire, zoom, chip, flags, root, page, redraws: () => redraws };
}
test('zoom keeps the hour under the pointer in place and stops at 6 hours and at the full span', () => {
  const span = 120, v = zoomView({ z: 1, x: 0 }, 2, .25, span), hourAt = (u, p) => (u.x + p) / u.z * span;
  assert.ok(Math.abs(hourAt(v, .25) - hourAt({ z: 1, x: 0 }, .25)) < 1e-9, 'the hour under the pointer stays');
  assert.equal(zoomView({ z: 1, x: 0 }, 1000, .5, span).z, span / 6, 'no closer than 6 hours across');
  assert.deepEqual(zoomView({ z: 2, x: 1 }, .001, .5, span), { z: 1, x: 0 }, 'no wider than all of it');
  assert.deepEqual(clampView(3, 9, span), { z: 3, x: 2 }, 'a pan stops at the end');
});
test('pointing shows the day, date and hour under the pointer, also zoomed and panned; a pinch or Command-scroll zooms, a drag pans, up and down scrolls the page', () => {
  const t = page(100); Object.assign(view, { z: 1, x: 0 });
  t.fire('pointermove', { clientX: 600, clientY: 10 });
  const fmt = h => new Date(now + h * HOUR).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });
  assert.equal(t.chip.textContent, fmt(500 / 1000 * 100), 'the middle of the line is hour 50');
  assert.ok(t.flags.has('on'));
  const z = t.fire('wheel', { clientX: 600, ctrlKey: true, deltaY: -100, deltaX: 0 });
  assert.ok(z.stopped && view.z > 1, 'Control (a pinch) zooms'); assert.equal(t.chip.textContent, fmt(50), 'the hour under the pointer holds');
  const zoomed = view.z; t.fire('wheel', { clientX: 600, metaKey: true, deltaY: -50, deltaX: 0 }); assert.ok(view.z > zoomed, 'Command zooms');
  const up = t.fire('wheel', { clientX: 600, deltaY: 120, deltaX: 3 }); assert.ok(!up.stopped, 'up and down scrolls the page');
  const x0 = view.x; const side = t.fire('wheel', { clientX: 600, deltaX: 80, deltaY: 2 }); assert.ok(side.stopped && view.x > x0, 'sideways scroll pans');
  t.fire('pointermove', { clientX: 300, clientY: 10 }); assert.equal(t.chip.textContent, fmt((view.x + (200 / 1000)) / view.z * 100), 'zoomed and panned, the chip reads the hour there');
  assert.equal(t.root.style.v['--hx-z'], view.z); assert.equal(t.root.style.v['--hx-x'], view.x);
});
test('a drag pans, opens no link, and the view survives a redraw', async () => {
  const t = page(100); Object.assign(view, { z: 4, x: 1 });
  t.fire('pointerdown', { clientX: 500, button: 0 }); t.fire('pointermove', { clientX: 400, button: 0 });
  assert.ok(view.x > 1, 'dragging left moves the view right'); assert.ok(t.root.classList.has('hx-drag'));
  t.fire('pointerup', {}); const click = t.fire('click', {}); assert.ok(click.stopped, 'the click that ends a drag is swallowed');
  assert.ok(!t.fire('click', {}).stopped, 'the next click goes through');
  await new Promise(r => setTimeout(r, 150)); assert.equal(t.redraws(), 1, 'one redraw follows the move'); assert.ok(view.z === 4, 'the place is kept after it');
  t.zoom(0); assert.deepEqual({ z: view.z, x: view.x }, { z: 1, x: 0 }, 'Show all goes back');
  t.zoom(2); assert.equal(view.z, 2, '+ zooms around the middle');
  const g = t.fire('gesturechange', { clientX: 600, scale: 1.5 }); assert.ok(g.stopped && view.z > 2, 'a Mac gesture zooms');
});

test('a proof that must hold a year or more is no part of the plan', async () => {
  const { lineProof } = await import('../web/model/proof-time.js');
  const line = count => ({ proof: { window: { count, unit: 'days' }, trigger: { type: 'clock', at: '09:00' } } });
  assert.deepEqual(lineProof(line(3650), Date.now(), false), { after: 0 });
  const held = { ...line(3650), mark: { state: 'waiting', reason: 'held since 4:10 PM on 1 Jan, until 4:10 PM on 29 Dec 2036' } };
  assert.deepEqual(lineProof(held, Date.now(), false), { after: 0 }, 'also while its hold runs');
  assert.ok(lineProof(line(3), Date.now(), false).at > 72, 'a short window still counts');
});

// Home drawn from every real state, with made-up names: the states, the page that holds one of them, and the checks the browser runs on
// it. Shared by tests/0-home-states-fit.test.mjs (which fails on a fault) and the pictures of the pull request.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { marked } from '../../web/model/home-data.js';

export const repo = fileURLToPath(new URL('../..', import.meta.url));
export const NOW = Date.UTC(2026, 11, 22, 15, 0);
export const WIDTHS = [420, 1440, 2200]; // the app's smallest window (mac/main.swift minSize), 1440, and a wide window

const LONG = 'Customer onboarding email templates for every supported locale';
const SIGN = n => ({ id: `AB-${n}`, title: `Hold the release until check ${n} is green` });
let k = 0;
const stream = (name, o = {}) => {
  const run = o.run ?? [[0, 12]], slots = o.slots ?? 3;
  return { id: o.id ?? `s${++k}`, name, n: o.n ?? 6, slots, used: o.used ?? Math.min(slots, 2), peak: o.peak ?? slots, run, hours: run.length ? run.at(-1)[1] : 0, work: o.work ?? 12, waits: o.waits ?? [],
    asks: o.asks ?? 0, paused: !!o.paused, signs: o.signs ?? [], ideas: o.ideas ?? 0, desc: '', held: o.held ?? (o.asks ? [{ from: o.id ?? `s${k}`, hours: 6 }] : []), ...(o.extra ? { extra: o.extra } : {}) };
};
const place = (name, id, busy, free) => ({ id, name, slots: [...Array.from({ length: busy }, (_, i) => ['s1', 10 + i, `Outcome ${i + 1}`]), ...Array.from({ length: free }, () => null)] });
const names = ['Storefront', 'Mobile app', 'Reports', 'Open source', 'Customer mail', 'Website'];
const many = n => Array.from({ length: n }, (_, i) => stream(i < 6 ? names[i] : `Workstream ${i + 1}`, { id: `m${i}`, slots: 1 + i % 4, run: [[0, 6 + (i * 5) % 40]] }));
const urgent = (streams, ...ids) => ({ count: ids.length, running: 1, ready: ids.length - 1, pushedBack: 3, resumeMs: 36e5, slots: { used: 2, total: 6 }, streams,
  fixes: ids.map((id, i) => ({ id: `AB-${100 + i}`, title: `Fix the checkout crash on a long address line number ${i + 1}`, stage: i ? 'ready' : 'running', stream: id, outcome: id, jumped: i ? ['x'] : [] })) });

function data(streams, o = {}) {
  const ss = marked(streams, Math.max(...streams.map(s => s.hours), 1)), on = ss.filter(s => !s.paused);
  const places = o.places ?? [place('This Mac', 'local', 2, 1), place('Mac mini', 'remote', 3, 3)];
  const hours = Math.max(0, ...on.map(s => s.hours)), work = on.reduce((n, s) => n + s.work, 0);
  return { demo: false, streams: ss, by: o.by === null ? undefined : { running: work, asks: 6, paused: 0, stopped: 0, all: work + 6 }, places, hours, dry: hours, add: 6, work, asks: ss.reduce((n, s) => n + s.asks, 0), paused: false, empty: false, pace: null, ...o.D };
}

// Each state: { D, opts } for homeHtml.
export const STATES = () => {
  k = 0;
  const A = stream('Storefront', { id: 'a', asks: 1 }), B = stream('Mobile app', { id: 'b', slots: 4 }), C = stream('Reports', { id: 'c', slots: 2 });
  return {
    'urgent fixes, one stream': { D: data([A, B, C]), opts: { urgent: urgent(['b'], 'b', 'b', 'b') } },
    'urgent fixes, long names and many signs': { D: data([stream(LONG, { id: 'a', signs: [SIGN(1), SIGN(2), SIGN(3)], room: true, slots: 2, n: 1 }), B, C]), opts: { urgent: urgent(['a', 'b'], 'a', 'a', 'b') } },
    'tracker wait': { D: data([A, stream('Open source', { id: 'o', run: [[0, 6], [14, 26]], waits: [{ from: 6, to: 14, after: 'a' }] }), C]), opts: {} },
    'GitHub wait': { D: data([A, stream('Open source', { id: 'o', run: [[0, 6], [10, 20]], waits: [{ from: 6, to: 10, after: null, why: 'later' }] }), C]), opts: {} },
    'many stop signs': { D: data([stream('Storefront', { id: 'a', signs: [SIGN(1), SIGN(2)] }), stream('Mobile app', { id: 'b', signs: [SIGN(3), SIGN(4), SIGN(5), SIGN(6), SIGN(7)] }), C]), opts: {} },
    'stop sign and room for work': { D: data([stream('Storefront', { id: 'a', signs: [SIGN(1)], slots: 4, n: 2, used: 0, peak: 0 }), B, stream('Reports', { id: 'c', slots: 6, n: 1, used: 0, peak: 0, signs: [SIGN(2), SIGN(3)] })]), opts: {} },
    'questions': { D: data([stream('Storefront', { id: 'a', asks: 3 }), stream('Mobile app', { id: 'b', asks: 12, held: [{ from: 'a', hours: 4 }, { from: 'b', hours: 9 }] }), stream('Reports', { id: 'c', held: [{ from: 'a', hours: 5 }] })]), opts: {} },
    'free slots': { D: data([stream('Storefront', { id: 'a', slots: 8, used: 1, peak: 2, n: 2 }), stream('Mobile app', { id: 'b', slots: 10, used: 0, peak: 0, n: 1 }), C], { places: [place('This Mac', 'local', 0, 4), place('Mac mini', 'remote', 0, 8), place('Railway', 'burst', 0, 6)] }), opts: {} },
    'paused': { D: data([stream('Storefront', { id: 'a', paused: true }), stream('Mobile app', { id: 'b', paused: true, signs: [SIGN(1)] }), stream('Reports', { id: 'c', paused: true, asks: 1 })], { D: { paused: true } }), opts: {} },
    'a stream with no work': { D: data([A, stream('Reports', { id: 'c', n: 0, run: [], work: 0, used: 0, peak: 0 }), B]), opts: {} },
    'long names': { D: data([stream(LONG, { id: 'a', asks: 2, ideas: 3 }), stream('A_name_with_no_break_at_all_that_goes_on_and_on_and_on', { id: 'b', signs: [SIGN(1)], slots: 5 }), C]), opts: {} },
    'one stream': { D: data([A]), opts: {} },
    'twenty streams': { D: data(many(20)), opts: {} },
    'an old engine': { D: data([A, B, C], { by: null, D: { unitsPlan: undefined, creditPlan: undefined } }), opts: { when: null } },
    'no engine': { D: data([A, B, C]), opts: { live: 'offline', when: { at: NOW - 6e5, next: null, sources: [] }, msg: 'The engine is not running, so this is the last page it sent.' } },
  };
};

export const CSS = readFileSync(join(repo, 'web/index.html'), 'utf8').match(/<link rel="stylesheet" href="[^"]+">/g).filter(l => !/manifest|icon/.test(l)).map(l => l.replace('href="', 'href="/web/')).join('');

// The page: the state drawn into the app's main column, then measured. `out` holds the JSON of faults.
export const page = (state, shot = false) => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${CSS}</head>
<body><div class="app"><header class="tb"></header><div class="vbar"></div><main class="full" id="root"></main></div><script type="module">
import { homeHtml } from '/web/views/home.js';
import { findFaults } from '/tests/helpers/home-faults.js';
const S = ${JSON.stringify(state)};
const root = document.getElementById('root');
root.innerHTML = homeHtml(S.D, { now: ${NOW}, width: innerWidth, ...S.opts });
${shot ? '' : "parent.document.getElementById('out').textContent = JSON.stringify(findFaults(root));"}
</script></body></html>`;

// The proof card's charts, drawn by the library in headless Chrome with the page's own styles (web/card/proof-chart.js): each form of
// proof (a number over time, a count to its goal, passes in a row, yes or no) draws its readings, and so do one reading, none and a
// list the engine cut short. Pointing at a reading and the arrow keys write its value, time, result and reason in the line under the
// chart, and neither moves or resizes the card. Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { outcomes } from '../web/model/outcomes.js';
import { lineCardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium'].find(p => p && existsSync(p));
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0), NOW = d(19) + 3_600_000;
const v = (n, value, extra = {}) => ({ kind: 'value', value, made: d(n), counts: true, ...extra });
function html(tp, tab = 'prove') {
  const rec = { line: 1, text: 'A line', state: tp.state === 'met' ? 'met' : 'open', proof: tp.proof, locked: false, waitsFor: 0, nextCheck: d(20), typedProof: tp, parents: [] };
  const ts = [{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: 'Done when\n- A line\n', lines: [rec] }, { id: 'T-1', parent: 'P', stage: 'done', title: 't', updated: 1, line: 1 }];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return lineCardHtml(cardModel(by.P, by).lines[0], NOW, null, tab);
}
const W = LIVE.waiting, withProof = (proof, checkIns, extra = {}) => ({ ...W, proof: { ...W.proof, ...proof }, checkIns, ...extra });
const CASES = {
  line: [html(W), 4, 2],
  'line-one': [html(withProof({}, [v(18, 1.7)])), 1, 0],
  'line-none': [html(withProof({}, [])), 0, 0],
  'line-cut': [html(withProof({}, [v(17, 1.7), v(18, 1.8), v(19, 1.6)], { reason: 'held since 2026-12-12 14:00, 7 days' })), 3, 0],
  count: [html(withProof({ target: { comparison: '>=', number: 5, unit: 'count' }, window: null }, [v(17, 2), v(18, 3), { kind: 'skipped', made: d(19), reason: 'the queue was paused', counts: true }])), 3, 1],
  passes: [html(withProof({ target: { comparison: '<=', number: 0, unit: 'count' } }, [v(15, 0), v(16, 1), v(17, 0), { kind: 'unread', made: d(18), reason: 'the page answered 503', counts: true }])), 4, 1],
  yesno: [html(withProof({ target: 'yes', window: null }, [v(18, true), v(19, false)])), 2, 0]
};
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">${['app', 'cells', 'card'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}
<style>.oc-tk-tip.oc-lt { position:static; visibility:visible; margin:12px }</style></head><body><div id="out">pending</div>
${Object.entries(CASES).map(([k, [h]]) => `<div class="oc-tip oc-tk-tip oc-lt" data-k="${k}">${h}</div>`).join('')}
<script type="module">
import { drawProofCharts } from '/web/card/proof-chart.js';
const out = {}, ev = (el, type, init) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : KeyboardEvent)(type, { bubbles: true, cancelable: true, ...init }));
for (const b of document.querySelectorAll('.oc-lt')) await drawProofCharts(b);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.lc-pc'), svg = pc.querySelector('.pc-draw svg'), read = pc.querySelector('.pc-read'), r0 = b.getBoundingClientRect();
  const o = out[b.dataset.k] = { drawn: pc.classList.contains('pc-on'), svg: !!svg, marks: svg ? svg.querySelectorAll('circle, rect, path').length : 0, note: pc.querySelector('.pc-note')?.textContent ?? '', idle: read.textContent, hover: [], keys: [] };
  const n = JSON.parse(pc.dataset.pc).pts.length;
  if (svg && n) {
    const host = pc.querySelector('.pc-draw'), sr = svg.getBoundingClientRect();
    for (const f of [0.05, 0.95]) { ev(host, 'pointermove', { clientX: sr.left + sr.width * f, clientY: sr.top + 20 }); o.hover.push(read.textContent); }
    ev(host, 'pointerleave', {});
    pc.focus({ preventScroll: true }); o.focused = read.textContent;
    for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) { ev(pc, 'keydown', { key: k }); o.keys.push(read.textContent); }
    o.sel = svg.querySelectorAll('.pc-sel').length;
    ev(pc, 'keydown', { key: 'End' }); o.dupes = [...b.querySelectorAll('.lc-notes .pc-dupe')].length; o.notes = b.querySelectorAll('.lc-notes [data-at]').length;
    const sr2 = svg.getBoundingClientRect(); o.txtOut = [...svg.querySelectorAll('text')].filter(t => { const x = t.getBoundingClientRect(); return x.width && (x.left < sr2.left - 0.5 || x.right > sr2.right + 0.5); }).length;
    o.gap = [parseFloat(getComputedStyle(read).marginTop), parseFloat(getComputedStyle(read).marginBottom)];
    if (b.dataset.k === 'count') { o.rings = []; for (const k of ['Home', 'End']) { ev(pc, 'keydown', { key: k }); const q = svg.querySelector('.pc-sel rect').getBoundingClientRect(); const i = k === 'Home' ? 0 : n - 1; o.rings.push([q.top, q.bottom, q.height]); } o.svgH = svg.getBoundingClientRect().height; }
    ev(host, 'pointerleave', {}); o.pc = pc.querySelector('.pc-note')?.textContent ?? '';
  }
  const r1 = b.getBoundingClientRect(); o.moved = [r1.left - r0.left, r1.top - r0.top, r1.width - r0.width, r1.height - r0.height];
  o.out = [...b.querySelectorAll('*')].filter(e => { const x = e.getBoundingClientRect(); return x.width && (x.left < r1.left - 0.5 || x.right > r1.right + 0.5); }).length;
}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const serve = () => new Promise(ok => {
  const s = createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    const p = normalize(join(repo, url));
    if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  }).listen(0, '127.0.0.1', () => ok(s));
});
test('each form of proof draws its readings with the library; a reading is marked by pointer and arrow keys without moving the card', { skip: !chrome && 'no Chrome here' }, async () => {
  const s = await serve(), prof = mkdtempSync(join(tmpdir(), 'proof-chart-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', '--no-sandbox', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1000,1600', '--virtual-time-budget=6000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`], { timeout: 90000, maxBuffer: 1 << 25 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 300)}`);
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<'));
    for (const [k, [, n]] of Object.entries(CASES)) {
      const r = res[k];
      assert.ok(r?.drawn && r.svg, `${k}: drawn with the library`);
      assert.ok(r.marks >= n, `${k}: a mark for each of its ${n} readings (${r.marks})`);
      assert.deepEqual(r.moved, [0, 0, 0, 0], `${k}: reading never moves or resizes the card`);
      assert.equal(r.out, 0, `${k}: nothing lies outside the card`);
      if (!n) continue;
      assert.equal(r.hover.length, 2);
      if (n > 1) assert.notEqual(r.hover[0], r.hover[1], `${k}: the pointer reads different readings along the chart`);
      for (const t of [...r.hover, ...r.keys]) assert.match(t, / · [A-Z][a-z]{2} \d+, \d+:\d\d (AM|PM) Eastern · (passed|missed|.+)/, `${k}: value, time in Eastern and result: ${t}`);
      if (n > 1) assert.notEqual(r.keys[3], r.keys[4], `${k}: Home and End reach the two ends`);
      assert.match(r.focused, / · /, `${k}: focus marks the newest reading`);
      assert.equal(r.txtOut, 0, `${k}: every value stays inside the frame, the first and the last too`);
      assert.deepEqual(r.gap, [8, 8], `${k}: 8 px above and below the line of facts`);
      assert.equal(r.sel, 1, `${k}: one reading marked`);
    }
    assert.ok(res.count.rings[0][2] < 60 && res.count.rings[0][2] < res.count.svgH - 14, 'the ring of a count reading fits its bar, not the height up to the goal');
    assert.equal(res.count.idle, '', 'nothing stands as a hint under a chart at rest');
    assert.doesNotMatch(res.passes.pc + res.yesno.pc, /next check/i, 'the next check is told once, in the facts, never in the chart');
    assert.equal(res.passes.dupes, 0, 'the line below keeps its full reason while a reading is marked');
    assert.equal(res.count.notes, 1);
    assert.match(res['line-none'].note, /No reading yet/);
    assert.match(res['line-one'].note, /One reading so far/);
    assert.match(res['line-cut'].note, /Earlier readings are not shown; held since/);
    assert.match(res.passes.hover.concat(res.passes.keys).join('|'), /Unread · Dec 18, \d+:\d\d (AM|PM) Eastern · the page answered 503/, 'an unread check gives its reason');
    assert.match(res.count.hover.concat(res.count.keys).join('|'), /Skipped · .* · the queue was paused/);
    assert.match(res.passes.hover.concat(res.passes.keys).join('|'), /missed/);
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
});

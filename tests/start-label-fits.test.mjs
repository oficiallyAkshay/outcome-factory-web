// The start node holds its work stream's name: drawn by the real graph code in headless Chrome with the page's styles,
// the whole label sits on one line inside the node, with even padding left and right, for a short and a 30 character
// name. The other stream's
// label (a portal) is held to the same rule. The test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));

const LONG = 'release-pipeline-for-mobile-ap'; // 30 characters
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/web/app.css"><link rel="stylesheet" href="/web/graph.css"></head>
<body><div id="out">pending</div><div id="root"></div><script type="module">
import { drawGraph } from '/web/graph/render.js';
import { splitStreams } from '/web/model/graph-data.js';
const root = document.getElementById('root'), res = [];
for (const ws of ['outcome-factory', '${LONG}']) {
  const nodes = [
    { id: 'o:A', key: 'A', title: 'First outcome', kind: 'outcome', lane: ws, stage: 'open', order: 0 },
    { id: 'o:B', key: 'B', title: 'Other stream part', kind: 'outcome', lane: 'payments-and-billing-platform', stage: 'open' },
  ];
  const links = [{ source: 'o:B', target: 'o:A', kind: 'blocks' }];
  const lanes = { lanes: [{ id: ws, values: [] }, { id: 'payments-and-billing-platform', values: [] }] };
  root.innerHTML = '<div class="gcanvas" id="graph-canvas" data-own style="width:1200px;height:700px"></div>';
  drawGraph(root, splitStreams(nodes, links, lanes, ws), { scope: 'ws:' + ws });
  for (const e of root.querySelectorAll('.gn.start')) {
    const b = e.getBoundingClientRect(), t = e.querySelector('span').getBoundingClientRect(), lh = parseFloat(getComputedStyle(e.querySelector('span')).lineHeight) || 16;
    res.push({ ws, id: e.dataset.id, text: e.querySelector('span').textContent, node: [b.left, b.right, b.top, b.bottom], label: [t.left, t.right, t.top, t.bottom], lh });
  }
}
document.getElementById('out').textContent = JSON.stringify(res);
</script></body></html>`;

const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
const serve = (html = page) => new Promise(ok => {
  const s = createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
    const p = normalize(join(repo, url));
    if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  }).listen(0, '127.0.0.1', () => ok(s));
});

// Draws `html` in headless Chrome and returns what its page wrote into #out.
const drawn = async html => {
  const s = await serve(html), prof = mkdtempSync(join(tmpdir(), 'start-label-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1400,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

test('the start node and the other stream label hold their whole name on one line with even padding', { skip: !chrome && 'no Chrome here' }, async () => {
  {
    const res = await drawn(page);
    const starts = res.filter(r => r.id === '__start');
    assert.deepEqual(starts.map(r => r.text), ['Outcome Factory', 'Release Pipeline For Mobile Ap']);
    assert.ok(res.some(r => r.id !== '__start'), 'the other stream label is drawn too');
    for (const r of res) {
      const [nl, nr, nt, nb] = r.node, [tl, tr, tt, tb] = r.label, left = tl - nl, right = nr - tr;
      assert.ok(left >= 8 && right >= 4, `${r.ws} ${r.id}: "${r.text}" sits inside its node with padding (left ${left.toFixed(1)}, right ${right.toFixed(1)})`);
      assert.ok(tt >= nt && tb <= nb, `${r.ws} ${r.id}: "${r.text}" stays inside its node top to bottom`);
      assert.ok(tb - tt < r.lh * 1.5, `${r.ws} ${r.id}: "${r.text}" keeps one line (${(tb - tt).toFixed(1)}px high)`);
      if (r.id === '__start') assert.ok(Math.abs(left - right) <= 1.5, `${r.ws}: "${r.text}" has even padding (left ${left.toFixed(1)}, right ${right.toFixed(1)})`);
    }
  }
});

// A work stream that does not run (the tracker's catch-all lane, such as "Cross repo") shows its name and "Does not run" on two
// lines; both stay inside the pill, with even room left and right and top and bottom, at a short and a 30 character name and at
// the full and the zoomed-out view.
const parkedPage = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/web/app.css"><link rel="stylesheet" href="/web/graph.css"></head>
<body><div id="out">pending</div><div id="root"></div><script type="module">
import { drawGraph } from '/web/graph/render.js';
import { splitStreams } from '/web/model/graph-data.js';
const root = document.getElementById('root'), res = [], box = r => [r.left, r.right, r.top, r.bottom];
for (const ws of ['cross-repo', '${LONG}']) for (const scope of ['ws:' + ws, 'plan:' + ws]) {
  const nodes = [{ id: 'o:A', key: 'A', title: 'First outcome', kind: 'outcome', lane: ws, stage: 'open', order: 0 }];
  const lanes = { lanes: [{ id: ws, values: [], catchAll: true }] };
  root.innerHTML = '<div class="gcanvas" id="graph-canvas" data-own style="width:1200px;height:700px"></div>';
  drawGraph(root, splitStreams(nodes, [], lanes, ws), { scope });
  const e = root.querySelector('.gn.start[data-id="__start"]'), b = e.getBoundingClientRect();
  res.push({ ws, scope, k: b.height / e.offsetHeight, lines: [...e.querySelectorAll('span, em')].map(x => x.textContent), node: box(b), label: box(e.querySelector('span').getBoundingClientRect()), note: e.querySelector('em') && box(e.querySelector('em').getBoundingClientRect()) });
}
document.getElementById('out').textContent = JSON.stringify(res);
</script></body></html>`;

test('a work stream that does not run holds its name and "Does not run" inside its pill with even room', { skip: !chrome && 'no Chrome here' }, async () => {
  const res = await drawn(parkedPage);
  assert.equal(res.length, 4);
  for (const r of res) {
    const at = `${r.ws} (${r.scope})`;
    assert.deepEqual(r.lines.slice(1), ['Does not run'], `${at}: the pill says it does not run`);
    const [nl, nr, nt, nb] = r.node, [sl, sr, st, sb] = r.label, [el, er, et, eb] = r.note;
    const l = Math.min(sl, el) - nl, rt = nr - Math.max(sr, er), top = st - nt, bot = nb - eb, k = r.k;
    assert.ok(et >= sb - 0.5, `${at}: "Does not run" sits below the name`);
    assert.ok(top >= 4 * k && bot >= 4 * k, `${at}: both lines sit inside the pill top to bottom (top ${top.toFixed(1)}, bottom ${bot.toFixed(1)})`);
    assert.ok(l >= 8 * k && rt >= 4 * k, `${at}: both lines sit inside the pill left to right (left ${l.toFixed(1)}, right ${rt.toFixed(1)})`);
    assert.ok(Math.abs(top - bot) <= 1.5 * Math.max(k, 1), `${at}: even room above and below (top ${top.toFixed(1)}, bottom ${bot.toFixed(1)})`);
    assert.ok(Math.abs(l - rt) <= 1.5 * Math.max(k, 1), `${at}: even room left and right (left ${l.toFixed(1)}, right ${rt.toFixed(1)})`);
  }
});

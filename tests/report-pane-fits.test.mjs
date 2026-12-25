// The done report reads as one column in a narrow side pane: drawn by the real report code in headless Chrome with the page's
// styles at a 1440 px window. With an outcome picked on the graph the pane is narrowed to about 400 px; there the story, Done
// when, Repositories, Work and Timeline sit as full-width blocks one under another, with no overlap (the side column used to
// keep its 280 px, so the story was one word wide and the timeline sat over it). The wide pane keeps the design's two
// columns. The whole outcome title shows, wrapped onto more lines, never cut with an ellipsis. The test skips where no Chrome
// is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));

const page = (picked, width = 1440) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/web/app.css"><link rel="stylesheet" href="/web/graph.css"><link rel="stylesheet" href="/web/report.css"></head>
<body style="margin:0"><div id="out">pending</div><div id="root" style="position:relative;width:${width}px;height:900px"></div><script type="module">
import { reportPaneHtml } from '/web/views/report.js';
const at = '2026-12-07T12:00:00Z';
const r = { outcome: 'P', kind: 'full', at, title: 'You read what each finished sample outcome did, from its first step to its last', started: at, ended: at,
  achieved: 'Nobody could read what a finished outcome did. Now every outcome that closed or stopped has a report you can read.',
  missed: [], lines: [{ key: 'a', text: 'Completed outcomes get reports', state: 'met', evidence: 'All of them have one.' }],
  repos: [{ name: 'acme/tool', what: 'New repository' }, { name: 'acme/site', what: '2 fixes' }],
  timeline: [{ at, text: 'Filed' }, { at, text: 'Plan approved' }, { at, text: 'Closed' }], impact: [] };
const root = document.getElementById('root');
root.innerHTML = '<div class="graph">${picked ? '<div class="qnode on"></div>' : ''}</div>' + reportPaneHtml({ id: 'P' }, { state: 'ok', data: r });
const box = s => { const b = root.querySelector(s).getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom]; };
const blocks = ['.ogoal', '.dw', '.side .sec:nth-child(1)', '.side .sec:nth-child(2)'];
const body = root.querySelector('.gside.rep .body'), cs = getComputedStyle(body);
const inner = body.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
document.getElementById('out').textContent = JSON.stringify({ inner, pane: box('.gside.rep'), main: box('.ov > .col:not(.side)'), side: box('.ov > .side'), blocks: blocks.map(box), title: (h => ({ text: h.textContent, sw: h.scrollWidth, cw: h.clientWidth, h: h.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(h).lineHeight) }))(root.querySelector('.gside.rep .phead h1')) });
</script></body></html>`;

const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
const drawn = async (html, width = 1440) => {
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'report-fits-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', `--window-size=${width},900`, '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};
const w = b => b[1] - b[0];

test('in the narrow side pane the done report is one column of full-width blocks with no overlap', { skip: !chrome && 'no Chrome here' }, async () => {
  const d = await drawn(page(true));
  assert.ok(w(d.pane) < 500, `the pane is narrowed by a picked outcome (${w(d.pane).toFixed(0)} px)`);
  assert.ok(d.side[2] >= d.main[3] - 0.5, `Repositories, Work and Timeline sit under the story and Done when (side top ${d.side[2]}, main bottom ${d.main[3]})`);
  for (const [i, b] of d.blocks.entries()) assert.ok(w(b) >= w(d.main) - 1, `block ${i} is as wide as the column (${w(b).toFixed(0)} of ${w(d.main).toFixed(0)} px)`);
  assert.ok(w(d.main) >= d.inner - 1, `the column fills the pane's body (${w(d.main).toFixed(0)} of ${d.inner.toFixed(0)} px)`);
});

test('in the wide report pane the done report keeps the design\'s two columns', { skip: !chrome && 'no Chrome here' }, async () => {
  const d = await drawn(page(false));
  assert.ok(d.side[0] >= d.main[1], `the side column sits right of the story (side left ${d.side[0]}, main right ${d.main[1]})`);
});

for (const width of [1440, 1000]) test(`at ${width} px the side pane shows the whole outcome title, wrapped when needed`, { skip: !chrome && 'no Chrome here' }, async () => {
  const { title: t } = await drawn(page(true, width), width);
  assert.match(t.text, /from its first step to its last$/);
  assert.ok(t.sw <= t.cw + 1, `the title is not cut (needs ${t.sw} px, has ${t.cw} px)`);
  assert.ok(t.h > t.lh * 1.5, `the long title wraps onto more lines (${t.h} px high, line ${t.lh} px)`);
});

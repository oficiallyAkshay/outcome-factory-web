// The step panel's tabs (Work, Proof, Timeline) keep a gap between their words. In a narrow panel words under one tab once filled
// its column to the edge and touched the next. Drawn in headless Chrome with every style the page loads and the real tab markup:
// each tab's words end before the next tab's start, and Edit does not lie on the Proof tab's words. Skips with no Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { tabsHtml } from '../web/card/step-head.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const css = readFileSync(join(repo, 'web/index.html'), 'utf8').match(/<link rel="stylesheet" href="[^"]+">/g).map(l => l.replace('href="', 'href="/web/')).join('');
// The longest words the three tabs carry.
const track = tabsHtml({ selected: 'proof', canEdit: true, tabs: [{ id: 'work', label: 'Work', sub: '13 of 14 done' }, { id: 'proof', label: 'Proof', sub: 'Not checked' }, { id: 'timeline', label: 'Timeline', sub: 'No check shown' }] });
const page = width => `<!DOCTYPE html><html><head><meta charset="utf-8">${css}</head><body><div class="oc-tip oc-tk-tip oc-lt lx" style="position:static;width:${width}px;box-sizing:border-box">${track}</div>
<div id="out">pending</div><script>
// The words themselves: a name's own box is as wide as its column.
const ends = [...document.querySelectorAll('.lc-sg')].map(s => { const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT), b = []; for (let t = w.nextNode(); t; t = w.nextNode()) { const r = document.createRange(); r.selectNodeContents(t); b.push(...r.getClientRects()); } return { left: Math.min(...b.map(x => x.left)), right: Math.max(...b.map(x => x.right)) }; });
const edit = document.querySelector('.lx-editb').getBoundingClientRect(), proof = ends[1];
document.getElementById('out').textContent = JSON.stringify([...ends.slice(1).map((e, i) => e.left - ends[i].right), edit.left - proof.right]);
</script></body></html>`;
const drawn = async width => {
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(width)); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': extname(p) === '.css' ? 'text/css' : 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'track-gap-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--virtual-time-budget=2000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, o) => e ? no(e) : ok(o)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1]);
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

for (const width of [300, 360]) {
  test(`each tab's words end before the next tab starts in a ${width} px panel`, { skip: !chrome && 'no Chrome' }, async () => {
    const gaps = await drawn(width);
    assert.equal(gaps.length, 3);
    for (const g of gaps.slice(0, 2)) assert.ok(g >= 8, `a gap of at least 8 px between tabs, got ${gaps.map(x => x.toFixed(1)).join(', ')}`);
    assert.ok(gaps[2] >= 0, `Edit clear of the Proof tab's words, got ${gaps[2].toFixed(1)}`);
  });
}

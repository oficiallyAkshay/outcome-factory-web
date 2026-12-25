// The line card's stage track (Build, Prove) keeps a gap between its columns. In a narrow line
// card a locked proof's "waits for 1 ticket" filled its column to the edge and touched the Met column's dash ("ticket–"). Drawn in
// headless Chrome with every style the page loads: each stage's words end before the next stage starts. Skips with no Chrome.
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
const css = readFileSync(join(repo, 'web/index.html'), 'utf8').match(/<link rel="stylesheet" href="[^"]+">/g).map(l => l.replace('href="', 'href="/web/')).join('');
// The track as card/view.js trackHtml draws a locked line with one open ticket of four.
const track = '<span class="lc-trk"><button type="button" role="tab" class="lc-sg past"><b>Build</b>3 of 4 done</button><button type="button" role="tab" class="lc-sg sel"><b>Prove</b>waits for 1 ticket</button></span>';
const page = width => `<!DOCTYPE html><html><head><meta charset="utf-8">${css}</head><body><div class="oc-tip oc-tk-tip oc-lt" style="position:static;width:${width}px;box-sizing:border-box">${track}</div>
<div id="out">pending</div><script>
const ends = [...document.querySelectorAll('.lc-sg')].map(s => { const r = document.createRange(); r.selectNodeContents(s); const b = [...r.getClientRects()]; return { left: Math.min(...b.map(x => x.left)), right: Math.max(...b.map(x => x.right)) }; });
document.getElementById('out').textContent = JSON.stringify(ends.slice(1).map((e, i) => e.left - ends[i].right));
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
  test(`each stage's words end before the next stage starts in a ${width} px line card`, { skip: !chrome && 'no Chrome' }, async () => {
    const gaps = await drawn(width);
    assert.equal(gaps.length, 1);
    for (const g of gaps) assert.ok(g >= 8, `a gap of at least 8 px between stages, got ${gaps.map(x => x.toFixed(1)).join(', ')}`);
  });
}

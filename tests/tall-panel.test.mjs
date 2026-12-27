// A step panel taller than the window scrolls inside it, and one that fits never does: the real hover code in headless Chrome, at a
// short and at a tall window. The test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
const { cases: { fall } } = JSON.parse(readFileSync(new URL('./fixtures/step-panel.json', import.meta.url), 'utf8'));
const by = Object.fromEntries(outcomes([{ id: 'G', title: 'Parent: Example', stage: 'ready', updated: 1, lines: [fall.line] }, ...fall.tickets]).map(o => [o.id, o]));
const model = JSON.stringify({ lines: cardModel(by.G, by).lines }).replace(/</g, '\\u003c');
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">
${['app', 'cells', 'card', 'step-panel', 'proof-chart', 'pick-panel'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}</head>
<body><div id="out">pending</div><div class="oc" data-oc="G" style="position:absolute;left:700px;top:100px;width:400px"><div><div class="oc-row" data-line="1" tabindex="0">A step</div></div></div>
<script type="module">
import { dispatcher } from '/web/core/dispatch.js';
import { attachCards } from '/web/card/hover.js';
const m = ${model};
dispatcher.install(document); attachCards(() => ({ get: () => m }));
document.querySelector('.oc-row').focus();
const b = document.querySelector('.oc-lt'), r = b.getBoundingClientRect();
b.scrollTop = 9999;
document.getElementById('out').textContent = JSON.stringify({ tall: b.classList.contains('tall'), scrolled: b.scrollTop, left: b.scrollHeight - b.clientHeight, top: r.top, bottom: r.bottom, window: innerHeight });
</script></body></html>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };

test('a panel taller than the window scrolls inside it, and any other does not', { skip: !chrome && 'no Chrome here' }, async () => {
  const s = createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    const p = normalize(join(repo, url));
    if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
  });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  try {
    const at = async height => {
      const prof = mkdtempSync(join(tmpdir(), 'tall-panel-'));
      try {
        const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', `--window-size=1400,${height}`, '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
          { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => (e ? no(e) : ok(out))));
        const m = dom.match(/<div id="out">([^<]*)<\/div>/);
        assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
        return JSON.parse(m[1].replace(/&quot;/g, '"'));
      } finally { rmSync(prof, { recursive: true, force: true }); }
    };
    const low = await at(320), high = await at(1100);
    assert.equal(low.tall, true);
    assert.ok(low.left > 0 && Math.abs(low.scrolled - low.left) <= 1, `its last row can be reached (${JSON.stringify(low)})`);
    for (const r of [low, high]) assert.ok(r.top >= 0 && r.bottom <= r.window, `inside the window (${JSON.stringify(r)})`);
    assert.deepEqual([high.tall, high.left], [false, 0]);
  } finally { s.close(); }
});

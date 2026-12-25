// Settings > Tools fits a 390 px window: drawn by the real setup page code in headless Chrome with every style the page
// loads. Each role row (its name, its picker, the "Not installed. Run <command>" line) and the picker's open menu stay inside
// the window, so nothing scrolls sideways. The roles are the engine's GET /api/roles answer (tests/fixtures/roles-live.json,
// captured from a running engine), with a tool chosen in each role and one of them not installed. Skips with no Chrome.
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
const live = JSON.parse(readFileSync(join(repo, 'tests/fixtures/roles-live.json'), 'utf8'));
const roles = live.map(r => ({ ...r, chosen: r.tools[0]?.id ?? null, tools: r.tools.map(t => t.id === 'poolshark' ? { ...t, installed: false } : t) }));

const page = open => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}</head>
<body><div class="app"><main class="main full" id="root"></main></div><script type="module">
import { setupHtml } from '/web/views/setup.js';
const root = document.getElementById('root');
root.innerHTML = setupHtml({ page: 'tools', roles: ${JSON.stringify(roles)} });
${open ? "root.querySelectorAll('.tpick').forEach(d => { d.open = true; });" : ''}
const vw = document.documentElement.clientWidth;
const past = [...root.querySelectorAll('.st-tools, .st-tools *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > vw + 0.5; })
  .map(e => e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') ?? '').trim().replace(/\\s+/g, '.') + ' r=' + Math.round(e.getBoundingClientRect().right));
const scrollers = [document.scrollingElement, ...document.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && (e === document.scrollingElement || ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)))
  .map(e => e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') ?? '').trim().replace(/\\s+/g, '.') + ' ' + e.scrollWidth + '/' + e.clientWidth);
parent.document.getElementById('out').textContent = JSON.stringify({ vw, rows: root.querySelectorAll('.st-trow').length, cmd: root.querySelector('.st-inst code')?.textContent ?? null, past, scrollers });
</script></body></html>`;

// Headless Chrome keeps a window at least 500 px wide, so the page is drawn in a frame of the width under test.
const outer = width => `<!DOCTYPE html><html><body style="margin:0"><div id="out">pending</div><iframe src="/f.html" style="border:0;width:${width}px;height:844px"></iframe></body></html>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const drawn = async (html, width) => {
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html' || url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(url === '/t.html' ? outer(width) : html); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'tools-fit-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=800,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

for (const open of [false, true]) {
  test(`Settings > Tools does not scroll sideways at 390 px, menus ${open ? 'open' : 'shut'}`, { skip: !chrome && 'no Chrome' }, async () => {
    const r = await drawn(page(open), 390);
    assert.equal(r.vw, 390, 'the page is 390 px wide');
    assert.equal(r.rows, live.length, 'one row per role');
    assert.equal(r.cmd, 'npm install -g poolshark', 'a tool that is not installed shows the command to run');
    assert.deepEqual(r.past, [], 'nothing in the tools card reaches past the window');
    assert.deepEqual(r.scrollers, [], 'nothing scrolls sideways');
  });
}

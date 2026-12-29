// Home holds up in every real state: urgent fixes running, a GitHub or tracker wait, many stop signs, questions, free
// slots, paused, a stream with no work, long names, 1 and 20 streams, an old engine and no engine, each drawn by the real Home code in headless
// Chrome with every style the page loads, at the smallest window (420 px), 1440 and a wide window. A stream's name shows in full or is cut
// only past its own column; no chip is cut mid-word; no two parts of a row overlap; nothing scrolls sideways. The test skips with no Chrome.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { STATES, WIDTHS, page, repo } from './helpers/home-states.mjs';

const chrome = [process.env.CHROME, process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));
// Headless Chrome keeps a window at least 500 px wide, so the page is drawn in a frame of the width under test.
const outer = width => `<!DOCTYPE html><html><body style="margin:0"><div id="out">pending</div><iframe src="/f.html" style="border:0;width:${width}px;height:1100px"></iframe></body></html>`;
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
export const drawn = async (html, width) => {
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html' || url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(url === '/t.html' ? outer(width) : html); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'home-states-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', '--no-sandbox', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=800,1100', '--virtual-time-budget=4000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 25 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 300)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
};

// The states are drawn side by side: each waits on its own Chrome, so a run of them is not a queue.
describe('Home states', { concurrency: 4 }, () => {
  for (const [name, state] of Object.entries(STATES())) {
    test(`Home, ${name}: no name hidden, no chip cut, no overlap (${WIDTHS.join(', ')} px)`, { skip: !chrome && 'no Chrome' }, async () => {
      const faults = [];
      for (const w of WIDTHS) {
        const r = await drawn(page(state), w);
        if (r.rows !== state.D.streams.length) faults.push(`${w} px: ${r.rows} rows for ${state.D.streams.length} streams`);
        faults.push(...r.out.map(f => `${w} px, ${f}`));
      }
      assert.deepEqual(faults, []);
    });
  }
});

// The labels on the Home timeline's time axis keep apart and whole at 700 and 1440 px: no two overlap and none is cut by the track.
// Each window draws the timeline for a run of end times and 48 clock times a day (the end label and the Now label land near a tick for some), in headless Chrome. Skips with no Chrome.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { STATES, NOW, CSS, repo } from './helpers/home-states.mjs';

const chrome = [process.env.CHROME, process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const ENDS = [20, 26, 27.5, 28, 29, 30, 33, 36, 40, 45, 48, 52, 57, 62, 70, 80, 100];

const html = (state, width) => `<!DOCTYPE html><html><head><meta charset="utf-8">${CSS}</head><body><div class="app"><main class="full" id="root"></main></div><script type="module">
import { homeHtml } from '/web/views/home.js';
const S = ${JSON.stringify(state)}, out = [], root = document.getElementById('root'), box = e => e.getBoundingClientRect();
for (const end of ${JSON.stringify(ENDS)}) for (let k = 0; k < 48; k++) { // now stepped by 30 min over a day, so the clock position of the ticks varies
  const D = { ...S.D, hours: end, dry: end, streams: S.D.streams.map(s => ({ ...s, run: [[0, end]], hours: end, work: end })) };
  root.innerHTML = homeHtml(D, { now: ${NOW} + k * 1800000, width: ${width} });
  const track = root.querySelector('.hx-axis .hx-track'), t = box(track), ls = [...track.querySelectorAll('i, strong')].filter(e => box(e).width);
  for (const e of ls) { const b = box(e); if (b.left < t.left - 0.5 || b.right > t.right + 0.5) out.push(end + '+' + k + ': "' + e.textContent + '" is cut by the track'); }
  for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) { const a = box(ls[i]), b = box(ls[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 ) out.push(end + '+' + k + ': "' + ls[i].textContent + '" overlaps "' + ls[j].textContent + '" (track ' + Math.round(t.width) + ' px, at ' + Math.round(a.left - t.left) + ' and ' + Math.round(b.left - t.left) + ' px, widths ' + Math.round(a.width) + ' and ' + Math.round(b.width) + ')'); }
}
parent.document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;

const drawn = async (page, width) => {
  const srv = await new Promise(ok => {
    const s = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!DOCTYPE html><body style="margin:0"><div id="out">pending</div><iframe src="/f.html" style="border:0;width:${width}px;height:1100px"></iframe></body>`); }
      if (url === '/f.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const prof = mkdtempSync(join(tmpdir(), 'tl-labels-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', '--no-sandbox', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=800,1100', '--virtual-time-budget=4000', '--dump-dom', `http://127.0.0.1:${srv.address().port}/t.html`], { timeout: 60000, maxBuffer: 1 << 25 }, (e, o) => e ? no(e) : ok(o)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', 'the page did not draw');
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally { srv.close(); rmSync(prof, { recursive: true, force: true }); }
};

describe('Home timeline labels', { concurrency: 2 }, () => {
  for (const width of [700, 1440]) {
    test(`Home timeline labels keep apart and whole at ${width} px`, { skip: !chrome && 'no Chrome' }, async () => {
      assert.deepEqual(await drawn(html(STATES()['tracker wait'], width), width), []);
    });
  }
});

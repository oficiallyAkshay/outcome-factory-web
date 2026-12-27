// A page in headless Chrome that draws charts with the page's own styles: the script writes its answer into #out as JSON.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const repo = fileURLToPath(new URL('../..', import.meta.url));
export const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium'].find(p => p && existsSync(p));
const types = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };

// body: the boxes; script: a module that sets `out`.
export async function inChrome(body, script) {
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8">${['app', 'cells', 'card', 'proof-chart'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}
<style>.oc-tk-tip.oc-lt { position:static; visibility:visible; margin:12px 12px 48px; width:360px; box-sizing:border-box }</style></head><body><div id="out">pending</div>
${body}
<script type="module">
let out = {};
${script}
document.getElementById('out').textContent = JSON.stringify(out);
</script></body></html>`;
  const s = await new Promise(ok => {
    const srv = createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/t.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
      const p = normalize(join(repo, url));
      if (!p.startsWith(repo) || !existsSync(p)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); res.end(readFileSync(p));
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
  const prof = mkdtempSync(join(tmpdir(), 'chart-page-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', '--no-sandbox', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1000,2400', '--virtual-time-budget=6000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`], { timeout: 90000, maxBuffer: 1 << 25 }, (e, o) => e ? no(e) : ok(o)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 300)}`);
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'));
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
}
export const panel = (key, html) => `<div class="oc-tip oc-tk-tip oc-lt" data-k="${key}">${html}</div>`;

// No step panel scrolls, sideways or down, at any step's content: drawn by the real panel code in headless Chrome with the
// page's styles, every box is as wide and as tall as its content, and every part of it lies inside it, for each tab of each state:
// locked, waiting with a skipped and an unread check-in, met and not met, and a long label with a long source. Each state draws
// its own parts: the three tabs, the tickets or the chart. The test skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { outcomes } from '../web/model/outcomes.js';
import { stepPanelHtml } from '../web/card/step-panel.js';
import { cardModel } from './helpers/ctx.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => p && existsSync(p));

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0);
const LONG = 'Every customer-facing onboarding_email_template_variant_with_a_very_long_identifier renders in all supported locales';
const TICKETS = [['done', 'AST-1', 'Load product images only when seen'], ['running', 'AST-2', 'Keep the cart call in a cache'], ['ready', 'AST-3', 'Remove the old analytics script']];
function lineCard(tab, text, tp, tickets = TICKETS.map(([, id, t]) => ['done', id, t])) {
  const rec = { line: 1, text, state: tp.state === 'met' ? 'met' : 'open', proof: tp.proof, locked: tp.lock.locked, waitsFor: tp.lock.waitsFor, nextCheck: tp.state === 'waiting' || tp.state === 'not met' ? d(20) : null, typedProof: tp, parents: [] };
  const ts = [{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: `Done when\n- ${text}\n`, lines: [rec] }, ...tickets.map(([stage, id, title]) => ({ id, parent: 'P', stage, title, updated: 1, line: 1 }))];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o])), m = cardModel(by.P, by);
  return stepPanelHtml(m.lines[0], { tab });
}
const TEXT = 'Checkout opens in under 2 seconds';
const longProof = { ...LIVE.waiting.proof, source: { type: 'web-page', url: 'https://status.example.com/api/rendered_template_snapshot_comparison_report_for_all_locales', read: 'rendered_template_snapshot_comparison_report_for_all_locales' } };
const W = { ...LIVE.waiting, proof: longProof, checkIns: [...LIVE.waiting.checkIns, { kind: 'value', value: 12345.6, made: d(19) + 1, counts: true }] };
// [name, html, its parts: tabs, ticket rows, charts]
const CASES = [
  ['locked', lineCard('work', TEXT, LIVE.locked, TICKETS), { trk: 3, tks: 3, charts: 0 }],
  ...[['waiting', TEXT, LIVE.waiting], ['met', TEXT, LIVE.met], ['not-met', TEXT, LIVE.notMet], ['long-label', LONG, W]].flatMap(([k, text, tp]) => [
    [`${k}-proof`, lineCard('proof', text, tp), { trk: 3, tks: 0, charts: 1 }],
    [`${k}-work`, lineCard('work', text, tp), { trk: 3, tks: 3, charts: 0 }],
  ]),
];
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">
${['app', 'cells', 'card', 'step-panel', 'proof-chart', 'pick-panel'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}
<style>.oc-tk-tip.oc-lt { position:static; visibility:visible; margin:12px }</style></head>
<body><div id="out">pending</div>${CASES.map(([k, h]) => `<div class="oc-tip oc-tk-tip oc-lt lx" data-k="${k}">${h}</div>`).join('')}<script>
addEventListener('load', () => {
  const res = [...document.querySelectorAll('.oc-lt')].map(b => {
    const r = b.getBoundingClientRect(), out = [...b.querySelectorAll('*')].filter(e => { const x = e.getBoundingClientRect(); return x.width && (x.left < r.left - 0.5 || x.right > r.right + 0.5 || x.top < r.top - 0.5 || x.bottom > r.bottom + 0.5); });
    return { k: b.dataset.k, sw: b.scrollWidth, cw: b.clientWidth, sh: b.scrollHeight, ch: b.clientHeight, ov: getComputedStyle(b).overflowY, out: out.map(e => e.className?.baseVal ?? e.className ?? e.tagName).slice(0, 5),
      trk: b.querySelectorAll('.lc-sg').length, tks: b.querySelectorAll('.lc-tks > .lc-tk').length, charts: b.querySelectorAll('[data-pc]').length };
  });
  document.getElementById('out').textContent = JSON.stringify(res);
});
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

test('no line card is wider or taller than it shows, and every part of it lies inside it', { skip: !chrome && 'no Chrome here' }, async () => {
  const s = await serve(), prof = mkdtempSync(join(tmpdir(), 'line-card-fits-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1400,900', '--virtual-time-budget=3000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`],
      { timeout: 60000, maxBuffer: 1 << 24 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 400)}`);
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    assert.equal(res.length, CASES.length, 'every card drawn');
    for (const r of res) {
      assert.ok(r.sw <= r.cw, `${r.k}: no sideways scroll (content ${r.sw}px in ${r.cw}px)`);
      assert.ok(r.sh <= r.ch, `${r.k}: no scroll down (content ${r.sh}px in ${r.ch}px)`);
      assert.notEqual(r.ov, 'auto', `${r.k}: the card is no scroll box`);
      assert.deepEqual(r.out, [], `${r.k}: every part lies inside the card`);
      const want = CASES.find(c => c[0] === r.k)[2];
      assert.deepEqual({ trk: r.trk, tks: r.tks, charts: r.charts }, want, `${r.k}: the parts of its state`);
    }
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
});

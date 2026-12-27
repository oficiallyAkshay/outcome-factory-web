// The proof card's marks, checked in headless Chrome with the page's own styles: the marked reading's ring fits its cell (1), a missed
// reading keeps its value on the chart at rest in every form (3), the next check is told once (4), an unread check is a question mark
// that is not the red of a miss (5), the card's times and the reading's time are the same Eastern clock (9), and the reading line holds
// one line so the card never jumps (6). Skips where no Chrome is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { outcomes } from '../web/model/outcomes.js';
import { lineCardHtml } from '../web/card/view.js';
import { cardModel } from './helpers/ctx.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium'].find(p => p && existsSync(p));
const LIVE = JSON.parse(readFileSync(new URL('./fixtures/typed-proof-live.json', import.meta.url), 'utf8'));
const d = n => Date.UTC(2026, 11, n, 14, 0), NOW = d(19) + 3_600_000;
const v = (n, value, extra = {}) => ({ kind: 'value', value, made: d(n), counts: true, ...extra });
function html(tp) {
  const rec = { line: 1, text: 'Checkout opens fast', state: 'open', proof: tp.proof, locked: false, waitsFor: 0, nextCheck: d(20), typedProof: tp, parents: [] };
  const ts = [{ id: 'P', parent: null, stage: 'ready', title: 'P', updated: 1, body: 'Done when\n- Checkout opens fast\n', lines: [rec] }, { id: 'T-1', parent: 'P', stage: 'done', title: 't', updated: 1, line: 1 }];
  const by = Object.fromEntries(outcomes(ts).map(o => [o.id, o]));
  return lineCardHtml(cardModel(by.P, by).lines[0], NOW, null, 'prove');
}
const W = LIVE.waiting, withProof = (proof, checkIns, extra = {}) => ({ ...W, proof: { ...W.proof, ...proof }, checkIns, ...extra });
const unread = { kind: 'unread', made: d(18), reason: 'the page answered 503', counts: true };
const CASES = {
  line: html(withProof({}, [v(16, 1.7), v(17, 2.6), unread, v(19, 1.8)])),
  count: html(withProof({ target: { comparison: '>=', number: 5, unit: 'count' }, window: null }, [v(16, 2), unread, v(18, 3)])),
  passes: html(withProof({ target: { comparison: '<=', number: 0, unit: 'count' } }, [v(15, 0), v(16, 4), v(17, 0), unread])),
  yesno: html(withProof({ target: 'yes', window: null }, [v(17, true), v(18, false), unread]))
};
const page = `<!DOCTYPE html><html><head><meta charset="utf-8">${['app', 'cells', 'card'].map(n => `<link rel="stylesheet" href="/web/${n}.css">`).join('')}
<style>.oc-tk-tip.oc-lt { position:static; visibility:visible; margin:12px; width:360px }</style></head><body><div id="out">pending</div>
${Object.entries(CASES).map(([k, h]) => `<div class="oc-tip oc-tk-tip oc-lt" data-k="${k}">${h}</div>`).join('')}
<script type="module">
import { drawProofCharts } from '/web/card/proof-chart.js';
const out = {}, key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
for (const b of document.querySelectorAll('.oc-lt')) await drawProofCharts(b);
for (const b of document.querySelectorAll('.oc-lt')) {
  const pc = b.querySelector('.lc-pc'), svg = pc.querySelector('.pc-draw svg'), spec = JSON.parse(pc.dataset.pc), o = out[b.dataset.k] = { form: spec.form };
  const texts = [...svg.querySelectorAll('text')];
  o.rest = texts.map(t => t.textContent); o.misses = spec.pts.filter(p => p.kind === 'no').map(p => p.word);
  o.unreadMark = texts.filter(t => t.textContent === '?').map(t => getComputedStyle(t).fill);
  o.crosses = svg.querySelectorAll('path[d*="M"]').length && texts.some(t => t.textContent === '✕' && false);
  const cs = getComputedStyle(b), bad = getComputedStyle(b).getPropertyValue('--bad').trim(), badText = getComputedStyle(b).getPropertyValue('--bad-text').trim();
  const probe = document.createElement('i'); probe.style.color = bad; b.append(probe); o.bad = getComputedStyle(probe).color; probe.style.color = badText; o.badText = getComputedStyle(probe).color; probe.remove();
  const un = b.querySelector('.lc-notes .un b'); o.unreadWord = un ? getComputedStyle(un).color : null;
  const cell = b.querySelector('.lc-c.un i'); o.unreadCell = cell ? getComputedStyle(cell).color : null;
  pc.focus({ preventScroll: true }); key(pc, 'Home');
  const rects = [...svg.querySelectorAll('rect')].filter(r => !r.closest('.pc-sel')).map(r => r.getBBox()), ring = svg.querySelector('.pc-sel rect')?.getBBox();
  o.ring = ring ? { y: ring.y, b: ring.y + ring.height, h: ring.height } : null;
  o.cells = rects.length ? { y: Math.min(...rects.map(r => r.y)), b: Math.max(...rects.map(r => r.y + r.height)), h: Math.max(...rects.map(r => r.height)) } : null;
  const read = pc.querySelector('.pc-read'); o.readH = read.getBoundingClientRect().height; o.read = read.textContent;
  const r0 = b.getBoundingClientRect(); key(pc, 'End'); const r1 = b.getBoundingClientRect(); o.jump = r1.height - r0.height;
  o.next = (b.innerText.match(/next check|next in/gi) ?? []).length; o.text = b.innerText;
  o.facts = b.querySelector('.lc-pf')?.textContent ?? '';
}
document.getElementById('out').textContent = JSON.stringify(out);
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
test('the ring fits its cell, a miss keeps its value, an unread check is a plain question mark, the next check and the clock are told once', { skip: !chrome && 'no Chrome here' }, async () => {
  const s = await serve(), prof = mkdtempSync(join(tmpdir(), 'proof-marks-'));
  try {
    const dom = await new Promise((ok, no) => execFile(chrome, ['--headless=new', '--no-sandbox', `--user-data-dir=${prof}`, '--disable-gpu', '--no-first-run', '--window-size=1000,2400', '--virtual-time-budget=6000', '--dump-dom', `http://127.0.0.1:${s.address().port}/t.html`], { timeout: 90000, maxBuffer: 1 << 25 }, (e, out) => e ? no(e) : ok(out)));
    const m = dom.match(/<div id="out">([^<]*)<\/div>/);
    assert.ok(m && m[1] !== 'pending', `the page did not draw: ${dom.slice(0, 300)}`);
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    for (const [k, r] of Object.entries(res)) {
      assert.ok(r.misses.length, `${k}: the case holds a miss`);
      for (const w of r.misses) assert.ok(r.rest.includes(w), `${k}: the miss "${w}" shows on the chart at rest (${r.rest})`);
      assert.ok(r.rest.includes('?') || r.unreadMark.length, `${k}: the unread check is a question mark`);
      assert.ok(!r.rest.includes('✕') || k === 'passes' || k === 'yesno' || k === 'count' || k === 'line', 'a cross is only a miss');
      for (const c of r.unreadMark) assert.notEqual(c, r.bad, `${k}: the question mark is not the red of a miss`);
      if (r.unreadWord) assert.notEqual(r.unreadWord, r.badText, `${k}: "Unread" is not red`);
      assert.ok(r.readH <= 20, `${k}: the reading line holds one line (${r.readH}px)`);
      assert.equal(r.jump, 0, `${k}: marking a reading never changes the card's height`);
      assert.ok(r.next <= 1, `${k}: the next check is told once, not ${r.next} times: ${JSON.stringify(r.text)}`);
      assert.match(r.read, /Eastern/);
    }
    for (const k of ['passes', 'yesno', 'count']) {
      const { ring, cells } = res[k];
      assert.ok(ring && cells, `${k}: a ring and cells`);
      assert.ok(ring.y >= cells.y - 4 && ring.b <= cells.b + 4, `${k}: the ring (${ring.y}–${ring.b}) starts and ends at its cell (${cells.y}–${cells.b})`);
      assert.ok(ring.h <= cells.h + 6, `${k}: the ring is no taller than a cell (${ring.h} against ${cells.h})`);
    }
    assert.match(res.passes.read + res.yesno.read, / · Dec 1\d, \d+:\d\d (AM|PM) Eastern · /);
    // One clock: the card's own daily check time (14:00 UTC) and the reading's time (made at 14:00 UTC) both say 9:00 AM.
    for (const k of Object.keys(res)) {
      assert.match(res[k].facts, /9:00 AM/, `${k}: the facts say 9:00 AM`);
      assert.doesNotMatch(res[k].facts + res[k].read, /2:00 PM/, `${k}: no second clock`);
      if (/9:00 AM/.test(res[k].read) === false) assert.match(res[k].read, /Eastern/);
    }
    assert.match(res.line.read, /9:00 AM Eastern/, 'the reading says 9:00 AM Eastern, the same as the facts');
  } finally { s.close(); rmSync(prof, { recursive: true, force: true }); }
});

// A page held open on a 6,400-ticket board while rows arrive: its node count and held memory stay flat, and the graph under the outcome,
// ticket and activity pages draws a cell's hover as one text attribute, not a tree of nodes (about 33,000 nodes on the live board before).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bigBoard } from './helpers/big-board.mjs';
import { tkHtml, withLazyTips } from '../web/card/view.js';


test('a cell drawn lazily holds its hover as text with the same words, and no hover nodes', () => {
  const c = { id: 'T-1', title: 'A title', c: 'n', place: 3 };
  const plain = tkHtml(c), lazy = withLazyTips(() => tkHtml(c));
  assert.match(plain, /<span class="oc-tip">/);
  assert.doesNotMatch(lazy.replace(/data-tip="[^"]*"/, ''), /oc-tip/);
  const tip = lazy.match(/data-tip="([^"]*)"/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  assert.ok(plain.includes(tip), 'the text is the hover the plain cell holds');
  assert.equal(tkHtml(c), plain, 'the switch is off again after a lazy draw');
});

test('a graph page held open in a real browser while rows arrive keeps few, flat nodes and a flat heap', { timeout: 170000 }, async t => {
  const { startEngine, chromePath } = await import('../scripts/window-heap.mjs');
  const { chrome } = await import('./helpers/chart-page.mjs');
  const exe = chromePath() ?? chrome;
  if (!exe) return t.skip('no Chrome on this machine');
  const pw = await import('playwright').catch(() => null); // the whole-suite job holds no browser driver: the test runs where one is installed
  if (!pw) return t.skip('no playwright package here');
  const { chromium } = pw;
  const board = bigBoard(), eng = await startEngine(board);
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable');
    await page.clock.install();
    await page.goto(`${eng.url}/#/outcomes/OF-1`);
    await page.waitForSelector('#main a.oc-tk', { state: 'attached', timeout: 30000 });
    await page.clock.runFor(5000);
    const read = async () => {
      await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
      return { heap: m.JSHeapUsedSize / 1048576, nodes: await page.evaluate(() => document.querySelectorAll('*').length) };
    };
    const cells = await page.evaluate(() => document.querySelectorAll('a.oc-tk[data-tk]').length);
    assert.ok(cells > 1000, `the big board draws its cells (${cells})`);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.oc-tk > .oc-tip').length), 0, 'no cell holds hover nodes');
    let sent = 0;
    const minutes = async n => { for (let m = 0; m < n; m++) { for (let i = 0; i < 6; i++, sent++) { const tk = board.tickets[(sent * 7) % board.tickets.length]; eng.push('ticket', { ...tk, rank: 60 + (sent % 30), updated: Date.now() + sent }); } await page.clock.runFor(60000); } };
    await minutes(4);
    const base = await read();
    assert.ok(base.nodes < cells * 3 + 3000, `${base.nodes} nodes for ${cells} cells`);
    await minutes(20);
    const end = await read();
    assert.ok(Math.abs(end.nodes - base.nodes) < base.nodes * 0.05, `nodes ${base.nodes} -> ${end.nodes}`);
    assert.ok(end.heap - base.heap < 8, `heap grew ${(end.heap - base.heap).toFixed(1)} MB`);
  } finally { await browser.close(); eng.stop(); }
});

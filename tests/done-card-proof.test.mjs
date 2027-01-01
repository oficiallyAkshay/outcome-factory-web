// A completed outcome's lines open their proof card: the card names its outcome and each line its number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardHtml } from '../web/card/view.js';

test('a completed card names its outcome and lines for the proof card', () => {
  const html = cardHtml({ id: 'O-1', title: 'Done thing', done: true, lines: [{ n: 1, text: 'A line', met: true, cells: [], card: {} }] });
  assert.match(html, /data-oc="O-1"/);
  assert.match(html, /data-line data-proof="O-1:1"/);
});

test('a finished outcome report opens each line\'s proof card', async () => {
  const { reportPaneHtml } = await import('../web/views/report.js');
  const r = { kind: 'full', achieved: 'x', missed: [], lines: [{ text: 'A line', state: 'met' }], constraints: [], repos: [], work: {}, timeline: [] };
  const html = reportPaneHtml({ id: 'O-1', title: 'Done thing' }, { state: 'ready', data: r });
  assert.match(html, /class="dw-r" data-of="O-1" data-line="1"/);
});

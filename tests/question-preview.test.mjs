// A question with a preview shows Start preview; it says it is starting, then the site opens once; a running preview shows Open and Stop;
// a failed start shows its reason in one line with the output behind a press, and Try again; on a phone an unreachable address says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { startPreview, stopPreview } from '../web/ctl/preview.js';
import { load } from '../web/ctl/load.js';
import { previewOf } from '../web/model/questions.js';
import { previewHtml } from '../web/views/question.js';
import { openQuestion } from '../web/model/questions.js';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';

// A sample engine: the preview of P-1 is idle until started, starts for `slow` reads, then is ready (or fails).
function engine({ slow = 1, fail = null, url = 'https://prev.example/site' } = {}) {
  let state = 'idle', reads = 0;
  const entries = () => [Qe(1, { preview: state === 'failed' ? { state, error: fail.error, output: fail.output } : { state, ...(state === 'ready' ? { url } : {}) } })];
  return makeEnv(engineRoutes({
    tickets: [T('P-1', null, 'waiting')],
    questions: [{ ticket: 'P-1', round: 1, at: 1, text: 'Which?', choices: [] }],
    extra: {
      'GET tickets/P-1': () => { if (state === 'starting' && ++reads > slow) state = fail ? 'failed' : 'ready'; return { id: 'P-1', entries: entries() }; },
      'POST tickets/P-1/preview': () => { state = 'starting'; reads = 0; return { ok: true }; },
      'DELETE tickets/P-1/preview': () => { state = 'idle'; return { ok: true }; },
    },
  }));
}
const view = opts => previewHtml({ t: { id: 'P-1' }, q: openQuestion(S.detail['P-1'].entries) }, { preview: S.preview, phone: false, ...opts });
const nowait = async () => {};

test('start, ready, open and stop against a sample engine', async () => {
  const env = engine();
  await load(); await (await import('../web/ctl/load.js')).reread('P-1');
  assert.match(view(), /data-preview="idle"[^]*Start preview/);
  const opened = [], states = [];
  const run = startPreview('P-1', { wait: async () => { states.push(view().match(/data-preview="(\w+)"/)[1]); }, open: h => opened.push(h) });
  assert.match(view(), /data-preview="starting"[^]*disabled[^]*Starting preview…/, 'the same button says it starts');
  await run;
  assert.deepEqual(states, ['starting'], 'it shows starting while the engine starts it');
  assert.deepEqual(opened, ['https://prev.example/site'], 'the site opens once, in the browser');
  assert.deepEqual(env.sent('POST', /preview/).map(c => c.body), [{ round: 1 }]);
  assert.match(view(), /data-preview="ready"[^]*data-open-preview href="https:\/\/prev\.example\/site" target="_blank"[^]*>Open ↗[^]*data-act="previewstop"[^]*>Stop/);
  await stopPreview('P-1');
  assert.equal(env.sent('DELETE', /preview/).length, 1);
  assert.match(view(), /data-preview="idle"[^]*Start preview/);
});

test('a failed start shows its reason in one line, the output behind a press, and Try again', async () => {
  engine({ fail: { error: 'The build failed.\nsecond line', output: 'npm ERR! boom' } });
  await load(); await (await import('../web/ctl/load.js')).reread('P-1');
  const opened = [];
  await startPreview('P-1', { wait: nowait, open: h => opened.push(h) });
  assert.deepEqual(opened, [], 'nothing opens');
  const h = view();
  assert.match(h, /data-preview="failed"[^]*Try again/);
  assert.match(h, /<p class="msg-err" role="status">The build failed\.<\/p>/, 'one line');
  assert.match(h, /<details class="qd"><summary>Show the output<\/summary>[^]*npm ERR! boom/);
  assert.doesNotMatch(h, /Start preview/);
});

test('a start the engine refuses shows the reason and Try again', async () => {
  const env = engine();
  await load(); await (await import('../web/ctl/load.js')).reread('P-1');
  env.routes['POST tickets/P-1/preview'] = () => ({ status: 500, json: { error: 'no room' } });
  await startPreview('P-1', { wait: nowait, open() { assert.fail('opened'); } });
  assert.match(view(), /data-preview="failed"[^]*Try again[^]*msg-err/);
});

test('a question with no preview shows nothing; the actions are registered', async () => {
  assert.equal(previewHtml({ t: { id: 'X' }, q: { body: { text: 'x' } } }), '');
  assert.equal(previewOf({ body: { preview: 'x' } }), null);
  assert.ok(dispatcher.has('previewstart') && dispatcher.has('previewstop'));
});

test('on a phone the button works only where the address can be reached', () => {
  const q = u => ({ body: { preview: { state: 'ready', url: u } } }), a = u => ({ t: { id: 'P-1' }, q: q(u) });
  assert.match(previewHtml(a('http://127.0.0.1:5173/'), { phone: true }), /data-preview="away"[^]*on the Mac/);
  assert.match(previewHtml(a('http://localhost:5173/'), { phone: true }), /data-preview="away"/);
  assert.match(previewHtml({ t: { id: 'P-1' }, q: { body: { preview: { state: 'idle', local: true } } } }, { phone: true }), /data-preview="away"/);
  assert.match(previewHtml(a('https://prev.example/s'), { phone: true }), /data-preview="ready"[^]*Open ↗/);
  assert.match(previewHtml(a('http://127.0.0.1:5173/'), { phone: false }), /data-preview="ready"/, 'on the Mac the loopback address is fine');
});

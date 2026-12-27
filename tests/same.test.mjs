// A failing exact compare on a large page ends within the test timeout, with a short message that names the first difference.
// node:assert's own diff of a large value runs synchronously for minutes, so each failing compare runs in a child process the
// test kills at its timeout: a compare that spins fails this test instead of holding the run.
import { test } from 'node:test';
import { ticketRow as T } from './helpers/rows.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { same } from './helpers/same.mjs';

const KILL = 30000;
// Runs `same` in a child on a value the child builds; returns the thrown message, or throws if the child is killed.
const failIn = body => execFileSync(process.execPath, ['--input-type=module', '-e', `
  import { same } from ${JSON.stringify(new URL('./helpers/same.mjs', import.meta.url).href)};
  ${body}
  try { same(actual, expected); console.log('PASSED'); } catch (e) { process.stdout.write(e.message); }`],
{ cwd: fileURLToPath(new URL('..', import.meta.url)), timeout: KILL, encoding: 'utf8', maxBuffer: 1 << 26 });

test('a failing compare of a large card\'s rows ends at once, with a short message at the first changed row', () => {
  const msg = failIn(`
    const { outcomes } = await import('./web/model/outcomes.js');
    const { cardHtml } = await import('./web/card/view.js');
    const { cardModel } = await import('./tests/helpers/ctx.mjs');
    const T = (id, parent, stage, extra = {}) => ({ id, parent, stage, title: id, body: '', updated: 1, ...extra });
    const texts = Array.from({ length: 3000 }, (_, i) => 'Line ' + i);
    const lines = texts.map((text, i) => ({ line: i + 1, state: 'open', text }));
    const by = Object.fromEntries(outcomes([T('P', null, 'ready', { body: 'Done when\\n' + texts.map(t => '- ' + t).join('\\n') + '\\n', lines })]).map(o => [o.id, o]));
    const actual = cardHtml(cardModel(by.P, by)).split('<div class="oc-row');
    const expected = actual.map((r, i) => (i % 2 ? r.replace('Line', 'Lime') : r));`);
  assert.match(msg, /^Expected values to be the same: first difference at character \d+, line \d+ /);
  assert.ok(msg.length < 1000, `the message is short: ${msg.length} characters`);
  assert.match(msg, /\+ actual .*Line 1.*\n- expected .*Lime 1/);
});

test('a failing compare of a page\'s DOM node ends at once', () => {
  const msg = failIn(`
    const { makeDom } = await import('./tests/helpers/dom.mjs');
    const dom = makeDom('<div id="root">' + Array.from({ length: 200 }, (_, i) => '<div class="r"><b>x' + i + '</b><i>y</i></div>').join('') + '</div>');
    const actual = dom.document.getElementById('root'), expected = actual.firstChild;`);
  assert.match(msg, /^Expected values to be the same: first difference at character \d+/);
  assert.ok(msg.length < 1000, `the message is short: ${msg.length} characters`);
});

test('equal values pass; a message given is the first line', () => {
  same('<b>x</b>', '<b>x</b>');
  same(['a', 'b'], ['a', 'b']);
  assert.throws(() => same('<b>x</b>', '<b>y</b>', 'the card'), { message: /^the card\nExpected values to be the same: first difference at character 3, line 1 \(actual 8 characters, expected 8\)\n\+ actual   "<b>x<\/b>"\n- expected "<b>y<\/b>"$/ });
  assert.throws(() => same(1, '1'), { message: /print the same but differ/ });
});
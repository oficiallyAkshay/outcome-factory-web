import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Runs the script each web view gets (mac/faults.swift) against a fake window and reads what it posts.
const swift = readFileSync(new URL('../mac/faults.swift', import.meta.url), 'utf8');
const body = /static let pageScript = """\n([\s\S]*?)\n\s*"""/.exec(swift)[1].replace(/\\\\/g, '\\');

function run(fire) {
  const posts = [], listeners = {};
  const ctx = {
    webkit: { messageHandlers: { fault: { postMessage: m => posts.push(m) } } },
    addEventListener: (n, f) => { listeners[n] = f; },
    document: { querySelectorAll: () => [], documentElement: { getAttribute: () => '' } },
    MutationObserver: class { observe() {} },
    WeakSet,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(body, ctx);
  fire(listeners);
  return posts;
}
const err = (name, stack) => ({ name, message: 'secret note: private words here', stack });
const OURS = 'draw@of-app://app/model/tickets.js:12:5';

test('a script error carries its class and origin and never its message', () => {
  const [p] = run(l => l.error({ error: err('TypeError', `${OURS}\nboot@of-app://app/app.js:3:1`), filename: '', lineno: 0 }));
  assert.equal(p.error_name, 'typeerror');
  assert.equal(p.origin, 'ours');
  assert.equal(p.line, 12);
  assert.ok(!JSON.stringify(p).includes('secret') && !JSON.stringify(p).includes('private words'));
});
test('a class outside the list is other', () => {
  const [p] = run(l => l.error({ error: err('CustomError', OURS) }));
  assert.equal(p.error_name, 'other');
});
test('a rejection carries class and origin too', () => {
  const [p] = run(l => l.unhandledrejection({ reason: err('RangeError', OURS) }));
  assert.deepEqual([p.error_name, p.origin], ['rangeerror', 'ours']);
});
test('an error with frames but none of ours is outside; with no frames it is unplaced', () => {
  assert.equal(run(l => l.error({ error: err('TypeError', 'x@https://cdn.test/a.js:1:2') }))[0].origin, 'outside');
  assert.equal(run(l => l.error({ error: err('TypeError', '') }))[0].origin, 'unplaced');
});
test('no error object sends origin none and no class', () => {
  const [p] = run(l => l.error({ error: null, filename: 'of-app://app/x.js', lineno: 4 }));
  assert.equal(p.origin, 'none');
  assert.equal(p.error_name, undefined);
  const [q] = run(l => l.unhandledrejection({ reason: 'plain private text' }));
  assert.deepEqual([q.origin, q.error_name], ['none', undefined]);
});

test('an anonymous or arrow frame still posts a function and a line', () => {
  const [p] = run(l => l.error({ error: err('TypeError', '@of-app://app/graph/input.js:10:3') }));
  assert.equal(p.line, 10);
  assert.equal(p.function, 'anonymous');
  assert.equal(p.origin, 'ours');
  const [q] = run(l => l.error({ error: err('TypeError', 'onMove/<@of-app://app/graph/input.js:22:9') }));
  assert.deepEqual([q.function, q.line], ['onMove', 22]);
  const [r] = run(l => l.unhandledrejection({ reason: err('TypeError', '@of-app://app/ui/marks.js:5:1') }));
  assert.deepEqual([r.function, r.line], ['anonymous', 5]);
});

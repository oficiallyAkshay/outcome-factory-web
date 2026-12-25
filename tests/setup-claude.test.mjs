// The guide's Connect step with a Claude card: what it draws in each state, and how its reads queue. The page code runs
// here with a few browser parts stood in (it needs no real page for these).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.CSS = { supports: () => false };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { getElementById: () => null, addEventListener() {} };
globalThis.addEventListener = () => {};
const { Setup } = await import('../mac/onboarding/setup.js');

const make = (call) => { const s = new Setup(call, {}); s.on = true; s.drawn = null; s.draw = () => {}; return s; };
const connectHtml = s => s.connect();

test('Connect shows the Claude help lines on the required card, with Linear closed', () => {
  const s = make(async () => ({}));
  s.S.tools.claude = { ok: false };
  assert.equal(s.S.linearOpen, false);
  const h = connectHtml(s), claude = h.slice(h.indexOf('aria-label="Claude Code"'), h.indexOf('aria-label="Linear"'));
  assert.match(claude, /class="su-help"/); assert.match(claude, /Keychain, not a file/);
  assert.match(claude, /data-act="claude-login"/); assert.match(claude, /data-act="claude-paste"/);
  assert.doesNotMatch(h.slice(h.indexOf('aria-label="Linear"')), /class="su-help"/); // the optional card stays folded
});

test('Connect draws the buttons of a sign-in under way, with the address as a link to open', () => {
  const s = make(async () => ({}));
  s.S.tools.claude = { waiting: true, url: 'https://claude.ai/oauth/abc' };
  const h = connectHtml(s), claude = h.slice(h.indexOf('aria-label="Claude Code"'), h.indexOf('aria-label="Linear"'));
  assert.match(claude, /data-act="open" data-url="https:\/\/claude.ai\/oauth\/abc"[^>]*>Open the sign-in page/);
  assert.match(claude, /data-act="claude-login"[^>]*>Try again/);
  s.S.tools.claude = { missing: true, error: 'The install did not finish. No space.', docs: 'https://docs.claude.com/en/docs/claude-code/setup' };
  assert.match(connectHtml(s), /data-url="https:\/\/docs.claude.com\/en\/docs\/claude-code\/setup"[^>]*>Open install instructions/);
});

test('Claude reads go one at a time, and a reply that a newer read overtook is dropped', async () => {
  const log = []; let gate;
  const s = make(async op => {
    log.push(op);
    if (op === 'claude' && log.filter(x => x === 'claude').length === 1) await new Promise(ok => { gate = ok; });
    return op === 'claude' ? { ok: true, how: log.filter(x => x === 'claude').length === 1 ? 'old answer' : 'new answer' } : {};
  });
  const a = s.read('claude'); // the first is slow
  await new Promise(r => setTimeout(r, 5));
  const b = s.read('claude'), c = s.read('claude'); // two more arrive meanwhile
  await new Promise(r => setTimeout(r, 5));
  assert.equal(log.filter(x => x === 'claude').length, 1, 'the others wait');
  gate(); await Promise.all([a, b, c]);
  assert.equal(s.S.tools.claude.how, 'new answer'); // the old reply never painted
  assert.equal(log.filter(x => x === 'claude').length, 2, 'the two that were overtaken before they began ran as one');
});

test('a check that Claude answers is asked for once, and its answer fills the card', async () => {
  const log = [];
  const s = make(async op => { log.push(op); return op === 'claude' ? { ok: false, checking: true, how: 'an API key' } : op === 'claudeCheck' ? { ok: false, error: 'Claude did not answer: x', kind: 'other' } : {}; });
  s.S.tools.claude = { ok: false, waiting: true };
  await s.read('claude');
  assert.deepEqual(log.filter(x => x.startsWith('claude')), ['claude', 'claudeCheck']);
  assert.equal(s.S.tools.claude.kind, 'other'); assert.equal(s.S.tools.claude.waiting, false); // an error ends the wait
});

test('with no engine the card says it will check, and keeps reading until it can', async () => {
  const s = make(async op => op === 'claude' ? { ok: false, checking: true } : op === 'claudeCheck' ? { ok: false, later: true } : {});
  await s.read('claude');
  assert.equal(s.S.tools.claude.later, true);
  assert.equal(s.cards().claude.line, 'Will check when Outcome Factory is ready.');
});

test('Check again asks for the check anew; a failed install keeps its link through the next read', async () => {
  const log = [];
  const s = make(async op => { log.push(op); return op === 'claude' ? { ok: false, missing: true } : op === 'claudeInstall' ? { error: 'The install did not finish. x', docs: 'https://docs.claude.com/en/docs/claude-code/setup' } : {}; });
  await s.act('claude', 'claudeInstall', 'Installing Claude Code…');
  assert.equal(s.cards().claude.second.label, 'Open install instructions');
  assert.match(s.cards().claude.line, /did not finish/);
});

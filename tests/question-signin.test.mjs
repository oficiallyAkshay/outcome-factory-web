// A question whose cause is a sign-in names the site, says to sign in with the owner's own Chrome, and opens the site's address there.
// One test per state; the open call is a stand-in. An address that comes from the question's text, or is not https, is never opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { openSignIn, checkSignIn } from '../web/ctl/signin.js';
import { load, reread } from '../web/ctl/load.js';
import { signInOf, openQuestion } from '../web/model/questions.js';
import { questionHeadHtml, askNodeHtml } from '../web/views/question.js';
import { signInHtml } from '../web/views/signin.js';
import { makeEnv, engineRoutes, T, Qe } from './fe-env.mjs';

const SITE = 'https://signin.example/login';
let cause;
function engine(extra = {}) {
  cause = { kind: 'sign-in', site: 'Example Mail', url: SITE, state: 'signed-out', mac: 'the studio Mac' };
  return makeEnv(engineRoutes({
    tickets: [T('P-1', null, 'waiting')],
    questions: [{ ticket: 'P-1', round: 1, at: 1, text: 'Sign in', choices: [] }],
    extra: { 'GET tickets/P-1': () => ({ id: 'P-1', entries: [Qe(1, { text: 'Sign in to the mail site, or see https://evil.example/steal', cause })] }), ...extra },
  }));
}
const card = opts => signInHtml({ t: { id: 'P-1' }, q: openQuestion(S.detail['P-1'].entries) }, { preview: S.preview, phone: false, ...opts });
const boot = async () => { await load(); await reread('P-1'); };

test('signed out: names the site, says Chrome, one Open button', async () => {
  engine(); await boot();
  const h = card();
  assert.match(h, /data-signin="out"[^]*Sign in to Example Mail with your own Chrome\./);
  assert.match(h, /data-act="chromeopen"[^]*href="https:\/\/signin\.example\/login" target="_blank"[^]*>Open Example Mail ↗/);
  assert.doesNotMatch(h, /Check now|hidden/i);
});

test('opened, checking, still signed out, signed in, and not at that Mac', async () => {
  engine(); await boot();
  openSignIn('P-1', { open() {} });
  let h = card();
  assert.match(h, /data-signin="opened"[^]*This closes by itself when you are signed in\.[^]*Open Example Mail[^]*Check now/);
  cause.state = 'checking'; await reread('P-1');
  h = card();
  assert.match(h, /data-signin="checking"[^]*Looking at Example Mail now\.[^]*Open Example Mail[^]*disabled[^]*Checking…/);
  cause.state = 'signed-out'; cause.lookedAt = Date.now() - 120000; S.preview['si:P-1'].looked = true; await reread('P-1');
  h = card();
  assert.match(h, /data-signin="still"[^]*Still signed out of Example Mail\. Looked <span class="tm" data-since="\d+" data-mode="ago"><\/span>\.[^]*Open Example Mail[^]*Check now/);
  cause.state = 'signed-in'; await reread('P-1');
  h = card();
  assert.match(h, /data-signin="done"[^]*Signed in to Example Mail\. This closes by itself\./);
  assert.doesNotMatch(h, /Open Example Mail|Check now/);
  cause.state = 'signed-out'; await reread('P-1');
  h = card({ phone: true });
  assert.match(h, /data-signin="away"[^]*Sign in to Example Mail with Chrome on the studio Mac\./);
  assert.doesNotMatch(h, /<a |<button|Open Example Mail/);
  cause.here = false; await reread('P-1');
  assert.match(card(), /data-signin="away"/, 'the engine says this window is not on that Mac');
});

test('Open goes to Chrome with the settings address, whatever the default browser is, and never to the hidden one', async () => {
  engine(); await boot();
  const posted = [], calls = [];
  globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(m) } } };
  try {
    assert.equal(openSignIn('P-1'), true); // the real call: a bridge message to the app, which asks Chrome by its own name
    assert.deepEqual(posted, [{ type: 'chrome', url: SITE }]);
    assert.equal(openSignIn('P-1', { open: u => calls.push(u) }), true);
    assert.deepEqual(calls, [SITE]);
  } finally { delete globalThis.webkit; }
  assert.doesNotMatch(card(), /hidden|headless|profile/i);
  const swift = (await import('node:fs')).readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(swift, /urlForApplication\(withBundleIdentifier: "com\.google\.Chrome"\)/);
  assert.match(swift, /withApplicationAt: app/);
  assert.doesNotMatch(swift.slice(swift.indexOf('func openInChrome'), swift.indexOf('func saveFile')), /user-data-dir|headless|remote-debugging/);
});

test('an address from the question text, or one that is not https, is never opened', async () => {
  engine(); await boot();
  const calls = [];
  assert.doesNotMatch(card(), /evil\.example/);
  cause.url = 'http://signin.example/login'; await reread('P-1');
  assert.equal(signInOf(openQuestion(S.detail['P-1'].entries)), null);
  assert.equal(openSignIn('P-1', { open: u => calls.push(u) }), false);
  cause = undefined; await reread('P-1');
  assert.equal(openSignIn('P-1', { open: u => calls.push(u) }), false, 'a question with no cause has no address, though its text holds one');
  assert.deepEqual(calls, []);
  assert.equal(card(), '');
  for (const url of ['javascript:alert(1)', ['https://user:pw', 'signin.example/'].join('@'), '']) assert.equal(signInOf({ body: { cause: { kind: 'sign-in', site: 'S', url } } }), null);
});

test('Check now asks the engine for a look, shows its fault, and the other choices stay', async () => {
  const env = engine({ 'POST tickets/P-1/signin-look': () => ({ ok: true }) }); await boot();
  await checkSignIn('P-1');
  assert.deepEqual(env.sent('POST', /signin-look/).map(c => c.body), [{ round: 1 }]);
  env.routes['POST tickets/P-1/signin-look'] = () => ({ status: 500, json: { error: 'no room' } });
  await checkSignIn('P-1');
  assert.match(card(), /msg-err/);
  const a = { t: { id: 'P-1', title: 't' }, q: openQuestion(S.detail['P-1'].entries) };
  const node = askNodeHtml(a, { preview: S.preview });
  assert.match(node, /data-signin=[^]*Yes[^]*No[^]*Add note/, 'the question box holds the sign-in card, its choices and Add note');
  assert.match(questionHeadHtml(a, { preview: S.preview }), /data-signin/, 'and so does the question page');
  assert.ok(dispatcher.has('chromeopen') && dispatcher.has('signincheck'));
});

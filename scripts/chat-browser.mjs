// Runs every chat case in Chrome and in WebKit against a real engine: node scripts/chat-browser.mjs <engine folder> [out file]
// The engine is the newest main of the engine repository, started with the test reply agent on an empty board (the same parts as
// `outcome-factory test-engine`, here with the board kept so the engine can stop and start again). The app's own web folder is served
// beside it, and each case drives the real chat panel in a real browser. A case with no check here is a fault of this file, never a skip.
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { buildCases } from '../tests/chat-cases-list.mjs';
import { isMain } from './is-main.mjs';

export const BROWSER_PLACES = ['chrome', 'webkit'];
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const ANSWER = 'This is the test reply agent. It answered.';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The page every case opens is the app's own page (web/index.html), started the way the released app starts (app.js registers the chat
// contracts); a script after it hands the cases the few parts they drive. No case registers a contract of the app's kinds by hand.
const HARNESS = `<div id="host"></div><script type="module">
import { configure } from '/core/api.js';
import { registerContract, contractOf, STATES } from '/model/chatpanel.js';
import { mountPanel, store, presses, panelLib } from '/chatpanel.js';
import { S } from '/core/store.js';
import { grabbed } from '/ctl/attach.js';
import { heard } from '/ctl/dictate.js';
const q = new URLSearchParams(location.search);
configure({ base: '', token: q.get('token') });
const authed = (path, init = {}) => fetch(path, { ...init, headers: { authorization: 'Bearer ' + q.get('token'), 'content-type': 'application/json', ...(init.headers ?? {}) } });
// The engine's one chat route for any object (SSE parts), read the way the app reads a reply on its way.
registerContract('live', id => ({
  history: async () => (await (await authed('/api/chats/question/' + encodeURIComponent(id))).json()).messages ?? [],
  send: async ({ text, signal }) => {
    const r = await authed('/api/chats/question/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify({ text }), signal });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'The engine answered ' + r.status);
    return (await panelLib()).replyParts(r);
  },
}));
const fixed = (messages, extra = {}) => id => ({ history: async () => messages, send: async () => '', ...extra });
registerContract('fixed-actions', fixed([{ id: 'm1', from: 'agent', text: 'Shall I?', action: { id: 'a1', label: 'File it' } }]));
registerContract('fixed-done', fixed([{ id: 'm1', from: 'agent', text: 'Filed', action: { id: 'a1', label: 'File it', done: true } }]));
registerContract('fixed-closed', fixed([{ id: 'm1', from: 'agent', text: 'Bye' }], { closed: true }));
window.cc = { configure, contractOf, STATES, mountPanel, store, presses, S, grabbed, heard,
  host: () => document.getElementById('host'),
  mount: (kind, id) => { window.off?.(); window.off = mountPanel(document.getElementById('host'), kind, id); },
  state: () => document.querySelector('[data-state]')?.dataset.state ?? null,
  html: () => document.getElementById('host').innerHTML };
window.__chatReady = true;
</script>`;
const pageOf = token => readFileSync(join(WEB, 'index.html'), 'utf8').replace('<head>', `<head><meta name="of-token" content="${token}">`).replace('</body>', `${HARNESS}</body>`);

// The app's folder and the harness, with the engine's routes passed through, so a page and its engine share one address.
function startSite(engine) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const up = request({ host: '127.0.0.1', port: engine.port, path: req.url, method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', e => { res.writeHead(502); res.end(String(e.message)); });
      res.on('close', () => up.destroy());
      return req.pipe(up);
    }
    if (url.pathname === '/__chat.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pageOf(url.searchParams.get('token'))); }
    const file = join(WEB, decodeURIComponent(url.pathname));
    if (!file.startsWith(WEB) || !existsSync(file) || file === WEB) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

// The engine of the engine folder on an empty board, with the test reply agent. The board stays in this process, so stopping and
// starting the engine again keeps the chats, as a restart of the real engine keeps them in its file.
export async function startEngine(dir) {
  const load = f => import(pathToFileURL(join(dir, f)).href);
  const [{ open }, { createApi }, { testReplyAgent }, { ask }, { newToken }] = await Promise.all([load('src/db.mjs'), load('src/api.mjs'), load('adapters/agent/test-reply.mjs'), load('src/questions.mjs'), load('src/claim.mjs')]);
  const db = open(':memory:'), token = newToken();
  for (const id of ['Q-1', 'Q-never', 'Q-before', 'Q-fail', 'Q-slow', 'Q-A', 'Q-B', 'Q-keys', 'Q-restart', 'Q-retry', 'Q-stop', 'Q-state']) {
    db.upsertTicket({ id, source: 'test' });
    ask(db, id, { text: 'Which colour?', choices: ['Blue', 'Green'], need: { kind: 'ticket' }, suggestion: 'Blue', evidence: ['a test'] });
  }
  db.upsertTicket({ id: 'O-1', source: 'local', title: 'Parent: disk stays free', body: '## Done when\n\n- Disk stays free [disk]\n      It stays over 10 percent.\n', job: 'review', intent: 'open' });
  db.readLines('O-1', [{ text: 'Disk stays free', key: 'disk' }]);
  // The proof the `check` action of a proof's chat runs: a judged text, which the engine only queues for a reader.
  db.setTypedProof('O-1', 1, { target: 'yes', window: null, trigger: { type: 'clock', every: 1, unit: 'days' }, source: { type: 'judged-text' }, readOn: 'anywhere' });
  // The engine's older question route asks an agent to `complete` a prompt; the test agent only streams, so the same agent is read to its end.
  const agent = testReplyAgent({ stepMs: 150 });
  agent.complete = async (prompt, o) => { let t = ''; for await (const piece of agent.stream(prompt, o)) t += piece; return JSON.stringify({ reply: t.trim() }); };
  const make = () => createApi(db, { token, agent, log: () => {} });
  const state = { api: make(), port: 0 };
  const listen = port => new Promise((ok, no) => { state.api.once('error', no); state.api.listen(port, '127.0.0.1', ok); });
  await listen(0);
  state.port = state.api.address().port;
  return {
    db, token, get port() { return state.port; },
    // Stops the engine and starts it again on the same address with the same board.
    restart: async () => { await new Promise(r => { state.api.close(r); state.api.closeAllConnections?.(); }); state.api = make(); await listen(state.port); },
    close: () => { state.api.close(); state.api.closeAllConnections?.(); },
  };
}

const ok = (cond, why) => { if (!cond) throw new Error(why); };
const until = async (fn, why, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = await fn(); if (v) return v; } throw new Error(`never: ${why}`); };
const submit = async (page, text) => { await page.fill('textarea', text); await page.evaluate(() => document.querySelector('form').requestSubmit()); };
const state = page => page.evaluate(() => window.cc.state());
const text = page => page.evaluate(() => window.cc.html());
const mount = (page, kind, id) => page.evaluate(([k, i]) => window.cc.mount(k, i), [kind, id]);
const via = (page, kind, id, fn, arg) => page.evaluate(([k, i, src, a]) => new Function('c', 'a', `return (${src})(c, a)`)(window.cc.contractOf(k, i), a), [kind, id, fn.toString(), arg]);

// One check for each case key: it throws when the case does not hold in this browser.
export const CHECKS = {};
for (const kind of ['question', 'proof']) {
  const id = kind === 'question' ? 'Q-1' : 'O-1:disk';
  CHECKS[`object.${kind}.history`] = async page => { const got = await via(page, kind, id, c => c.history()); ok(Array.isArray(got), 'the history is not a list'); };
  CHECKS[`object.${kind}.send`] = async page => {
    // A reply on its way is a stream of the reply's parts so far: read to its end, the last one is the whole reply.
    const reply = await via(page, kind, id, async c => { const out = await c.send({ text: 'hello [test:answer]' }); if (typeof out === 'string') return out; let last = ''; for await (const p of out) last = Array.isArray(p) ? p.filter(x => x.type === 'text').map(x => x.text).join('') : String(p); return last; });
    ok(String(reply).includes(ANSWER), `the reply was ${JSON.stringify(reply)}`);
    const bad = await via(page, kind, 'no-such-object', c => c.send({ text: 'hi' }).then(() => 'sent', e => 'error:' + e.message));
    ok(String(bad).startsWith('error:'), 'a missing object did not fail');
  };
  // A proof offers the action `check`; a question offers none (it is answered on its own card), so its chat must refuse any action.
  CHECKS[`object.${kind}.act`] = async page => { const r = await via(page, kind, id, c => c.act({ id: 'check' }).then(() => 'ok', e => 'error:' + e.message)); ok(kind === 'proof' ? r === 'ok' : r.startsWith('error:'), `the action ${r}`); };
  CHECKS[`object.${kind}.press`] = async page => { const r = await via(page, kind, id, c => c.press({ event: 'start', kind: 'x', id: 'y' }).then(x => x.ok ? 'ok' : 'status ' + x.status)); ok(r === 'ok', `the press answered ${r}`); };
}
const drawn = (name, kind, id) => async page => { await mount(page, kind, id); await until(async () => (await state(page)) === name, `the ${name} state`); };
CHECKS['state.never'] = drawn('never', 'live', 'Q-never');
CHECKS['state.before'] = async page => {
  await page.evaluate(() => fetch('/api/chats/question/Q-before', { method: 'POST', headers: { authorization: 'Bearer ' + new URLSearchParams(location.search).get('token'), 'content-type': 'application/json' }, body: JSON.stringify({ text: 'seed' }) }).then(r => r.text()));
  await drawn('before', 'live', 'Q-before')(page);
};
CHECKS['state.reading'] = async page => {
  await page.route('**/api/chats/question/Q-state', async r => { if (r.request().method() === 'POST') await sleep(1500); await r.continue(); });
  await mount(page, 'live', 'Q-state'); await until(async () => (await state(page)) === 'never', 'the empty chat');
  await submit(page, 'ask [test:answer]'); await until(async () => (await state(page)) === 'reading', 'the reading state');
};
CHECKS['state.replying'] = async page => { await mount(page, 'live', 'Q-slow'); await until(async () => (await state(page)) === 'never', 'the empty chat'); await submit(page, 'go [test:slow]'); await until(async () => (await state(page)) === 'replying', 'the replying state'); };
CHECKS['state.failed'] = async page => { await page.route('**/api/chats/question/Q-fail', r => (r.request().method() === 'POST' ? r.abort() : r.continue())); await mount(page, 'live', 'Q-fail'); await until(async () => (await state(page)) === 'never', 'the empty chat'); await submit(page, 'go [test:fail]'); await until(async () => (await state(page)) === 'failed', 'the failed state'); };
CHECKS['state.action-wait'] = drawn('action-wait', 'fixed-actions', 'A');
CHECKS['state.action-done'] = drawn('action-done', 'fixed-done', 'A');
CHECKS['state.closed'] = drawn('closed', 'fixed-closed', 'A');

CHECKS['flow.answer'] = async page => { await mount(page, 'live', 'Q-1'); await until(async () => (await state(page)) !== null, 'the panel'); await submit(page, 'ask [test:answer]'); await until(async () => (await text(page)).includes(ANSWER), 'the reply'); await until(async () => (await state(page)) === 'before', 'the state before, once the reply is whole'); };
CHECKS['flow.stream-slow'] = async page => {
  await mount(page, 'live', 'Q-slow'); await until(async () => (await state(page)) !== null, 'the panel'); await submit(page, 'go [test:slow]');
  await until(async () => (await text(page)).includes('Part 1 of') && !(await text(page)).includes('Part 6 of') && (await state(page)) === 'replying', 'a part with the reply still on its way');
  await until(async () => (await text(page)).includes('Part 6 of'), 'the last part');
};
CHECKS['flow.stop-halfway'] = async page => {
  await mount(page, 'live', 'Q-stop'); await until(async () => (await state(page)) !== null, 'the panel'); await submit(page, 'go [test:slow]');
  await until(async () => (await text(page)).includes('Part 1 of') && (await page.$('[data-cp-stop]')), 'the Stop button');
  await page.click('[data-cp-stop]'); await sleep(1500);
  const t = await text(page);
  ok(t.includes('Part 1 of'), 'the part that came is gone'); ok(!t.includes('Part 6 of'), 'the reply went on after Stop'); ok((await state(page)) !== 'replying', 'the reply is still on its way');
};
CHECKS['flow.fail-retry'] = async page => {
  let n = 0; await page.route('**/api/chats/question/Q-retry', async r => { if (r.request().method() === 'POST' && n++ === 0) return r.abort(); await r.continue(); });
  await mount(page, 'live', 'Q-retry'); await until(async () => (await state(page)) === 'never', 'the empty chat'); await submit(page, 'my words [test:answer]');
  await until(async () => (await state(page)) === 'failed', 'the failed state'); ok((await page.inputValue('textarea')).includes('my words'), 'the text was not kept');
  await page.click('[data-cp-retry]'); await until(async () => (await text(page)).includes(ANSWER), 'the reply after Try again');
};
CHECKS['flow.switch-object'] = async page => {
  await mount(page, 'live', 'Q-A'); await until(async () => (await state(page)) === 'never', 'the empty chat'); await submit(page, 'go [test:slow]');
  await until(async () => (await text(page)).includes('Part 1 of'), 'a part for A'); await mount(page, 'live', 'Q-B'); await sleep(1800);
  ok(!(await text(page)).includes('Part'), 'the reply of A shows on B'); await mount(page, 'live', 'Q-A');
  await until(async () => (await text(page)).includes('Part 6 of'), 'the reply of A when A is back');
};
CHECKS['flow.press-log'] = async page => {
  await mount(page, 'question', 'Q-1');
  await until(() => page.evaluate(() => { const p = window.cc.presses.list().filter(x => x.kind === 'question').at(-1); return !!(p?.start && p?.end); }), 'a start and an end of the press');
};
CHECKS['flow.restart'] = async (page, env) => {
  await mount(page, 'live', 'Q-restart'); await until(async () => (await state(page)) === 'never', 'the empty chat'); await submit(page, 'before [test:answer]');
  await until(async () => (await text(page)).includes(ANSWER), 'the reply'); await env.engine.restart();
  await page.reload(); await page.waitForFunction(() => window.__chatReady === true);
  await mount(page, 'live', 'Q-restart'); await until(async () => (await text(page)).includes('before') && (await text(page)).includes(ANSWER), 'the chat read again after the restart');
  await submit(page, 'after [test:answer]'); await until(async () => (await text(page)).split(ANSWER).length > 2, 'a reply after the restart');
};
CHECKS['flow.screen-grab'] = async page => {
  const n = await page.evaluate(() => { const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='; window.cc.grabbed({ key: 'chat:live:Q-1', name: 'grab.png', type: 'image/png', data: png }); return window.cc.S.attach['chat:live:Q-1']?.length ?? 0; });
  ok(n === 1, `the grab added ${n} files`);
};
CHECKS['flow.microphone'] = async page => {
  const v = await page.evaluate(() => { const { S } = window.cc; document.getElementById('host').innerHTML = '<textarea id="cp-dict"></textarea>'; S.dict = { fid: 'cp-dict', owner: null, at: { value: '', start: 0, end: 0 }, state: 'on' }; window.cc.heard({ state: 'text', text: 'hello there' }); return document.getElementById('cp-dict').value; });
  ok(v === 'hello there', `the box holds ${JSON.stringify(v)}`);
};
CHECKS['flow.keys'] = async page => {
  await mount(page, 'live', 'Q-keys'); await until(async () => (await state(page)) === 'never', 'the empty chat');
  await page.fill('textarea', 'line one'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('line two');
  ok((await page.inputValue('textarea')) === 'line one\nline two', 'Shift+Enter did not break the line');
  await page.keyboard.press('Enter'); await until(async () => (await state(page)) === 'before' || (await state(page)) === 'reading' || (await state(page)) === 'replying', 'Enter sending the message');
};

// Runs every case with a place in `places` in each browser; returns [{ key, place, attempts }].
export async function runBrowsers(engineDir, { places = BROWSER_PLACES, log = () => {} } = {}) {
  const playwright = await import('playwright');
  const outcomes = [];
  for (const place of places) {
    const engine = await startEngine(engineDir), site = await startSite(engine); // a new empty board for each browser
    try {
      const browser = await playwright[place === 'chrome' ? 'chromium' : 'webkit'].launch({ headless: true });
      try {
        for (const c of buildCases().filter(x => x.places.includes(place) && (!process.env.CHAT_ONLY || x.key === process.env.CHAT_ONLY))) {
          const attempts = [];
          const check = CHECKS[c.key];
          if (!check) attempts.push('fail');
          else {
            const page = await (await browser.newContext()).newPage();
            try {
              await page.goto(`${site.url}/__chat.html?token=${engine.token}`); await page.waitForFunction(() => window.__chatReady === true, null, { timeout: 15000 });
              await check(page, { engine }); attempts.push('pass');
            } catch (e) { log(`[${place}] ${c.key}: ${String(e.message).split('\n')[0]}`); attempts.push('fail'); }
            await page.context().close();
          }
          if (attempts[0] === 'fail' && check) { // a second run decides nothing: a case that fails and then passes is a fail
            const page = await (await browser.newContext()).newPage();
            try { await page.goto(`${site.url}/__chat.html?token=${engine.token}`); await page.waitForFunction(() => window.__chatReady === true, null, { timeout: 15000 }); await check(page, { engine }); attempts.push('pass'); } catch { attempts.push('fail'); }
            await page.context().close();
          }
          outcomes.push({ key: c.key, place, attempts });
        }
      } finally { await browser.close(); }
    } finally { site.server.close(); engine.close(); }
  }
  return outcomes;
}

if (isMain(import.meta.url)) {
  const outcomes = await runBrowsers(process.argv[2], { log: m => console.log(m) });
  const out = process.argv[3];
  if (out) writeFileSync(out, JSON.stringify(outcomes, null, 1));
  console.log(`browser cases: ${outcomes.filter(o => o.attempts.every(a => a === 'pass')).length} pass of ${outcomes.length}`);
  process.exit(0);
}

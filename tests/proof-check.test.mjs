// Check now on the line card: an unmet proof has a Check now button under its check-in cells; a click
// goes through the engine's check route, says Checking… while it reads, and shows the new check-in labelled manual, with the line's
// state unchanged (a manual check-in never counts). A locked proof shows the button disabled with the tickets it waits for; a met one
// has none. The engine's refusal shows in its words; an engine without the route says it cannot check on demand yet. Every engine
// answer here is the live shape (tests/fixtures/proof-check-live.json: the engine's routes on a scratch engine, captured by
// tests/fixtures/capture-proof-check.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv, engineRoutes } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { load } = await import('../web/ctl/load.js');
const { freshen, forgetFresh } = await import('../web/ctl/fresh.js');
const { checkNow } = await import('../web/ctl/proof.js');
const { lineCardHtml } = await import('../web/card/view.js');
const { cardModel } = await import('./helpers/ctx.mjs');

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-check-live.json', import.meta.url), 'utf8'));
const NOW = LIVE.code.body.proof.checkIns.at(-1).made + 30_000;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
const BODY = '## Done when\n- Checkout opens in under 2 seconds [checkout]\n- The status page answers [status]\n- The cart loads [cart]\n- Refunds take one step [refunds]\n';
const outcome = lines => ({ id: 'G', parent: null, stage: 'ready', title: 'Checkout is fast', updated: 1, body: BODY, lines });
const kids = [
  { id: 'G-1', parent: 'G', stage: 'done', title: 'Cache the cart call', updated: 1, line: 1 },
  { id: 'G-2', parent: 'G', stage: 'ready', title: 'One-step refund', updated: 1, line: 4 },
  { id: 'G-3', parent: 'G', stage: 'ready', title: 'Refund mail', updated: 1, line: 4 },
];
const line = n => { const by = Object.fromEntries(S.outs.map(o => [o.id, o])); return cardModel(by.G, by).lines[n - 1]; };
const card = (n, tab = 'prove') => lineCardHtml(line(n), NOW, S.pcheck[`G:${n}`], tab);
async function page(extra = {}) {
  const env = makeEnv(engineRoutes({ tickets: [outcome(LIVE.before.lines), ...kids], details: { G: outcome(LIVE.before.lines) }, extra }));
  S.pcheck = {}; forgetFresh(); await load(); await freshen(['G'], { force: true }); await settle();
  return env;
}

test('an unmet proof has Check now under its check-in cells; a locked one shows it disabled with its ticket count; a met one has none', async () => {
  await page();
  assert.deepEqual([1, 2, 3, 4].map(n => line(n).proof), ['waiting', 'waiting', 'met', 'locked'], 'the live read: two unmet, one met, one locked');
  const unmet = card(1);
  assert.match(unmet, /<span class="lc-graph">[\s\S]*<\/span><span class="lc-chk"><button type="button" class="btn sm" data-act="pcheck:run">Check now<\/button><\/span><\/span>/, 'under the chart, enabled');
  assert.match(card(4), /<span class="lc-chk"><button type="button" class="btn sm" data-act="pcheck:run" disabled>Check now<\/button><span class="lc-nx">waits for 2 tickets<\/span><\/span>/);
  assert.doesNotMatch(card(3), /lc-chk|Check now|pcheck/, 'a met proof has no button');
});

test('a click on an unmet proof code reads: Checking… while it reads, then the new check-in labelled manual, and the line\'s state does not change', async () => {
  let hold; const answered = new Promise(r => { hold = r; });
  let checked = false;
  const env = await page({
    'POST tickets/G/lines/1/check': async () => { await answered; checked = true; return LIVE.code.body; },
    'GET tickets/G': () => outcome(checked ? LIVE.after.lines : LIVE.before.lines),
  });
  const before = line(1), cellsBefore = before.card.checkIns.length;
  const asking = checkNow('G', 1);
  assert.match(card(1), /data-act="pcheck:run" disabled>Checking…<\/button>/, 'the button waits while the engine reads');
  assert.equal(await checkNow('G', 1), false, 'a second click while it reads asks nothing');
  hold(); assert.equal(await asking, true);
  assert.equal(env.sent('POST', /^tickets\/G\/lines\/1\/check$/).length, 1);
  // At once, before the ticket is read again: the new point, labelled manual; no pass or miss counted, the state as it was.
  const l = line(1), h = card(1);
  assert.equal(l.card.checkIns.length, cellsBefore + 1);
  assert.deepEqual(l.card.checkIns.at(-1), { ...LIVE.after.lines[0].typedProof.checkIns.at(-1) });
  assert.equal(l.card.checkIns.at(-1).counts, false, 'the engine says it never counts');
  assert.match(h, /<span class="lc-pt no manual" [^>]*><em class="[lr]?">2\.6 s manual<\/em>/, 'the manual point, named');
  assert.equal(l.proof, before.proof, 'the line\'s state does not change');
  assert.equal(l.met, before.met);
  assert.match(h, /<button [^>]*class="lc-sg sel"[^>]*><b>Prove<\/b>/, 'the stage track still says Prove');
  assert.match(h, /data-act="pcheck:run">Check now<\/button>/, 'ready to check again');
  await settle();
  assert.equal(line(1).card.checkIns.at(-1).manual, true, 'the read after keeps the manual check-in');
  assert.equal(line(1).proof, 'waiting');
});

// Many presses of Check now: the cells are the newest ones, but a manual check-in never counts, so
// at most three of them take a cell while a counted one waits for it. The pass run the line is judged by stays in view.
test('a line with more manual than counted check-ins still shows the newest counted ones, beside the newest manual ones', async () => {
  const base = LIVE.before.lines[0], tp = base.typedProof, man = LIVE.code.body.proof.checkIns.at(-1);
  const press = i => ({ ...man, value: 3 + i / 10, made: man.made + i * 60_000, got: man.made + i * 60_000 });
  // A measured number over a window is drawn as a chart of every check-in, so the cells are seen on a count over the same window.
  const asCount = { ...tp.proof, target: { ...tp.proof.target, unit: 'count' } };
  const withIns = (checkIns, proof = asCount) => [{ ...base, typedProof: { ...tp, proof, checkIns } }, ...LIVE.before.lines.slice(1)];
  const cellsOf = h => [...h.matchAll(/<span class="lc-c (\w+)"><i>([^<]*)<\/i><em>([^<]*)<\/em><\/span>/g)].map(m => [m[1], m[2], m[3]]).filter(c => c[0] !== 'due');
  assert.deepEqual(tp.checkIns.map(x => x.value), [2.4, 2.3, 1.8, 2.5, 2.3], 'the live line: five counted check-ins');

  // Nine presses after the five counted check-ins: six cells are drawn, the newest three counted and the newest three manual.
  let lines = withIns([...tp.checkIns, ...Array.from({ length: 9 }, (_, i) => press(i))]);
  await page({ 'GET tickets/G': () => outcome(lines) });
  assert.equal(line(1).card.checkIns.filter(x => x.manual).length, 9);
  assert.deepEqual(cellsOf(card(1)).map(c => [c[1], c[2] === 'manual']), [['1.8', false], ['2.5', false], ['2.3', false], ['3.6', true], ['3.7', true], ['3.8', true]]);
  assert.match(card(1), /<button [^>]*class="lc-sg sel"[^>]*><b>Prove<\/b>/, 'and the state is as it was');

  // Presses between the counted check-ins keep their place in time: oldest first, whatever their kind.
  const [a, b, c, d, e] = tp.checkIns;
  lines = withIns([a, press(0), press(1), b, press(2), c, press(3), press(4), d, press(5), e, press(6)]);
  await page({ 'GET tickets/G': () => outcome(lines) });
  assert.deepEqual(cellsOf(card(1)).map(c => [c[1], c[2] === 'manual']), [['1.8', false], ['3.4', true], ['2.5', false], ['3.5', true], ['2.3', false], ['3.6', true]]);

  // With few counted check-ins the manual ones take the cells nothing else needs.
  lines = withIns([a, ...Array.from({ length: 9 }, (_, i) => press(i))]);
  await page({ 'GET tickets/G': () => outcome(lines) });
  assert.deepEqual(cellsOf(card(1)).map(c => [c[1], c[2] === 'manual']), [['2.4', false], ['3.4', true], ['3.5', true], ['3.6', true], ['3.7', true], ['3.8', true]]);

  // On the chart of seconds the line really is, every check-in is a point: the counted ones stay beside the nine manual ones.
  lines = withIns([...tp.checkIns, ...Array.from({ length: 9 }, (_, i) => press(i))], tp.proof);
  await page({ 'GET tickets/G': () => outcome(lines) });
  const pts = [...card(1).matchAll(/<span class="lc-pt( no)?( manual)?"/g)];
  assert.deepEqual([pts.length, pts.filter(m => !m[2]).length], [14, 5], 'all five counted points with the nine manual ones');
});

test('a proof code cannot read is queued for the proof check run: the button says Checking… until the run reads it', async () => {
  const env = await page({ 'POST tickets/G/lines/2/check': { status: 202, json: LIVE.queued.body }, 'GET tickets/G': () => outcome(LIVE.after.lines) });
  assert.equal(await checkNow('G', 2), true);
  assert.equal(env.sent('POST', /^tickets\/G\/lines\/2\/check$/).length, 1);
  assert.deepEqual(line(2).card.next, LIVE.queued.body.proof.next, 'the engine reads it now');
  assert.match(card(2), /data-act="pcheck:run" disabled>Checking…<\/button>/);
  assert.equal(line(2).proof, 'waiting', 'the state does not change');
});

test('a check the engine never answers ends: after the wait the button is ready again and says the engine did not answer', async () => {
  await page({ 'POST tickets/G/lines/1/check': () => new Promise(() => {}) });
  assert.equal(await checkNow('G', 1, 20), false);
  assert.match(card(1), /data-act="pcheck:run">Check now<\/button><span class="lc-nx" role="alert">Could not check: the engine did not answer\.<\/span>/);
});

test('the engine\'s refusal shows in its words, and an engine without the route says it cannot check on demand yet', async () => {
  const env = await page({ 'POST tickets/G/lines/1/check': { status: 409, json: { error: 'the engine is paused: owner pause', code: 'engine_paused' } } });
  assert.equal(await checkNow('G', 1), false);
  assert.match(card(1), /data-act="pcheck:run">Check now<\/button><span class="lc-nx" role="alert">Could not check: the engine is paused: owner pause\.<\/span>/);
  // The live 409s keep their words too.
  for (const r of [LIVE.met, LIVE.locked]) {
    env.routes['POST tickets/G/lines/1/check'] = { status: r.status, json: r.body };
    await checkNow('G', 1);
    assert.equal(S.pcheck['G:1'].msg, `Could not check: ${r.body.error}.`);
  }
  // The engine's unknown route answers 404 "no route" (live); an older one 405.
  for (const r of [LIVE.noRoute, { status: 405, body: {} }]) {
    env.routes['POST tickets/G/lines/1/check'] = { status: r.status, json: r.body };
    await checkNow('G', 1);
    assert.match(card(1), /<span class="lc-nx" role="alert">This engine cannot check a proof on demand yet\.<\/span>/);
  }
  assert.equal(line(1).proof, 'waiting', 'nothing changed on the line');
});

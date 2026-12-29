// Check now on the step panel: a waiting proof has a Check now button beside its answer; a click
// goes through the engine's check route, says it is running your check while it reads, and shows the new check-in marked as one you
// asked for, with the line's state unchanged (a manual check-in never counts). A locked proof says the tickets it waits for and, like a
// met one, has no button. The engine's refusal shows in its words; an engine without the route says it cannot check on demand yet. Every engine
// answer here is the live shape (tests/fixtures/proof-check-live.json: the engine's routes on a scratch engine, captured by
// tests/fixtures/capture-proof-check.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { ticketRow } from './helpers/rows.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv, engineRoutes } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { load } = await import('../web/ctl/load.js');
const { freshen, forgetFresh } = await import('../web/ctl/fresh.js');
const { checkNow } = await import('../web/ctl/proof.js');
const { stepPanelHtml } = await import('../web/card/step-panel.js');
const { cardModel } = await import('./helpers/ctx.mjs');
const { chart, values, answer, selected } = await import('./helpers/panel.mjs');

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-check-live.json', import.meta.url), 'utf8'));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
const BODY = '## Done when\n- Checkout opens in under 2 seconds [checkout]\n- The status page answers [status]\n- The cart loads [cart]\n- Refunds take one step [refunds]\n';
const outcome = lines => ticketRow('G', null, 'ready', { title: 'Checkout is fast', body: BODY, lines });
const kids = [
  { id: 'G-1', parent: 'G', stage: 'done', title: 'Cache the cart call', updated: 1, line: 1 },
  { id: 'G-2', parent: 'G', stage: 'ready', title: 'One-step refund', updated: 1, line: 4 },
  { id: 'G-3', parent: 'G', stage: 'ready', title: 'Refund mail', updated: 1, line: 4 },
];
const line = n => { const by = Object.fromEntries(S.outs.map(o => [o.id, o])); return cardModel(by.G, by).lines[n - 1]; };
const card = (n, tab = 'proof') => stepPanelHtml(line(n), { check: S.pcheck[`G:${n}`], tab });
const button = h => h.match(/<button type="button" class="lx-chk" data-act="pcheck:run" aria-label="Check now" title="[^"]*"( disabled)?>/)?.[0];
const free = h => !!button(h) && !button(h).includes('disabled');
async function page(extra = {}) {
  const env = makeEnv(engineRoutes({ tickets: [outcome(LIVE.before.lines), ...kids], details: { G: outcome(LIVE.before.lines) }, extra }));
  S.pcheck = {}; forgetFresh(); await load(); await freshen(['G'], { force: true }); await settle();
  return env;
}

test('a waiting proof has Check now beside its answer; a locked one says its ticket count and has none; a met one has none', async () => {
  await page();
  assert.deepEqual([1, 2, 3, 4].map(n => line(n).proof), ['waiting', 'waiting', 'met', 'locked'], 'the live read: two unmet, one met, one locked');
  assert.match(card(1), /<span class="lx-hero"><span class="lx-big[^"]*">.*?<\/span><button type="button" class="lx-chk" data-act="pcheck:run"/);
  assert.ok(free(card(1)), 'enabled');
  assert.equal(answer(card(4)), 'Locked waits for 2 tickets');
  assert.doesNotMatch(card(4), /pcheck/, 'nothing to check while locked');
  assert.doesNotMatch(card(3), /Check now|pcheck/, 'a met proof has no button');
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
  assert.ok(button(card(1)) && !free(card(1)), 'the button waits while the engine reads');
  assert.match(card(1), /<span class="lx-now">Check running <span class="tm" data-since="\d+" data-mode="sfor"><\/span><\/span>/, 'and says so, for how long');
  assert.match(card(1), /class="oc-fp run fp-wait"/, 'with the ring');
  assert.equal(await checkNow('G', 1), false, 'a second click while it reads asks nothing');
  hold(); assert.equal(await asking, true);
  assert.equal(env.sent('POST', /^tickets\/G\/lines\/1\/check$/).length, 1);
  // At once, before the ticket is read again: the new point, labelled manual; no pass or miss counted, the state as it was.
  const l = line(1), h = card(1);
  assert.equal(l.card.checkIns.length, cellsBefore + 1);
  assert.deepEqual(l.card.checkIns.at(-1), { ...LIVE.after.lines[0].typedProof.checkIns.at(-1) });
  assert.equal(l.card.checkIns.at(-1).counts, false, 'the engine says it never counts');
  const added = chart(h).points.at(-1);
  assert.deepEqual([added.v, added.ok, added.manual], [2.6, false, true], 'the manual point, marked (the chart says "You asked")');
  assert.equal(l.proof, before.proof, 'the line\'s state does not change');
  assert.equal(l.met, before.met);
  assert.equal(selected(h), 'proof', 'still on Proof');
  assert.ok(free(h), 'ready to check again');
  await settle();
  assert.equal(line(1).card.checkIns.at(-1).manual, true, 'the read after keeps the manual check-in');
  assert.equal(line(1).proof, 'waiting');
});

// Many presses of Check now: a manual check-in never counts, but the newest one is the reading the card shows.
test('a line with more manual than counted check-ins keeps every counted reading beside the manual ones, and shows the newest', async () => {
  const base = LIVE.before.lines[0], tp = base.typedProof, man = LIVE.code.body.proof.checkIns.at(-1);
  const press = i => ({ ...man, value: 3 + i / 10, made: man.made + i * 60_000, got: man.made + i * 60_000 });
  const withIns = checkIns => [{ ...base, typedProof: { ...tp, checkIns } }, ...LIVE.before.lines.slice(1)];
  assert.deepEqual(tp.checkIns.map(x => x.value), [2.4, 2.3, 1.8, 2.5, 2.3], 'the live line: five counted check-ins');
  const [a, b, c, d, e] = tp.checkIns;
  const lines = withIns([a, press(0), press(1), b, press(2), c, press(3), press(4), d, press(5), e, press(6), press(7), press(8)]);
  await page({ 'GET tickets/G': () => outcome(lines) });
  const pts = chart(card(1)).points;
  assert.deepEqual([pts.length, pts.filter(x => !x.manual).map(x => x.v)], [14, [2.4, 2.3, 1.8, 2.5, 2.3]], 'all five counted points with the nine manual ones');
  assert.match(answer(card(1)), /^3\.8 /, 'the answer is the newest reading, the one you asked for, so it agrees with the end of the chart');
  assert.equal(line(1).proof, 'waiting', 'and the state is as it was');
});

test('a proof code cannot read is queued for the proof check run: the button says Checking… until the run reads it', async () => {
  const env = await page({ 'POST tickets/G/lines/2/check': { status: 202, json: LIVE.queued.body }, 'GET tickets/G': () => outcome(LIVE.after.lines) });
  assert.equal(await checkNow('G', 2), true);
  assert.equal(env.sent('POST', /^tickets\/G\/lines\/2\/check$/).length, 1);
  assert.deepEqual(line(2).card.next, LIVE.queued.body.proof.next, 'the engine reads it now');
  assert.ok(button(card(2)) && !free(card(2)), 'the button waits for the run');
  assert.match(card(2), /Check running|Queued/);
  assert.equal(line(2).proof, 'waiting', 'the state does not change');
});

test('a slow read is watched, never called "engine away": the engine answers 202 at once, the card keeps running until the result lands', async () => {
  const running = { ...LIVE.queued.body, proof: { ...LIVE.queued.body.proof, next: { kind: 'running', manual: true, phase: 'running', at: Date.now(), started: Date.now() } } };
  let landed = false;
  const lines = () => (landed ? LIVE.after.lines : [{ ...LIVE.before.lines[0], typedProof: { ...LIVE.before.lines[0].typedProof, next: running.proof.next } }, ...LIVE.before.lines.slice(1)]);
  await page({ 'POST tickets/G/lines/1/check': { status: 202, json: running }, 'GET tickets/G': () => outcome(lines()) });
  const asking = checkNow('G', 1, 5000);
  await new Promise(r => setTimeout(r, 30));
  assert.ok(button(card(1)) && !free(card(1)), 'Check now is off while it runs');
  assert.match(card(1), /Check running/);
  assert.doesNotMatch(card(1), /engine did not answer|Could not check/);
  landed = true;
  assert.equal(await asking, true);
  assert.ok(free(card(1)), 'ready again once the result is there');
  assert.doesNotMatch(card(1), /Check running|engine did not answer/);
});

test('the engine\'s refusal shows in its words, and an engine without the route says it cannot check on demand yet', async () => {
  const env = await page({ 'POST tickets/G/lines/1/check': { status: 409, json: { error: 'the engine is paused: owner pause', code: 'engine_paused' } } });
  assert.equal(await checkNow('G', 1), false);
  assert.ok(free(card(1)));
  assert.match(card(1), /<span class="lx-alert" role="alert" data-key="alert">Could not check: the engine is paused: owner pause\.<\/span>/);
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
    assert.match(card(1), /<span class="lx-alert" role="alert" data-key="alert">This engine cannot check a proof on demand yet\.<\/span>/);
  }
  assert.equal(line(1).proof, 'waiting', 'nothing changed on the line');
});

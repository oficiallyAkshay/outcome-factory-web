process.env.TZ = 'America/New_York'; // the reader's own zone in these tests
// The Edit proof drawer edits a proof beside its live preview:
// Edit opens the typed proof as a form and a preview drawn from the engine's rules; Save goes through the engine's edit route; a refused save shows the engine's
// named fault beside its field; a saved one shows the recount at once (met when the edit closes the line); a looser target or window
// says it is the owner's own edit; the card lists the proof's edit history. Every engine answer here is the live shape
// (tests/fixtures/proof-edit-live.json: the engine's PUT and GET routes on a scratch engine).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';
import { ticketRow } from './helpers/rows.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv, engineRoutes } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { derive } = await import('../web/core/model.js');
const { load } = await import('../web/ctl/load.js');
const { freshen, forgetFresh } = await import('../web/ctl/fresh.js');
const { openEdit, setField, saveEdit, endEdit } = await import('../web/ctl/proof.js');
const { faultsOf, loosens } = await import('../web/model/proof-edit.js');
const { draftOf, proofFrom } = await import('../web/model/proof-draft.js');
const { SOURCES } = await import('../web/model/proof-preview.js');
const { stepPanelHtml } = await import('../web/card/step-panel.js');
const { notes, text: plainText } = await import('./helpers/panel.mjs');
const { cardModel } = await import('./helpers/ctx.mjs');

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-edit-live.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2026, 11, 18, 15); // Dec 18, 10:00 AM Eastern
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
// The outcome as the engine lists it before the edit: its line with the typed proof of the live "before" read.
const { line: _l, key: _k, ...BEFORE } = LIVE.before;
const lineRec = () => ({ ...LIVE.ticket.lines[0], state: 'wait', proof: BEFORE.proof, typedProof: BEFORE, edits: [], mark: null });
const outcome = () => ticketRow('G', null, 'ready', { title: 'Checkout is fast', body: '## Done when\n- Checkout opens in under 2 seconds [checkout]\n', lines: [lineRec()] });
// The list route (GET /api/tickets) sends a line with these fields only: no typed proof, lock or next check (the engine at the fixture's commit).
const LIST_LINE = ['line', 'key', 'text', 'detail', 'state', 'value', 'evidence', 'run', 'at', 'method', 'next', 'wake', 'due', 'waits', 'proof', 'after', 'mark', 'edits'];
const listed = o => ({ ...o, lines: o.lines.map(l => Object.fromEntries(LIST_LINE.map(k => [k, l[k] ?? null]))) });
const build = { id: 'G-1', parent: 'G', stage: 'done', title: 'Cache the cart call', updated: 1, line: 1 };
const lineNow = () => { const by = Object.fromEntries(S.outs.map(o => [o.id, o])); return cardModel(by.G, by).lines[0]; };
async function page(extra = {}) {
  const env = makeEnv(engineRoutes({ tickets: [listed(outcome()), build], details: { G: outcome() }, extra: { 'GET filing': { machines: ['studio'] }, ...extra } }));
  forgetFresh(); await load(); await freshen(['G'], { force: true }); await settle();
  return env;
}
const drawer = () => dom.document.getElementById('pedrawer');
const text = sel => drawer()?.querySelector(sel)?.textContent ?? '';

test('a draft of the live proof makes the same proof again, with the clock time shown in Eastern', () => {
  const p = BEFORE.proof, d = draftOf(p, NOW);
  assert.equal(d.at, '09:00', 'the engine\'s 14:00 UTC is 9:00 AM Eastern in December');
  assert.deepEqual(proofFrom(d, NOW), p);
  const late = { ...p, trigger: { type: 'clock', at: '02:30', day: 'Tuesday' } }, dl = draftOf(late, NOW);
  assert.deepEqual([dl.at, dl.day], ['21:30', 'Monday']);
  assert.deepEqual(proofFrom(dl, NOW).trigger, late.trigger);
  for (const t of [{ type: 'clock', every: 6, unit: 'hours' }, { type: 'event', event: 'pr-merged' }, { type: 'event', event: 'proof-met', line: 'reads' }])
    assert.deepEqual(proofFrom(draftOf({ ...p, trigger: t }, NOW), NOW).trigger, t);
  assert.deepEqual(proofFrom(draftOf({ ...p, target: 'yes', window: null }, NOW), NOW), { ...p, target: 'yes', window: null });
  assert.equal(proofFrom({ ...d, number: '3 s' }, NOW).target.number, '3 s', 'a number that is not one goes as typed');
  assert.equal(proofFrom({ ...d, measure: ' error rate ' }, NOW).measure, 'error rate');
});

test('every source type of the engine round-trips through the draft with its fields as the engine sent them', () => {
  for (const [type, spec] of Object.entries(SOURCES)) {
    const source = { type, ...Object.fromEntries([...(spec.scope ? ['repo'] : []), ...spec.fields].map(f => [f, f === 'number' ? 7 : `${f}-value`])), ...(spec.select ? { select: 'field:value' } : {}) };
    const was = { ...BEFORE.proof, source, readOn: 'studio' };
    assert.deepEqual(proofFrom(draftOf(was, NOW), NOW), was, type);
  }
});

test('the engine\'s refusal goes beside the field it names: the live 400, the live 403 and a fault with no field', () => {
  assert.deepEqual(LIVE.refused.status, 400);
  assert.deepEqual(faultsOf(LIVE.refused.body), { target: [{ sub: 'number', reason: 'not a number' }], window: [{ sub: 'reason', reason: 'missing: a window always gives its reason' }] });
  assert.deepEqual(faultsOf(LIVE.ownerOnly.body), { window: [{ sub: null, reason: 'the window is shorter: 3 days, was 7 days' }] });
  assert.deepEqual(faultsOf(LIVE.noBy.body), { save: [{ sub: null, reason: LIVE.noBy.body.error }] });
});

test('a looser target or a shorter window is the owner\'s own edit', () => {
  const was = BEFORE.proof, saved = LIVE.saved.body.proof;
  assert.deepEqual(loosens(was, saved), { target: true, window: true });
  assert.deepEqual(loosens(saved, was), { target: false, window: false }, 'a stricter edit loosens nothing');
});

test('Edit opens the drawer on the line: the form on the left, the preview on the right, nothing to save until a change', async () => {
  await page();
  assert.ok(openEdit('G', 1, NOW));
  assert.ok(drawer(), 'the drawer is in the page');
  assert.ok(drawer().querySelector('.ep-sc [data-grp="target"]') && drawer().querySelector('.ep-pv [data-pv]'), 'form and preview');
  assert.match(drawer().querySelector('[data-pv]').textContent, /Below 2 seconds, held for 7 days\./);
  assert.equal(drawer().querySelector('[data-act="pedit:save"]').disabled, true, 'no change, no Save');
  setField('number', '3');
  assert.match(drawer().querySelector('[data-pv]').textContent, /Pass\s*5 → 5|Before → after this edit/, 'the preview follows the draft');
  assert.match(text('[data-foot]'), /Save easier goal/, 'a looser target says so on the button');
  endEdit(); assert.equal(S.pedit, null); assert.equal(drawer(), null, 'the drawer is gone');
});

test('a save goes through the engine\'s edit route as the owner, and the card shows the recount at once: met, 3 of 3 days', async () => {
  let hold; const answered = new Promise(r => { hold = r; });
  let saved = false;
  const env = await page({ 'PUT tickets/G/lines/1/proof': async () => { await answered; saved = true; return LIVE.saved.body; }, 'GET tickets/G': () => (saved ? { ...outcome(), lines: LIVE.ticket.lines } : outcome()) });
  assert.equal(lineNow().proof, 'waiting');
  assert.equal(lineNow().card.checkIns.length, 5);
  assert.ok(openEdit('G', 1, NOW));
  setField('number', '3'); setField('wcount', '3'); setField('wreason', 'three working days of traffic');
  const reads = env.sent('GET', /^tickets\/G$/).length, saving = saveEdit();
  assert.equal(S.pedit.sending, true);
  assert.match(text('[data-foot]'), /Saving…/, 'the Save button waits while the engine answers');
  hold(); assert.equal(await saving, true);
  const put = env.sent('PUT', /^tickets\/G\/lines\/1\/proof$/);
  assert.equal(put.length, 1);
  assert.deepEqual(put[0].body, { proof: LIVE.saved.body.proof, by: 'owner' });
  assert.equal(S.pedit, null); assert.equal(drawer(), null, 'the drawer closes on a saved edit');
  const l = lineNow(), h = stepPanelHtml(l);
  assert.equal(l.proof, 'met');
  assert.match(h, /^<span class="lc-h"><span class="oc-fp fp-ok" role="img" aria-label="Met with proof">/);
  assert.match(h, /aria-labelledby="lc-tab-proof"/);
  assert.ok(notes(h).some(n => /^Met Dec \d+/.test(n)), notes(h).join('|'));
  assert.match(plainText(h), /Goal: under 3 s/);
  await settle();
  assert.equal(env.sent('GET', /^tickets\/G$/).length, reads + 1, 'the ticket is read again after the save');
  assert.equal(lineNow().proof, 'met', 'the read keeps it met');
  env.routes['GET tickets?limit=500&offset=0'] = [listed({ ...outcome(), lines: LIVE.ticket.lines }), build];
  await load(); await settle();
  assert.deepEqual([lineNow().proof, lineNow().card.checkIns.length, lineNow().card.edits.length], ['met', 5, 1]);
});

test('a fault the page can see is shown before the engine is asked; a fault only the engine sees is shown beside its field', async () => {
  const env = await page({ 'PUT tickets/G/lines/1/proof': { status: 400, json: LIVE.refused.body } });
  openEdit('G', 1, NOW);
  setField('number', '3 s'); setField('wcount', '3'); setField('wreason', '');
  assert.equal(await saveEdit(), false);
  assert.equal(env.sent('PUT', /proof$/).length, 0, 'the page does not send a proof it can see is refused');
  assert.equal(S.pedit.draft.number, '3 s', 'the draft stays as typed');
  assert.match(text('[data-fault="target"]'), /Not a number/);
  assert.match(text('[data-fault="window"]'), /Missing: a window always gives its reason/);
  assert.equal(drawer().querySelector('[data-grp="target"] [aria-invalid="true"]') !== null, true, 'the number box is marked');
  // A proof the page accepts and the engine refuses: its named fault shows beside its field and the draft stays.
  setField('number', '3'); setField('wreason', 'three working days of traffic');
  assert.equal(await saveEdit(), false);
  assert.equal(env.sent('PUT', /proof$/).length, 1);
  assert.deepEqual(S.pedit.faults.map(f => f.field).sort(), ['target.number', 'window.reason']);
  assert.equal(lineNow().proof, 'waiting', 'nothing changed on the line');
  // An engine with no edit route says so in the footer.
  env.routes['PUT tickets/G/lines/1/proof'] = { status: 404, json: { error: 'no route' } };
  await saveEdit();
  assert.match(text('[data-foot]'), /Could not save: this engine cannot edit a proof yet\./);
  endEdit(); assert.equal(S.pedit, null);
});

test('the preview counts the stored check-ins again under the new goal, as the engine does at a save', async () => {
  await page();
  openEdit('G', 1, NOW);
  setField('number', '2.5'); // 2.4, 2.3, 2.2 and 2.3 pass; 2.5 does not
  const t = drawer().querySelector('[data-pv]').textContent;
  assert.match(t, /Pass\s*0 → 4/, 'four of the five stored readings pass the easier goal');
  setField('stype', 'command');
  assert.match(drawer().querySelector('[data-pv]').textContent, /History\s*5/, 'a new source keeps the earlier check-ins as history');
  endEdit();
});

test('the card lists the proof\'s edit history, newest first: who, when in Eastern, and what each change made', () => {
  const live = LIVE.ticket.lines[0].typedProof.edits;
  assert.equal(live.length, 1, 'the live read holds the save');
  const agent = { by: 'proof-why', at: live[0].at + 86_400_000, changes: [{ field: 'source', from: BEFORE.proof.source, to: { ...BEFORE.proof.source, read: 'p99_seconds' } }] };
  const reason = { by: 'owner', at: agent.at + 3_600_000, changes: [{ field: 'window', from: LIVE.saved.body.proof.window, to: { ...LIVE.saved.body.proof.window, reason: 'three days hold a full weekend' } }] };
  const old = Array.from({ length: 2 }, (_, i) => ({ by: 'owner', at: live[0].at - (i + 1) * 86_400_000, changes: [{ field: 'readOn', from: 'anywhere', to: 'anywhere' }] }));
  const rec = { ...LIVE.ticket.lines[0], typedProof: { ...LIVE.ticket.lines[0].typedProof, edits: [...old.reverse(), live[0], agent, reason] } };
  const o = { id: 'G', parent: null, stage: 'ready', title: 'G', updated: 1, body: '## Done when\n- Checkout opens in under 2 seconds\n', lines: [rec] };
  S.tickets = [o, build]; derive();
  const h = stepPanelHtml(lineNow());
  // Newest first; the first three stand open under the one closed line, the rest behind one more fold.
  const rows = h.split('<span class="lx-ed">').slice(1).map(x => {
    const [who, when] = plainText(x.match(/<span class="lx-when2">([^<]+)<\/span>/)[1]).split(' • ');
    const changes = [...x.matchAll(/<span class="lx-ech(?: lx-src)?">(.*?)<\/span>(?=<span class="lx-ech|<\/span>|<details)/g)].map(c => plainText(c[1].replace(/<span class="lx-loose">/g, '<span>')));
    return [who, when, /lx-loose/.test(x), changes.join(' | ')];
  });
  assert.deepEqual(rows.map(r => r.slice(0, 3)), [
    ['You', 'Dec 19, 11:00 AM', false], ['Proof why', 'Dec 19, 10:00 AM', false], ['You', 'Dec 18, 10:00 AM', true], ['You', 'Dec 17, 10:00 AM', false], ['You', 'Dec 16, 10:00 AM', false],
  ]);
  assert.equal(rows[0][3], 'Why 3 days three days hold a full weekend');
  assert.equal(rows[1][3], 'Reads p99_seconds');
  assert.match(rows[2][3], /^Goal is now under 3 seconds Was under 2 seconds Looser \| Counts over 3 days Was 7 days Looser$/);
  assert.match(h, /<summary>2 earlier edits</, 'past three, the rest are counted');
  assert.match(h, /<details class="lx-edits" data-k="edits" data-keep-open><summary><span>Edits 5<\/span><span class="lx-last">Last Dec 19, 11:00 AM/, 'folded, with its count');
});

// The line card edits a proof in place:
// Edit opens the typed proof as a form of fixed lists; Save goes through the engine's edit route; a refused save shows the engine's
// named fault beside its field; a saved one shows the recount at once (met when the edit closes the line); a looser target or window
// says it is the owner's own edit; the card lists the proof's edit history. Every engine answer here is the live shape
// (tests/fixtures/proof-edit-live.json: the engine's PUT and GET routes on a scratch engine).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDom } from './helpers/dom.mjs';

const dom = makeDom('<div id="root"></div>');
dom.install();
const { makeEnv, engineRoutes } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { derive } = await import('../web/core/model.js');
const { load } = await import('../web/ctl/load.js');
const { freshen, forgetFresh } = await import('../web/ctl/fresh.js');
const { openEdit, setField, saveEdit, endEdit } = await import('../web/ctl/proof.js');
const { draftOf, proofFrom, faultsOf, loosens, SOURCES } = await import('../web/model/proof-edit.js');
const { proofFormHtml } = await import('../web/card/proof-form.js');
const { stepPanelHtml } = await import('../web/card/step-panel.js');
const { notes, answer, text } = await import('./helpers/panel.mjs');
const { cardModel } = await import('./helpers/ctx.mjs');

const LIVE = JSON.parse(readFileSync(new URL('./fixtures/proof-edit-live.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2026, 11, 18, 15); // Dec 18, 10:00 AM Eastern
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
// The outcome as the engine lists it before the edit: its line with the typed proof of the live "before" read.
const { line: _l, key: _k, ...BEFORE } = LIVE.before;
const lineRec = () => ({ ...LIVE.ticket.lines[0], state: 'wait', proof: BEFORE.proof, typedProof: BEFORE, edits: [], mark: null });
const outcome = () => ({ id: 'G', parent: null, stage: 'ready', title: 'Checkout is fast', updated: 1, body: '## Done when\n- Checkout opens in under 2 seconds [checkout]\n', lines: [lineRec()] });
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
const faultsIn = h => [...h.matchAll(/<span class="pe-fld bad" data-fld="(\w+)">[\s\S]*?(?=<span class="pe-fld|<\/span><\/span><span class="pe-foot)/g)].map(m => [m[1], [...m[0].matchAll(/<span class="pe-fault" role="alert">([^<]+)<\/span>/g)].map(x => x[1])]);

test('a draft of the live proof makes the same proof again, with the clock time shown in Eastern', () => {
  const p = BEFORE.proof, d = draftOf(p, NOW);
  assert.equal(d.at, '09:00', 'the engine\'s 14:00 UTC is 9:00 AM Eastern in December');
  assert.deepEqual(proofFrom(d, NOW), p);
  // A weekly clock late in the Eastern evening is the next day in UTC, and back.
  const late = { ...p, trigger: { type: 'clock', at: '02:30', day: 'Tuesday' } }, dl = draftOf(late, NOW);
  assert.deepEqual([dl.at, dl.day], ['21:30', 'Monday']);
  assert.deepEqual(proofFrom(dl, NOW).trigger, late.trigger);
  for (const t of [{ type: 'clock', every: 6, unit: 'hours' }, { type: 'event', event: 'pr-merged' }, { type: 'event', event: 'proof-met', line: 'reads' }])
    assert.deepEqual(proofFrom(draftOf({ ...p, trigger: t }, NOW), NOW).trigger, t);
  assert.deepEqual(proofFrom(draftOf({ ...p, target: 'yes', window: null }, NOW), NOW), { ...p, target: 'yes', window: null });
  // A number that is not one goes to the engine as typed, so the engine names the fault.
  assert.equal(proofFrom({ ...d, number: '3 s' }, NOW).target.number, '3 s');
});

test('the engine\'s refusal goes beside the field it names: the live 400, the live 403 and a fault with no field', () => {
  assert.deepEqual(LIVE.refused.status, 400);
  assert.deepEqual(faultsOf(LIVE.refused.body), { target: [{ sub: 'number', reason: 'not a number' }], window: [{ sub: 'reason', reason: 'missing: a window always gives its reason' }] });
  assert.deepEqual(faultsOf(LIVE.ownerOnly.body), { window: [{ sub: null, reason: 'the window is shorter: 3 days, was 7 days' }] });
  assert.deepEqual(faultsOf(LIVE.noBy.body), { save: [{ sub: null, reason: LIVE.noBy.body.error }] });
});

test('a looser target or a shorter window is the owner\'s own edit, and the editor says so beside the field', () => {
  const was = BEFORE.proof, saved = LIVE.saved.body.proof;
  assert.deepEqual(loosens(was, saved), { target: true, window: true });
  assert.deepEqual(loosens(saved, was), { target: false, window: false }, 'a stricter edit loosens nothing');
  const ed = { was, draft: { ...draftOf(was, NOW), number: '3' }, faults: {} };
  const h = proofFormHtml({ text: 'Checkout opens in under 2 seconds', proof: 'waiting', cells: [], card: { checkIns: [] } }, ed, NOW);
  assert.match(h, /<span class="pe-own" data-own="target">Looser than &lt; 2 seconds · your own edit<\/span>/);
  assert.match(h, /<span class="pe-own" data-own="window" hidden><\/span>/, 'the window is not loosened');
});

test('a save goes through the engine\'s edit route as the owner, and the card shows the recount at once: met, 3 of 3 days', async () => {
  let hold; const answered = new Promise(r => { hold = r; });
  let saved = false; // the engine's ticket read after the save holds the live read of the saved line
  const env = await page({ 'PUT tickets/G/lines/1/proof': async () => { await answered; saved = true; return LIVE.saved.body; }, 'GET tickets/G': () => (saved ? { ...outcome(), lines: LIVE.ticket.lines } : outcome()) });
  // The ticket's own read gave the line its proof read: the card shows its check-ins before any edit.
  assert.equal(lineNow().proof, 'waiting');
  assert.equal(lineNow().card.checkIns.length, 5);
  assert.ok(openEdit('G', 1, NOW));
  setField('number', '3', { redraw: false }); setField('count', '3', { redraw: false }); setField('reason', 'three working days of traffic', { redraw: false });
  const reads = env.sent('GET', /^tickets\/G$/).length, saving = saveEdit(NOW);
  assert.equal(S.pedit.sending, true);
  assert.match(proofFormHtml(lineNow(), S.pedit, NOW), /data-act="pedit:save" disabled>Saving…<\/button>/, 'the Save button waits while the engine answers');
  hold(); assert.equal(await saving, true);
  const put = env.sent('PUT', /^tickets\/G\/lines\/1\/proof$/);
  assert.equal(put.length, 1);
  assert.deepEqual(put[0].body, { proof: LIVE.saved.body.proof, by: 'owner' });
  // At once, before the ticket is read again: the line is met, the stage track says it, and the edit is in the history.
  assert.equal(S.pedit, null);
  const l = lineNow(), h = stepPanelHtml(l);
  assert.equal(l.proof, 'met');
  assert.match(h, /^<span class="lc-h"><span class="oc-fp fp-ok" role="img" aria-label="Met with proof">/);
  assert.match(h, /aria-labelledby="lc-tab-proof"/);
  assert.ok(notes(h).some(n => /^Met Dec \d+/.test(n)), notes(h).join('|'));
  assert.match(text(h), /Goal: under 3 s/);
  await settle();
  assert.equal(env.sent('GET', /^tickets\/G$/).length, reads + 1, 'the ticket is read again after the save');
  assert.equal(lineNow().proof, 'met', 'the read keeps it met');
  // The next full read sends the line without its proof read; the card keeps the saved count and its check-ins.
  env.routes['GET tickets?limit=500&offset=0'] = [listed({ ...outcome(), lines: LIVE.ticket.lines }), build];
  await load(); await settle();
  assert.deepEqual([lineNow().proof, lineNow().card.checkIns.length, lineNow().card.edits.length], ['met', 5, 1]);
});

test('a refused save keeps the draft and shows the engine\'s named fault beside each field', async () => {
  const env = await page({ 'PUT tickets/G/lines/1/proof': { status: 400, json: LIVE.refused.body } });
  openEdit('G', 1, NOW);
  setField('number', '3 s', { redraw: false }); setField('count', '3', { redraw: false }); setField('reason', '', { redraw: false });
  assert.equal(await saveEdit(NOW), false);
  assert.equal(env.sent('PUT', /proof$/).length, 1);
  assert.equal(S.pedit.draft.number, '3 s', 'the draft stays as typed');
  const h = proofFormHtml(lineNow(), S.pedit, NOW);
  assert.deepEqual(faultsIn(h), [['target', ['Number: not a number']], ['window', ['Reason: missing: a window always gives its reason']]]);
  assert.match(h, /data-pe="number" value="3 s" aria-label="Target number" aria-invalid="true">/, 'the number box is marked');
  assert.equal(lineNow().proof, 'waiting', 'nothing changed on the line');
  // Editing the field takes its fault away; the other stays.
  setField('number', '3', { redraw: false });
  assert.deepEqual(Object.keys(S.pedit.faults), ['window']);
  // An engine with no edit route says so under the buttons.
  env.routes['PUT tickets/G/lines/1/proof'] = { status: 404, json: { error: 'no route' } };
  await saveEdit(NOW);
  assert.match(proofFormHtml(lineNow(), S.pedit, NOW), /<span class="pe-foot"><span class="pe-fault" role="alert">Could not save: this engine cannot edit a proof yet\.<\/span>/);
  endEdit(); assert.equal(S.pedit, null);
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
    const [who, when] = text(x.match(/<span class="lx-when2">([^<]+)<\/span>/)[1]).split(' • ');
    const changes = [...x.matchAll(/<span class="lx-ech(?: lx-src)?">(.*?)<\/span>(?=<span class="lx-ech|<\/span>|<details)/g)].map(c => text(c[1].replace(/<span class="lx-loose">/g, '<span>')));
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

test('the editor edits only the target, the window and the trigger; the source and Read on stay read only behind a fold', () => {
  const page = makeDom('<div id="b" class="oc-tip oc-tk-tip oc-lt editing"></div>'), box = page.document.getElementById('b');
  const l = { text: 'Checkout opens in under 2 seconds', proof: 'waiting', cells: [], card: { checkIns: [] } };
  const LABEL = { repo: 'Repository', owner: 'Owner', number: 'Number', workflow: 'Workflow', branch: 'Branch', query: 'Query', url: 'Address', read: 'Value at', path: 'Path', command: 'Command', provider: 'Provider', name: 'Name', text: 'Text', question: 'Question' };
  const DRAFT_KEYS = new Set(['kind', 'comparison', 'number', 'unit', 'win', 'count', 'wunit', 'reason', 'trig', 'clock', 'at', 'day', 'every', 'eunit', 'event', 'line']);
  for (const [type, spec] of Object.entries(SOURCES)) {
    const source = { type, ...Object.fromEntries([...(spec.scope ? ['repo'] : []), ...spec.fields].map(f => [f, `${f}-value`])) };
    const was = { ...BEFORE.proof, source, readOn: 'studio' };
    box.innerHTML = proofFormHtml(l, { was, draft: draftOf(was, NOW), faults: {} }, NOW);
    // Every control sets the target, the window or the trigger; none sets the source or where it is read.
    const keys = [...box.querySelectorAll('[data-pe], [data-k]:not(details)')].map(el => el.dataset.pe ?? el.dataset.k);
    assert.ok(keys.length && keys.every(k => DRAFT_KEYS.has(k)), `${type}: only target, window and trigger controls (${keys.filter(k => !DRAFT_KEYS.has(k))})`);
    assert.deepEqual([...box.querySelectorAll('[data-fld]')].map(f => f.dataset.fld), ['target', 'window', 'trigger', 'source']);
    const fold = box.querySelector('[data-fld="source"] details.pe-src');
    assert.ok(fold && !fold.hasAttribute('open'), `${type}: the source is folded`);
    assert.equal(fold.querySelectorAll('input, select, textarea, button').length, 0, `${type}: the source cannot be edited`);
    const rows = [...fold.querySelectorAll('.pe-sr')].map(r => [r.querySelector('.pe-sl').textContent, r.querySelector('.pe-ro').textContent]);
    assert.deepEqual(rows.map(r => r[0]), ['Type', ...(spec.scope ? ['Repository'] : []), ...spec.fields.map(f => LABEL[f]), 'Read on'], `${type}: its own fields, read only`);
    assert.deepEqual(rows.at(-1), ['Read on', 'studio']);
    // A save sends the source and Read on back as the engine sent them.
    const d = { ...draftOf(was, NOW), number: '3' }, sent = proofFrom(d, NOW);
    assert.deepEqual([sent.source, sent.readOn], [source, 'studio']);
    assert.ok(box.querySelector('[data-act="pedit:save"]') && box.querySelector('[data-act="pedit:cancel"]'));
  }
  // The judged source's question reads in full behind the fold.
  const judged = { ...BEFORE.proof, source: { type: 'judged-text', text: 'the release notes', question: 'Does it name every change?' } };
  box.innerHTML = proofFormHtml(l, { was: judged, draft: draftOf(judged, NOW), faults: { source: [{ sub: 'question', reason: 'too long' }] } }, NOW);
  assert.match(box.querySelector('.pe-src').textContent, /QuestionDoes it name every change\?/);
  assert.equal(box.querySelector('[data-fld="source"] .pe-fault').textContent, 'Question: too long', 'an engine fault of the source still shows');
  // The trigger's own lists: a clock (daily, weekly, every) or one of the engine's events.
  const ev = { ...BEFORE.proof, trigger: { type: 'event', event: 'proof-met', line: 'reads' } };
  box.innerHTML = proofFormHtml(l, { was: ev, draft: draftOf(ev, NOW), faults: {}, others: [{ key: 'reads', text: 'Reads arrive' }] }, NOW);
  assert.deepEqual([...box.querySelectorAll('select[data-pe="event"] option')].map(o => o.getAttribute('value')), ['ticket-done', 'pr-merged', 'ci-finished', 'release-published', 'run-ended', 'report-landed', 'proof-met']);
  assert.equal(box.querySelector('select[data-pe="line"] option[selected]').getAttribute('value'), 'reads');
});

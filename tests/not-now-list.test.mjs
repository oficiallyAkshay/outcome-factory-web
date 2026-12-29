// The Not now list under Needs you: shown only with cards.commands on, one row for each put-off thing, no change to the Needs you number,
// and its button brings the question back with its card.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { useSettings } from '../web/model/owner-settings.js';
import { notNowList } from '../web/model/not-now.js';
import { notNowHtml } from '../web/views/not-now.js';
import { needsHtml } from '../web/views/question.js';
import { needsSummary } from '../web/views/outcome.js';
import { npmCardOf } from '../web/model/npm-card.js';
import '../web/ctl/npm.js';

const npm = { package: 'sample-pkg', repo: 'sample-org/sample-pkg', workflow: 'release.yml', state: 'idle', steps: [] };
const q = { kind: 'question', round: 1, at: 5, body: { text: 'Set up npm for sample-pkg. Run: npm login', choices: [], npm } };
const detail = { 'P-1': { entries: [q] } };
const later = { 'npm:P-1': { later: true, at: 1000 } };
const on = () => useSettings({ 'cards.commands': true, 'cards.npm': true });

test('the setting ships off and the list is empty without it', () => {
  useSettings(null);
  assert.deepEqual(notNowList(later, detail, { on: false }), []);
  assert.equal(notNowHtml(notNowList(later, detail, { on: false })), '');
});

test('the row shows its count and one settings row for each thing, and adds nothing to the Needs you number', () => {
  on();
  const list = notNowList({ ...later, 'npm:P-2': { later: true, at: 2000 } }, { ...detail, 'P-2': { entries: [{ ...q, round: 1 }] } }, { on: true });
  assert.equal(list.length, 2);
  const h = notNowHtml(list);
  assert.match(h, /<summary>Not now <small>2<\/small><\/summary>/);
  assert.equal((h.match(/class="st-row"/g) ?? []).length, 2);
  assert.match(h, /Set up sample-pkg on npm/);
  assert.match(h, /You chose Not now <span class="tm qnnday" data-since="1000" data-mode="day">/);
  assert.match(h, /Outcome Factory does not ask again\./);
  assert.doesNotMatch(h, /stays here/);
  assert.match(h, /data-act="notnowopen" data-id="P-1"/);
  const o = { asks: [{ id: 'P-1' }], kids: [] };
  const before = needsSummary(o, detail, 9000).n;
  notNowList(later, detail, { on: true });
  assert.equal(needsSummary(o, detail, 9000).n, before);
  assert.equal(before, 1);
  const page = needsHtml([{ t: { id: 'P-1' }, q, at: 5 }], { sel: 'P-1', detail, preview: {}, notNow: h });
  assert.ok(page.indexOf('class="dec norail"') < page.indexOf('data-key="not-now"'), 'the list sits under the open question');
});

test('with no entries the row is not there', () => {
  on();
  assert.equal(notNowHtml(notNowList({}, detail, { on: true })), '');
  assert.equal(notNowHtml(notNowList({ 'npm:P-1': { busy: true } }, detail, { on: true })), '');
});

test('its button opens the question again', () => {
  on();
  S.preview['npm:P-1'] = { later: true, at: 1000 };
  assert.equal(npmCardOf(q, { on: true, st: S.preview['npm:P-1'] }), null);
  const el = { dataset: { act: 'notnowopen', id: 'P-1' } };
  assert.ok(dispatcher.dispatch('click', { target: { closest: () => el } }));
  assert.equal(S.preview['npm:P-1'], undefined);
  assert.ok(npmCardOf(q, { on: true, st: S.preview['npm:P-1'] }), 'the card is back');
});

// Found by the browser run of every npm case: the folded Not now row was drawn outside the question's padded body, flush against the window edge.
test('the Not now fold keeps the question\'s side margin, so it does not touch the window edge', () => {
  const css = readFileSync(new URL('../web/graph.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = [...css.matchAll(/(?:^|\})\s*([^{}]*\.qnn\b[^{}]*)\{([^}]*)\}/g)].map(m => m[2]).join(';');
  assert.match(rule, /margin(-inline|-left)?:[^;]*var\(--s6\)/, 'the .qnn rule sets the same side margin as .body');
});

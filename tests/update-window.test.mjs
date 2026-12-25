// The update window: the Mac app sends each phase of an update through window.ofUpdate, and the page shows one modal built
// from its own dialog parts: available (the version and what changed), downloading (a live bar), installing, then done.
// People see one name and one release number, never "page", never a part's name, never a date as a version.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newestVersion, productLabel, updateNotes, readUpdate, updatePlan, PHASES } from '../web/model/update.js';
import { updateHtml } from '../web/views/update.js';
import { machineMenuHtml } from '../web/views/status.js';
import { setupHtml } from '../web/views/setup.js';
import { showUpdate, updateKey, installUpdateBridge } from '../web/ctl/update.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { makeEnv } from './fe-env.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); // what a person reads
const DATE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b|\b\d{8,14}\b/;
const NOTES = [
  { version: '0.5.0', line: 'Too new: not in this update.', audience: 'app' },
  { version: '0.4.3', line: 'A developer route.', audience: 'developer' },
  { version: '0.4.3', line: 'Drag a card to give it slots first.', audience: 'app' },
  { version: '0.4.2', line: 'A failed run asks you first.', audience: 'app' },
  { version: '0.4.1', line: 'Already installed.', audience: 'app' },
];
const posted = [];
beforeEach(() => { posted.length = 0; globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(m) } } }; });

test('one version: the newest release number of the parts, and a date stamp is never one', () => {
  assert.equal(newestVersion('0.3.9', '0.10.0', undefined, '20261212045519'), '0.10.0');
  assert.equal(newestVersion('v0.4.2'), '0.4.2');
  assert.equal(newestVersion('20261212045519', 'Dec 12', null), '');
  assert.equal(productLabel('0.4.3'), 'Outcome Factory 0.4.3');
  assert.equal(productLabel('20261212045519'), 'Outcome Factory', 'a date is no version: the name alone');
});

test('what changed: the app notes of the releases after the one that runs, up to the one the update brings', () => {
  assert.deepEqual(updateNotes(NOTES, { from: '0.4.1', to: '0.4.3' }), ['Drag a card to give it slots first.', 'A failed run asks you first.'], 'a developer note is left out');
  assert.deepEqual(updateNotes(NOTES, { to: '0.4.3' }), ['Drag a card to give it slots first.'], 'no version that runs: that release only');
  assert.deepEqual(updateNotes(NOTES, { from: '0.4.1', to: '' }), []);
  const v2 = [{ version: '0.5.0', date: '2026-12-11', title: 'Ask first', sentence: 'A failed run asks you first.', picture: 'https://x.test/p.png' }];
  assert.deepEqual(updateNotes(v2, { to: '0.5.0' }), ['A failed run asks you first.'], 'the version 2 feed gives a sentence, no line');
  assert.deepEqual(updateNotes(undefined, { from: '0.4.1', to: '0.4.3' }), []);
  assert.equal(updateNotes(Array.from({ length: 9 }, (_, i) => ({ version: '0.4.3', line: `n${i}` })), { to: '0.4.3' }).length, 5, 'at most five lines');
});

test('the app\'s state is checked: an unknown phase shows nothing, the share stays between 0 and 1', () => {
  assert.equal(readUpdate({ phase: 'page' }), null);
  assert.equal(readUpdate(null), null);
  assert.equal(readUpdate({ phase: 'downloading', progress: 3 }).progress, 1);
  assert.equal(readUpdate({ phase: 'downloading' }).progress, null);
});

test('each phase: its title, the version, and its buttons; no "page", no part names, no date', () => {
  const at = { available: ['Update available', ['Later', 'Install now']], downloading: ['Downloading update', ['Hide']], installing: ['Installing update', ['Hide']],
    restarting: ['Restarting to finish the update', ['Later', 'Always update automatically', 'Restart now']], done: ['Update installed', ['Done']], current: ['You have the latest version', ['Done']], failed: ['Update failed', ['Close', 'Try again']] };
  for (const phase of PHASES) {
    const u = readUpdate({ phase, version: '0.4.3', from: '0.4.1', progress: 0.42, error: phase === 'failed' ? 'The download failed.' : '', seconds: 600, laters: 3 });
    const html = updateHtml(u, ['Drag a card to give it slots first.']);
    const said = words(html);
    assert.match(html, /class="scrim upd-scrim"><div class="dialog upd" role="dialog" aria-modal="true"/, `${phase}: the page's own dialog`);
    assert.ok(said.includes(at[phase][0]), `${phase}: title`);
    assert.ok(said.includes('Outcome Factory 0.4.3'), `${phase}: one name and one number`);
    assert.deepEqual([...html.matchAll(/data-act="upd:\w+"[^>]*>([^<]+)</g)].map(m => m[1]), at[phase][1], `${phase}: buttons`);
    assert.doesNotMatch(said, /\bpage\b|\bengine\b|\bfront end\b|\bapp\b/i, `${phase}: no part is named: ${said}`);
    assert.doesNotMatch(said, DATE, `${phase}: no date as a version`);
  }
});

test('available lists what changed; downloading shows the live share; installing shows a bar with no share', () => {
  const avail = updateHtml(readUpdate({ phase: 'available', version: '0.4.3', from: '0.4.1' }), ['Drag a card to give it slots first.']);
  assert.match(avail, /<ul class="upd-notes"[^>]*><li>Drag a card to give it slots first\.<\/li><\/ul>/);
  assert.match(avail, /data-act="upd:install" data-upd-main>Install now</, 'Install now is the main button');
  assert.match(updateHtml(readUpdate({ phase: 'available', version: '0.4.3' }), undefined), /Reading what changed/, 'notes on their way');
  assert.doesNotMatch(updateHtml(readUpdate({ phase: 'available', version: '0.4.3' }), []), /upd-notes|Reading/, 'no notes: none is made up');
  const dl = updateHtml(readUpdate({ phase: 'downloading', version: '0.4.3', progress: 0.42 }));
  assert.match(dl, /role="progressbar"[^>]*aria-valuenow="42"><i style="width:42%">/);
  assert.match(words(dl), /42% downloaded\. Your running work keeps going\./);
  assert.match(dl, /class="ofmark upd-mark busy"/, 'the key pulses while it works');
  const inst = updateHtml(readUpdate({ phase: 'installing', version: '0.4.3' }));
  assert.match(inst, /class="upd-bar busy"/);
  assert.doesNotMatch(inst, /aria-valuenow/);
  assert.equal(updateHtml(null), '');
  assert.equal(updatePlan(null), null);
});

test('the app\'s call shows the window; Install now asks the app; Hide keeps it hidden until the update ends; Esc closes', async () => {
  const env = makeEnv({ 'GET notes': { entries: NOTES } });
  installUpdateBridge();
  assert.equal(globalThis.ofUpdate, showUpdate);
  globalThis.ofUpdate({ phase: 'available', version: '0.4.3', from: '0.4.1' });
  assert.equal(S.upd.phase, 'available');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(S.updNotes.lines, ['Drag a card to give it slots first.', 'A failed run asks you first.']);
  assert.ok(env.sent('GET', /^notes\?since=0\.4\.1$/).length, 'what changed is read from the notes since the version that runs');
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'upd:install' } }) } });
  assert.deepEqual(posted, [{ type: 'app:op', op: 'installUpdate' }]);
  showUpdate({ phase: 'downloading', version: '0.4.3', progress: 0.1 });
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'upd:hide' } }) } });
  assert.equal(S.upd.hidden, true);
  showUpdate({ phase: 'downloading', version: '0.4.3', progress: 0.6 });
  assert.equal(S.upd.hidden, true, 'progress does not bring a hidden window back');
  showUpdate({ phase: 'done', version: '0.4.3' });
  assert.equal(S.upd.hidden, false, 'done shows again');
  assert.equal(updateKey({ key: 'Escape' }), true);
  assert.equal(S.upd, null);
  assert.equal(updateKey({ key: 'Escape' }), false, 'no window: the key is not taken');
});

test('restarting: a 10-minute countdown, Later starts it again up to 3 times, then only Restart now; the app keeps the count', () => {
  const said = (seconds, laters) => words(updateHtml(readUpdate({ phase: 'restarting', version: '0.4.3', seconds, laters })));
  assert.match(said(600, 3), /Outcome Factory restarts in 10:00\. Later waits 10 more minutes, 3 times at most\./);
  assert.match(said(539, 2), /restarts in 8:59\. Later waits 10 more minutes, 2 more times\./);
  assert.match(said(5, 1), /restarts in 0:05\. Later waits 10 more minutes, 1 more time\./);
  const last = updateHtml(readUpdate({ phase: 'restarting', version: '0.4.3', seconds: 60, laters: 0 }));
  assert.match(words(last), /restarts in 1:00\. Running work keeps going\./, 'no Laters left: no Later line');
  assert.deepEqual([...last.matchAll(/data-act="upd:(\w+)"/g)].map(m => m[1]), ['hide', 'always', 'restart'], 'no Laters left: Hide, Always update automatically and Restart now');
  assert.equal(readUpdate({ phase: 'restarting', seconds: -3, laters: 9 }).seconds, 0, 'never below zero');

  showUpdate({ phase: 'restarting', version: '0.4.3', seconds: 600, laters: 3 });
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'upd:later' } }) } });
  assert.deepEqual(posted, [{ type: 'app:op', op: 'laterUpdate' }], 'Later asks the app to start the countdown again');
  assert.equal(S.upd.hidden, true, 'Later closes the window');
  showUpdate({ phase: 'restarting', version: '0.4.3', seconds: 600, laters: 2 });
  assert.equal(S.upd.hidden, true, 'the next ticks keep it closed');
  showUpdate({ phase: 'restarting', version: '0.4.3', seconds: 60, laters: 2 });
  assert.equal(S.upd.hidden, false, 'the last minute shows it again');
  posted.length = 0;
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'upd:restart' } }) } });
  assert.deepEqual(posted, [{ type: 'app:op', op: 'restartUpdate' }], 'Restart now asks the app');
  S.upd = null;
});

test('the This Mac menu and Settings show the one version, and never the word page', () => {
  const menu = machineMenuHtml({ name: 'This Mac', open: true, app: true, version: '0.4.3' });
  assert.match(menu, /<p class="mm-ver"[^>]*>Outcome Factory 0\.4\.3<\/p>/);
  assert.doesNotMatch(machineMenuHtml({ name: 'This Mac', version: '' }), /mm-ver/, 'no version known: no line');
  const set = words(setupHtml({ stats: {}, config: {}, roles: [], page: 'privacy', app: { version: '0.4.3', updates: true, perms: [], notes: [] }, pending: {} }));
  assert.match(set, /Outcome Factory 0\.4\.3\./);
  assert.doesNotMatch(set, /\bpage\b/i);
});

test('the Mac app sends the update window the fields the bridge names, and its menus and settings never say page', () => {
  const contract = JSON.parse(read('mac/bridge.json'));
  const core = read('mac/core.swift'), main = read('mac/main.swift'), settings = read('mac/settings.swift');
  const json = core.slice(core.indexOf('struct UpdateShow'), core.indexOf('static func overall'));
  for (const f of contract.macToPage.ofUpdate.fields) assert.match(json, new RegExp(`"${f}"`), `UpdateShow sends ${f}`);
  assert.match(main, /window\.ofUpdate && window\.ofUpdate\(/);
  assert.ok(contract.appOps.includes('installUpdate'));
  for (const src of [main, settings]) for (const m of src.matchAll(/(?:item|NSButton\(title:|small)\("([^"]+)"/g)) assert.doesNotMatch(m[1], /\bpage\b/i, m[1]);
  assert.doesNotMatch(core, /dateLabel|NSAlert/, 'no date label, no plain alert');
  assert.doesNotMatch(read('mac/update.swift'), /NSAlert/, 'the update flow shows no plain alert');
});

test('the mark is whole in every step: only the amber key pulses while it works, and reduced motion shows the still mark', () => {
  for (const phase of PHASES) {
    const html = updateHtml(readUpdate({ phase, version: '0.4.3', progress: 0.55 }));
    assert.match(html, /<svg class="ofmark upd-mark[^"]*"[^>]*>(<path class="blk" d="[^"]+"\/>){2}<path class="key" d="[^"]+"\/><\/svg>/, `${phase}: two blocks and the key`);
  }
  const css = read('web/app.css');
  assert.match(css, /\.upd-mark\.busy \.key \{ animation:mk-key 2\.4s ease-in-out infinite \}/, 'the key pulses while it works');
  assert.doesNotMatch(css, /\.upd-mark\.busy path/, 'the blocks never dim');
  const reduced = css.match(/@media \(prefers-reduced-motion:reduce\) \{ \.upd-mark[^\n]*/)[0];
  assert.match(reduced, /\.upd-mark\.busy \.key \{ animation:none \}/, 'reduced motion: the still mark');
});

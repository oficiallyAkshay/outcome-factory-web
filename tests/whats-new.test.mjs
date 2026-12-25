// What's new once after an update: the notes of the minor releases since the install last opened (at most 10), read from the
// engine's notes feed with their titles, sentences, drawn pictures and walkthrough steps, grouped by the day they shipped.
// A fresh install, an update of patches only and a second open show nothing.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { whatsNew, cornerWords, changelog, planNotes, MAX_TABS } from '../web/model/whatsnew.js';
import { useSettings } from '../web/model/owner-settings.js';
import { pageHtml, cornerHtml, whatsNewHtml } from '../web/views/whatsnew.js';
import { NOTES_FEED } from '../web/fixtures/notes/feed.js';
import { whatsNewBoot, whatsNewKey, openWhatsNew, openChangelog } from '../web/ctl/whatsnew.js';
import { setupHtml } from '../web/views/setup.js';
import { machineMenuHtml } from '../web/views/status.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';
import { makeEnv } from './fe-env.mjs';

// A store like local storage, put where persist.js looks for it.
const fakeStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, m }; };
let store;
beforeEach(() => { store = fakeStore(); globalThis.localStorage = store; delete globalThis.webkit; });

// One note in each of `n` minor releases, 0.3.0 up to 0.(n+2).0, newest first, as GET /api/notes sends them.
const minors = (n, from = 3) => Array.from({ length: n }, (_, i) => from + n - 1 - i).map(m => ({ version: `0.${m}.0`, date: '2026-12-10', line: `Feature of 0.${m}.`, audience: m % 2 ? 'app' : 'developer', media: { kind: 'none' } }));

test('12 minor releases since the last open give the notes of the newest 10, newest first, then the link to older releases', () => {
  const plan = whatsNew({ last: '0.2.5', current: '0.14.1', entries: minors(12) });
  assert.equal(plan.tabs.length, MAX_TABS);
  assert.equal(plan.more, 2, 'the two oldest minors are left to the website');
  assert.deepEqual(planNotes(plan).map(n => n.version), ['0.14.0', '0.13.0', '0.12.0', '0.11.0', '0.10.0', '0.9.0', '0.8.0', '0.7.0', '0.6.0', '0.5.0']);
  useSettings({ whatsNewSite: 'https://notes.example/whats-new.html' });
  const html = pageHtml(plan);
  useSettings(null);
  assert.equal([...html.matchAll(/<li class="wn-card"/g)].length, 10);
  assert.match(html, /<a class="wn-older" href="https:\/\/notes\.example\/whats-new\.html" target="_blank"/, 'older releases open the website page the settings name');
  assert.doesNotMatch(pageHtml(plan), /wn-older/, 'with no settings there is no link to an owner site');
  assert.doesNotMatch(html, /role="tab"/, 'no release tabs: the notes are grouped by day');
});

// The 0.12 to 0.20 notes as the engine's feed carries them: each with its title, sentence, drawn picture and steps.
test('the 0.12 to 0.20 feed entries carry the five pictures, and the page draws each from the feed, under the day they shipped', () => {
  assert.equal(existsSync(new URL('../web/model/whatsnew-notes.js', import.meta.url)), false, 'no stand-in table of notes in the app');
  assert.deepEqual(NOTES_FEED.map(e => [e.version, e.picture]), [['0.20.0', 'fixtures/notes/done-report.svg'], ['0.18.0', 'fixtures/notes/chat-tab.svg'],
    ['0.15.0', 'fixtures/notes/statuses.svg'], ['0.13.0', 'fixtures/notes/jira.svg'], ['0.12.0', 'fixtures/notes/github.svg']]);
  for (const e of NOTES_FEED) assert.ok(existsSync(new URL(`../web/${e.picture}`, import.meta.url)), `${e.picture} ships in the app`);
  const plan = whatsNew({ last: '0.11.0', current: '0.20.1', entries: NOTES_FEED });
  const html = pageHtml(plan, { from: 'Home' });
  assert.match(html, /<section class="wn-group">\s*<h2>Dec 12 <span>· 0\.12\.0 to 0\.20\.0<\/span><\/h2>/, 'one group: the day and its versions');
  const cards = [...html.matchAll(/<li class="wn-card">[^]*?<img class="wn-pic" src="([^"]+)"[^]*?<h3>([^<]*)<\/h3>\s*<p>([^<]*)<\/p>[^]*?<span class="wn-ver">([^<]*)<\/span>[^]*?data-act="wn:note:([^"]+)">Show me</g)];
  assert.deepEqual(cards.map(m => [m[4], m[1], m[2]]), [
    ['0.20.0', 'fixtures/notes/done-report.svg', 'See what a finished outcome did'],
    ['0.18.0', 'fixtures/notes/chat-tab.svg', 'Ask about any outcome'],
    ['0.15.0', 'fixtures/notes/statuses.svg', 'Your tracker, your statuses'],
    ['0.13.0', 'fixtures/notes/jira.svg', 'Use Jira as your board'],
    ['0.12.0', 'fixtures/notes/github.svg', 'Turn GitHub issues into work']], 'five cards, each its feed picture and title, newest first');
  assert.equal(cards[1][3], 'Open the Chat tab of an outcome to ask how it is going, and have it file a ticket or an outcome for you.', 'the sentence is the feed\'s');
  assert.doesNotMatch(html, /wn-tag/, 'a feature carries no tag');
  const other = pageHtml(whatsNew({ last: '0.11.0', current: '0.20.1', entries: NOTES_FEED.map(e => ({ ...e, picture: e.picture.replace('github', 'gitlab') })) }));
  assert.match(other, /src="fixtures\/notes\/gitlab\.svg"/, 'the picture is whatever the feed links, not a table in the app');
});

test('a note with no title (its first 6 words stand in), picture or steps still shows; an older engine\'s line is the sentence; only https pictures load', () => {
  const plan = whatsNew({ last: '0.1.0', current: '0.3.0', entries: [
    { version: '0.3.0', date: '2026-12-11', sentence: 'Put a stop sign on an outcome, and nothing runs at it.', picture: 'javascript:alert(1)' },
    { version: '0.2.0', date: '2026-12-10', line: 'Work starts only when everything before it is done.', media: { kind: 'none' } },
    { version: '0.2.0', date: '2026-12-10', title: 'A fix', sentence: 'Labels no longer overlap.', kind: 'fix', picture: 'https://x.test/a.svg', steps: [{ target: '' }, { target: '.x', text: 'Look here.', until: 'click' }] },
  ] });
  const notes = planNotes(plan);
  assert.deepEqual(notes.map(n => [n.title, n.text, n.picture, n.steps.length]), [
    ['Put a stop sign on an', 'Put a stop sign on an outcome, and nothing runs at it.', null, 0],
    ['Work starts only when everything before', 'Work starts only when everything before it is done.', null, 0],
    ['A fix', 'Labels no longer overlap.', 'https://x.test/a.svg', 1]]);
  const html = pageHtml(plan);
  assert.doesNotMatch(html, /javascript:/);
  assert.match(html, /<h2>Dec 11 <span>· 0\.3\.0<\/span><\/h2>[^]*<h2>Dec 10 <span>· 0\.2\.0<\/span><\/h2>/, 'a group per day, newest first');
  assert.match(html, /<span class="wn-tag">Fixed<\/span>/, 'a fix says so');
});

test('a picture that is a release file loads through the engine, which serves it as an svg; any other picture link stays', () => {
  const release = 'https://github.com/o/r/releases/download/v0.32.4/note-0.32.0-undo.svg';
  const entry = picture => ({ version: '0.2.0', date: '2026-12-10', title: 'A note', sentence: 'A sentence.', picture });
  const entries = [entry(release), entry('https://x.test/a.svg'), entry('fixtures/notes/github.svg')];
  assert.deepEqual(planNotes(whatsNew({ last: '0.1.0', current: '0.2.0', entries, api: 'http://e.test' })).map(n => n.picture),
    ['http://e.test/api/notes/pictures/v0.32.4/note-0.32.0-undo.svg', 'https://x.test/a.svg', 'fixtures/notes/github.svg']);
  assert.equal(planNotes(changelog(entries))[0].picture, '/api/notes/pictures/v0.32.4/note-0.32.0-undo.svg');
});

// The page's grid at a window width, computed from whatsnew.css as the browser applies it: the base columns, then each
// max-width media rule that holds at that width.
const CSS = readFileSync(new URL('../web/whatsnew.css', import.meta.url), 'utf8');
const columnsOf = v => { const r = /repeat\(\s*(\d+)/.exec(v); return r ? Number(r[1]) : v.trim().split(/\s+/).length; };
function columnsAt(width) {
  let cols = columnsOf(/^\.wn-grid \{[^}]*grid-template-columns:([^;}]+)/m.exec(CSS)[1]);
  for (const m of CSS.matchAll(/@media \(max-width: (\d+)px\) \{[^\n]*?\.wn-grid \{[^}]*grid-template-columns:([^;}]+)/g)) if (width <= Number(m[1])) cols = columnsOf(m[2]);
  return cols;
}
test('the page at 1440 px shows two cards across, at 700 px one, every card the same height', () => {
  const html = pageHtml(whatsNew({ last: '0.11.0', current: '0.20.1', entries: NOTES_FEED }));
  const cards = [...html.matchAll(/<li class="wn-card">/g)].length;
  assert.equal(cards, 5);
  const across = w => Math.min(columnsAt(w), cards);
  assert.equal(across(1440), 2, 'a wide window: two across');
  assert.equal(across(700), 1, 'a narrow window: one across');
  assert.match(CSS, /^\.wn-grid \{[^}]*grid-auto-rows:1fr;[^}]*align-items:stretch/m, 'every row takes the tallest card\'s height, and its cards stretch to it');
  assert.match(CSS, /^\.wn-card \{ display:flex; flex-direction:column/m, 'a card is a column');
  assert.match(CSS, /^\.wn-stage \{[^}]*aspect-ratio:16 \/ 9\.6/m, 'every picture area has one shape');
});

test('a fresh install, a patch-only update and the same version show nothing', () => {
  assert.equal(whatsNew({ last: null, current: '0.14.0', entries: minors(3) }), null, 'fresh install');
  assert.equal(whatsNew({ last: '0.5.0', current: '0.5.3', entries: [] }), null, 'patches only');
  assert.equal(whatsNew({ last: '0.5.0', current: '0.5.3', entries: [{ version: '0.5.2', line: 'x', audience: 'app' }] }), null, 'a patch never makes a tab');
  assert.equal(whatsNew({ last: '0.5.0', current: '0.5.0', entries: minors(3) }), null, 'same version');
  assert.equal(whatsNew({ last: '0.5.0', current: '0.6.0', entries: [] }), null, 'a minor with no note');
  assert.equal(whatsNewHtml(null), '');
});

test('the corner card picture has a transparent background, so no black square shows on the card', () => {
  const b = readFileSync(new URL('../web/art/whats-new.webp', import.meta.url));
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 16), 'RIFFWEBPVP8X', 'an extended WebP');
  assert.ok(b[20] & 0x10, 'the alpha flag is set');
  assert.ok(b.includes(Buffer.from('ALPH')), 'it carries an alpha channel');
  assert.doesNotMatch(readFileSync(new URL('../web/whatsnew.css', import.meta.url), 'utf8').match(/\.wn-thumb \{[^}]*\}/)[0], /background|border/, 'no box is drawn behind it');
});

test('the corner card says what is new since you last looked, with the version, and counts the changes by kind', () => {
  const plan = whatsNew({ last: '0.12.0', current: '0.13.0', entries: [
    { version: '0.13.0', line: 'A failed run asks you first.', audience: 'app', media: { kind: 'motion', url: 'https://x.test/a.mp4' } },
    { version: '0.13.0', line: 'Two.', audience: 'app', media: { kind: 'none' } },
    { version: '0.13.0', line: 'Three.', audience: 'developer', kind: 'fix', media: { kind: 'none' } },
    { version: '0.13.0', line: 'Four.', audience: 'app', kind: 'fix', media: { kind: 'none' } },
    { version: '0.13.0', line: 'Five.', audience: 'app', kind: 'security', media: { kind: 'none' } },
  ] });
  assert.deepEqual(cornerWords(plan), { head: "What's new since you last looked", sub: '0.13.0 · 2 new features, 2 fixes, 1 security update' });
  const html = cornerHtml(plan);
  assert.match(html, /What&#39;s new since you last looked[^]*0\.13\.0 · 2 new features, 2 fixes, 1 security update[^]*data-act="wn:open">See them<[^]*data-act="wn:close"/);
  assert.match(html, /<div class="wn-thumb"><img class="wn-pic" src="art\/whats-new\.webp" alt=""><\/div>/, 'the picture is the file in the app');
  assert.doesNotMatch(html, /<video|https:/, 'the card loads no video and no remote picture');
  const one = kinds => cornerWords(whatsNew({ last: '0.1.0', current: '0.2.0', entries: kinds.map((kind, i) => ({ version: '0.2.0', line: `L${i}.`, kind })) })).sub.replace('0.2.0 · ', '');
  assert.equal(one(['fix']), '1 fix', 'one item for a count of 1, and no kind with zero');
  assert.equal(one(['feature']), '1 new feature');
  assert.equal(one(['security', 'security', 'feature']), '1 new feature, 2 security updates');
  assert.equal(one([undefined, 'odd']), '2 new features', 'a note with no kind, or one not known, is a feature');
  const many = whatsNew({ last: '0.2.0', current: '0.14.0', entries: minors(12) });
  assert.deepEqual(cornerWords(many), { head: "What's new since you last looked", sub: '0.14.0 · 10 new features' }, 'the counts are the notes the page opens');
  assert.match(pageHtml(many, { from: "Graph" }), /wn:close">‹ Back to Graph<\/button>/, "the page names its route");
  assert.match(pageHtml(many, {}), /wn:close">‹ Back<\/button>/, "no route: plain Back");
  assert.equal(many.tabs.flatMap(t => t.notes).length, 10);
});

// ---- The start: what it reads, keeps and shows ----------------------------------------------------------------------------
const engine = (entries, version = '0.14.2') => {
  const env = makeEnv({ 'GET notes': () => ({ entries }) });
  S.engine = { version };
  S.tickets = [];
  return env;
};

test('a fresh install keeps the version and shows nothing, without reading the notes', async () => {
  const env = engine(minors(12));
  assert.equal(await whatsNewBoot(), null);
  assert.equal(S.wn, null);
  assert.equal(store.getItem('of.lastversion'), '0.14.2');
  assert.equal(env.sent('GET', /^notes/).length, 0);
});

test('an install from before What\'s new (tickets, no version kept) shows every note since it shipped, once', async () => {
  const env = engine(minors(12));
  S.tickets = [{ id: 'T-1' }];
  const plan = await whatsNewBoot();
  assert.deepEqual(env.sent('GET', /^notes/).map(c => c.path), ['notes?since=0.10.0']);
  assert.deepEqual(plan.tabs.map(t => t.minor), ['0.14', '0.13', '0.12', '0.11']);
  assert.equal(store.getItem('of.lastversion'), '0.14.2');
  S.wn = null;
  assert.equal(await whatsNewBoot(), null, 'second open');
});

test('after an update the notes since the last open show once; a second open shows nothing', async () => {
  store.setItem('of.lastversion', '0.2.0');
  const env = engine(minors(12));
  const plan = await whatsNewBoot();
  assert.deepEqual(env.sent('GET', /^notes/).map(c => c.path), ['notes?since=0.2.0']);
  assert.equal(plan.tabs.length, 10);
  assert.equal(S.wn.open, false, 'the corner card shows first');
  assert.equal(store.getItem('of.lastversion'), '0.14.2', 'kept at once, so the next open shows nothing');
  S.wn = null;
  assert.equal(await whatsNewBoot(), null, 'second open');
  assert.equal(S.wn, null);
  assert.equal(env.sent('GET', /^notes/).length, 1, 'the second open reads no notes');
});

test('a patch-only update keeps the new version and shows nothing', async () => {
  store.setItem('of.lastversion', '0.14.0');
  engine([]);
  assert.equal(await whatsNewBoot(), null);
  assert.equal(S.wn, null);
  assert.equal(store.getItem('of.lastversion'), '0.14.2');
});

test('an engine without the notes route keeps the old version, so its notes show once it has the route', async () => {
  store.setItem('of.lastversion', '0.2.0');
  makeEnv({}); S.engine = { version: '0.14.2' };
  assert.equal(await whatsNewBoot(), null);
  assert.equal(store.getItem('of.lastversion'), '0.2.0');
});

test('inside the Mac app the version is also kept in the app\'s own settings', async () => {
  const posted = [];
  globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(m) } } };
  engine(minors(2));
  S.app = { seenNotes: '0.2.0' }; // the app's settings say what the window's local storage may have lost
  const plan = await whatsNewBoot({ wait: 0 });
  assert.equal(plan.tabs.length, 2);
  assert.deepEqual(posted, [{ type: 'app:set', key: 'seenNotes', value: '0.14.2' }]);
  assert.equal(S.app.seenNotes, '0.14.2');
});

test('See them opens the page; Show me opens a note; the arrows move between notes; Esc closes the note, then the page', async () => {
  store.setItem('of.lastversion', '0.11.0');
  engine(NOTES_FEED, '0.20.1');
  await whatsNewBoot();
  assert.ok(dispatcher.has('wn'));
  openWhatsNew(0);
  assert.equal(S.wn.open, true);
  const ids = planNotes(S.wn.plan).map(n => n.id);
  const click = act => dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act } }) } });
  click(`wn:note:${ids[0]}`);
  assert.equal(S.wn.note, ids[0]);
  const detail = whatsNewHtml(S.wn);
  assert.match(detail, /<div class="wn-detail" role="dialog"[^]*<img class="wn-pic" src="fixtures\/notes\/done-report\.svg"[^]*<div class="wn-eye">0\.20\.0 · Dec 12<\/div>[^]*See what a finished outcome did[^]*data-act="wn:tour:[^"]+">Show me in the app<[^]*1 of 5/);
  const key = k => whatsNewKey({ key: k, preventDefault() {} });
  key('ArrowRight'); assert.equal(S.wn.note, ids[1]);
  key('ArrowLeft'); key('ArrowLeft'); assert.equal(S.wn.note, ids[0], 'no note before the first');
  assert.equal(key('Escape'), true); assert.equal(S.wn.note, null); assert.equal(S.wn.open, true);
  assert.equal(key('Escape'), true); assert.equal(S.wn, null);
});

test('Show me in the app walks the note\'s steps from the feed, Next moves on, and the last step\'s Close ends it', async () => {
  store.setItem('of.lastversion', '0.11.0');
  engine(NOTES_FEED, '0.20.1');
  await whatsNewBoot();
  openWhatsNew(0);
  const id = planNotes(S.wn.plan).find(n => n.title === 'Ask about any outcome').id;
  const click = act => dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act } }) } });
  try {
    click(`wn:tour:${id}`);
    assert.deepEqual(S.wn.tour, { id, step: 0 });
    assert.equal(S.wn.open, false, 'the page closes so the app shows');
    const one = whatsNewHtml(S.wn);
    assert.match(one, /<div class="wn-ring" id="wn-ring"[^]*<aside class="wn-coach"[^]*src="fixtures\/notes\/chat-tab\.svg"[^]*<b>Ask about any outcome<\/b>\s*<p>Click any outcome card\.<\/p>[^]*1 of 2[^]*data-act="wn:tourend">Skip<[^]*data-act="wn:tournext">Next</);
    click('wn:tournext');
    assert.equal(S.wn.tour.step, 1);
    assert.match(whatsNewHtml(S.wn), /<p>Ask in your own words\. Say &quot;file it&quot; to turn an answer into work\.<\/p>[^]*2 of 2[^]*data-act="wn:tourend">Close</);
    assert.doesNotMatch(whatsNewHtml(S.wn), /wn:tournext/, 'the last step has no Next');
  } finally { click('wn:tourend'); }
  assert.equal(S.wn, null, 'the walkthrough ends');
});

// ---- The changelog from the This Mac menu: the whole feed, the last 10 minor releases, and the kept version left alone --
test('the This Mac menu has a Changelog item, Settings has no Changelog button, and the item opens the last 10 versions', async () => {
  for (const app of [true, false]) assert.match(machineMenuHtml({ name: app ? 'This Mac' : 'studio.local', app }), /<button type="button" role="menuitem" data-mm="log">.*<span>Changelog<\/span>/, 'the same menu holds it in the app and outside it');
  assert.doesNotMatch(setupHtml({ page: 'general' }), /Changelog|wn:log/, 'Settings no longer has the button');
  const entries = [{ version: '0.14.1', date: '2026-12-11', line: 'A patch never makes a tab.', audience: 'app' }, ...minors(12),
    { version: '0.13.0', date: '2026-12-10', line: 'A developer feature of 0.13.', audience: 'developer', media: { kind: 'none' } }];
  const env = engine(entries);
  assert.equal(dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'wn:log' } }) } }), true, 'the button\'s action is wired');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(env.sent('GET', /^notes/).map(c => c.path), ['notes'], 'every note: no since');
  assert.equal(S.wn.open, true);
  assert.deepEqual(S.wn.plan.tabs.map(t => t.minor), ['0.14', '0.13', '0.12', '0.11', '0.10', '0.9', '0.8', '0.7', '0.6', '0.5']);
  const html = whatsNewHtml(S.wn);
  assert.match(html, /data-act="wn:close">‹ Back to Home</, 'Back names the page under it');
  assert.match(html, /A developer feature of 0\.13/, 'every note of the 10 versions on one page');
});

test('opening the changelog keeps no version, so the corner card after the next update still shows', async () => {
  store.setItem('of.lastversion', '0.12.0');
  engine(minors(12));
  await openChangelog();
  assert.equal(store.getItem('of.lastversion'), '0.12.0');
  S.wn = null;
  const plan = await whatsNewBoot();
  assert.deepEqual(plan.tabs.map(t => t.minor), ['0.14', '0.13']);
  assert.equal(S.wn.open, false, 'the corner card shows');
  const card = S.wn;
  await openChangelog();
  assert.equal(whatsNewKey({ key: 'Escape' }), true);
  assert.equal(S.wn, card, 'closing the changelog gives the corner card back');
});

test('an empty feed or an engine without the notes route shows the page with the no-notes line', async () => {
  engine([]);
  await openChangelog();
  assert.deepEqual(S.wn.plan, { tabs: [], more: 0 });
  assert.match(whatsNewHtml(S.wn), /<div class="wn-page"[^]*<p class="wn-none">No notes yet\.<\/p>/);
  assert.equal(whatsNewKey({ key: 'ArrowRight', preventDefault() {} }), false, 'the arrows do nothing without an open note');
  makeEnv({}); S.engine = { version: '0.14.2' };
  await openChangelog();
  assert.match(whatsNewHtml(S.wn), /No notes yet\./);
  assert.deepEqual(changelog(undefined), { tabs: [], more: 0 });
});

// ---- The feed's shapes: version 2 (title, sentence, picture, steps) and the older one (line, audience, media) -----------------
test('a version 2 note shows its title, sentence and picture, and keeps its steps', () => {
  const steps = [{ target: '#main .rail-new', text: 'Start an outcome here.' }];
  const plan = whatsNew({ last: '0.1.0', current: '0.2.0', entries: [{ version: '0.2.0', date: '2026-12-11', title: 'Ask before a retry', sentence: 'A failed run asks you first.', picture: 'https://x.test/p.png', steps }] });
  const n = plan.tabs[0].notes[0];
  assert.deepEqual({ title: n.title, text: n.text, picture: n.picture, steps: n.steps },
    { title: 'Ask before a retry', text: 'A failed run asks you first.', picture: 'https://x.test/p.png', steps });
  const html = pageHtml(plan);
  assert.match(html, /<img class="wn-pic" src="https:\/\/x\.test\/p\.png"/);
  assert.match(html, /<h3>Ask before a retry<\/h3>\s*<p>A failed run asks you first\.<\/p>/);
});

test('an older engine\'s note (line and media, no sentence) still shows, its media link as the picture', () => {
  const plan = whatsNew({ last: '0.1.0', current: '0.2.0', entries: [{ version: '0.2.0', line: 'Old line.', audience: 'developer', media: { kind: 'still', url: 'https://x.test/o.png' } }] });
  const html = pageHtml(plan);
  assert.match(html, /<p>Old line\.<\/p>/);
  assert.match(html, /src="https:\/\/x\.test\/o\.png"/);
});

test('every What\'s new picture is fitted whole, never cropped', () => {
  const css = readFileSync(new URL('../web/whatsnew.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.wn-(stage|thumb) \.wn-pic \{[^}]*object-fit:\s*cover/, 'a cover fit crops the picture');
  assert.match(css, /\.wn-stage \.wn-pic \{[^}]*object-fit:\s*contain/);
  assert.match(css, /\.wn-thumb \.wn-pic \{[^}]*object-fit:\s*contain/);
});

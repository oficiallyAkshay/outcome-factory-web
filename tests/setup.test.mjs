import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same } from './helpers/same.mjs';
import { readFileSync } from 'node:fs';
import { setupAct, setupMsg, stepOf, clamp, gb, rolesView } from '../web/model/setup.js';
import { setupHtml } from '../web/views/setup.js';

const GiB = 1024 ** 3;
const roles = () => [
  { role: 'cleanup', name: 'Cleanup', question: 'What do you use for garbage cleaning?', chosen: 'trash-panda',
    tools: [{ id: 'trash-panda', name: 'Trash Panda', recommended: true, installed: true, inUse: true, install: 'npm i -g trash-panda' }, { id: 'none', name: 'Nothing', recommended: false, installed: true }] },
  { role: 'logins', name: 'Logins', question: 'What pools your logins?', chosen: 'claude-swap',
    tools: [{ id: 'poolshark', name: 'poolshark', recommended: true, installed: false, install: 'npm install -g poolshark' }, { id: 'claude-swap', name: 'claude-swap', recommended: false, installed: true, inUse: true }] },
];
const S = () => ({
  config: { paused: false, slots: 6, companions: { cleanup: 'trash-panda', logins: 'claude-swap' } },
  stats: { paused: false, slots: { used: 2, total: 6 }, stages: { ready: 3 }, host: { cores: 10, memory: 32 * GiB, load: 3.42, advice: { slots: 5, limit: 'memory' } } },
  roles: roles(),
});

test('helpers', () => {
  assert.equal(stepOf('+1'), 1); assert.equal(stepOf('-1'), -1); assert.equal(stepOf('x'), null);
  assert.equal(clamp(9, 1, 5), 5);
  assert.equal(gb(32 * GiB), '32 GB'); assert.equal(gb(null), null);
});
test('pause flips the current state', () => {
  const s = S(), w = setupAct('set:pause', null, s);
  assert.deepEqual([w.method, w.path, w.body, w.id, w.cli], ['POST', '/api/config', { paused: true }, 'pause', 'of pause']);
  s.config.paused = true; assert.deepEqual(setupAct('set:pause', null, s).body, { paused: false });
  assert.equal(setupAct('set:pause', null, s).cli, 'of resume');
});
test('pause reads stats when the engine has no config route', () => {
  const s = { ...S(), config: null }; s.stats.paused = true;
  assert.deepEqual(setupAct('set:pause', null, s).body, { paused: false });
});
test('slots step and stay in range', () => {
  const s = S();
  assert.deepEqual(setupAct('set:slots:+1', null, s).body, { slots: 7 });
  assert.equal(setupAct('set:slots:+1', null, s).cli, 'of slots 7');
  s.stats.slots.total = 1; assert.equal(setupAct('set:slots:-1', null, s), null);
  s.stats.slots.total = 64; assert.equal(setupAct('set:slots:+1', null, s), null);
});
test('Use the advice writes the recommended slot count, once', () => {
  const s = S();
  assert.deepEqual(setupAct('set:slots:advice', null, s).body, { slots: 5 });
  s.stats.slots.total = 5; assert.equal(setupAct('set:slots:advice', null, s), null);
});
test('other acts are ignored', () => {
  assert.equal(setupAct('setup:lanes', null, S()), null); assert.equal(setupAct('set:zzz', null, S()), null);
  assert.equal(setupAct('set:lane-mode:a:off', null, S()), null, 'lane modes are not set from Settings any more');
});
test('setupMsg', () => {
  const w = { id: 'pause', cli: 'of pause' };
  assert.deepEqual(setupMsg(w), { id: 'pause', err: false, text: 'Saved.' });
  assert.match(setupMsg(w, { status: 405 }).text, /cannot change this here yet\. Run: of pause/);
  assert.match(setupMsg(w, { status: 500, message: 'boom' }).text, /boom/);
  assert.equal(setupMsg({ id: 'role:logins', cli: null }, { status: 405 }).text, 'Outcome Factory cannot change this here yet.');
});

// ---- The one Settings view ----------------------------------------------------------------------------------
test('Settings is grouped pages: Factory (General, Capacity, Tools), and This Mac only inside the app; no lane config', () => {
  const h = setupHtml(S());
  assert.equal((h.match(/<h1>/g) ?? []).length, 1);
  assert.match(h, /class="st-glab">Factory<[^]*data-act="setup:general"[^]*data-act="setup:capacity"[^]*data-act="setup:tools"/);
  assert.doesNotMatch(h, /This Mac/, 'no app pages in a browser');
  assert.match(h, /class="st-nav on" data-act="setup:general" aria-current="page"/, 'General opens first');
  assert.doesNotMatch(setupHtml({ ...S(), page: 'capacity' }), /class="st-state/, 'a pill shows only where something waits on him');
  assert.doesNotMatch(setupHtml({ ...S(), page: 'capacity' }), /class="lab">Slots</, 'a page of one card has no label that repeats its title');
  assert.doesNotMatch(setupHtml({ ...S(), page: 'tools' }), /class="lab">Tools</);
  assert.match(setupHtml({ ...S(), page: 'nope' }), /aria-current="page">General</, 'an unknown page falls back to General');
  assert.doesNotMatch(h, /Connection|Start new tickets|Health|Average run|Tickets by stage/);
  assert.doesNotMatch(h, /data-lane=|set:lane-|Lanes and slots/, 'lane config is gone from Settings');
  const still = x => x.replace(/--ph:-\d+ms/g, '');
  same(still(setupHtml('engine', S())), still(h), 'an old section argument draws the same page');
});
test('the factory pause is a large switch with its state in words', () => {
  const on = setupHtml(S());
  assert.match(on, /class="st-sw lg" role="switch" aria-checked="true" aria-label="Factory running"[^>]*data-act="set:pause"/);
  assert.match(on, /<b>Running<\/b>/);
  const s = S(); s.config.paused = true;
  const off = setupHtml(s);
  assert.match(off, /aria-checked="false" aria-label="Factory running"/);
  assert.match(off, /<b>Paused<\/b>/);
  assert.match(off, /Starts no new tickets/);
  assert.match(setupHtml({ ...S(), pending: { pause: true } }), /set:pause" disabled aria-busy="true"/);
});
test('before the config and the stats arrive the factory switch says Reading, not Running', () => {
  const h = setupHtml({ ...S(), config: undefined, stats: null });
  assert.match(h, /<b>Reading…<\/b>/);
  assert.doesNotMatch(h, /<b>Running<\/b>/);
  assert.match(h, /aria-checked="false" aria-label="Factory running"[^>]*data-act="set:pause" disabled aria-busy="true"/);
});
test('the switch has a round track and a round thumb', () => {
  const css = readFileSync(new URL('../web/setup.css', import.meta.url), 'utf8');
  const track = css.split('\n').find(l => l.startsWith('.st-sw {'));
  assert.match(track, /border-radius:999px/);
  assert.match(css, /\.st-sw i \{[^}]*border-radius:50%/);
});
test('slots card: cores, memory in GB, load, the advice line and a stepper', () => {
  const h = setupHtml({ ...S(), page: 'capacity' });
  assert.match(h, /10 cores · 32 GB memory · load 3\.4/);
  assert.match(h, /Recommended: 5, limited by memory\./);
  assert.match(h, /data-act="set:slots:advice"/);
  assert.match(h, /data-act="set:slots:-1"/); assert.match(h, /data-act="set:slots:\+1"/);
  assert.match(h, /2 of 6 in use/);
  const s = S(); s.stats.host.advice = { slots: 6, limit: 'cores' };
  const at = setupHtml({ ...s, page: 'capacity' });
  assert.match(at, /Recommended: 6, limited by cores\./);
  assert.doesNotMatch(at, /set:slots:advice/, 'no Use button when the count already matches');
  const none = setupHtml({ config: { slots: 4 }, page: 'capacity' });
  assert.match(none, /set:slots:\+1/, 'no machine split: the single count stays');
});
test('tools by role: one row per role with a menu of tools, each with its logo; the state only when it needs a step', () => {
  const h = setupHtml({ ...S(), page: 'tools' });
  assert.match(h, /class="st-trow[^"]*" aria-label="Cleanup"/);
  assert.match(h, /<details class="tpick"[^]*<summary[^>]*>[^]*<img class="tlogo" src="integrations\/trash-panda\.png"[^]*Trash Panda/, 'the chosen tool shows with its logo');
  assert.match(h, /role="menuitemradio" aria-checked="true" data-act="set:role:cleanup:trash-panda"/);
  assert.match(h, /<span class="tl tmono"[^>]*>N<\/span>/, 'a tool with no logo gets its initial');
  assert.match(h, /Recommended/, 'the recommended tool is marked in the menu');
  assert.doesNotMatch(h, /st-badge|is recommended and well tested|Installed</, "no badges, no repeated words");
  const s = S(); s.roles[1].chosen = 'poolshark';
  const t = setupHtml({ ...s, page: 'tools' }), pick = t.slice(t.indexOf('aria-label="Logins"'));
  assert.match(pick, /Not installed[^]*<code>npm install -g poolshark<\/code>/);
});
test('picking a tool writes the role through the roles route; picking the same one writes nothing', () => {
  const s = S();
  const w = setupAct('set:role:logins:poolshark', null, s);
  assert.deepEqual([w.method, w.path, w.body, w.id], ['POST', '/api/roles/logins', { tool: 'poolshark' }, 'role:logins']);
  assert.equal(setupAct('set:role:logins:claude-swap', null, s), null);
  assert.equal(setupAct('set:role:logins:nope', null, s), null, 'only a listed tool');
  assert.equal(setupAct('set:role:nope:x', null, s), null);
});
test('roles fill a missing installed state or install command from the older integrations list', () => {
  const r = [{ role: 'logins', name: 'Logins', question: 'q', chosen: 'poolshark', tools: [{ id: 'poolshark', name: 'poolshark', recommended: true }] }];
  const v = rolesView(r, [{ id: 'poolshark', installed: false, command: 'npm install -g poolshark' }]);
  assert.equal(v[0].tools[0].installed, false); assert.equal(v[0].tools[0].install, 'npm install -g poolshark');
  assert.equal(rolesView({ logins: r[0] }, null)[0].role, 'logins', 'a map of roles reads the same as a list');
});
test('without a roles route the Tools section says so; while loading it shows a placeholder', () => {
  assert.match(setupHtml({ ...S(), roles: null, page: 'tools' }), /does not list tools by role yet/);
  assert.match(setupHtml({ ...S(), roles: undefined, page: 'tools' }), /class="skel"/);
});
test('every engine value is escaped', () => {
  const s = S(); s.roles[0].question = 'Why <b>?'; s.roles[0].tools[0].name = 'T<i>'; s.roles[1].tools[0].install = '"><script>';
  s.roles[1].chosen = 'poolshark'; s.msg = { id: 'pause', err: true, text: 'bad <x>' };
  const h = setupHtml({ ...s, name: '"><img>' });
  assert.ok(!h.includes('<b>?') && !h.includes('T<i>') && !h.includes('<script>') && !h.includes('<x>') && !h.includes('"><img>'));
});

test('the ?demo engine answers roles, host figures and a role pick, so Settings works without an engine', async () => {
  const api = await import('../web/core/api.js'), before = api.currentFetch(), was = globalThis.fetch;
  try {
    (await import('../web/demo.js')).installDemo();
    const get = p => api.get(p);
    const st = await get('stats');
    assert.equal(st.host.advice.limit, 'memory'); assert.equal(st.paused, false);
    const r = await get('roles');
    assert.deepEqual(r.map(x => x.role), ['agent', 'logins', 'cleanup', 'resources']);
    assert.deepEqual(r.flatMap(x => x.tools.filter(t => t.recommended).map(t => t.name)), ['Claude', 'poolshark', 'Trash Panda', 'virama']);
    const w = setupAct('set:role:logins:poolshark', null, { roles: r });
    await api.post(w.path.replace(/^\/api\//, ''), w.body);
    assert.equal((await get('roles')).find(x => x.role === 'logins').chosen, 'poolshark');
    assert.match(setupHtml({ stats: st, roles: await get('roles'), page: 'tools' }), /Not installed[^]*npm install -g poolshark/);
    assert.equal(globalThis.fetch, was, 'the demo stands in through the api layer: the global fetch is untouched');
  } finally { api.useFetch(before); }
});

test('roles in the live engine shape: role by id, the tool in use shows as chosen, the install command from command', async () => {
  const { rolesView } = await import('../web/model/setup.js');
  const [r] = rolesView([{ id: 'cleanup', inUse: 'trash-panda', chosen: null, tools: [{ id: 'trash-panda', recommended: true, installed: true, command: 'npm i -g trash-panda' }] }]);
  assert.equal(r.role, 'cleanup'); assert.equal(r.chosen, 'trash-panda'); assert.equal(r.tools[0].install, 'npm i -g trash-panda');
});

test('inside the app, Settings also holds this Mac: keep running, updates, metrics, notifications and the start settings', async () => {
  const { setupHtml } = await import('../web/views/setup.js');
  const app = { startEngine: true, updates: false, metrics: false, version: '1.2', notes: [{ key: 'question', label: 'A question needs you', on: true }], notesAllowed: true, port: 7436, engineCommand: '', engineFolder: '/x' };
  const p = page => setupHtml({ app, page });
  assert.match(p('app'), /class="st-glab">This Mac</); assert.match(p('app'), /data-act="app:set:startEngine"/); assert.match(p('notifications'), /data-act="app:set:notify.question"/);
  assert.match(p('advanced'), /data-app-key="port"/); assert.match(p('privacy'), /data-act="app:op:checkUpdates"/);
  assert.doesNotMatch(setupHtml({}), /This Mac/); // in a browser there is no app
});

test('inside the app, Settings also holds the macOS permissions: one control each that is its state and its action', async () => {
  const { setupHtml } = await import('../web/views/setup.js');
  const perms = [{ id: 'notifications', name: 'Notifications', why: 'Lets it tell you.', state: 'denied', line: 'Turned off in macOS.', action: { op: 'permissionFix', label: 'Open notification settings' } },
    { id: 'keychain', name: 'Keychain', why: 'Keeps keys safe.', state: 'ok', line: 'Your login keychain works.' },
    { id: 'login', name: 'Open at login', why: 'Starts it.', state: 'off', line: 'Off.', action: { op: 'permissionAsk', label: 'Open at login' } },
    { id: 'automation', name: 'Automation', why: 'x', state: 'unneeded', line: 'Not needed.' }];
  const html = setupHtml({ app: { notes: [], perms }, page: 'permissions' });
  assert.match(html, /class="btn sm st-pbtn bad" data-act="app:op:permissionFix:notifications"[^>]*>[^]*?Blocked · Open settings<\/button>/, 'a stateful button: its label is the state');
  assert.match(html, /st-pnote">Turned off in macOS\./);
  assert.match(html, /class="btn sm st-pbtn done" disabled><svg[^]*?<\/svg>Allowed<\/button>/, 'allowed: a done button with a check');
  assert.match(html, /class="st-sw" role="switch" aria-checked="false" aria-label="Open at login" data-act="app:op:permissionAsk:login"/, 'open at login is a switch');
  assert.doesNotMatch(html, /Automation/, 'unneeded permissions are left out');
});


test('capacity with machines: one count for each machine, no separate total, the advice beside This Mac, no repeat of the top bar', () => {
  const cells = { local: [{ run: 'a' }, null, null, null], remote: [null, null], limits: { remote: 2, burst: 5, maxCells: 20 }, burstCells: [] };
  const h = setupHtml({ ...S(), page: 'capacity', cells });
  assert.doesNotMatch(h, /set:slots:/, 'no total to keep equal by hand');
  for (const w of ['local', 'remote', 'burst']) assert.match(h, new RegExp(`set:cells:${w}:\\+1`));
  assert.match(h, /Recommended 5, limited by memory\.[^]*data-act="set:cells:local:=5"/, 'the advice and its button sit in the This Mac tile');
  assert.doesNotMatch(h, /class="cells"|in use"/, 'the top bar shows what is in use, the page does not');
  assert.doesNotMatch(h, /class="st-state/, 'no pill');
});

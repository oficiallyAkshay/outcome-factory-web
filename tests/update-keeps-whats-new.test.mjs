// The restart prompt never hides What's new: while the New version available card (or its page) shows, the update window
// is drawn docked at the top right with no scrim, takes no focus and no keys, so the card stays readable and its keys work.
// The restart prompt offers Always update automatically: the app then restarts with no prompt, and Settings turns it off.
// After a restart the app lowers the kept version to the one that ran before it, so What's new shows the new features once.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readUpdate, updatePlan } from '../web/model/update.js';
import { updateHtml } from '../web/views/update.js';
import { showUpdate } from '../web/ctl/update.js';
import { handleKey } from '../web/ctl/keys.js';
import { setupHtml } from '../web/views/setup.js';
import { S } from '../web/core/store.js';
import { dispatcher } from '../web/core/dispatch.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const posted = [];
beforeEach(() => { posted.length = 0; globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(m) } } }; S.upd = null; S.wn = null; });
const restarting = readUpdate({ phase: 'restarting', version: '0.4.3', seconds: 600, laters: 3 });

test('with What\'s new showing, the update window is docked: no scrim, not modal, so the card stays readable', () => {
  const docked = updateHtml(restarting, undefined, { docked: true });
  assert.doesNotMatch(docked, /scrim/, 'no scrim covers the card');
  assert.match(docked, /^<div class="upd-dock"><div class="dialog upd" role="dialog" aria-modal="false"/);
  assert.match(updateHtml(restarting), /class="scrim upd-scrim"><div class="dialog upd" role="dialog" aria-modal="true"/, 'no What\'s new: the modal as before');
  const css = read('web/app.css');
  const dock = css.match(/\.upd-dock \{([^}]*)\}/)?.[1] ?? '';
  assert.match(dock, /position:fixed/);
  assert.match(dock, /top:/, 'it sits at the top');
  assert.match(dock, /right:/, 'on the right, away from the card at the bottom left');
  assert.doesNotMatch(dock, /bottom:|left:/);
  assert.match(read('web/draw.js'), /updateHtml\(S\.upd, S\.updNotes\?\.lines, \{ docked: !!S\.wn \}\)/, 'the draw docks it whenever What\'s new shows');
});

test('with What\'s new showing, the update window takes no keys: Esc closes What\'s new, not the update', () => {
  S.wn = { plan: { tabs: [] }, open: true, tab: 0 };
  showUpdate({ phase: 'restarting', version: '0.4.3', seconds: 600, laters: 3 });
  handleKey({ key: 'Escape', target: null, preventDefault() {} });
  assert.equal(S.wn, null, 'Esc reached What\'s new');
  assert.equal(S.upd.hidden, false, 'the update window stays');
});

test('the restart prompt offers Always update automatically, and the choice asks the app', () => {
  const acts = updatePlan(restarting, []).acts.map(a => a[1]);
  assert.deepEqual(acts, ['Later', 'Always update automatically', 'Restart now']);
  showUpdate({ phase: 'restarting', version: '0.4.3', seconds: 600, laters: 3 });
  dispatcher.dispatch('click', { target: { closest: () => ({ dataset: { act: 'upd:always' } }) } });
  assert.deepEqual(posted, [{ type: 'app:op', op: 'alwaysUpdate' }]);
  assert.ok(JSON.parse(read('mac/bridge.json')).appOps.includes('alwaysUpdate'), 'the bridge names the op');
  assert.match(read('mac/main.swift'), /case "alwaysUpdate": updater\.always\(\)/, 'the app handles it');
});

test('Settings shows Restart to update without asking, on when Always was picked, and turns it off', () => {
  const html = setupHtml({ stats: {}, config: {}, roles: [], page: 'privacy', app: { version: '0.4.3', updates: true, autoRestart: true, perms: [], notes: [] }, pending: {} });
  assert.match(words(html), /Restart to update without asking/);
  assert.match(html, /data-act="app:set:autoRestart"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-act="app:set:autoRestart"/, 'on');
  const bridge = JSON.parse(read('mac/bridge.json'));
  assert.ok(bridge.appSetKeys.includes('autoRestart') && bridge.macToPage.ofApp.fields.includes('autoRestart'), 'the bridge names the setting');
  const main = read('mac/main.swift');
  assert.match(main, /"autoRestart": Settings\.autoRestart/, 'the app sends it');
  assert.match(main, /"autoRestart": "update\.autoRestart"/, 'the app stores it');
});

test('the app restarts at once when Always is on, and keeps the version that ran so What\'s new shows after the restart', () => {
  const upd = read('mac/update.swift');
  const start = upd.slice(upd.indexOf('private func startCountdown'), upd.indexOf('private func tickCountdown'));
  assert.match(start, /if Settings\.autoRestart \{[^}]*restartNow\(\)/, 'no prompt when Always is on');
  const relaunch = upd.slice(upd.indexOf('private func relaunch'), upd.indexOf('/// Reads a file'));
  assert.match(relaunch, /Settings\.d\.set\(Updater\.current, forKey: "update\.whatsNewFrom"\)/);
  const launch = upd.slice(upd.indexOf('func announceLaunch'), upd.indexOf('/// Called with the engine version'));
  assert.match(launch, /UpdateText\.seenAfterRestart\(/, 'the new app lowers the kept version');
  assert.doesNotMatch(upd, /update\.showDone/, 'no Update installed window over What\'s new after a restart');
});

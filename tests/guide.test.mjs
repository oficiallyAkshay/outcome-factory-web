// The first-run guide in mac/onboarding: its sample stories, the words a person reads, when it shows (once per user),
// what Replay the introduction and --dry-run may touch, and the clock the film runs on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The guide's modules read these browser globals when they load.
globalThis.matchMedia ??= () => ({ matches: false });
globalThis.CSS ??= { supports: () => true };
const { STORIES, ORDER, GROUPS, sampleFor } = await import('../mac/onboarding/stories.js');
const { Clock, Aborted, settleAll } = await import('../mac/onboarding/motion.js');
const { Setup } = await import('../mac/onboarding/setup.js');
const { toolCard } = await import('../mac/onboarding/steps.js');

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const capital = s => /^[A-Z0-9]/.test(s);

test('three sample stories, each whole: a goal, three Done when lines, stages wired in order, learnings, one question', () => {
  assert.deepEqual(ORDER, ['climb', 'app', 'growth']);
  assert.deepEqual(Object.keys(STORIES).sort(), [...ORDER].sort());
  const groups = GROUPS.map(g => g[0]);
  for (const k of ORDER) {
    const s = STORIES[k];
    assert.equal(s.key, k);
    assert.ok(capital(s.goal) && capital(s.chip) && capital(s.pitch), k);
    assert.equal(s.lines.length, 3, k);
    const keys = s.stages.map(st => st.k);
    for (const st of s.stages) for (const d of st.deps) assert.ok(keys.indexOf(d) >= 0 && keys.indexOf(d) < keys.indexOf(st.k), `${k}: ${st.k} after ${d}`);
    for (const l of s.learned) { assert.ok(groups.includes(l.g), l.g); assert.ok(keys.includes(l.from), l.from); }
    assert.ok(keys.includes(s.q.stage) && s.q.choices.length === 2 && s.q.choices[s.q.sug], k);
    assert.ok(s.asks >= 1 && s.hours > 0 && ORDER.includes(s.other) && s.other !== k, k);
  }
});

test('a goal the person wrote plays the closest sample', () => {
  assert.equal(sampleFor('A cookbook app for my family recipes'), 'app');
  assert.equal(sampleFor('Find ten new clients for the studio'), 'growth');
  assert.equal(sampleFor('Write a novel'), 'climb');
});

test('the words on screen, exactly', () => {
  const html = read('mac/onboarding/index.html'), setup = read('mac/onboarding/setup.js'), film = read('mac/onboarding/film.js');
  assert.match(html, /<h1 class="sm-h">That was a sample\. Make it real\.<\/h1>/);
  assert.match(setup, /f\.played \? 'That was a sample\. Make it real\.' : 'Make it real\.'/, 'no sample played before a Skip from the opening');
  assert.match(html, /Start an outcome<br>whenever you're ready\./);
  assert.match(html, /Open Outcome Factory <kbd>↵<\/kbd>/);
  assert.match(setup, /lede: 'Say what done looks like\.' \}/);
  assert.doesNotMatch(setup, /Then close the app/);
  assert.match(film, /'Here is one that ran\.'\);/, 'no bare chip label under a typed goal');
  assert.match(film, /'Your turn\. Press 1 or 2\.', 'turn'/);
  for (const k of ORDER) assert.match(html, new RegExp(`data-story="${k}">${STORIES[k].chip}<`), `chip ${k}`);
});

test('Linear connected with no team is a real state: the team list and no waiting ring', () => {
  const c = toolCard('linear', { ok: true, name: 'Ada', teams: [{ key: 'ENG', name: 'Engineering' }] });
  assert.equal(c.pick, true);
  assert.match(c.line, /^Connected as Ada\. Pick a team for its tickets\.$/);
  assert.match(toolCard('linear', { ok: true, teams: [] }).line, /no teams yet/);
  assert.match(read('mac/onboarding/setup.js'), /folded \|\| c\.pick \? '<span class="su-mks"><\/span>' : mk\(c\.state\)/);
});

test('the guide shows once per user: until it is finished, or when asked for', () => {
  const main = read('mac/main.swift'), onb = read('mac/onboarding.swift');
  assert.match(main, /else if !Settings\.onboarded \|\| ProcessInfo\.processInfo\.arguments\.contains\("--onboarding"\) \{ onboarding\.open\(\) \}/);
  const finish = onb.slice(onb.indexOf('case "finish":', onb.indexOf('func handle(')));
  assert.match(finish.slice(0, 300), /Settings\.d\.set\(true, forKey: "onboarded"\)/, 'finishing the guide is what sets the flag');
});

test('Replay the introduction: the film, then the last screen; no setup step and the flag left as it is', () => {
  const onb = read('mac/onboarding.swift'), page = read('mac/onboarding/onboarding.js'), setup = read('mac/onboarding/setup.js'), settings = read('mac/settings.swift');
  assert.match(settings, /Replay the introduction/);
  assert.match(read('mac/main.swift'), /settings\.onReplay = \{ \[weak self\] in self\?\.onboarding\.open\(replay: true\) \}/);
  const fin = onb.slice(onb.indexOf('case "finish":', onb.indexOf('func handle(')));
  const replayAt = fin.indexOf('a["replay"] as? Bool == true'), flagAt = fin.indexOf('onboarded');
  assert.ok(replayAt >= 0 && replayAt < flagAt, 'a replay returns before the onboarded flag is written');
  assert.match(page, /if \(!replay\) setup\.boot\(\);/);
  assert.match(page, /if \(replay\) \{[\s\S]{0,400}?dom\.pin\.hidden = true; film\.cap\.hide[\s\S]{0,200}?return setup\.close\(null\);/);
  assert.match(setup, /if \(this\.replay\) return this\.call\('finish', \{ replay: true \}\);/);
});

test('--dry-run: every op that changes the Mac, the settings or the engine is only logged, and finish leaves the flag', () => {
  const onb = read('mac/onboarding.swift');
  const ops = onb.match(/static let dryOps: Set<String> = \[([^\]]+)\]/)[1].match(/"(\w+)"/g).map(s => s.slice(1, -1));
  for (const op of ['optins', 'permissionAsk', 'permissionFix', 'goal', 'post', 'seen', 'setRepos', 'setTeam', 'linearPaste', 'cloneRepo', 'importSetup',
    'engineInstall', 'githubInstall', 'githubLogin', 'claudeInstall', 'claudeLogin', 'finish']) assert.ok(ops.includes(op), op);
  const dry = onb.slice(onb.indexOf('func dry('), onb.indexOf('func handle('));
  assert.match(dry, /case "finish": close\(\); app\?\.showWindow\(\); return \[:\]/);
  assert.doesNotMatch(dry, /onboarded = true/);
  for (const flag of ['--keep-running', '--auto-goal', '--replay']) assert.match(onb + read('mac/main.swift'), new RegExp(flag));
  assert.match(onb, /if Self\.dryRun && Self\.keepRunning/);
  assert.match(read('mac/main.swift'), /Onboarding\.dryRun && ProcessInfo\.processInfo\.arguments\.contains\("--replay"\)/);
});

test('Confirm asks for the login item only when Start at login is on', async () => {
  const run = async runs => {
    const calls = [];
    const s = Object.create(Setup.prototype);
    s.S = { runs, perms: [{ id: 'notifications', state: 'todo' }, { id: 'login', state: 'off' }] };
    s.draw = () => {}; s.call = async (op, args) => { calls.push([op, args?.id ?? '']); return {}; };
    await s.confirm();
    return calls;
  };
  assert.deepEqual(await run({ metrics: true, updates: true, notify: true, login: true }), [['optins', ''], ['permissionAsk', 'notifications'], ['permissionAsk', 'login']]);
  assert.deepEqual(await run({ metrics: false, updates: false, notify: true, login: false }), [['optins', ''], ['permissionAsk', 'notifications']]);
});

// A fake animation whose finished never settles: what a window behind others gives (no frames are drawn).
const frozen = () => {
  const style = {};
  const el = { style, animate: (frames, o) => { const a = { frames, o, playbackRate: 1, finished: new Promise(() => {}), finish() { a.done = true; }, commitStyles() {}, cancel() {} }; el.last = a; return a; } };
  return el;
};

test('the clock keeps to real time when no frame comes, and keeps the end state', async () => {
  const c = new Clock(), el = frozen();
  const t0 = Date.now();
  await c.anim(el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 60 });
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(el.style.opacity, '1');
  assert.equal(el.style.transform, 'none');
});

test('Skip settles whatever is waiting, with Aborted', async () => {
  const c = new Clock(), el = frozen();
  const p = c.anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 60000 });
  const w = c.wait(60000);
  c.abort();
  await assert.rejects(p, Aborted);
  await assert.rejects(w, Aborted);
});

test('Return speeds up a move already under way', async () => {
  const c = new Clock(), el = frozen();
  const t0 = Date.now();
  const p = c.anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 1200 });
  c.rush(true);
  await p;
  assert.ok(Date.now() - t0 < 600, `${Date.now() - t0} ms`);
});

test('after a Skip, endless animations are cancelled, not finished (finish throws on them)', () => {
  const made = [];
  const anim = end => { const a = { effect: { getComputedTiming: () => ({ endTime: end }) }, finish() { if (end === Infinity) throw new Error('InvalidStateError'); a.f = true; }, cancel() { a.c = true; } }; made.push(a); return a; };
  settleAll({ getAnimations: () => [anim(500), anim(Infinity)] });
  assert.equal(made[0].f, true);
  assert.equal(made[1].c, true);
});

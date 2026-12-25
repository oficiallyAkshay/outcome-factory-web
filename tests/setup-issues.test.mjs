// GitHub Issues in the setup guide: its own optional card on Connect your tools, under Linear (the look:
// the picked setup design, option B). Connect reads the private repositories, a pick makes the for-of
// label there and writes the tracker settings, and Linear then says it is off.
// The page code runs here with a few browser parts stood in; the bridge is a recording fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.CSS = { supports: () => false };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.document = { getElementById: () => null, addEventListener() {} };
globalThis.addEventListener = () => {};
const { Setup } = await import('../mac/onboarding/setup.js');
const { issuesCard, issuesSettled, friendlyChecks, ISSUES_LABEL } = await import('../mac/onboarding/steps.js');
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// Invented repositories: two private, one public. The answer shape is the app's `repos` op.
const REPOS = { repos: ['sample-user/habit-app', 'sample-user/team-site', 'sample-user/open-lib'], private: ['sample-user/habit-app', 'sample-user/team-site'], current: [] };
const make = (answers = {}) => {
  const calls = [];
  const s = new Setup(async (op, args) => { calls.push([op, args]); const a = answers[op]; return typeof a === 'function' ? a(args) : a ?? {}; }, {});
  s.on = true; s.draw = () => {}; s.S.i = 0; s.S.prep = { ok: true }; // Connect your tools, the first step
  s.S.tools = { github: { ok: true, who: 'sample-user' }, claude: { ok: true }, linear: { ok: false, error: 'No key yet' } };
  return { s, calls };
};
const press = (s, act) => s.click({ target: { closest: sel => sel === '[data-act]' ? { dataset: { act }, disabled: false, getAttribute: () => null } : null } });
const pick = (s, repo) => s.change({ target: { dataset: { issuesPick: repo } } });
const card = s => s.issuesRow(true);

test('the card says one thing in each state, in the order of the approved study', () => {
  const priv = REPOS.private;
  assert.equal(issuesCard({}, true).line, 'Use it if your tickets are issues on a private repository.');
  assert.deepEqual(issuesCard({}, true).acts, [{ act: 'issues-open', label: 'Connect' }]);
  assert.equal(issuesCard({ open: true }, false).line, 'Uses your GitHub sign-in. Sign in to GitHub first.');
  assert.equal(issuesCard({ open: true, loading: true }, true).state, 'busy', 'reading the list has its own state');
  assert.equal(issuesCard({ open: true, readErr: 'HTTP 502.' }, true).line, 'Could not read your repositories: HTTP 502.');
  assert.equal(issuesCard({ open: true, priv: [] }, true).line, 'This GitHub account has no private repositories.');
  assert.deepEqual(issuesCard({ open: true, priv: [] }, true).acts, [{ act: 'issues-load', label: 'Check again' }]);
  const p = issuesCard({ open: true, priv }, true);
  assert.equal(p.line, 'Pick one private repository. Its labeled issues become tickets.');
  assert.deepEqual(p.pick, { repos: priv, on: null, held: false });
  const b = issuesCard({ open: true, priv, pick: priv[0], busy: true }, true);
  assert.equal(b.state, 'busy'); assert.equal(b.line, 'Making the label for-of on habit-app…'); assert.equal(b.pick.held, true);
  const f = issuesCard({ open: true, priv, pick: priv[1], err: 'Could not make the label on team-site: HTTP 403.' }, true);
  assert.equal(f.state, 'todo'); assert.equal(f.more, 'Pick another one.'); assert.deepEqual(f.acts, [{ act: 'issues-retry', label: 'Try again' }]);
  const d = issuesCard({ open: true, priv, repo: priv[0] }, true);
  assert.equal(d.state, 'ok'); assert.equal(d.line, 'Issues on habit-app labeled for-of become tickets.'); assert.deepEqual(d.acts, [{ act: 'issues-change', label: 'Change' }]);
  assert.deepEqual(issuesCard({ open: true, priv, repo: priv[0], changing: true, pick: priv[0] }, true).acts, [{ act: 'issues-off', label: 'Turn off' }], 'Change offers a way back to the board on this Mac');
});

test('Continue waits only while GitHub Issues was started and is not ready', () => {
  assert.equal(issuesSettled({}), true);
  assert.equal(issuesSettled({ open: true, priv: [] }), false);
  assert.equal(issuesSettled({ open: true, repo: 'a/b' }), true);
  assert.equal(issuesSettled({ open: true, repo: 'a/b', changing: true }), false);
  assert.equal(issuesSettled({ repo: 'a/b', busy: true }), false);
});

test('Connect reads the private ones, a pick makes the label, and Linear then says it is off', async () => {
  const { s, calls } = make({ repos: REPOS, setIssues: {} });
  assert.match(s.connect(), /aria-label="GitHub Issues"[\s\S]*Use it if your tickets are issues on a private repository\./);
  assert.ok(s.connect().indexOf('aria-label="GitHub Issues"') > s.connect().indexOf('aria-label="Linear"'), 'under Linear');
  await press(s, 'issues-open');
  assert.deepEqual(calls.map(c => c[0]), ['repos']);
  assert.equal(s.canGo(), false, 'started and not ready: Continue waits');
  assert.match(s.why(), /Finish GitHub Issues/);
  const list = card(s);
  assert.match(list, /role="radiogroup" aria-label="Private repository"/);
  assert.match(list, /data-issues-pick="sample-user\/habit-app"/); assert.doesNotMatch(list, /open-lib/, 'a public repository is not offered');
  await pick(s, 'sample-user/habit-app');
  assert.deepEqual(calls.at(-1), ['setIssues', { repo: 'sample-user/habit-app' }]);
  assert.match(card(s), /Issues on habit-app labeled <span class="su-lab">for-of<\/span> become tickets\./);
  assert.match(s.connect(), /Off\. Tickets come from GitHub Issues\./);
  assert.equal(s.canGo(), true);
});

test('a refused label keeps it off, says why on the card, and Try again asks once more', async () => {
  const { s, calls } = make({ repos: REPOS, setIssues: { error: 'Could not make the label on team-site: HTTP 403.' } });
  await press(s, 'issues-open'); await pick(s, 'sample-user/team-site');
  assert.equal(s.S.issues.repo ?? null, null);
  assert.match(card(s), /<span class="su-bad">Could not make the label on team-site: HTTP 403\.<\/span> Pick another one\./);
  assert.doesNotMatch(s.connect(), /Off\. Tickets come from GitHub Issues/);
  await press(s, 'issues-retry');
  assert.deepEqual(calls.filter(c => c[0] === 'setIssues').map(c => c[1].repo), ['sample-user/team-site', 'sample-user/team-site']);
});

test('settings that already use GitHub Issues open with the card done; Change, then Turn off, puts the tickets back on this Mac', async () => {
  const { s, calls } = make({ github: { ok: true, who: 'sample-user' }, repos: { ...REPOS, issues: 'sample-user/habit-app' }, setIssues: {} });
  s.S.tools.github = null; // the first read of GitHub
  await s.readNow('github', false, () => false);
  for (let i = 0; i < 5 && !s.S.issues.repo; i++) await new Promise(r => setTimeout(r, 0));
  assert.match(card(s), /Issues on habit-app labeled/);
  await press(s, 'issues-change');
  assert.match(card(s), /data-issues-pick="sample-user\/habit-app" checked/);
  await press(s, 'issues-off');
  assert.deepEqual(calls.at(-1), ['setIssues', { repo: '' }]);
  assert.match(card(s), /Use it if your tickets are issues on a private repository\./);
});

test('signed out, Connect waits for GitHub; signing in then reads the private repositories once', async () => {
  const { s, calls } = make({ repos: REPOS, github: { ok: true, who: 'sample-user' } });
  s.S.tools.github = { ok: false };
  await press(s, 'issues-open');
  assert.deepEqual(calls.filter(c => c[0] === 'repos'), [], 'no read while signed out: it would fail');
  assert.match(s.issuesRow(false), /Uses your GitHub sign-in/);
  s.S.tools.github = { ok: false };
  await s.readNow('github', false, () => false);
  for (let i = 0; i < 5 && !s.S.issues.priv; i++) await new Promise(r => setTimeout(r, 0));
  assert.equal(calls.filter(c => c[0] === 'repos').length, 1);
  assert.match(s.issuesRow(true), /data-issues-pick="sample-user\/habit-app"/);
  await s.readNow('github', false, () => false);
  assert.equal(calls.filter(c => c[0] === 'repos').length, 1, 'a later read of a signed-in GitHub does not read again');
});

test('the repository step comes with the GitHub Issues repository ticked', async () => {
  const { s } = make({ repos: REPOS, setIssues: {}, permissions: { items: [] }, findClone: {} });
  s.S.issues = { repo: 'sample-user/habit-app', priv: REPOS.private };
  await s.loadRepos();
  assert.deepEqual(s.S.project.checked, ['sample-user/habit-app']);
  assert.doesNotMatch(s.project(), /role="switch"/, 'no switch on this step any more');
});

test('a missing GitHub token reads as GitHub, not Linear', () => {
  const [c] = friendlyChecks([{ ok: false, name: 'tracker key', detail: 'GITHUB_TOKEN not found', fix: 'export GITHUB_TOKEN' }]);
  assert.match(c.detail, /GitHub Issues/); assert.match(c.fix, /Sign in to GitHub/);
  assert.match(friendlyChecks([{ ok: false, name: 'tracker key', detail: 'LINEAR_API_KEY not found' }])[0].detail, /Linear/);
});

test('the app makes the label, then writes the tracker, then restarts the engine', () => {
  const onb = read('mac/onboarding.swift'), main = read('mac/main.swift'), core = read('mac/core.swift');
  const at = onb.indexOf('case "setIssues":'), op = onb.slice(at, onb.indexOf('case "goal":', at));
  const label = op.indexOf('IssuesSetup.labelArgs(repo)'), write = op.indexOf('patch("adapters.tracker", IssuesSetup.tracker(repo))'), restart = op.lastIndexOf('e.restart');
  assert.ok(label > 0 && write > label && restart > write, 'label, then settings, then a restart');
  assert.match(op, /if l\.code != 0 \{ return \["error"/, 'a refused label writes nothing');
  assert.match(onb.match(/static let dryOps: Set<String> = \[([^\]]+)\]/)[1], /"setIssues"/, 'a dry run only logs it');
  assert.match(core, /isPrivate/, 'the repository list says which ones are private');
  assert.match(onb.slice(onb.indexOf('case "repos":'), onb.indexOf('case "setRepos"')), /if r\.code != 0 \{[^}]*out\["error"\]/, 'a failed list read is said, never an empty account');
  assert.doesNotMatch(main + onb, /gh auth token|GITHUB_TOKEN=/, 'no token from the app: the engine reads the gh sign-in itself');
  assert.match(core, /"--force"/, 'making the label again is harmless');
});

test('the page and the app name the same label', () => {
  assert.equal(read('mac/core.swift').match(/enum IssuesSetup \{\s*static let label = "([^"]+)"/)[1], ISSUES_LABEL);
});

test('the repository list reads each organization, and Turn off puts back the tracker it replaced', () => {
  const onb = read('mac/onboarding.swift');
  const repos = onb.slice(onb.indexOf('case "repos":'), onb.indexOf('case "findClone"'));
  assert.match(repos, /IssuesSetup\.orgsArgs/); assert.match(repos, /IssuesSetup\.listArgs\(org\)/);
  const at = onb.indexOf('case "setIssues":'), op = onb.slice(at, onb.indexOf('case "goal":', at));
  assert.match(op, /IssuesSetup\.restored\(Self\.keptTracker\(\)\)/, 'Turn off writes the kept block back');
  assert.ok(op.indexOf('IssuesSetup.toKeep(config())') < op.indexOf('IssuesSetup.tracker(repo)'), 'the block is kept before it is replaced');
  assert.match(onb, /case "setTeam": return await setTeam\(/, 'a team goes through the GitHub Issues check');
  assert.doesNotMatch(onb, /patch\("adapters\.tracker\.team", only\)/, 'the one-team shortcut too');
});

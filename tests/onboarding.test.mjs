import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, TOOLS, ALL_TOOLS, OPTIONAL_TOOLS, toolCard, allConnected, claudeSignedIn, CLAUDE_HOW, BILLING_URL, githubCode, repoFromRemote, checkName, friendlyChecks, CHOICES, defaultChoices, FIRST_OUTCOMES, railMark, esc, repoChoices, preChecked, filterRepos, repoEntries, reposReady, goalText, readiness } from '../mac/onboarding/steps.js';
import { filingPlan } from '../web/model/tickets.js';
import { doneWhen } from '../web/model/outcomes.js';

// Every word a person reads starts with a capital: no all-lower-case titles, names or lines.
const capital = s => /^[A-Z0-9]/.test(s);

test('five steps, each titled in sentence case', () => {
  assert.deepEqual(STEPS.map(s => s.id), ['welcome', 'connect', 'project', 'choices', 'first']);
  for (const s of STEPS) assert.ok(capital(s.title), s.title);
});

test('every tool card, in every state, reads in sentence case and offers one next action when it needs you', () => {
  const reads = [null, { busy: 'Installing…' }, {}, { ok: true }, { ok: true, name: 'Ada', teams: [{ key: 'ENG', name: 'Engineering' }] }, { ok: true, team: 'ENG', teamName: 'Engineering' },
    { missing: true }, { missing: true, brew: true }, { code: 'ABCD-1234' }, { waiting: true }, { node: true }, { node: true, cli: true }, { node: true, cli: true, config: true }, { error: 'Linear did not accept this key.' },
    { old: true }, { ok: false, checking: true }, { ok: true, how: 'an API key' }, { error: 'Claude did not answer: Invalid key' }];
  for (const t of ALL_TOOLS) for (const r of reads) {
    const c = toolCard(t, r);
    assert.ok(capital(c.name) && capital(c.why) && capital(c.line), `${t} ${JSON.stringify(r)}: ${c.line}`);
    for (const h of c.help ?? []) assert.ok(capital(h), h);
    if (c.action) assert.ok(capital(c.action.label), c.action.label);
    if (c.state === 'todo' && !c.teams) assert.ok(c.action, `${t} needs a button when it needs you: ${JSON.stringify(r)}`);
  }
});

test('Outcome Factory gets ready with no card: busy, then ready, or one Try again', () => {
  assert.equal(readiness(null).state, 'busy');
  assert.equal(readiness({ ok: true }).state, 'ok');
  const bad = readiness({ error: 'No network.' });
  assert.equal(bad.action.label, 'Try again');
  assert.match(bad.line, /No network\./);
  for (const r of [null, { ok: true }, { error: 'x' }]) assert.doesNotMatch(readiness(r).line, /engine/i);
  assert.ok(!TOOLS.includes('engine'));
});

test('Linear: open the key page, then paste; then the team', () => {
  const c = toolCard('linear', {});
  assert.equal(c.action.url, 'https://linear.app/settings/account/security');
  assert.equal(c.second.act, 'linear-paste');
  assert.equal(c.help.length, 3);
  assert.equal(toolCard('linear', { ok: true, teams: [{ key: 'A', name: 'A' }] }).teams.length, 1);
  assert.equal(toolCard('linear', { ok: true, team: 'A' }).state, 'ok');
  assert.match(toolCard('linear', { error: 'Linear did not accept this key.' }).line, /did not accept/);
});

test('GitHub: install with brew when there is brew, else the download page; sign in shows the code', () => {
  assert.equal(toolCard('github', { missing: true, brew: true }).action.act, 'github-install');
  assert.equal(toolCard('github', { missing: true }).action.url, 'https://cli.github.com');
  assert.equal(toolCard('github', {}).action.act, 'github-login');
  assert.match(toolCard('github', { code: 'ABCD-1234' }).line, /ABCD-1234/);
  assert.equal(githubCode('! First copy your one-time code: 1A2B-3C4D\nPress Enter'), '1A2B-3C4D');
  assert.equal(githubCode('nothing'), null);
});

test('Claude: signed in reads the JSON status', () => {
  assert.deepEqual(claudeSignedIn('{"loggedIn":true,"authMethod":"claude.ai"}'), { ok: true, how: 'your Claude account' });
  assert.equal(claudeSignedIn('{"loggedIn":false}').ok, false);
  assert.equal(claudeSignedIn('Not logged in').ok, false);
  assert.equal(toolCard('claude', { waiting: true }).state, 'busy');
});

test('Claude card: every state names one way forward and says it plainly', () => {
  const ok = toolCard('claude', { ok: true, how: 'your Claude account' });
  assert.deepEqual([ok.state, ok.line, ok.action], ['ok', 'Signed in with your Claude account.', undefined]);
  assert.equal(toolCard('claude', { ok: true }).line, 'Signed in.');
  for (const how of ['an API key', 'a Claude token', 'your cloud account', 'claude-swap', 'an Anthropic Console key']) assert.equal(toolCard('claude', { ok: true, how }).line, `Signed in with ${how}.`);
  const missing = toolCard('claude', { missing: true });
  assert.deepEqual([missing.state, missing.line, missing.action], ['todo', 'Not installed yet.', { act: 'claude-install', label: 'Install Claude Code' }]);
  const old = toolCard('claude', { old: true });
  assert.deepEqual([old.state, old.line, old.action, old.second], ['todo', 'Claude Code needs an update.', { act: 'claude-update', label: 'Update Claude Code' }, { act: 'claude-install', label: 'Install Claude Code' }]);
  const out = toolCard('claude', { ok: false });
  assert.deepEqual([out.state, out.line, out.action, out.second], ['todo', 'Not signed in yet.', { act: 'claude-login', label: 'Sign in to Claude' }, { act: 'claude-paste', label: 'Paste a key' }]);
  assert.equal(out.help.length, 3);
  assert.match(out.help.join(' '), /Anthropic Console/); assert.match(out.help.join(' '), /setup-token/); assert.match(out.help.join(' '), /Keychain, not a file/);
  const err = toolCard('claude', { error: 'Claude did not accept it.' });
  assert.deepEqual([err.state, err.line, err.action.act, err.second.act], ['todo', 'Claude did not accept it.', 'claude-login', 'claude-paste']);
  const wait = toolCard('claude', { waiting: true });
  assert.deepEqual([wait.state, wait.line, wait.action], ['busy', 'Finish signing in, in your browser.', { act: 'claude-login', label: 'Try again' }]);
  const link = toolCard('claude', { waiting: true, url: 'https://claude.ai/oauth/x' });
  assert.deepEqual([link.action, link.second], [{ act: 'open', url: 'https://claude.ai/oauth/x', label: 'Open the sign-in page' }, { act: 'claude-login', label: 'Try again' }]);
  assert.deepEqual([toolCard('claude', { later: true }).state, toolCard('claude', { later: true }).line, toolCard('claude', { later: true }).action], ['busy', 'Will check when Outcome Factory is ready.', undefined]);
  assert.deepEqual([toolCard('claude', { checking: true }).state, toolCard('claude', { checking: true }).line], ['busy', 'Checking that Claude answers…']);
  assert.equal(toolCard('claude', { busy: 'Installing Claude Code…' }).line, 'Installing Claude Code…');
  assert.equal(toolCard('claude', null).state, 'checking');
});

test('Claude card: a failed action keeps its words on a card that still leads forward', () => {
  assert.deepEqual(toolCard('claude', { missing: true, error: 'The install did not finish. No space left.' }).action.act, 'claude-install');
  assert.match(toolCard('claude', { missing: true, error: 'The install did not finish. No space left.' }).line, /No space left/);
  assert.equal(toolCard('claude', { old: true, error: 'The update did not finish.' }).action.act, 'claude-update');
  // a sign-in that ended badly leaves the waiting state, even when the page still holds `waiting` from before
  const c = toolCard('claude', { waiting: true, error: 'error: unknown command auth' });
  assert.equal(c.state, 'todo'); assert.equal(c.action.act, 'claude-login');
});

test('Claude card: every read the app can return is installed, updated, signed in, asked for a key, or checking; never a wait with no end', () => {
  const flags = [true, false, undefined], ACTS = ['claude-install', 'claude-update', 'claude-login', 'claude-paste', 'claude-recheck', 'open'];
  let n = 0;
  for (const ok of flags) for (const checking of flags) for (const missing of flags) for (const old of flags) for (const waiting of flags) for (const later of flags)
    for (const error of [undefined, 'It failed.']) for (const kind of [undefined, 'auth', 'credit', 'model', 'other']) for (const url of [undefined, 'https://claude.ai/x']) {
      const r = { ok, checking, missing, old, waiting, later, error, kind, url, how: 'an API key' }, c = toolCard('claude', r);
      n++;
      const acts = [c.action?.act, c.second?.act].filter(Boolean), at = JSON.stringify(r);
      if (c.state === 'ok') { assert.ok(ok && !checking, at); assert.deepEqual(acts, []); continue; }
      if (c.state === 'busy') {
        if (checking || (later && !ok && !missing && !old && !error)) { assert.deepEqual(acts, [], at); continue; } // a check and the engine's start end by themselves
        assert.ok(waiting && !ok && !missing && !old && !error, `a busy card is a check or a sign-in under way: ${at}`);
        assert.ok(acts.includes('claude-login'), `a sign-in under way can be started again: ${at}`); continue;
      }
      assert.equal(c.state, 'todo', at);
      assert.ok(acts.length >= 1 && acts.every(a => ACTS.includes(a)), at);
      if (missing) assert.equal(acts[0], 'claude-install', at);
      else if (old) assert.deepEqual(acts, ['claude-update', 'claude-install'], at);
      else if (error && kind === 'credit') assert.deepEqual(acts, ['open', 'claude-login'], at);
      else if (error && (kind === 'model' || kind === 'other')) assert.deepEqual(acts, ['claude-recheck'], at);
      else assert.deepEqual(acts, ['claude-login', 'claude-paste'], at);
    }
  assert.equal(n, 3 ** 6 * 2 * 5 * 2);
});

test('Claude card: a failed check offers sign-in only when signing in is the fix', () => {
  const auth = toolCard('claude', { error: 'Claude did not answer: Invalid API key', kind: 'auth' });
  assert.deepEqual([auth.action.act, auth.second.act], ['claude-login', 'claude-paste']);
  const credit = toolCard('claude', { error: 'Claude did not answer: Your credit balance is too low', kind: 'credit' });
  assert.equal(credit.line, 'Add credit to your Anthropic account, or sign in with your Claude plan.');
  assert.deepEqual(credit.action, { act: 'open', url: BILLING_URL, label: 'Open billing' });
  assert.equal(BILLING_URL, 'https://console.anthropic.com/settings/billing');
  assert.deepEqual(credit.second, { act: 'claude-login', label: 'Sign in to Claude' });
  const model = toolCard('claude', { error: 'Claude did not answer: model not found', kind: 'model', fix: 'Pick another model.' });
  assert.equal(model.line, 'Claude did not answer: model not found Pick another model.');
  assert.deepEqual([model.action, model.second], [{ act: 'claude-recheck', label: 'Check again' }, undefined]);
  assert.equal(toolCard('claude', { error: 'Claude did not answer in time.', kind: 'other' }).action.act, 'claude-recheck');
  assert.equal(toolCard('claude', { error: 'Sign-in ended before it finished.' }).action.act, 'claude-login'); // no kind: a sign-in problem
});

test('Claude card: an install that failed points at the instructions, beside Install', () => {
  const c = toolCard('claude', { missing: true, error: 'The install did not finish. No space left.', docs: 'https://docs.claude.com/en/docs/claude-code/setup' });
  assert.equal(c.action.act, 'claude-install');
  assert.deepEqual(c.second, { act: 'open', url: 'https://docs.claude.com/en/docs/claude-code/setup', label: 'Open install instructions' });
  assert.equal(toolCard('claude', { missing: true }).second, undefined);
});

test('Claude: every way of signing in reads in plain words', () => {
  for (const [m, how] of Object.entries({ 'claude.ai': 'your Claude account', console: 'an Anthropic Console key', api_key: 'an API key', oauth_token: 'a Claude token', third_party: 'your cloud account', cswap: 'claude-swap' })) {
    assert.deepEqual(claudeSignedIn(JSON.stringify({ loggedIn: true, authMethod: m })), { ok: true, how }, m);
    assert.equal(CLAUDE_HOW[m], how);
  }
  assert.deepEqual(claudeSignedIn('{"loggedIn":true,"authMethod":"something-new"}'), { ok: true, how: null });
  assert.deepEqual(claudeSignedIn('{"loggedIn":false,"authMethod":"none"}'), { ok: false, how: null });
});

test('the doctor names the Claude sign-in check in plain words', () => {
  assert.equal(checkName('agent login'), 'Claude sign-in');
  const [l] = friendlyChecks([{ name: 'agent login', ok: false, detail: 'auth: none', fix: 'claude auth login' }]);
  assert.deepEqual([l.name, l.detail, l.fix], ['Claude sign-in', 'Claude is not signed in.', 'Go back to Connect your tools and press Sign in to Claude.']);
  assert.equal(friendlyChecks([{ name: 'agent login', ok: true, detail: 'claude.ai' }])[0].detail, 'claude.ai');
});

test('Continue on Connect needs the required cards green, and never waits for Linear', () => {
  assert.deepEqual(TOOLS, ['github', 'claude']);
  assert.deepEqual(OPTIONAL_TOOLS, ['linear']);
  const ok = Object.fromEntries(TOOLS.map(t => [t, { state: 'ok' }]));
  assert.ok(allConnected(ok));
  assert.ok(allConnected({ ...ok, linear: { state: 'todo' } }));
  assert.ok(!allConnected({ ...ok, github: { state: 'todo' } }));
});

test('the project list ticks what the settings hold, most recent first, and the search narrows it', () => {
  const current = [{ repo: 'me/old', path: '/a/old' }, { repo: 'me/web', path: '/a/web' }];
  assert.deepEqual(preChecked(current), ['me/old', 'me/web']);
  assert.deepEqual(repoChoices(['me/web', 'me/api'], current), ['me/old', 'me/web', 'me/api']);
  assert.deepEqual(repoChoices(['Me/Web'], [{ repo: 'me/web' }]), ['Me/Web']);
  assert.deepEqual(filterRepos(['me/web', 'me/api', 'org/web-kit'], 'web me'), ['me/web']);
  assert.deepEqual(filterRepos(['me/web'], ''), ['me/web']);
  assert.ok(reposReady(['a/b'], { 'a/b': '/x' }));
  assert.ok(!reposReady(['a/b'], {}));
  assert.ok(!reposReady([], { 'a/b': '/x' }));
});

test('settings names are the folder names, made unique with -2 and -3', () => {
  const rows = repoEntries([{ repo: 'a/app', path: '/x/app' }, { repo: 'b/app', path: '/y/app/' }, { repo: 'c/app', path: '/z/app' }, { repo: 'a/web', path: '/x/site' }]);
  assert.deepEqual(rows.map(r => r.name), ['app', 'app-2', 'app-3', 'site']);
  assert.equal(rows[1].repo, 'b/app');
});

test('the goal text is a title line, a blank line, then the Done when checklist', () => {
  assert.equal(goalText(' Ship it ', ['One', ' ', 'Two']), 'Ship it\n\nDone when\n- [ ] One\n- [ ] Two');
  assert.match(goalText('Keep it green', ['Passes'], true), /^Keep it green\n\nOngoing: yes\nKept true when\n- \[ \] Passes$/);
  for (const o of FIRST_OUTCOMES) assert.equal(doneWhen(goalText(o.title, o.lines, !!o.ongoing)).length, o.lines.length, o.title);
});

test('the engine check names read as words', () => {
  assert.equal(checkName('gh auth'), 'GitHub sign-in');
  assert.equal(checkName('tracker key'), 'Linear key');
  assert.equal(checkName('something new'), 'Something new');
  assert.deepEqual(friendlyChecks([{ name: 'port', ok: true }]), [{ name: 'Port', ok: true }]);
  const [k] = friendlyChecks([{ name: 'tracker key', ok: false, detail: 'LINEAR_API_KEY not found', fix: 'export LINEAR_API_KEY' }]);
  assert.equal(k.detail, 'Linear is not connected yet.');
  assert.match(k.fix, /Paste key/);
  assert.doesNotMatch(k.detail + k.fix, /LINEAR_API_KEY|export/);
});

test('repository from a git remote', () => {
  assert.equal(repoFromRemote(['git', 'github.com:o/n.git'].join('@')), 'o/n'); // the ssh form
  assert.equal(repoFromRemote('https://github.com/o/n'), 'o/n');
  assert.equal(repoFromRemote('https://gitlab.com/o/n'), null);
});

test('both opt-ins are recommended and pre-selected', () => {
  assert.deepEqual(defaultChoices(), { metrics: true, updates: true });
  for (const c of CHOICES) assert.ok(c.recommended && capital(c.title) && capital(c.text));
  assert.match(CHOICES[0].text, /Never ticket text/);
});

test('each first outcome becomes an outcome the app reads, with its Done when lines', () => {
  assert.ok(FIRST_OUTCOMES.length >= 3);
  for (const o of FIRST_OUTCOMES) {
    assert.ok(capital(o.title) && capital(o.why) && o.lines.every(capital), o.title);
    const { outcome } = filingPlan({ title: o.title, lines: o.lines, ongoing: !!o.ongoing, limits: [], plan: [] });
    assert.equal(outcome.lines.length, o.lines.length, o.title);
  }
});

test('rail marks and escaping', () => {
  assert.equal(railMark('connect', { current: 'connect', done: [] }), 'now');
  assert.equal(railMark('welcome', { current: 'connect', done: ['welcome'] }), 'done');
  assert.equal(railMark('first', { current: 'connect', done: [] }), 'todo');
  assert.equal(esc('<a "b">&'), '&lt;a &quot;b&quot;&gt;&amp;');
});

test('the app says it is an alpha on the first screen and in About', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../mac/onboarding/onboarding.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(page, /Alpha\. Some parts are not finished\./);
  assert.match(app, /Alpha\. Some parts are not finished\./);
});

test('the Mac problem screens use the app background and greys, a 22 px title and the still brand mark; Starting keeps the pulsing key', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  const token = n => css.match(new RegExp(`--${n}:(#[0-9A-Fa-f]{6})`))[1];
  assert.match(app, new RegExp(`html\\{background:${token('win')};color:${token('muted')};`));
  assert.match(app, new RegExp(`h1\\{font-size:22px;font-weight:600;color:${token('text')};`));
  assert.match(app, /\.ofmark\.still \.key\{animation:none\}/);
  assert.match(app, /\\\(Mark\.svg\(cls: starting \? "" : "still"\)\)/);
  assert.doesNotMatch(app, /markSVG|#202124;color/);
});

test('the Starting screen, the guide and the checking badge draw the one brand mark; only its amber key moves', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(app, /\.ofmark \.key\{fill:#E0A458;animation:t 1\.6s ease-in-out infinite\}/, 'the key pulses, the blocks never move');
  assert.match(app, /prefers-reduced-motion:reduce\)\{\.p i,\.ofmark \.key\{animation:none\}/, 'reduced motion: the still mark');
  const stage = readFileSync(new URL('../mac/onboarding/stage.js', import.meta.url), 'utf8');
  assert.match(stage, /svg\.innerHTML = markInner\(\)/, 'the badge draws the shared mark');
  const css = readFileSync(new URL('../mac/onboarding/onboarding.css', import.meta.url), 'utf8');
  assert.match(css, /#viewport \.oc-badge \.ofmark \.key \{ animation:mk-key 1\.6s ease-in-out infinite \}/);
  assert.match(css.slice(css.indexOf('@media (prefers-reduced-motion:reduce) {\n  #open')), /#viewport \.oc-badge \.ofmark \.key \{ animation:none \}/, 'reduced motion: the still mark');
  const html = readFileSync(new URL('../mac/onboarding/index.html', import.meta.url), 'utf8');
  assert.equal([...html.matchAll(/<svg class="ofmark[^"]*" data-mark /g)].length, 3, 'welcome, brand and close: empty slots filled from mark.js');
  assert.doesNotMatch(html, /<path/, 'no path is written in the page: one shared copy');
});

test('the welcome screen puts the logo just above its heading, clear of the window buttons', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../mac/onboarding/index.html', import.meta.url), 'utf8');
  const open = html.slice(html.indexOf('<section class="open"'), html.indexOf('</section>'));
  assert.match(open, /<div class="hero">\s*<div class="brand">[\s\S]*?Outcome Factory<\/div>\s*<h1 class="hero-line">/, 'the logo and name lead the heading, inside its block');
  const css = readFileSync(new URL('../mac/onboarding/onboarding.css', import.meta.url), 'utf8');
  const brand = css.match(/#open \.brand \{([^}]*)\}/)[1];
  assert.doesNotMatch(brand, /position:absolute|top:/, 'nothing pins the logo to the top corner, beside the window buttons');
});

// The setup guide's decisions, with no page code: the five steps, what each tool card says and offers in every state,
// the plain names for the engine's own checks, and the first outcomes to pick from. tests/onboarding.test.mjs checks them.

export const STEPS = [
  { id: 'welcome', title: 'Welcome' },
  { id: 'connect', title: 'Connect your tools' },
  { id: 'project', title: 'Pick your repositories' },
  { id: 'choices', title: 'Two choices' },
  { id: 'first', title: 'Your first outcome' },
];
export const stepIndex = id => STEPS.findIndex(s => s.id === id);

// ---- Connect: one card per tool. Each card is in one state and offers one next action. ----

// The tools a person connects, and the optional ones. Outcome Factory itself is not a card: the app gets it ready
// on its own (see `readiness`). Linear is optional: Outcome Factory has its own board.
export const BILLING_URL = 'https://console.anthropic.com/settings/billing';
export const TOOLS = ['github', 'claude'];
export const OPTIONAL_TOOLS = ['linear'];
export const ALL_TOOLS = [...TOOLS, ...OPTIONAL_TOOLS];
export const TOOL_NAMES = { engine: 'Outcome Factory', linear: 'Linear', github: 'GitHub', claude: 'Claude Code' };
const WHY = {
  engine: 'Runs on this Mac. It gives each ticket to the agent and keeps track.',
  linear: 'Use it if your team already keeps tickets in Linear.',
  github: 'Where your repositories live. The agent opens a pull request for each change to code.',
  claude: 'The agent that does the work. It uses only the tools and permissions you give it.',
};

// What a tool card shows. `r` is the app's last read of that tool (null before the first read).
// state: checking | ok | todo | busy. `action` is the main button, `second` an optional one; `help` is the numbered how-to (only Linear needs one).
export function toolCard(tool, r) {
  const base = { tool, name: TOOL_NAMES[tool], why: WHY[tool] };
  if (!r) return { ...base, state: 'checking', line: 'Checking…' };
  if (r.busy) return { ...base, state: 'busy', line: r.busy };
  if (tool === 'linear') {
    if (r.ok && r.team) return { ...base, state: 'ok', line: `Connected${r.name ? ` as ${r.name}` : ''}. Team: ${r.teamName ?? r.team}.` };
    // Connected, but its tickets need a team: a real state with the team list, never a ring that waits.
    if (r.ok) return { ...base, state: 'todo', pick: true, line: `Connected${r.name ? ` as ${r.name}` : ''}. ${r.teams?.length ? 'Pick a team for its tickets.' : 'This Linear account has no teams yet.'}`, teams: r.teams ?? [] };
    return { ...base, state: 'todo', line: r.error && r.error !== 'No key yet' ? r.error : 'Not connected yet.',
      action: { act: 'open', url: 'https://linear.app/settings/account/security', label: 'Open Linear' }, second: { act: 'linear-paste', label: 'Paste key' },
      help: ['Open Linear and go to its page for API keys.', 'Make a personal API key named Outcome Factory, then copy it.', 'Press Paste key. The key goes into your Mac\'s Keychain, not a file.'] };
  }
  if (tool === 'github') {
    if (r.ok) return { ...base, state: 'ok', line: r.who ? `Signed in as ${r.who}.` : 'Signed in.' };
    if (r.code) return { ...base, state: 'busy', line: `Your code is ${r.code}, and it is copied. Paste it in the GitHub page that opened, then approve.` };
    if (r.missing) return { ...base, state: 'todo', line: 'The GitHub command line tool is not installed.', action: r.brew ? { act: 'github-install', label: 'Install it' } : { act: 'open', url: 'https://cli.github.com', label: 'Get it' } };
    return { ...base, state: 'todo', line: 'Not signed in yet.', action: { act: 'github-login', label: 'Sign in to GitHub' } };
  }
  if (tool === 'claude') {
    // Every state that is not signed in offers a way forward: install, update, sign in or paste a key. Never a wait with no end.
    const signIn = { act: 'claude-login', label: 'Sign in to Claude' }, paste = { act: 'claude-paste', label: 'Paste a key' };
    const help = ['Press Sign in to Claude and finish in the browser with your Claude plan.',
      'Or copy an API key from the Anthropic Console, or a token from `claude setup-token`, then press Paste a key.',
      'A key goes into your Mac\'s Keychain, not a file.'];
    const docs = r.docs ? { act: 'open', url: r.docs, label: 'Open install instructions' } : undefined; // after an install that failed
    if (r.checking) return { ...base, state: 'busy', line: 'Checking that Claude answers…' };
    if (r.ok) return { ...base, state: 'ok', line: r.how ? `Signed in with ${r.how}.` : 'Signed in.' };
    // A failed action keeps its words (r.error) on the card that still leads forward.
    if (r.missing) return { ...base, state: 'todo', line: r.error ?? 'Not installed yet.', action: { act: 'claude-install', label: 'Install Claude Code' }, second: docs };
    // A CLI too old for `auth` can be updated, or replaced by a fresh install: the update alone could loop.
    if (r.old) return { ...base, state: 'todo', line: r.error ?? 'Claude Code needs an update.', action: { act: 'claude-update', label: 'Update Claude Code' }, second: { act: 'claude-install', label: 'Install Claude Code' } };
    if (r.error) {
      // A failed live check says what failed; only a sign-in problem offers to sign in.
      if (r.kind === 'credit') return { ...base, state: 'todo', line: 'Add credit to your Anthropic account, or sign in with your Claude plan.', action: { act: 'open', url: BILLING_URL, label: 'Open billing' }, second: signIn };
      if (r.kind === 'model' || r.kind === 'other') return { ...base, state: 'todo', line: r.fix ? `${r.error} ${r.fix}` : r.error, action: { act: 'claude-recheck', label: 'Check again' } };
      return { ...base, state: 'todo', line: r.error, action: signIn, second: paste, help }; // a failed sign-in, or a key that did not work
    }
    // The engine is not up yet, so there is nothing to ask. The page reads again, and the check comes then.
    if (r.later) return { ...base, state: 'busy', line: 'Will check when Outcome Factory is ready.' };
    // Under way: the page it prints to finish in, when it has printed one, and a way to start over.
    if (r.waiting) return { ...base, state: 'busy', line: 'Finish signing in, in your browser.', ...(r.url ? { action: { act: 'open', url: r.url, label: 'Open the sign-in page' }, second: { act: 'claude-login', label: 'Try again' } } : { action: { act: 'claude-login', label: 'Try again' } }) };
    return { ...base, state: 'todo', line: 'Not signed in yet.', action: signIn, second: paste, help };
  }
  return { ...base, state: 'todo', line: '' };
}

// Linear is optional, so it never holds the person back.
export const allConnected = cards => TOOLS.every(t => cards[t]?.state === 'ok');

// Claude Code's `claude auth status` prints JSON; other agents print text. `how` names the way of signing in, in plain words.
export const CLAUDE_HOW = {
  'claude.ai': 'your Claude account', console: 'an Anthropic Console key', api_key: 'an API key', oauth_token: 'a Claude token',
  third_party: 'your cloud account', cswap: 'claude-swap',
};
export function claudeSignedIn(status = '') {
  try { const j = JSON.parse(status); return { ok: j.loggedIn === true, how: CLAUDE_HOW[j.authMethod] ?? null }; }
  catch { return { ok: /logged in|signed in/i.test(status) && !/not (logged|signed) in/i.test(status), how: null }; }
}

// gh prints "! First copy your one-time code: ABCD-1234" during a browser sign-in.
export const githubCode = (text = '') => text.match(/one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1] ?? null;

// ---- Repositories: several repositories, each with its folder on this Mac ----

// The checklist: the person's GitHub repositories (most recently pushed first, as given), with the ones already
// in the settings added at the top when GitHub did not list them.
export function repoChoices(all = [], current = []) {
  const have = new Set(all.map(r => r.toLowerCase()));
  return [...current.map(c => c.repo).filter(r => r && !have.has(r.toLowerCase())), ...all];
}
// What is checked when the page opens: the repositories already in the settings.
export const preChecked = (current = []) => current.map(c => c.repo).filter(Boolean);
// The search box: owner/name contains every word typed.
export function filterRepos(list = [], query = '') {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(r => words.every(w => r.toLowerCase().includes(w)));
}
// The settings map {name: {github, path}}: the name is the clone's folder name, made unique with -2, -3.
export function repoEntries(rows = []) {
  const used = new Set(), out = [];
  for (const { repo, path } of rows) {
    const base = String(path).replace(/\/+$/, '').split('/').pop() || String(repo).split('/').pop();
    let name = base, n = 2;
    while (used.has(name)) name = `${base}-${n++}`;
    used.add(name); out.push({ name, repo, path });
  }
  return out;
}
// Continue is on when at least one checked repository has a folder.
export const reposReady = (checked = [], paths = {}) => checked.some(r => paths[r]);

// GitHub Issues as the tickets: an optional card on Connect your tools, under Linear. `I` is the page's GitHub Issues state: open (Connect pressed),
// priv (the private repositories, once read), loading, readErr, repo (the one in the settings), changing, pick, busy, err.
// It returns the card: state (''|checking|busy|todo|ok), line (text; the label word shows as a chip), acts, and the pick list.
export const ISSUES_LABEL = 'for-of';
const short = r => String(r ?? '').split('/').pop();
export function issuesCard(I = {}, githubOk = false) {
  const base = { name: 'GitHub Issues', acts: [], pick: null };
  if (I.repo && !I.changing && !I.busy) return { ...base, state: 'ok', line: `Issues on ${short(I.repo)} labeled ${ISSUES_LABEL} become tickets.`, acts: [{ act: 'issues-change', label: 'Change' }] };
  if (githubOk && I.loading && !I.open) return { ...base, state: 'checking', line: 'Checking…' };
  if (!I.open) return { ...base, state: '', line: 'Use it if your tickets are issues on a private repository.', acts: [{ act: 'issues-open', label: 'Connect' }] };
  if (!githubOk) return { ...base, state: 'todo', line: 'Uses your GitHub sign-in. Sign in to GitHub first.' };
  if (I.loading || (!I.priv && !I.readErr)) return { ...base, state: 'busy', line: 'Reading your private repositories…' };
  if (I.readErr) return { ...base, state: 'todo', bad: true, line: `Could not read your repositories: ${String(I.readErr).replace(/\.$/, '')}.`, acts: [{ act: 'issues-load', label: 'Check again' }] };
  if (!I.priv.length) return { ...base, state: 'todo', line: 'This GitHub account has no private repositories.', acts: [{ act: 'issues-load', label: 'Check again' }] };
  const pick = { repos: I.priv, on: I.pick ?? null, held: !!I.busy };
  if (I.busy) return { ...base, state: 'busy', line: `Making the label ${ISSUES_LABEL} on ${short(I.pick)}…`, pick };
  const off = I.changing && I.repo ? [{ act: 'issues-off', label: 'Turn off' }] : [];
  if (I.err) return { ...base, state: 'todo', bad: true, line: String(I.err), more: 'Pick another one.', acts: [{ act: 'issues-retry', label: 'Try again' }, ...off], pick };
  return { ...base, state: 'todo', line: 'Pick one private repository. Its labeled issues become tickets.', acts: off, pick };
}
// Continue waits only while GitHub Issues was started and is not ready (it is optional, like Linear).
export const issuesSettled = (I = {}) => !I.busy && (I.repo ? !I.changing : !I.open);

// owner/name from a git remote, in its https form or its ssh form (git, then the github.com host and a colon).
export function repoFromRemote(url = '') {
  const m = String(url).trim().match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

// The engine's `doctor` check names, in words a person reads.
export const CHECK_NAMES = {
  node: 'Node.js', 'node:sqlite': 'Node.js database support', 'gh auth': 'GitHub sign-in', 'agent cli': 'Claude Code', 'agent login': 'Claude sign-in',
  'tracker key': 'Linear key', config: 'Settings file', port: 'Port',
};
export const checkName = n => CHECK_NAMES[n] ?? (n ? n[0].toUpperCase() + n.slice(1) : n);
// The engine's own detail and fix are written for its command line; a failing check gets plain words instead.
const PLAIN = {
  node: ['Outcome Factory could not get Node.js ready.', 'Go back to Connect your tools and press Try again.'],
  'node:sqlite': ['This Node.js has no database support.', 'Install Node.js 22 or newer from nodejs.org.'],
  'gh auth': ['GitHub is not signed in.', 'Go back to Connect your tools and press Sign in to GitHub.'],
  'agent cli': ['Claude Code is not ready.', 'Go back to Connect your tools and follow the Claude Code card.'],
  'agent login': ['Claude is not signed in.', 'Go back to Connect your tools and press Sign in to Claude.'],
  'tracker key': ['Linear is not connected yet.', 'Go back to Connect your tools and press Paste key on the Linear card.'],
  'issues key': ['GitHub Issues cannot read your issues.', 'Go back to Connect your tools and press Sign in to GitHub.'],
  config: ['Its settings are missing.', 'Go back to Connect your tools. Outcome Factory sets them up again.'],
  port: ['Another app uses the port Outcome Factory needs.', 'Quit the other app, or change the port in Settings.'],
};
export const friendlyChecks = lines => (lines ?? []).map(l => {
  const plain = !l.ok && PLAIN[l.name === 'tracker key' && /GITHUB_TOKEN/.test(l.detail) ? 'issues key' : l.name];
  return plain ? { ...l, name: checkName(l.name), detail: plain[0], fix: plain[1] } : { ...l, name: checkName(l.name) };
});

// ---- The two opt-ins: both shown as Recommended and pre-selected; nothing is saved until the person confirms. ----

export const CHOICES = [
  { id: 'metrics', title: 'Share anonymized usage metrics', recommended: true,
    text: 'Counts and timings only: tickets, runs, durations, failures by kind, the app and macOS versions, the tracker and coding agent you use, your chip and memory, and a random install ID. Never ticket text, repository names, people, keys or file paths.' },
  { id: 'updates', title: 'Install updates automatically', recommended: true,
    text: 'Checks every 5 minutes and installs Outcome Factory updates on its own. Running work keeps going. Turned off, the app tells you when an update is ready.' },
];
export const defaultChoices = () => Object.fromEntries(CHOICES.map(c => [c.id, c.recommended]));

// ---- The first outcome: four to pick from, each with the lines that say it is done. ----

// The goal text the engine reads: a title line, a blank line, then the lines that say it is done as a checklist.
export function goalText(title, lines = [], ongoing = false) {
  const items = lines.map(l => String(l).trim()).filter(Boolean).map(l => `- [ ] ${l}`);
  return [String(title).trim(), '', ...(ongoing ? ['Ongoing: yes', 'Kept true when'] : ['Done when']), ...items].join('\n');
}

export const FIRST_OUTCOMES = [
  { id: 'ci', title: 'Keep every check passing', ongoing: true, why: 'Small tickets, each a pull request.',
    lines: ['Every check passes on the main branch', 'A failing check gets a fix pull request within one day'] },
  { id: 'readme', title: 'A new teammate sets up the repository in 10 minutes', why: 'Only docs change.',
    lines: ['The README lists every setup step in order', 'Someone new follows only those steps and runs the project on a clean Mac'] },
  { id: 'bugs', title: 'Fix the five oldest open bugs', why: 'Each fix comes with a test.',
    lines: ['The five oldest issues labeled bug are closed by merged pull requests', 'Each fix adds a test that failed before the fix'] },
  { id: 'brief', title: 'A one-page brief on the three closest competitors', why: 'No code. The result is a page to read.',
    lines: ['The brief gives the price, main features and target customer for each competitor', 'Every claim links to a public source'] },
];

// What a step's mark in the left rail shows: done, current, or still to come.
export function railMark(step, { current, done = [] }) {
  if (step === current) return 'now';
  return done.includes(step) ? 'done' : 'todo';
}

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Getting Outcome Factory ready on this Mac, with no card: the app finds or fetches Node.js, sets up its settings
// and starts. `r` is the app's last `prepare` answer; null before it is asked.
export function readiness(r) {
  if (!r) return { state: 'busy', line: 'Getting Outcome Factory ready…' };
  if (r.busy) return { state: 'busy', line: r.busy };
  if (r.ok) return { state: 'ok', line: 'Outcome Factory is ready.' };
  return { state: 'todo', line: r.error ? `Could not get Outcome Factory ready: ${String(r.error).replace(/\.$/, '')}.` : 'Could not get Outcome Factory ready.', action: { act: 'prepare', label: 'Try again' } };
}

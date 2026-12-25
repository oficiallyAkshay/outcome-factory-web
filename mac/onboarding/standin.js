// A stand-in for the Mac app's bridge, used only when the guide opens in a plain browser (no webkit message handler).
// It answers every op the guide sends with a sample answer, after a short pause, so the whole guide can be clicked
// through. Nothing is installed, asked, saved or sent. Add ?fresh to the address to start with nothing connected,
// ?issues to start with GitHub Issues already on habit-app, ?noprivate for an account with no private repository,
// ?reposfail for a repository list GitHub does not give.
const fresh = new URLSearchParams(location.search).has('fresh');
const wait = ms => new Promise(r => setTimeout(r, ms));
const mem = {
  github: fresh ? { ok: false } : { ok: true, who: 'sample-user' },
  claude: fresh ? { ok: false, missing: true } : { ok: true, how: 'your Claude account' },
  perms: { files: 'todo', keychain: 'ok', notifications: 'todo', login: 'off', automation: 'unneeded' },
};
const q = new URLSearchParams(location.search);
// Private ones can be picked for GitHub Issues; the label cannot be made on notes (read access only), so its fault shows.
const PRIVATE = q.has('noprivate') ? [] : ['sample-user/habit-app', 'sample-user/recipes', 'sample-user/notes'];
let issues = q.has('issues') ? 'sample-user/habit-app' : null;
const REPOS = ['sample-user/habit-app', 'sample-user/site', 'sample-user/runner-game', 'sample-user/recipes', 'sample-user/notes', 'sample-user/dotfiles'];
const NAMES = { files: 'Repository folders', keychain: 'Keychain', notifications: 'Notifications', login: 'Open at login', automation: 'Automation' };
const LINES = { ok: 'Allowed.', todo: 'Not asked yet.', denied: 'Blocked.', off: 'Off.', on: 'On.', unneeded: 'Not needed.' };
const card = id => ({ id, name: NAMES[id], why: '', state: mem.perms[id] === 'on' ? 'ok' : mem.perms[id], line: LINES[mem.perms[id]] ?? '' });
const where = repo => `~/Developer/${String(repo).split('/').pop()}`;

const ANSWERS = {
  state: () => ({ version: 'browser preview', sendsTo: 'PostHog' }),
  prepare: async () => { await wait(900); return { ok: true }; },
  github: async () => { await wait(500); return mem.github; },
  claude: async () => { await wait(700); return mem.claude; },
  linear: async () => { await wait(400); return { ok: false, error: 'No key yet' }; },
  githubLogin: async () => { await wait(1200); mem.github = { ok: true, who: 'sample-user' }; return {}; },
  githubInstall: async () => { await wait(1400); return {}; },
  claudeInstall: async () => { await wait(1600); mem.claude = { ok: false }; return {}; },
  claudeLogin: async () => { await wait(900); mem.claude = { ok: true, how: 'your Claude account' }; return {}; },
  claudeUpdate: async () => { await wait(1200); return {}; },
  claudePaste: async () => { await wait(700); return { error: 'Nothing is copied yet.' }; },
  claudeCheck: async () => { await wait(600); return mem.claude; },
  linearPaste: async () => { await wait(600); return { error: 'Nothing is copied yet. Copy the key in Linear first.' }; },
  setTeam: () => ({}),
  permissions: () => ({ items: Object.keys(NAMES).map(card) }),
  permissionAsk: async a => { await wait(700); mem.perms[a.id] = a.id === 'login' ? 'on' : 'ok'; return { item: card(a.id) }; },
  permissionFix: a => ({ item: card(a.id) }),
  repos: async () => { await wait(700); if (q.has('reposfail')) return { repos: [], private: [], current: [], error: 'HTTP 502: Bad Gateway' }; return { repos: REPOS, private: PRIVATE, current: [], ...(issues ? { issues } : {}) }; },
  setIssues: async a => { await wait(900); if (/notes$/.test(a.repo)) return { error: 'Could not make the label on notes: you can read it but not change it.' }; issues = a.repo || null; return {}; },
  findClone: async a => { await wait(350); return { path: /dotfiles|notes/.test(a.repo) ? null : where(a.repo) }; },
  chooseClone: async a => { await wait(300); return { path: where(a.repo) }; },
  cloneRepo: async a => { await wait(1500); return { path: where(a.repo) }; },
  setRepos: async () => { await wait(300); return {}; },
  doctor: async () => { await wait(800); return { lines: [{ ok: true, name: 'node', detail: 'Node.js 22' }, { ok: true, name: 'gh auth', detail: 'Signed in' }, { ok: true, name: 'agent cli', detail: 'Claude Code' }] }; },
  optins: async () => { await wait(500); return {}; },
  first: async () => { await wait(600); return { up: true }; },
  goal: async () => { await wait(700); return { id: 'OF-201' }; },
  seen: async () => { await wait(900); return { seen: true }; },
  finish: a => { console.info('[stand-in] finish', a); document.documentElement.dataset.finished = a.open ?? 'window'; return {}; },
  chooseSetupFolder: () => ({ source: '~/setup' }),
  importSetup: async () => { await wait(1200); return { ok: true, lines: [] }; },
  track: () => ({}), open: () => ({}),
};
export const standin = (op, args = {}) => Promise.resolve((ANSWERS[op] ?? (() => ({})))(args));

// What a running agent does this moment, in plain words: plainAct(act) turns the engine's newest line of a run into one the owner can read.
// The line is a tool call ("Bash: gh pr checks 29 --watch", "Read: /a/b.png", "Running git push"), a sentence the agent wrote, or a call's own
// description. A raw command, a path or a result record never shows. null when the line says nothing. Pure.
import { cap } from './words.js';

// The engine keeps this many characters of a line, so a line of this length is cut.
const KEPT = 80;
// What a command does, most telling part first: a line often goes to a folder or sets a value before the part that matters.
const WATCHES = /--watch\b|\bgh run watch\b|\buntil \[|\bsleep \d/;
const COMMANDS = [
  [/\bgh pr merge\b/, 'Merging the pull request'],
  [/\bgh pr create\b/, 'Opening the pull request'],
  [/\bgh run rerun\b/, 'Starting the checks again'],
  [/\bgh (pr checks|run)\b/, c => (WATCHES.test(c) ? 'Waiting for the checks' : 'Reading the checks')],
  [/\bgit push\b/, 'Pushing the branch'],
  [/\bgit commit\b/, 'Committing the change'],
  [/\bgit add\b/, 'Getting the files ready to commit'],
  [/\bgit (fetch|pull|merge|rebase)\b/, 'Bringing its branch up to date'],
  [/\bnode --test\b|\b(npm|pnpm|yarn) (run )?test\b|\b(pytest|vitest|jest|playwright test|swift test)\b|\btest\.sh\b/, 'Running the tests'],
  [/\b(npm|pnpm|yarn) (ci|install|add)\b/, 'Installing packages'],
  [/\bgh (pr|issue|repo|api)\b/, 'Reading GitHub'],
  [/\bgit (diff|show|status|log|blame|ls-\w+)\b/, 'Reading the change history'],
  [/\bsleep \d|\buntil \[/, 'Waiting for a job to finish'],
  [/^(cd \S+ ?(&&|;) ?)?(grep|rg|find)\b/, 'Searching the files'],
  [/^(cd \S+ ?(&&|;) ?)?(cat|head|tail|ls|sed -n)\b(?!.*(<<|>))/, 'Reading the files'],
];
const command = c => { const say = COMMANDS.find(([re]) => re.test(c))?.[1] ?? 'Working in the terminal'; return typeof say === 'function' ? say(c) : say; };
// "Running <command>": it starts as a command does, or holds a character only a command has.
const RUNS = /^Running (a command$|(cd|git|gh|node|npm|npx|echo|cat|ls|grep|rg|find|sed|python3?|sqlite3|sh|bash|curl|for|until|sleep) .|.*[$\/|<>=;&'"{}\\]|.* --?\w)/;
// A tool call on a file: its name only, and no name when the line was cut inside it.
const file = (verb, path, cut) => { const name = path.split('/').filter(Boolean).at(-1); return cut || !name ? `${verb} a file` : `${verb} ${name}`; };
const FILES = { Read: 'Reading', Edit: 'Editing', MultiEdit: 'Editing', Write: 'Writing', NotebookEdit: 'Editing' };
const TOOLS = { Grep: 'Searching the files', Glob: 'Searching the files', WebFetch: 'Reading a web page', WebSearch: 'Searching the web', Task: 'Asking a helper', Agent: 'Asking a helper',
  ScheduleWakeup: 'Waiting to look again', Monitor: 'Waiting for a job to finish', TodoWrite: 'Planning its next steps', Skill: 'Reading its instructions' };

// The run went to the other machine and has said nothing from there yet. The header's list drops it: its rows are the machines.
export const FAR = 'Working on the other machine';

export function plainAct(act) {
  const a = String(act ?? '').trim(), cut = a.length >= KEPT - 1;
  if (!a || /^RESULT\b/.test(a) || /^[{[]/.test(a)) return null;
  if (/^Running on the other machine/.test(a)) return FAR;
  if (RUNS.test(a)) return command(a.slice('Running '.length));
  const [, tool, rest] = /^(mcp__\w+|[A-Z][A-Za-z]+): ?(.*)$/s.exec(a) ?? [];
  if (tool === 'Bash') return command(rest);
  if (FILES[tool]) return file(FILES[tool], rest, cut);
  if (TOOLS[tool]) return TOOLS[tool];
  if (tool?.startsWith('mcp__')) return 'Using a connected tool';
  // The agent's own words: the first sentence, with no Markdown marks; a sentence the engine cut ends in dots.
  const said = a.replace(/[`*]/g, '').replace(/\bPR(?= \d)/g, (_, at) => (at ? 'pull request' : 'Pull request')), end = /^.{12,}?[.!?](?=\s)/s.exec(said)?.[0];
  return cap(end ?? (cut && !/[.!?…]$/.test(said) ? `${said}…` : said));
}

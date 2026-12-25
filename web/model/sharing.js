// Usage sharing on the Settings page: what is shared comes from the telemetry allowlist the app bundles (its `shown`
// block names the three kinds and their words), and the last share is the batch PostHog accepted, read back in plain words.
// Pure: the allowlist and the saved batch come in as data, the clock as `now`.

// Every field the allowlist lets leave, by path: common.<field>, <event>.<field>, or <event> for an event with no fields.
export function allowlistFields(list) {
  const out = Object.keys(list?.common ?? {}).map(f => `common.${f}`);
  for (const [name, ev] of Object.entries(list?.events ?? {})) {
    const fs = Object.keys(ev?.fields ?? {});
    out.push(...(fs.length ? fs.map(f => `${name}.${f}`) : [name]));
  }
  return out;
}

// What a path says, from the allowlist's own summary.
function summaryOf(list, path) {
  const dot = path.indexOf('.');
  if (dot < 0) return list.events?.[path]?.summary ?? '';
  const head = path.slice(0, dot), field = path.slice(dot + 1);
  return (head === 'common' ? list.common?.[field] : list.events?.[head]?.fields?.[field])?.summary ?? '';
}

// The kinds the page shows, each with its title, summary and fields: a kind takes the paths it names (event.field, an
// event, or common), then every event of its `events` kind not yet taken; a field no kind takes goes to the first kind.
export function sharedKinds(list) {
  const kinds = list?.shown?.kinds ?? [];
  if (!kinds.length) return [];
  const all = allowlistFields(list), owner = new Map();
  const covers = (name, p) => p === name || p.startsWith(`${name}.`);
  kinds.forEach((k, i) => { for (const name of k.fields ?? []) for (const p of all) if (covers(name, p) && !owner.has(p)) owner.set(p, i); });
  kinds.forEach((k, i) => {
    if (!k.events) return;
    for (const p of all) {
      const ev = p.split('.')[0];
      if (ev !== 'common' && list.events[ev]?.kind === k.events && !owner.has(p)) owner.set(p, i);
    }
  });
  return kinds.map((k, i) => ({ id: k.id, title: k.title, summary: k.summary,
    fields: all.filter(p => (owner.get(p) ?? 0) === i).map(p => ({ path: p, summary: summaryOf(list, p) })) }));
}

// ---- The last share in plain words ----

const CHIP = { apple: 'an Apple chip', intel: 'an Intel chip' };
const TRACKER = { linear: 'Linear', local: 'tickets on this Mac', other: 'another tracker' };
const AGENT = { claude_code: 'Claude Code', codex: 'Codex', gemini_cli: 'Gemini CLI', other: 'another coding agent' };
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const num = v => Number.isFinite(v);
const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

function when(at, now) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime()) || !Number.isFinite(now)) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = x => new Date(x).toDateString();
  const date = day(d) === day(now) ? 'Today' : day(d) === day(now - 86_400_000) ? 'Yesterday' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${date} at ${time}`;
}

function runsLine(p, count) {
  if (!p) return `${plural(count, 'event', 'events')} about how the app runs.`;
  const t = p.tickets ?? {}, r = p.runs_24h ?? {}, med = p.timings_24h?.run_median_ms;
  const parts = [];
  if (num(t.total)) parts.push(`${plural(t.total, 'ticket', 'tickets')}${num(t.by_stage?.done) ? `, ${t.by_stage.done} done` : ''}.`);
  if (num(r.total)) parts.push(`${plural(r.total, 'run', 'runs')} today${r.total && num(med) ? `, each about ${plural(Math.max(1, Math.round(med / 60_000)), 'minute', 'minutes')}` : ''}.`);
  return parts.join(' ') || 'Counts of how the app runs.';
}

function setupLine(s) {
  if (!s) return 'The app and macOS versions.';
  const mac = [CHIP[s.chip], num(s.memory_gb) ? `${s.memory_gb} GB` : null].filter(Boolean).join(' and ');
  const tools = [TRACKER[s.tracker], AGENT[s.agent]].filter(Boolean).join(' and ');
  return `A Mac${mac ? ` with ${mac}` : ''}.${tools ? ` ${tools}.` : ''}`;
}

// What a problem was, by its event and kind, and where in our code it was met, by its file, in plain words.
const CONNECTOR = { linear: 'Linear', github: 'GitHub', jira: 'Jira', local: 'The ticket store on this Mac', slack: 'Slack', claude: 'Claude', other: 'A tool' };
const WHAT = {
  engine_fault: { crash: 'the engine crashed', uncaught: 'the engine met an error it did not expect', loop: 'the engine went round in a loop',
    stuck: 'one run got stuck', idle: 'the engine stopped work', slow: 'the engine was slow', connect: 'a tool did not connect', '': 'the engine met a fault' },
  app_fault: { crash: 'the app crashed', engine_crash: 'the engine crashed and the app started it again', uncaught: 'the app met an error it did not expect',
    shown: 'the app showed an error', onboarding: 'a setup step stayed open too long', slow: 'the app was slow', '': 'the app met a fault' },
  run_failed: { '': 'one run ended with an error' },
  problem_reported: { '': 'the app showed a problem with the engine' },
};
// The first place that names the file: a folder ending in / that the path holds, or else the file's own name without
// its extension. A file no place names says nothing about where.
const WHERE = [['watch', 'the code that watches runs'], ['runner', 'the code that watches runs'], ['claim', 'the code that takes tickets'],
  ['scheduler', 'the code that plans runs'], ['integrations', 'the code that talks to your tools'], ['webhooks', 'the code that talks to your tools'],
  ['db', 'the code that keeps the records'], ['update', 'the code that updates the app'], ['onboarding', 'the setup steps'],
  ['web/views/', 'the code that draws the screens'], ['mac/', 'the Mac app']];
const cap = s => s[0].toUpperCase() + s.slice(1);

function problemWords(e) {
  const p = e?.properties ?? {}, words = WHAT[e?.event] ?? {};
  if (e?.event === 'engine_fault' && p.kind === 'connect' && CONNECTOR[p.connector]) return `${CONNECTOR[p.connector]} did not connect`;
  const what = words[p.kind] ?? words[''] ?? 'a problem was reported';
  const file = typeof p.file === 'string' ? p.file : '', stem = file.split('/').at(-1).replace(/\.[^.]*$/, '');
  const where = file && WHERE.find(([k]) => (k.endsWith('/') ? file.includes(k) : stem === k))?.[1];
  return where ? `${what}, in ${where}` : what;
}

function problemsLine(faults) {
  const k = faults.length, said = faults.map(problemWords);
  if (k === 0) return 'No problems.';
  if (k === 1) return `${cap(said[0])}.`;
  if (k === 2) return `Two problems: ${said[0]}, and ${said[1]}.`;
  return `${COUNT[k] ?? k} problems. The first: ${said[0]}.`;
}

// The saved batch read back: when it left, and one line for each kind (runs, setup, problems). Null when there is none
// or it does not read as a batch.
export function lastShare(text, list, now) {
  if (!text) return null;
  let j; try { j = JSON.parse(text); } catch { return null; }
  const events = Array.isArray(j) ? j : Array.isArray(j?.batch) ? j.batch : null;
  if (!events?.length) return null;
  const at = events.map(e => e?.timestamp).filter(Boolean).sort().at(-1);
  const daily = events.filter(e => e?.event === 'daily_usage').at(-1)?.properties;
  const faults = events.filter(e => list?.events?.[e?.event]?.kind === 'error');
  return { at: at ? when(at, now) : '', lines: { runs: runsLine(daily, events.length - faults.length), setup: setupLine(daily?.setup), problems: problemsLine(faults) } };
}

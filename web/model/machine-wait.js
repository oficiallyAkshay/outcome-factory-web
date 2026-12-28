// A run that one machine could not do waits for the next machine. The engine says it as "waits for a free slot on <machines>: <machine> could
// not run it (<reason>) (<n>th of <m> runs waiting for this machine, ...)", with "this machine" for the Mac the engine runs on. This turns
// it into three facts with real names: which machine it waits for, why the last one could not do it, and how long the line is.
import { plural } from './words.js';

const WAIT = /^waits for a free slot on\s*([^:]*?)\s*:\s*(this machine|the other machine|a Railway cell) could not run it \(([\s\S]*)$/i;
const LINE = /\)?\s*\((\d+\w\w) of (\d+) runs? waiting for this machine[^)]*\)\s*$/;
const HERE = 'this Mac', far = m => (m?.remote?.name ? `the ${m.remote.name}` : 'the other Mac');
const up = s => s.slice(0, 1).toUpperCase() + s.slice(1);

// The engine's words for its machines, as names. `self` is what "this machine" means in the text: an agent writes it about the machine it ran on.
export const nameMachines = (text, m, self = HERE) => String(text).replace(/\bthe other machine\b/gi, far(m))
  .replace(/\b(the|this) engine(?:'s)? machine\b/gi, HERE).replace(/\bthis machine\b/gi, self).replace(/\ba Railway cell\b/gi, 'Railway');

// The one sentence of a reason that says what the machine lacks, else its first sentence. What stands in brackets is detail.
function reasonOf(text, last, m) {
  let s = text; for (let was = null; was !== s;) { was = s; s = s.replace(/\s*\([^()]*\)/g, ''); }
  const parts = s.replace(/\s*\([^)]*$/, '').replace(/[`)]/g, '').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const one = parts.find(x => /\b(machine|needs?|lacks?|missing)\b/i.test(x)) ?? parts[0] ?? '';
  // The engine's own reasons start with "its" and speak from the engine's Mac; every other reason is the agent's, about where it ran.
  return up(nameMachines(one, m, /^its\b/i.test(text) ? HERE : last).replace(/([^.!?])$/, '$1.'));
}

// Which machines a waiting ticket waits for: a set of 'local' | 'remote' | 'burst', empty for any other wait.
export function waitsAt(why) {
  const w = WAIT.exec(why ?? '')?.[1] ?? '';
  return new Set([/this machine/i.test(w) && 'local', /other machine/i.test(w) && 'remote', /railway/i.test(w) && 'burst'].filter(Boolean));
}

// m: { remote: { name, used, total }, local: { used, total }, waits: { local, remote } }, each part optional. null: no such wait.
export function machineWait(why, m = null) {
  const hit = WAIT.exec(why ?? ''); if (!hit) return null;
  const [, where, at, rest] = hit, line = LINE.exec(rest), last = nameMachines(at, m);
  const reason = reasonOf(line ? rest.slice(0, line.index) : rest.replace(/\)\s*$/, ''), last, m);
  if (!where) return { head: 'No machine is left that can run it', why: reason, line: null };
  const set = waitsAt(why), kind = set.size === 1 ? [...set][0] : null, s = kind && m?.[kind];
  const others = kind === 'remote' && m?.waits ? Math.max(0, m.waits.remote - 1) : null;
  const slots = s?.total ? (s.used >= s.total ? `${s.total === 1 ? 'Its slot is' : `All ${s.total} slots are`} busy` : `${s.used} of ${plural(s.total, 'slot')} busy`) : '';
  const queue = kind === 'local' && line ? `${line[1]} of ${line[2]} runs` : others === null ? '' : others ? `${plural(others, 'other run')} ${others === 1 ? 'waits' : 'wait'} for it` : 'No other run waits for it';
  return { head: `Waits for a free slot on ${nameMachines(where, m)}`, why: reason, line: [queue, slots].filter(Boolean).join('. ') || null };
}

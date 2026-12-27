// The window's trial guard: the light read and the sleeping window each ship off and switch on only with a passed trial record that is
// still valid. The record is { version, checks, mismatches, memory, result, at } for each change, kept in window-trial.json in the
// factory folder (OF_HOME, else ~/.outcome-factory). Its version is a hash of the change's own files, so an update that leaves them as
// they were keeps the record, and an update that touches them makes it stale: the change then stays off until its trial runs again.
//
//   node scripts/window-guard.mjs check <light|sleeps>    prints 1 when the change is on and its record is valid, else 0
//   node scripts/window-guard.mjs switch <light|sleeps>   turns it on (the app's setting) only with a valid passed record
//   node scripts/window-guard.mjs off <light|sleeps>      turns it off
//   node scripts/window-guard.mjs record <light|sleeps> <result.json>   keeps a trial result { checks, mismatches, memory? }
// The app side: the light read is the app's `window.shortClosed` setting (the menu bar reads it; the app tells the page as window.ofLight),
// the sleeping window is `window.sleeps`. A fault in the page puts the light read off by itself (web/ctl/load.js lightFault).
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CHANGES = ['light', 'sleeps'];
export const OWN_FILES = { light: ['web/ctl/load.js', 'web/core/store.js', 'mac/monitor.swift'], sleeps: ['web/ctl/sleep.js', 'mac/main.swift'] };
export const SETTING = { light: 'window.shortClosed', sleeps: 'window.sleeps' };
export const BUNDLE = process.env.OF_BUNDLE_ID ?? 'dev.outcome-factory.app';

export const known = c => { if (!CHANGES.includes(c)) throw new Error(`unknown change "${c}"; the changes are ${CHANGES.join(', ')}`); return c; };
export const versionOf = (change, base = root, own = OWN_FILES) => {
  const h = createHash('sha256');
  for (const f of own[known(change)]) { const p = join(base, f); h.update(`${f}\0${existsSync(p) ? readFileSync(p) : 'missing'}\0`); }
  return h.digest('hex').slice(0, 16);
};
export const recordFile = (home = process.env.OF_HOME ?? join(homedir(), '.outcome-factory')) => join(home, 'window-trial.json');

// `setting(name, on?)` reads or writes the app's setting; by default through `defaults`.
const defaultSetting = (name, on) => {
  if (on === undefined) { try { return execFileSync('defaults', ['read', BUNDLE, name], { encoding: 'utf8' }).trim() === '1'; } catch { return false; } }
  execFileSync('defaults', ['write', BUNDLE, name, '-bool', on ? 'true' : 'false']);
};

export function windowGuard({ file = recordFile(), base = root, own = OWN_FILES, setting = defaultSetting, now = Date.now } = {}) {
  const load = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
  const save = s => { const t = `${file}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(s, null, 2)); renameSync(t, file); };
  const guard = {
    get: c => load()[known(c)] ?? null,
    // No checks is a failure, never a pass. A failed record puts the change off.
    record(c, { checks, mismatches, memory = null, ...detail }) {
      const record = { ...detail, version: versionOf(c, base, own), checks, mismatches, memory, result: checks > 0 && mismatches === 0 ? 'passed' : 'failed', at: now() };
      save({ ...load(), [c]: record });
      if (record.result !== 'passed') setting(SETTING[c], false);
      return record;
    },
    valid(c) { const r = guard.get(c); return !!r && r.result === 'passed' && r.version === versionOf(c, base, own); },
    // On only with a valid passed record for the version that runs.
    turnOn(c) {
      if (!guard.valid(c)) throw new Error(`${c} stays off: no passed trial record for this version`);
      setting(SETTING[c], true);
    },
    turnOff(c) { setting(SETTING[known(c)], false); },
    // One step for the engine Mac: keep the trial's result and switch the change on only when it passed.
    recordAndSwitch(c, result) { const r = guard.record(c, result); if (r.result === 'passed') guard.turnOn(c); return r; },
    // 1 only when the app's setting is on and the record is valid for the version that runs.
    check(c) { return setting(SETTING[known(c)]) && guard.valid(c) ? 1 : 0; },
  };
  return guard;
}

if (isMain(import.meta.url)) {
  const [cmd, change, input] = process.argv.slice(2);
  try {
    const g = windowGuard();
    if (cmd === 'check') console.log(g.check(change));
    else if (cmd === 'switch') { g.turnOn(change); console.log(`${change} is on`); }
    else if (cmd === 'off') { g.turnOff(change); console.log(`${change} is off`); }
    else if (cmd === 'record') { const r = g.record(change, JSON.parse(readFileSync(input, 'utf8'))); console.log(JSON.stringify(r)); process.exit(r.result === 'passed' ? 0 : 1); }
    else throw new Error('usage: window-guard.mjs check|switch|off|record <light|sleeps> [result.json]');
  } catch (e) { console.error(e.message); process.exit(2); }
}

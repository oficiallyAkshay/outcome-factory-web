// The window's guard: the light read and the sleeping window switch on only with a passed trial record for the version that runs;
// a planted mismatch puts the full read back with no reload by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { windowGuard } from '../scripts/window-guard.mjs';
import { sleepTrial } from '../scripts/window-sleep-trial.mjs';
import { makeEnv, engineRoutes, T } from './fe-env.mjs';
import { S } from '../web/core/store.js';
import { load, lightMismatch, fillShort } from '../web/ctl/load.js';

const rig = () => {
  const dir = mkdtempSync(join(tmpdir(), 'of-guard-')), own = { light: ['a.txt'], sleeps: ['b.txt'] }, on = {};
  writeFileSync(join(dir, 'a.txt'), 'one'); writeFileSync(join(dir, 'b.txt'), 'one');
  const g = windowGuard({ file: join(dir, 'trial.json'), base: dir, own, setting: (k, v) => (v === undefined ? !!on[k] : void (on[k] = v)) });
  return { g, dir, on };
};
const memory = { before: 100, after: 90 };

test('a change switches on only with a passed record, and the record holds the memory before and after', () => {
  const { g, on } = rig();
  assert.throws(() => g.turnOn('light'), /stays off/);
  assert.equal(g.record('light', { checks: 0, mismatches: 0 }).result, 'failed', 'no checks is no pass');
  assert.equal(g.record('light', { checks: 5, mismatches: 1 }).result, 'failed');
  assert.throws(() => g.turnOn('light'));
  const r = g.record('light', { checks: 5, mismatches: 0, memory });
  assert.deepEqual([r.result, r.memory], ['passed', memory]);
  g.turnOn('light');
  assert.equal(on['window.shortClosed'], true);
  assert.equal(g.check('light'), 1);
  assert.equal(g.check('sleeps'), 0, 'the other change is untouched');
});

test('an update that touches the change\'s files makes the record stale; a failed trial puts the change off', () => {
  const { g, dir, on } = rig();
  g.record('sleeps', { checks: 3, mismatches: 0 }); g.turnOn('sleeps');
  assert.equal(g.check('sleeps'), 1);
  writeFileSync(join(dir, 'a.txt'), 'two'); // another change's file
  assert.equal(g.check('sleeps'), 1, 'files of another change leave the record valid');
  writeFileSync(join(dir, 'b.txt'), 'two');
  assert.equal(g.check('sleeps'), 0); assert.throws(() => g.turnOn('sleeps'));
  g.record('sleeps', { checks: 3, mismatches: 0 }); g.turnOn('sleeps');
  g.record('sleeps', { checks: 3, mismatches: 2 });
  assert.equal(on['window.sleeps'], false);
});

test('the sleeping window trial: 20 hides with a draft open show no read, the current board and the same draft', async () => {
  const r = await sleepTrial({ cycles: 20 });
  assert.deepEqual([r.mismatches, r.checks], [0, 100]);
  assert.ok(r.memory.before > 0 && r.memory.after > 0);
});

const full = { ...T('T-1', 'O-9', 'done'), body: 'the whole text', lane: 'main' };
const short = { id: 'T-1', title: full.title, stage: 'done', parent: 'O-9', lane: 'main', short: true };

test('a planted mismatch between a short row and its full read puts the full read back, with no reload', async () => {
  const env = makeEnv(engineRoutes({ tickets: [] }));
  S.lightRows = true; globalThis.ofLight = true;
  env.routes['GET tickets?limit=500&offset=0&closed=short'] = [short];
  env.routes['GET tickets?limit=500&offset=0'] = [full];
  env.routes['GET tickets/T-1'] = { ...full, stage: 'stopped' }; // planted: the full read says another stage
  await load();
  assert.equal(S.tickets[0].short, true);
  S.detail['T-1'] = { ...full, stage: 'stopped' };
  assert.ok(lightMismatch(S.tickets, S.detail));
  fillShort();
  assert.equal(S.lightRows, false);
  assert.equal(globalThis.ofLight, false);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(S.tickets[0].short, undefined, 'every ticket whole again');
  assert.equal(S.tickets[0].body, 'the whole text');
});

test('rows that agree keep the light read on', () => {
  Object.assign(S, { lightRows: true, tickets: [short], detail: { 'T-1': full } });
  assert.equal(lightMismatch(S.tickets, S.detail), undefined);
  assert.equal(fillShort(), true);
  assert.equal(S.lightRows, true);
});

test('the app turns the page\'s light read on only from its setting, and the page can turn it off', () => {
  const main = readFileSync(new URL('../mac/main.swift', import.meta.url), 'utf8');
  assert.match(main, /if Settings\.shortClosed \{[^\n]*window\.ofLight = true/);
  assert.match(main, /"light": "window\.shortClosed"/);
});

test('recordAndSwitch records a trial and switches the change on only when it passed', () => {
  const { g, on } = rig();
  assert.equal(g.recordAndSwitch('light', { checks: 4, mismatches: 2 }).result, 'failed');
  assert.equal(g.check('light'), 0);
  assert.equal(g.recordAndSwitch('light', { checks: 4, mismatches: 0, memory }).result, 'passed');
  assert.equal(on['window.shortClosed'], true);
  assert.equal(g.check('light'), 1);
});

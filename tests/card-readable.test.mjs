import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outcomes } from '../web/model/outcomes.js';
import { cardModel } from '../web/model/card.js';
import { cardHtml } from '../web/card/view.js';
import { ticketRow } from './helpers/rows.mjs';

// axe-core is not a dependency here, so the two rules its color-contrast and link-name checks apply to a card are computed directly.
const css = f => readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const token = n => css('app.css').match(new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{6})`))[1];
const rule = sel => css('card.css').split('\n').find(l => l.startsWith(`${sel} {`));

test('a card id and the done date use the faint token, 4.5:1 or more on the card surfaces', () => {
  for (const sel of ['.oc .oc-id', '.oc.done .oc-id', '.oc.done .oc-when']) assert.match(rule(sel), /color:var\(--faint\)/, sel);
  for (const bg of ['win', 'surf', 'surf2']) assert.ok(ratio(token('faint'), token(bg)) >= 4.5, `faint on ${bg}`);
});

test('every ticket link on a card, open or done, has a name with its id and title', () => {
  const T = (id, parent, extra = {}) => ticketRow(id, parent, 'ready', { title: `Title of ${id}`, blockers: [], ...extra });
  const ts = [T('P', null, { body: 'Done when\n- first thing\n' }), T('a', 'P', { line: 1 }), T('b', 'P', { stage: 'done' }), T('c', 'P', { stage: 'running' })];
  const by = Object.fromEntries(outcomes(ts, { now: 5 }).map(o => [o.id, o]));
  const html = cardHtml(cardModel(by.P, by));
  const links = html.match(/<a [^>]*data-tk="[^"]*"[^>]*>/g) ?? [];
  assert.ok(links.length >= 3);
  for (const l of links) assert.match(l, /aria-label="[^"]+: [^"]+"/, l);
});

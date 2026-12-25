// A menu opened from the top bar draws above every page and panel the app shows below the bar.
// The top bar makes no stacking context of its own, so its menu competes on the page's one scale (the --z-* tokens):
// every page or panel that lies under the bar must sit on a lower layer than the menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/', import.meta.url);
const css = readdirSync(dir).filter(f => f.endsWith('.css')).map(f => readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
const app = readFileSync(new URL('app.css', dir), 'utf8');
const z = t => Number(new RegExp(`--${t}:\\s*(-?\\d+)`).exec(app)[1]);
const rule = sel => { const m = new RegExp(`(?:^|[}\\s])${sel.replace(/[.#]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(css); assert.ok(m, `${sel} has a rule`); return m[1]; };
const layer = sel => { const m = /z-index:var\(--(z-[a-z]+)\)/.exec(rule(sel)); assert.ok(m, `${sel} has a layer`); return z(m[1]); };

test('the This Mac menu draws above the What\'s new page, so its items can be clicked', () => {
  assert.ok(layer('.mm-menu') > layer('.wn-page'), `menu ${layer('.mm-menu')} above the What's new page ${layer('.wn-page')}`);
});

test('every page or panel under the top bar sits below the top-bar menu', () => {
  for (const page of ['.wn-page', '.gside']) assert.ok(layer('.mm-menu') > layer(page), `the menu above ${page}`);
});

test('no ancestor of the top-bar menu makes a stacking context that would cap it', () => {
  for (const sel of ['.app', '.tb', '.mm']) assert.doesNotMatch(rule(sel), /z-index|isolation|transform|filter|opacity|will-change/, `${sel} keeps the menu on the page's scale`);
});

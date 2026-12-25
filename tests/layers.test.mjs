// The layer order of web/ (docs/architecture/front-end.md), read from the import lines of every module:
//   model/  pure data: imports only model/ (and core/timing.js, the page's time constants: a leaf that imports nothing)
//   ui/     shared markup helpers: ui/, model/ and the vendored icons
//   views/  pure markup: ui/, model/ and sibling views
//   core/   the store, api, router, view model, dispatcher, mount: core/, model/ and ui/; never views/ or ctl/
//   card/ and graph/  the card and the canvas: never views/ or ctl/
//   ctl/    the controllers: no views/ and not the drawer (a controller changes state; the draw shows it); only app.js and
//           other controllers import them
// and no import cycle anywhere in web/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '../web');
const files = [];
const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); if (f === 'vendor') continue; if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p); } };
walk(web);
const name = p => relative(web, p).split(sep).join('/');

// module -> the modules it imports (static import, export ... from, and import('...')), as paths under web/.
const imports = new Map(files.map(f => {
  const src = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const specs = [...src.matchAll(/(?:^|[\s;])(?:import|export)\s[^;]*?\bfrom\s*'([^']+)'|(?:^|[\s;])import\s*'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/g)].map(m => m[1] ?? m[2] ?? m[3]);
  return [name(f), specs.filter(s => s.startsWith('.')).map(s => name(resolve(dirname(f), s)))];
}));
const under = (m, dir) => m.startsWith(`${dir}/`);
const broken = (from, ok) => [...imports].filter(([m]) => from(m)).flatMap(([m, ds]) => ds.filter(d => !ok(d, m)).map(d => `${m} imports ${d}`));

test('the import reader sees the page: every module and its imports resolve to files under web/', () => {
  assert.ok(imports.size > 40, `${imports.size} modules`);
  assert.ok(imports.get('app.js').includes('draw.js'));
  for (const [m, ds] of imports) for (const d of ds) assert.ok(imports.has(d) || under(d, 'vendor'), `${m} imports ${d}, which is not a module of the page`);
});

test('model/ is pure data: it imports only model/ and the time constants', () => {
  assert.deepEqual(broken(m => under(m, 'model'), d => under(d, 'model') || d === 'core/timing.js'), []);
  assert.deepEqual(imports.get('core/timing.js'), [], 'core/timing.js is a leaf');
});

test('ui/ imports only ui/, model/ and the vendored icons', () => {
  assert.deepEqual(broken(m => under(m, 'ui'), d => under(d, 'ui') || under(d, 'model') || under(d, 'vendor')), []);
});

test('views/ import only ui/, model/ and their sibling views', () => {
  assert.deepEqual(broken(m => under(m, 'views'), d => under(d, 'views') || under(d, 'ui') || under(d, 'model')), []);
});

test('core/ imports only core/, model/ and ui/: nothing from views/, ctl/ or the drawer', () => {
  assert.deepEqual(broken(m => under(m, 'core'), d => under(d, 'core') || under(d, 'model') || under(d, 'ui')), []);
});

test('card/ and graph/ import no view and no controller', () => {
  assert.deepEqual(broken(m => under(m, 'card') || under(m, 'graph'), d => !under(d, 'views') && !under(d, 'ctl') && d !== 'draw.js' && d !== 'app.js'), []);
});

test('ctl/ imports no view and not the drawer: a controller changes state, the draw shows it', () => {
  assert.deepEqual(broken(m => under(m, 'ctl'), d => !under(d, 'views') && d !== 'draw.js'), []);
});

test('only app.js and the controllers import a controller', () => {
  assert.deepEqual(broken(m => m !== 'app.js' && !under(m, 'ctl'), d => !under(d, 'ctl')), []);
});

test('no import cycle in web/', () => {
  const state = new Map(), path = [], cycles = [];
  const visit = m => {
    state.set(m, 1); path.push(m);
    for (const d of imports.get(m) ?? []) {
      if (state.get(d) === 1) cycles.push([...path.slice(path.indexOf(d)), d].join(' -> '));
      else if (!state.has(d)) visit(d);
    }
    path.pop(); state.set(m, 2);
  };
  for (const m of imports.keys()) if (!state.has(m)) visit(m);
  assert.deepEqual(cycles, []);
});

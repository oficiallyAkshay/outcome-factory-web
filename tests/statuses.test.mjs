// Settings > Statuses: the mapping of the connected tracker is shown, a change saves only the override, and a write that two
// statuses fit is asked with no pick made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusDraft, statusEdit, statusSave, statusDirty, statusAsks, statusMsg } from '../web/model/statuses.js';
import { setupHtml } from '../web/views/setup.js';

// GET /api/statuses as the engine answers it: a team with Next and Up next (no Todo), and Parked that nothing maps.
const V = () => ({ tracker: 'linear',
  statuses: [
    { name: 'Backlog', type: 'backlog', team: 'ENG', means: 'held', default: 'held', own: false },
    { name: 'Next', type: 'unstarted', team: 'ENG', means: 'open', default: 'open', own: false },
    { name: 'Up next', type: 'unstarted', team: 'ENG', means: 'open', default: 'open', own: false },
    { name: 'Parked', type: 'paused', team: 'ENG', means: null, default: null, own: false },
    { name: 'Done', type: 'completed', team: 'ENG', means: 'closed', default: 'closed', own: false },
  ],
  writes: [
    { stage: 'ready', status: 'Todo', default: 'Todo', own: false, fits: { ENG: ['Next', 'Up next'] } },
    { stage: 'running', status: 'In Progress', default: 'In Progress', own: false, fits: { ENG: [] } },
    { stage: 'done', status: 'Done', default: 'Done', own: false, fits: { ENG: ['Done'] } },
  ] });

test('the screen shows each status of the connected tracker with its meaning', () => {
  let h = setupHtml({ page: 'statuses', statuses: V() });
  assert.match(h, /class="lab">Needs a look</);
  assert.match(h, /As expected/, 'what is as expected folds into one line');
  assert.doesNotMatch(h, /<b>Backlog<\/b>/, 'a status as expected is not drawn until the line opens');
  h = setupHtml({ page: 'statuses', statuses: V(), statOpen: true });
  for (const n of ['Backlog', 'Next', 'Up next', 'Parked', 'Done']) assert.match(h, new RegExp(`<b>${n}</b>`));
  assert.match(h, /aria-label="Next means"><button type="button" class="chip" aria-pressed="true" data-act="stat:in:Next:open" title="Builds">Open</);
  assert.match(h, /Not mapped\. Its tickets are held\./); // Parked
  assert.match(h, /Linear has no &quot;In Progress&quot;\. Nothing is written\./);
  assert.doesNotMatch(h, /data-act="stat:save"/); // nothing changed: no Save
});

test('a change saves only the override; putting it back saves nothing', () => {
  const v = V(), d = statusDraft(v);
  assert.equal(statusDirty(d, v), false);
  statusEdit(d, 'in:Parked:held', v);
  statusEdit(d, 'in:Backlog:open', v);
  statusEdit(d, 'out:running:', v); // write nothing when work starts
  assert.deepEqual(statusSave(d, v), { method: 'PUT', path: '/api/statuses', body: { in: { Parked: 'held', Backlog: 'open' }, out: { running: null } } });
  statusEdit(d, 'reset:Backlog', v); statusEdit(d, 'reset:running', v);
  assert.deepEqual(statusSave(d, v).body, { in: { Parked: 'held' } });
  statusEdit(d, 'in:Next:maybe', v); // an unknown meaning changes nothing
  assert.equal(d.in.Next, 'open');
  const h = setupHtml({ page: 'statuses', statuses: v, sdraft: d });
  assert.match(h, /data-act="stat:save" >Save</);
});

test('a write that two statuses fit is asked first, with no pick made; a pick ends the ask', () => {
  const v = V(), d = statusDraft(v);
  assert.deepEqual(statusAsks(d, v), [{ stage: 'ready', status: 'Todo', fits: ['Next', 'Up next'] }]);
  const h = setupHtml({ page: 'statuses', statuses: v });
  assert.ok(h.indexOf('Ready to start: which status?') < h.indexOf('As expected'), 'the ask comes first');
  assert.match(h, /&quot;Todo&quot; fits Next and Up next\. Outcome Factory moves no ticket there until you pick one\./);
  const ask = h.slice(h.indexOf('st-ask'), h.indexOf('As expected'));
  assert.doesNotMatch(ask, /aria-pressed="true"/); // never guessed
  statusEdit(d, 'out:ready:Up next', v);
  assert.deepEqual(statusAsks(d, v), []);
  assert.deepEqual(statusSave(d, v).body, { out: { ready: 'Up next' } });
});

test('loading, missing and failed reads each say so', () => {
  assert.match(setupHtml({ page: 'statuses' }), /class="skel"/);
  assert.match(setupHtml({ page: 'statuses', statuses: null }), /cannot show its tracker statuses yet/);
  assert.match(setupHtml({ page: 'statuses', statuses: { error: 'the tracker did not list its statuses.' } }), /Could not load the statuses: the tracker did not list its statuses\.[^]*data-act="stat:load"/);
  assert.equal(statusMsg(null).text, 'Saved. Outcome Factory uses it now.');
  assert.match(statusMsg({ status: 501 }).text, /cannot map statuses yet/);
  assert.equal(statusMsg({ status: 400, message: 'in.Parked must be one of open, held, closed, cancelled' }).text, 'Could not save: in.Parked must be one of open, held, closed, cancelled.');
});

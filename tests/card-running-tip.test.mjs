import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepName, cardModel } from '../web/model/card.js';
import { plainAct } from '../web/model/agent-act.js';
import { cardHtml } from '../web/card/view.js';
import { outcomes } from '../web/model/outcomes.js';
import { readFileSync } from 'node:fs';

test('a running tooltip names the step and says Running once', () => {
  assert.equal(stepName('build/make'), 'Making the change');
  assert.equal(stepName('x/deploy'), 'Deploy');
  assert.doesNotMatch(readFileSync(new URL('../web/card/view.js', import.meta.url), 'utf8'), /Running now/);
});

test('the engine\'s line of a run becomes plain words, never a command, a path or a result record', () => {
  for (const [raw, want] of [
    ['Bash: git add engine notes/a.svg && git status --short | gr', 'Getting the files ready to commit'],
    ['Bash: timeout 590 gh pr checks 12 --watch --fail-fast 2>&1 | tail -15', 'Waiting for the checks'],
    ['Bash: gh run list --branch main --limit 12 --json databaseId', 'Reading the checks'],
    ['Bash: timeout 500 node --test tests/a.test.mjs 2>&1 | tail -40', 'Running the tests'],
    ['Bash: cd /w/x; git commit -qam "Draw the edge"', 'Committing the change'],
    ['Bash: gh pr merge 12 --squash', 'Merging the pull request'],
    ['Running gh pr checks 29 --watch 2>&1 | grep -vE …', 'Waiting for the checks'],
    ['Running git status --short', 'Reading the change history'],
    ['Bash: cat a.md | head -5', 'Reading the files'],
    ["Running cat > a.mjs <<'E'…", 'Working in the terminal'],
    ['Running d="${HOME}/.claude" ls', 'Working in the terminal'], ["Running python3 - <<'EOF'", 'Working in the terminal'],
    ['Running a command', 'Working in the terminal'], ['Running echo ok', 'Working in the terminal'], ['Bash: true', 'Working in the terminal'],
    ['Read: /tmp/review/a/day-one.png', 'Reading day-one.png'],
    [`Read: /${'long/'.repeat(20)}`.slice(0, 80), 'Reading a file'],
    ['ScheduleWakeup: Check the pull request', 'Waiting to look again'],
    ['mcp__board__save_issue: X', 'Using a connected tool'],
    ['Running on the other machine (job f93864d13e14)', 'Working on the other machine'],
    ['PR 5 is open and the checks run. The build is pushed to `of/b-1`, bu', 'Pull request 5 is open and the checks run.'],
    ['Line 1 gets `not-yet`', 'Line 1 gets not-yet'],
    ['x'.repeat(80), `X${'x'.repeat(79)}…`],
    ['Running the tests', 'Running the tests'], ['Editing web/logic.js', 'Editing web/logic.js'], ['Read the learning section head', 'Read the learning section head'],
    ['RESULT: {"status":"done"}', null], ['{"a":1}', null], ['', null], [null, null]]) assert.equal(plainAct(raw), want, String(raw));
});

const tip = now => {
  const T = (id, parent, more) => ({ id, parent, title: id, stage: 'running', blockers: [], ...more });
  const by = Object.fromEntries(outcomes([T('P', null, { body: 'Done when\n- one\n' }), T('a', 'P', { line: 1, now })], { now: 5, runs: [{ ticket: 'a', state: 'running', started: 1 }] }).map(o => [o.id, o]));
  return cardHtml(cardModel(by.P, by)).match(/<span class="tb">[\s\S]*?<\/a>/)[0];
};

test('what the agent does now takes the place of "Making the change", and stands under a step that says more', () => {
  const now = tip({ step: 'build/make', label: 'Making the change', act: 'Bash: git push' });
  assert.match(now, /<span class="act">Pushing the branch<\/span>/);
  assert.doesNotMatch(now, /Making the change/);
  assert.match(tip({ step: 'build/make' }), /Making the change/, 'with nothing from the agent yet, the step still shows');
  assert.match(tip({ step: 'build/check', act: 'Read: /a/b.log' }), /Running the checks[\s\S]*<span class="act">Reading b\.log</);
});

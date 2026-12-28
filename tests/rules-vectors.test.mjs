// The page's Done when heading and open-intent rules answer every case of the shared vector file the Mac app also reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDoneHeading, isOpen, DONE_HEADING_ANY } from '../web/model/rules.js';
import { doneWhen } from '../web/model/outcomes.js';
import { briefOf } from '../web/model/pane.js';

const V = JSON.parse(readFileSync(new URL('./vectors/rules.json', import.meta.url), 'utf8'));

test('Done when heading vectors', () => {
  for (const c of V.doneHeading) assert.equal(isDoneHeading(c.line), c.heading, JSON.stringify(c.line));
});
test('open intent vectors', () => {
  for (const c of V.intentOpen) assert.equal(isOpen({ intent: c.intent ?? undefined }), c.open, String(c.intent));
});
test('both page readers use the one heading rule', () => {
  for (const c of V.doneHeading.filter(c => c.line.trim())) {
    const body = `Intro\n${c.line}\n- [ ] one`;
    assert.equal(doneWhen(body).length, c.heading ? 1 : 0, `doneWhen ${JSON.stringify(c.line)}`);
    assert.equal(briefOf(body).done.length > 0 && DONE_HEADING_ANY.test(body), c.heading, `briefOf ${JSON.stringify(c.line)}`);
  }
});

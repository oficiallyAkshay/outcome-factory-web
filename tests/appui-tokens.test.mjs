// The website's copy of the app's design tokens (mac/onboarding/appui.css) is the :root blocks of web/app.css, made by
// scripts/appui-tokens.mjs. A token changed in app.css without running the script fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appTokens, wantedBlock, haveBlock } from '../scripts/appui-tokens.mjs';

test('appui.css holds the token block of web/app.css :root, as the script writes it', () => {
  assert.ok(appTokens().length > 100, 'the script read the tokens of app.css');
  assert.ok(haveBlock(), 'appui.css has its token rule');
  assert.equal(haveBlock(), wantedBlock(), 'run node scripts/appui-tokens.mjs');
});

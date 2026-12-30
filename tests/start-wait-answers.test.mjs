import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../web/core/store.js';
import { get } from '../web/core/api.js';
import { startClocks, setLive } from '../web/ctl/load.js';
import { makeEnv, engineRoutes } from './fe-env.mjs';

test('a first read that is long but answered in parts is not "not answering"; only a silent engine is', async () => {
  makeEnv(engineRoutes({ tickets: [] }));
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    setLive('loading'); S.error = null;
    startClocks();
    await get('lanes'); // the engine answers one part of the read
    mock.timers.tick(10000);
    assert.equal(S.live, 'loading', 'an engine that answered is still being read');
    assert.equal(S.error, null);
    mock.timers.tick(10000); // nothing answered in the next 10 seconds
    assert.equal(S.live, 'offline');
    assert.match(S.error, /did not answer in 10 seconds/);
  } finally { mock.timers.reset(); }
});

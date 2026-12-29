// The Mac app's side of the page: window.of (the app's menu calls these), window.ofApp (its settings), window.ofUpdate (the update
// window), window.ofDictate (what dictation heard), window.ofWhisper (Voice settings' setup), and the bar report on resize.
// The list of both is mac/bridge.json, which tests/bridge.test.mjs checks against this file and against the app's sources.
import { S, invalidate } from '../core/store.js';
import { go, pushHash } from '../core/router.js';
import { $ } from '../core/mount.js';
import { loadTabRoutes } from '../core/persist.js';
import { tabRoute, VIEWS } from '../model/route.js';
import { drawCharts } from '../chart.js';
import { onResize } from '../graph/camera.js';
import { toggleHelp } from './chrome.js';
import { load } from './load.js';
import { installNative } from './setup.js';
import { installUpdateBridge } from './update.js';
import { tour } from './tour.js';
import { installDictate } from './dictate.js';
import { installVoice } from './voice.js';
import { installWhisper } from './whisper.js';
import { grabbed, testGrab, testVoice } from './attach.js';
import { setHidden, busy } from './sleep.js';
import { keepPlace } from './recycle.js';

export function installWindow() {
  installNative(); // window.ofApp
  installUpdateBridge(); // window.ofUpdate
  installDictate(); // window.ofDictate
  installVoice(); // window.ofVoice
  installWhisper(); // window.ofWhisper
  globalThis.of = {
    view: v => { const h = tabRoute(S.tabRoutes ?? loadTabRoutes(), v, null); if (h) return pushHash(h); return go({ view: VIEWS.includes(v) ? v : 'outcomes', id: v === 'outcomes' ? S.r.id : null, ticket: null }); },
    refresh: () => load(),
    filter: () => (S.r.view === 'outcomes' && S.r.id ? go({ tab: 'tickets' }) : go({ view: 'needs', ticket: null })),
    help: () => toggleHelp(true),
    tour: n => tour(n), // the tour, on the demo engine; from a real page it reloads on ?demo&tour=<n>
    grabbed: m => grabbed(m), // the screen region the app grabbed for a box's + menu: { key, name, type, data }, or { key } on Esc
    testGrab: m => testGrab(m), // test mode only (app launched with OF_TEST_GRAB): a fixed region of the page, sent to the ticket at once
    testVoice: m => testVoice(m), // test mode only (app launched with OF_VOICE_TEST_AUDIO and OF_VOICE_TEST_TICKET): the sound file, sent as a voice note at once
    busy: () => busy(), // work that must not stop (a recording, an upload, a send): the app does not free the page's memory meanwhile
    keep: () => keepPlace(), // the app is about to reload the page to free its memory: keep the drafts (ctl/recycle.js)
    hidden: h => { setHidden(h); }, // the window is minimized, covered or on another Space (true), or seen again (false): ctl/sleep.js
  };
  // The bar is reported again on a resize (the bar's draw reports it when it changed); the graph lays out to the new size.
  globalThis.addEventListener('resize', () => { invalidate('bar'); onResize($('main')); drawCharts($('main')); });
}

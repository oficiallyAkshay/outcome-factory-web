// The front end's boot file. The parts, and the rules they follow, are in docs/architecture/front-end.md:
//   core/   api, live, store, router, dispatch, mount, draw, model (no feature logic)
//   ctl/    one controller per feature; the only code that calls the engine and changes the state
// Inside the macOS app (window.webkit.messageHandlers.of), the page reports its bar layout so the app can drag the window from it.
import { inApp } from './core/bridge.js';
import { pruneSeen, isolate } from './core/persist.js';
import { S, onDraw, holdWhilePressed, version, asleep, invalidate } from './core/store.js';
import { draw } from './draw.js';
import { graphState } from './graph/camera.js';
import { install } from './core/dispatch.js';
import { restore, onRoute, settleRoute, routeListener } from './core/router.js';
import { base, startSendingTimes, configure } from './core/api.js';
import { configureTimes, moved } from './core/times.js';
import { resumeSaves } from './core/save.js';
import { savedAccent } from './core/model.js';
import { initResize } from './resize.js';
import { attachPlan } from './plan-hover.js';
import { attachZoom } from './ui/zoom.js';
import { restorePlace } from './ctl/recycle.js';
import { load, restoreSnapshot, startClocks, startLive } from './ctl/load.js';
import { startMeters } from './ctl/meters-read.js';
import { startWaiting } from './ctl/waiting.js';
import { applyRoute } from './ctl/nav.js';
import { applyAccent } from './ctl/setup.js';
import { wireCards } from './ctl/graph.js';
import { closePops } from './card/hover.js';
import { installWindow } from './ctl/native.js';
import { onRouteFresh } from './ctl/fresh.js';
import { tourBoot, startTour, useTourViews } from './ctl/tour.js';
import { whatsNewBoot } from './ctl/whatsnew.js';
import { watchPictures } from './core/retry-pic.js';
import * as tourViews from './views/tour.js';
useTourViews(tourViews);
import { startCells } from './slot-cells.js';
import { installDevHooks } from './ui/dev-hooks.js';
import { registerContracts } from './chat-contracts.js';
import './ctl/waiting.js'; import './ctl/answer.js'; import './ctl/compare.js'; import './ctl/pcard.js'; import './ctl/preview.js'; import './ctl/npm.js'; import './ctl/pagepress.js'; import './ctl/signin.js'; import './ctl/notes.js'; import './ctl/new.js'; import './ctl/lanes.js'; import './ctl/home.js'; import './ctl/statuses.js'; import './ctl/pause.js'; import './ctl/lessons.js'; import './ctl/chrome.js'; import './ctl/keys.js'; import './ctl/proof.js'; import './ctl/pchat.js'; import './ctl/qchat.js'; import './ctl/push.js';

registerContracts(); // the chat contracts of the proof and question kinds, once, before any chat can open (chat-contracts.js)
const params = new URLSearchParams(location.search);
S.chatPlant = params.has('chatPlant'); // only the chat press sets it
if (params.has('demo') || params.has('samples')) isolate(); // made-up data never writes, and never reads, what the real page keeps (core/persist.js)
const touring = params.has('demo') && params.has('tour'); // ?demo&tour=<stop>: the tour, on the demo engine
if (touring) tourBoot(); // the page stays hidden until the tour shows it as skeleton, so nothing real is seen for a frame
if (inApp()) document.documentElement.classList.add('in-app');
applyAccent(savedAccent());
pruneSeen(); // the "since you looked" times keep the newest 200 outcomes only
restoreSnapshot(); // the last answer, so a restart shows data at once
onDraw(draw);
holdWhilePressed(window); // no redraw between a press and its release
install(); // one listener per event type
if (!params.has('demo')) startCells(); // the header's local and remote cells (slot-cells.js); the demo starts them once its engine stands in, below
// The one route listener: the address becomes S.r once, its ticket is read fresh (go() and replace() too, not only a hashchange),
// and the card pops close.
const { routed, fromAddress } = routeListener(() => { applyRoute(); onRouteFresh(); closePops(); });
onRoute(routed);
watchPictures();
addEventListener('hashchange', moved);
addEventListener('popstate', moved);
addEventListener('hashchange', fromAddress);
addEventListener('popstate', fromAddress);
installWindow();
installDevHooks(); // ?debug=1 only
initResize();
attachPlan(document.getElementById('main'));
attachZoom(document);
wireCards();
startClocks();
{ // the page font swaps in late and changes how text wraps (ready can come before the swap, so loadingdone is the sign): every card and box is measured again once it is there, and a graph opens its first view again, since it was placed under tools that were a line taller in the fallback font
  const again = () => { for (const st of graphState.scopes.values()) st.view = null; invalidate(); };
  globalThis.document?.fonts?.ready?.then(again); globalThis.document?.fonts?.addEventListener?.('loadingdone', again);
}

// In the macOS app ⌘N is the menu key for a new outcome; in a browser it opens a window, so the page shows c.
(async () => {
  if (params.has('demo') || params.has('samples')) (await import('./demo.js')).installDemo({ mix: !params.has('demo') });
  if (params.has('demo')) startCells(); // the demo's idle cells draw the top bar's slot strip
  // Sample lessons stand in through the api layer, and only for a demo, samples or ?fixture=lessons: a plain page asks the engine alone,
  // so an engine without the lessons route is told so (api.missing) and never answered with made-up rows.
  if (params.has('demo') || params.has('samples') || params.has('fixture')) (await import('./fixtures/lessons.js')).installLessonsFixture(base(), { fallback: params.get('fixture') !== 'lessons' });
  configureTimes({ asleep, version, jobs: () => (S.runs ?? []).filter(r => r.state === 'running').length }); // the app's own word for a hidden window, and the jobs running when a click or save is made, which ride on its timing row (core/times.js)
  if (!params.has('demo')) configure({ retryReads: true }); // a read the engine refused is asked again (core/api.js)
  if (!params.has('demo')) startSendingTimes(); // the timing rows go to the engine about once a minute, from the first moment: a slow first read never holds them (core/times.js)
  restore(); // a reload keeps the page you were on
  restorePlace(); // and the drafts kept before the app freed the page's memory
  routed();
  resumeSaves(); // a save that waited when the window closed goes now, once
  await load();
  settleRoute(); // the redirects that need the outcomes (an outcome to open, the oldest question), once they are read
  startLive(params);
  startMeters();
  startWaiting();
  if (touring) startTour(params.get('tour')); // after the first read, so the sample is there
  else whatsNewBoot(); // What's new once after an update: it needs the engine's version from the first read
})();

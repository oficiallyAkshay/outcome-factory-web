// The first-run guide. A short film in the app's own cards (film.js) shows what Outcome Factory does with the person's
// own goal; then the setup steps (setup.js) make it real, through the app's bridge (mac/onboarding.swift).
// In a plain browser a stand-in answers for the app (standin.js), so the whole guide runs without it.
import { Film } from './film.js';
import { Setup } from './setup.js';
import { Dots } from './stage.js';
import { Aborted, reduced, settleAll } from './motion.js';
import { STORIES } from './stories.js';
import { markInner } from './mark.js';

const $ = id => document.getElementById(id);
const native = window.webkit?.messageHandlers?.onb;
const waiting = new Map();
let seq = 0;
window.onbReply = (id, result) => { waiting.get(id)?.(result); waiting.delete(id); };
const standin = native ? null : (await import('./standin.js')).standin;
const call = (op, args = {}) => native
  ? new Promise(ok => { const id = ++seq; waiting.set(id, ok); native.postMessage({ id, op, args }); })
  : standin(op, args);
const track = (event, props = {}) => { log(`step ${JSON.stringify(props)}`); return call('track', { event, props }); };
// In the app the page's beats and errors go to the dry-run log (the app writes nothing unless it runs with --dry-run).
const t0 = performance.now();
const log = line => { if (native) call('log', { line: `${((performance.now() - t0) / 1000).toFixed(1)}s ${line}` }); };
addEventListener('error', e => log(`error: ${e.message} at ${e.filename?.split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', e => { if (!(e.reason instanceof Aborted)) log(`error: ${e.reason?.stack ?? e.reason}`); });

document.querySelectorAll('svg[data-mark]').forEach(e => { e.innerHTML = markInner(); }); // every mark of this page comes from mark.js
$('alpha').textContent = 'Alpha. Some parts are not finished.';
const dom = {
  ob: $('ob'), art: $('art'), viewport: $('viewport'), open: $('open'), ask: $('ask'), goal: $('goal'), cap: $('cap'),
  pin: $('pin'), tray: $('tray'), setup: $('setup'), close: $('close'), fx: $('fx'), hint: $('hint'), skip: $('skip'),
};
const film = new Film(dom, { track });
const setup = new Setup(call, film);
const dots = new Dots($('dots'), 5);
let phase = 'film';
// Settings › Replay the introduction: the film only, then the last screen. No setup step, no setting, no outcome.
const params = new URLSearchParams(location.search);
const replay = params.has('replay');
setup.replay = replay;
// ?auto=goal (the app's --auto-goal, dry run only): the film plays through with that goal and no keys, up to Set up.
// Each wait is held 4 seconds first and logged, so a screenshot can catch it. An empty goal holds on the goal screen.
const auto = params.get('auto');
if (auto !== null) {
  let seen = null;
  const t = setInterval(() => {
    if (phase !== 'film') return clearInterval(t);
    const w = [...film.waiters][0];
    if (!w) { seen = null; return; }
    if (w !== seen) { seen = w; seen.at = performance.now(); log(`waiting: ${!dom.ask.hidden ? 'the goal' : !$('turn').hidden ? $('turn').textContent : !dom.hint.hidden ? dom.hint.textContent : 'Press Return'}`); return; }
    if (performance.now() - seen.at < 4000) return;
    if (!dom.ask.hidden) { if (!auto) return; dom.goal.value = auto; film.grow(); film.offer({ type: 'submit', value: { text: auto, story: null } }); return; }
    const key = !$('turn').hidden ? '2' : 'Enter'; // a question is answered with a number key
    log(`auto: ${key}`); film.offer({ type: 'keydown', key, target: document.body });
  }, 250);
}

async function main() {
  if (!replay) setup.boot();
  if (!replay && params.get('step') === 'connect') { // the menu's Sign in to Claude: straight to Connect your tools
    setup.direct = true; track('onboarding_step', { step: 'connect' });
    tidyAfterSkip(); film.clock.rush(false); phase = 'setup'; $('dots').hidden = true;
    return setup.start();
  }
  track('onboarding_step', { step: replay ? 'replay' : 'welcome' });
  try {
    dots.set(-1);
    log('beat 0: cold open');
    if (params.has('quick')) dom.art.style.opacity = 0.09; // a browser-only shortcut while working on the guide
    else await film.guard(film.coldOpen());
    film.clock.rush(false);
    dots.set(0);
    log('beat 1: the goal');
    const goal = await film.guard(film.askGoal());
    log(`goal: ${goal.story ?? 'own'}`);
    for (const [i, name, beat] of [[1, 'the plan', () => film.plan(goal)], [2, 'the run', () => film.run()], [3, 'the verdicts', () => film.verdict()]]) {
      film.clock.rush(false);
      dots.set(i);
      log(`beat ${i + 1}: ${name}`);
      await film.guard(beat()); // Skip ends the beat at once, whatever it waits on
    }
  } catch (e) {
    if (!(e instanceof Aborted)) { log(`error: ${e?.stack ?? e}`); throw e; }
    log('skipped');
    tidyAfterSkip();
  }
  log('setup');
  film.clock.rush(false);
  phase = 'setup';
  dots.set(4);
  $('dots').hidden = true;
  if (replay) { // the verdict's caption and the pinned goal leave with the film, as they do before setup
    log('replay: the last screen, no setup'); dom.skip.hidden = true; dom.pin.hidden = true; film.cap.hide(film.clock).catch(() => {});
    dom.ob.classList.remove('ending'); return setup.close(null);
  }
  await setup.start();
}

// Skipping the film leaves whatever was moving: put every layer where setup expects it, with a graph to dim.
function tidyAfterSkip() {
  for (const k of ['open', 'ask', 'pin', 'tray']) dom[k].hidden = true;
  dom.cap.querySelector('.cap-line').textContent = ''; dom.cap.querySelector('.cap-sub').textContent = '';
  dom.fx.textContent = ''; film.hint(null);
  dom.art.style.opacity = 0;
  settleAll(dom.ob); // endless ones (a key pulse, a spinner) are cancelled, not finished
  dom.ob.classList.remove('tray-up', 'waiting', 'ending');
  dom.viewport.setAttribute('aria-hidden', 'true');
  dom.viewport.hidden = false; dom.viewport.style.opacity = 1; // shown first: the camera measures it
  film.backdrop(); // a whole, finished plan behind setup, however far the film got
}

// ---- Input: the film waits for some keys and clicks; everything else goes to the step on screen ----

document.addEventListener('keydown', e => {
  if (phase === 'film') {
    if (e.key === 'Escape') { e.preventDefault(); return skip(); }
    if (e.target === dom.goal) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = dom.goal.value.trim().replace(/\s+/g, ' ');
        if (!text) { nudge(); return; }
        const story = Object.values(STORIES).find(s => s.goal === text)?.key ?? null;
        film.typing++;
        film.offer({ type: 'submit', value: { text, story } });
      }
      return;
    }
    if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return; // a focused chip, answer or button takes its own Return
    if (film.offer(e)) { e.preventDefault(); return; }
    if (e.key === 'Enter') { e.preventDefault(); film.clock.rush(true); } // Return hurries whatever is moving
    return;
  }
  setup.key(e);
});
document.addEventListener('click', e => {
  if (e.target.closest('#skip')) return skip();
  if (phase === 'film') {
    const chip = e.target.closest('.chip[data-story]');
    if (chip) return film.pickStory(chip.dataset.story);
    film.offer(e);
    return;
  }
  setup.click(e);
});
document.addEventListener('input', e => {
  if (e.target === dom.goal) { if (reduced.matches) film.hint(null); film.typing++; film.grow(); dom.ask.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', 'false')); return; }
  setup.input(e);
});
document.addEventListener('pointerdown', () => { setup.pointerAt = performance.now(); }, true);
document.addEventListener('change', e => setup.change(e));
addEventListener('resize', () => { if (!dom.ask.hidden) { film.sizeField(); film.grow(); } });

function skip() {
  if (phase !== 'film') return;
  track('onboarding_step', { step: 'skipped' });
  film.abort();
}
function nudge() {
  if (reduced.matches) { film.hint('Write what you want made, or pick one below.', 'turn'); return; }
  dom.ask.querySelector('.ask-field').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out' });
}

main();

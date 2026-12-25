// Voice settings (Settings > This Mac > Voice), setup-pick, setup-download and
// setup-done. Pure: the app's whisper object and the page's open setup in, markup out. The decisions are in model/whisper.js.
import { esc } from '../ui/html.js';
import { icon } from '../ui/icons.js';
import { MODEL_FACTS, whisperStep, progressOf, modelOf } from '../model/whisper.js';

const STEPS = ['Pick a model', 'Download', 'Ready'];
const stepsHtml = n => `<ol class="st-vsteps" aria-label="Setup">${STEPS.map((s, i) => `<li${i + 1 === n ? ' aria-current="step"' : ''}>${s}</li>`).join('')}</ol>`;
const sw = (on, label) => `<button type="button" class="st-sw" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="whisper:on"><i></i></button>`;
const btn = (act, label, cls = '') => `<button type="button" class="btn sm${cls ? ` ${cls}` : ''}" data-act="whisper:${act}">${esc(label)}</button>`;
const row = (title, sub, ctl) => `<div class="st-row"><div class="st-t"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div><div class="st-c">${ctl}</div></div>`;
const foot = (note, buttons) => `<div class="st-vfoot">${note ? `<span>${esc(note)}</span>` : ''}${buttons}</div>`;
const dots = ([n, word]) => `<span class="st-dots" aria-hidden="true">${[1, 2, 3].map(i => `<i${i <= n ? ' class="f"' : ''}></i>`).join('')}</span>${esc(word)}`;
const onMac = m => `${m.name} · ${m.mb} MB on this Mac`;

function restHtml(w) {
  const m = modelOf(w, w.model);
  const sub = w.on ? 'Dictation in the answer and new-goal boxes uses Whisper.' : m ? 'Off: dictation uses Apple\'s speech.' : 'Dictation in the answer and new-goal boxes. Off until a model is on this Mac.';
  return `<div class="st-card">${row('Whisper', sub, sw(w.on, 'Whisper'))}${row('Model', m ? onMac(m) : 'None downloaded', btn('setup', m ? 'Change' : 'Set up'))}</div>`;
}

function pickHtml(w, setup) {
  const pick = setup.pick ?? w.preset;
  const cards = (w.models ?? []).map(m => {
    const f = MODEL_FACTS[m.key], on = m.key === pick;
    return `<button type="button" class="st-mdl" role="radio" aria-checked="${on}" data-act="whisper:pick:${esc(m.key)}">
      <span class="st-mtop"><b>${esc(m.name)}</b>${m.key === w.preset ? '<span class="st-mtag">Default</span>' : ''}<span class="st-radio" aria-hidden="true"></span></span>
      <span class="st-facts"><span>Download</span><span>About ${esc(m.mb)} MB</span>${f ? `<span>Speed</span><span>${dots(f.speed)}</span><span>Accuracy</span><span>${dots(f.accuracy)}</span>` : ''}</span></button>`;
  }).join('');
  return stepsHtml(1) + `<div class="st-models" role="radiogroup" aria-label="Model">${cards}</div>`
    + foot('You can change the model later.', btn('close', 'Cancel') + btn('get', 'Download', 'acc'));
}

function downloadHtml(w) {
  const j = w.job, m = modelOf(w, j.model) ?? { name: j.model, mb: 0 };
  if (j.state === 'failed') {
    return stepsHtml(2) + `<div class="st-card st-vpad"><b>${esc(m.name)}</b><p class="st-res err" role="alert">The download failed: ${esc(String(j.error ?? 'no reason given').replace(/[.\s]+$/, ''))}. Dictation still uses Apple's speech.</p></div>`
      + foot('', btn('cancel', 'Cancel') + btn(`retry:${j.model}`, 'Try again', 'acc'));
  }
  const checking = j.state === 'checking', p = checking ? { mb: `${m.mb} of ${m.mb} MB`, pct: 100 } : progressOf(j, w.models);
  return stepsHtml(2) + `<div class="st-card st-vpad"><b>${esc(m.name)}</b>
    <div class="st-bar" role="progressbar" aria-label="${esc(`${m.name} download`)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.pct}"><i style="width:${p.pct}%"></i></div>
    <div class="st-prog" role="status"><span>${checking ? 'Checking the model on this Mac…' : esc(p.mb)}</span><span>${checking ? '' : `${p.pct}%`}</span></div></div>`
    + foot('You can keep working. The download goes on in the background.', btn('cancel', 'Cancel'));
}

function doneHtml(w) {
  const m = modelOf(w, w.model);
  return stepsHtml(3) + `<div class="st-card"><div class="st-row"><div class="st-vok"><span class="st-okmark">${icon('check', 14)}</span><div class="st-t"><b>Whisper is ready</b><span>${esc(onMac(m))}</span></div></div><div class="st-c">${sw(w.on, 'Whisper')}</div></div>
    ${row('Model', m.name, btn('setup', 'Change'))}</div>` + foot('', btn('close', 'Done', 'acc'));
}

// The Voice page's body: w is S.app.whisper, setup is S.whisperSetup.
export function whisperHtml(w, setup) {
  const step = whisperStep(w, setup);
  const body = step === 'pick' ? pickHtml(w, setup) : step === 'download' ? downloadHtml(w) : step === 'done' ? doneHtml(w) : restHtml(w);
  return `<section class="sec st-voice">${body}</section>`;
}

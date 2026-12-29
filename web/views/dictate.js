// The mic of the answer box and the new-goal box, one component
// for both. mic: null when nobody can hear it (a browser, or an app too old for dictation); else { state, why } for this field:
// state 'on' while it listens, 'denied' or 'error' with why (a key of DICTATE_WORDS), null at rest.
import { esc } from '../ui/html.js';
import { micIcon, shareIcon } from '../ui/icons.js';
import { DICTATE_WORDS, deniedOf } from '../model/dictate.js';

// The mic button, then while it listens the listening strip. fid: the field it types into.
export function micHtml(fid, mic) {
  if (!mic) return '';
  const on = mic.state === 'on', off = mic.state === 'denied';
  const label = on ? 'Stop dictation' : 'Dictate';
  const btn = `<button type="button" class="qmic${on ? ' on' : ''}${off ? ' off' : ''}" data-act="dictate:${esc(fid)}" aria-label="${label}" title="${label}" aria-pressed="${on}">${micIcon(off)}</button>`;
  const strip = on ? '<span class="listen" role="status"><i class="rec" aria-hidden="true"></i><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>Listening</span>' : '';
  return btn + strip;
}

// The line under the box when dictation cannot run: the field still takes typing.
export function micNoteHtml(fid, mic) {
  if (!mic || (mic.state !== 'denied' && mic.state !== 'error')) return '';
  const why = DICTATE_WORDS[mic.why] ? mic.why : 'failed';
  const fix = deniedOf(why)
    ? `<button type="button" class="lnk" data-act="dictfix:${why}">Open <span class="lg">System </span>Settings</button>`
    : `<button type="button" class="lnk" data-act="dictate:${esc(fid)}">Try again</button>`;
  return `<div class="micnote${deniedOf(why) ? '' : ' bad'}" role="status">${shareIcon(deniedOf(why) ? 'lock' : 'problems', 14)}<span>${DICTATE_WORDS[why]}</span>${fix}</div>`;
}

// The field's hint while it listens.
export const listeningHint = (mic, hint) => (mic?.state === 'on' ? 'Listening…' : hint);

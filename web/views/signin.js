import { signInOf } from '../model/questions.js';
import { esc } from '../ui/html.js';
import { rel } from '../ui/time.js';
import { button } from '../ui/parts.js';
// The sign-in card of a question whose cause is a sign-in (model/questions.js signInOf): the site, its words, and the buttons of its state.
// "Open <site>" is a normal https link; in the app it opens the owner's own Chrome (ctl/signin.js). It never names the jobs' hidden Chrome.
// st: what the page did, by `si:<ticket>` in the preview state ({ opened, busy, err }).
export function signInHtml(a, { preview = {}, phone = false } = {}) {
  const st = preview[`si:${a.t.id}`] ?? {}, s = signInOf(a.q, { phone, st });
  if (!s) return '';
  const id = esc(a.t.id), site = esc(s.site);
  const open = button('sm', `data-act="chromeopen" data-id="${id}" href="${esc(s.href)}" target="_blank" rel="noopener"`, `Open ${site} ↗`, { tag: 'a' });
  const check = button('sm', `data-act="signincheck" data-id="${id}"${s.state === 'checking' ? ' disabled aria-busy="true"' : ''}`, s.state === 'checking' ? 'Checking…' : 'Check now');
  const at = s.lookedAt != null ? ` Looked ${rel(s.lookedAt)}.` : '';
  const say = { out: `Sign in to ${site} with your own Chrome.`, opened: 'This closes by itself when you are signed in.', checking: `Looking at ${site} now.`,
    still: `Still signed out of ${site}.${at}`, done: `Signed in to ${site}. This closes by itself.`,
    away: `Sign in to ${site} with Chrome on ${s.mac ? esc(s.mac) : 'the Mac that runs Outcome Factory'}.` }[s.state];
  const btns = { out: open, opened: open + check, checking: open + check, still: open + check, done: '', away: '' }[s.state];
  const err = st.err ? `<p class="msg-err" role="status">${esc(st.err)}</p>` : '';
  return `<div class="qpv qsi" data-signin="${s.state}"><span class="f" role="status">${say}</span>${btns}${err}</div>`;
}

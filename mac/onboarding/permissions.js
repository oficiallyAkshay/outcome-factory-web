// The macOS permissions list for the setup guide. The app answers the `permissions` op with items
// ({ id, name, why, state, line, action? }); this turns them into HTML and a click into an op to send.
import { esc } from './steps.js';

const MARK = { ok: 'done', denied: 'fail', todo: 'ask', off: 'skip', unneeded: 'skip' };
const WORD = { ok: 'allowed', denied: 'blocked', todo: 'not asked yet', off: 'off', unneeded: 'not needed' };

export function permissionsHtml(items) {
  if (!items?.length) return '<div class="ob-busy" role="status">Reading what macOS allows…</div>';
  return `<div class="ob-tools ob-perms">${items.map(it => {
    const a = it.action;
    return `<section class="ob-tool ob-perm ${esc(it.state)}" aria-label="${esc(it.name)}">
      <div class="ob-tool-h"><i class="ob-mk ${MARK[it.state] ?? 'skip'}" aria-hidden="true"></i>
        <div><b>${esc(it.name)}</b><span class="ob-why">${esc(it.why)}</span></div>
        <div class="ob-tool-a">${a ? `<button class="btn ${it.state === 'ok' || it.state === 'off' ? '' : 'pri'}" data-perm-op="${esc(a.op)}" data-perm-id="${esc(it.id)}">${esc(a.label)}</button>` : ''}</div></div>
      <div class="ob-line ob-perm-line ${it.state === 'denied' || it.state === 'todo' ? 'todo' : it.state === 'ok' ? 'ok' : ''}">${esc(it.line)}<span class="sr">, ${WORD[it.state] ?? ''}</span></div>
    </section>`;
  }).join('')}</div>`;
}

/** A click target (or anything inside a permission button) -> { op, args: { id } }, else null. */
export function permissionClick(el) {
  const b = el?.closest?.('[data-perm-op]');
  if (!b) return null;
  const { permOp: op, permId: id } = b.dataset;
  return op && id ? { op, args: { id } } : null;
}

// Before the repository step looks for copies on this Mac: say why macOS is about to ask, and offer a way round it.
// state is the files card's state (todo, denied, ok); asking is true while the macOS prompt is up.
export function folderAskHtml({ state, asking } = {}) {
  if (state === 'ok') return '';
  if (state === 'denied') return `<div class="ob-ask" role="group" aria-label="Folder access">
    <b>macOS blocked a folder</b>
    <p class="ob-why">Outcome Factory cannot look in it. Choose each folder yourself, or allow Outcome Factory in System Settings.</p>
    <div class="ob-ask-a"><button class="btn" data-perm-op="permissionFix" data-perm-id="files">Open privacy settings</button></div></div>`;
  return `<div class="ob-ask" role="group" aria-label="Find your repositories on this Mac">
    <b>Find your repositories on this Mac</b>
    <p class="ob-why">Outcome Factory can look for copies of these repositories in your Desktop, Documents and Downloads folders. It reads only folder names and changes nothing.</p>
    <p class="ob-why">macOS asks you first, once for each folder. Choose Allow.</p>
    <div class="ob-ask-a">${asking ? '<span class="ob-busy" role="status">Waiting for your answer in the macOS window…</span>'
      : '<button class="btn pri" data-act="folders-allow">Look on this Mac</button><button class="btn ghost" data-act="folders-skip">Choose folders</button>'}</div></div>`;
}

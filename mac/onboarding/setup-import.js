// "Bring your setup": the panel on the first screen that starts from a setup the person already has
// (a config repository with outcome-factory.json, runbooks and dotfiles) instead of a fresh one.
// The app runs the engine's `install`; each of its lines comes back as { ok, kind, name, detail, fix }.
import { esc } from './steps.js';

// What the person sees for one line of the install: links are dotfiles put in place, tools are programs it needs.
export function plainLine(l) {
  if (l.kind === 'link') return { ok: l.ok, name: l.name.replace(/^.*\//, ''), detail: l.ok ? 'In place.' : (l.detail || 'Not in place.'), fix: l.ok ? '' : (l.fix || '') };
  if (l.kind === 'tool') return { ok: l.ok, name: l.name, detail: l.ok ? 'Installed.' : 'Not installed.', fix: l.ok ? '' : (l.fix || '') };
  return { ok: l.ok, name: l.name, detail: l.detail || '', fix: l.ok ? '' : (l.fix || '') };
}

// state: { open, source, busy, error, result: { ok, folder, lines } }
export function setupImportHtml(st = {}) {
  if (!st.open) return `<button class="btn ghost sm ob-import-open" data-act="import-open">Use an existing setup…</button>`;
  const lines = (st.result?.lines ?? []).map(plainLine);
  const bad = lines.filter(l => !l.ok);
  return `<div class="ob-import" role="group" aria-label="Use an existing setup">
    <b>Use an existing setup</b>
    <p class="ob-why">Start from a repository that holds your Outcome Factory settings, runbooks and dotfiles.</p>
    <div class="ob-import-row">
      <input id="import-source" type="text" spellcheck="false" placeholder="Git link or folder" value="${esc(st.source ?? '')}" ${st.busy ? 'disabled' : ''}>
      <button class="btn sm" data-act="import-folder" ${st.busy ? 'disabled' : ''}>Choose folder…</button>
      <button class="btn pri sm" data-act="import-run" ${st.busy || !(st.source ?? '').trim() ? 'disabled' : ''}>Bring it in</button>
    </div>
    ${st.busy ? `<div class="ob-line" role="status">${esc(st.busy)}</div>` : ''}
    ${st.error ? `<div class="ob-line todo" role="alert">${esc(st.error)}</div>` : ''}
    ${st.result?.ok ? `<div class="ob-line" role="status">${bad.length ? `Your setup is in. ${bad.length === 1 ? 'One thing still needs you' : `${bad.length} things still need you`}:` : 'Your setup is imported. Everything in it works.'}</div>` : ''}
    ${bad.length ? `<ul class="ob-import-list">${bad.map(l => `<li><b>${esc(l.name)}</b> ${esc(l.detail)}${l.fix ? ` <span class="ob-fix">${esc(l.fix)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    <button class="btn ghost sm" data-act="import-close" ${st.busy ? 'disabled' : ''}>${st.result?.ok ? 'Done' : 'Cancel'}</button>
  </div>`;
}

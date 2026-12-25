// The setup page's markup: pure functions from data to HTML. The clock comes in as options.now. The data functions are in ./setup-model.js.
import { icon, shareIcon } from '../ui/icons.js';
import { NAME_MAX } from '../model/status.js';
import { cellHtml } from '../ui/cells.js';
import { esc } from '../ui/html.js';
import { MAX_SLOTS, LIMIT_WORD, gb, pausedOf, totalOf, cellCounts, cellRange, railwayLine, rolesView, ACCENT, ACCENTS, accentOk, laneDraft, laneClash, lanesDirty } from '../model/setup.js';
import { wsName } from '../model/words.js';
import { streamSlots } from '../model/lanes.js';
import { slotStepHtml, holdMark, countInput } from './slots.js';
import { MEANS, WRITES, statusDraft, statusDirty, statusAsks, statusMissing } from '../model/statuses.js';
import { productLabel } from '../model/update.js';
import { sharedKinds, lastShare } from '../model/sharing.js';
import { whisperHtml } from './whisper.js';
import { WORDS } from '../model/push.js';

// ---- Pieces ---------------------------------------------------------------------------------------------
const result = (id, msg) => (msg && msg.id === id && msg.text ? `<p class="st-res ${msg.err ? 'err' : 'ok'}" role="${msg.err ? 'alert' : 'status'}"${msg.err ? ` data-why="save_failed_${esc(String(id).replace(/\W/g, '_').toLowerCase())}"` : ''}>${esc(msg.text)}</p>` : '');
const busyMark = (id, pending) => (pending?.[id] ? '<span class="st-busy" aria-hidden="true"></span>' : '');

function sw(act, on, label, id, pending, cls = '') {
  const busy = !!pending?.[id];
  return `<button type="button" class="st-sw${cls ? ` ${cls}` : ''}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${esc(act)}" ${busy ? 'disabled aria-busy="true"' : ''}><i></i></button>`;
}
// The Slots stepper: −, the count (a typed number, Enter saves it), +, and the saving mark in a place of its own (views/slots.js holdMark).
function stepper(label, value, actDown, actUp, { id, pending, canDown = true, canUp = true, lo, hi }) {
  const busy = !!pending?.[id];
  return `<div class="st-step" role="group" aria-label="${esc(label)}">
    <button type="button" class="btn sm" data-act="${esc(actDown)}" aria-label="One fewer slot" ${canDown ? '' : 'disabled'}>−</button>
    ${countInput(`slotkey:${id}`, value, label, { lo, hi, busy })}
    <button type="button" class="btn sm" data-act="${esc(actUp)}" aria-label="One more slot" ${canUp ? '' : 'disabled'}>+</button>
    ${holdMark(busy)}</div>`;
}
const row = (title, hint, control, extra = '') => `<div class="st-row"><div class="st-t"><b>${esc(title)}</b>${hint ? `<span>${hint}</span>` : ''}</div><div class="st-c">${control}</div>${extra}</div>`;
const section = (label, body) => `<section class="sec">${label ? `<div class="lab">${esc(label)}</div>` : ''}${body}</section>`;
// Slots as the rail's square cells: a slot in use is the running outline with its travelling light, a free one an empty well.
const cells = (n, of) => (of > 0 ? `<span class="cells" role="img" aria-label="${esc(`${n} of ${of} in use`)}">${Array.from({ length: Math.min(of, 40) }, (_, i) => cellHtml(i < n ? 'r' : 'n')).join('')}${of > 40 ? `<em>+${of - 40}</em>` : ''}</span>` : ''); // a picture: the Runs page it once opened is dropped

// ---- General: whether the factory starts work, and its name, in one card -------------------------------
// Until the config or the stats arrive the state is not known: the switch is off and says so, never a guessed Running.
function generalHtml(view) {
  const known = !(view.config == null && view.stats == null), paused = known && pausedOf(view);
  const run = row(known ? (paused ? 'Paused' : 'Running') : 'Reading…', known ? (paused ? 'Starts no new tickets. Runs already going finish.' : 'Starts tickets as slots come free.') : 'Reading the factory state from Outcome Factory.',
    `${busyMark('pause', view.pending)}${sw('set:pause', known && !paused, 'Factory running', 'pause', known ? view.pending : { pause: true })}`, known ? result('pause', view.msg) : '');
  const name = row('Factory name', 'Shown at the top of every page.', `<span class="st-fc"><input class="inp st-name" id="st-name" type="text" maxlength="${NAME_MAX}" value="${esc(view.name)}" placeholder="Outcome Factory" aria-label="Factory name" autocomplete="off" spellcheck="false"></span>`);
  return section('', `<div class="st-card">${run}${name}</div>`);
}

// ---- Phone alerts: this device's switch. `p` is S.push (ctl/push.js); null until the page has read the engine and the browser.
function phoneHtml(p) {
  if (!p) return section('', '<div class="skel"></div>');
  const [word, hint] = WORDS[p.phase], can = p.phase === 'on' || p.phase === 'off';
  const msg = p.msg?.text ? `<p class="st-res ${p.msg.err ? 'err' : 'ok'}" role="${p.msg.err ? 'alert' : 'status'}"${p.msg.err ? ' data-why="save_failed_push"' : ''}>${esc(p.msg.text)}</p>` : '';
  const ctl = `${busyMark('push', { push: p.busy })}${can ? sw(`push:${p.phase === 'on' ? 'off' : 'on'}`, p.phase === 'on', 'Alerts on this device', 'push', { push: p.busy }) : ''}`;
  const test = p.phase === 'on' ? row('Test alert', `Sends one alert to every saved device${p.count ? `: ${p.count} saved` : ''}.`, `<button type="button" class="btn sm" data-act="push:test"${p.busy ? ' disabled' : ''}>Send a test</button>`) : '';
  return section('', `<div class="st-card">${row(word, hint, ctl, msg)}${test}</div>`);
}

// ---- Slots: this machine, the advice, the count ---------------------------------------------------------
function slotsHtml(view) {
  const host = view.stats?.host, total = totalOf(view), used = view.stats?.slots?.used ?? 0, adv = host?.advice;
  const figs = host ? `<p class="st-host" aria-label="This machine">${esc(host.cores ?? '–')} cores · ${esc(gb(host.memory) ?? '–')} memory · load ${Number.isFinite(host.load) ? esc(host.load.toFixed(1)) : '–'}</p>` : '';
  const limit = LIMIT_WORD[adv?.limit];
  const advice = Number.isInteger(adv?.slots)
    ? `<div class="st-adv"><p>Recommended: ${esc(adv.slots)} ${adv.slots === 1 ? 'slot' : 'slots'}${limit ? `, limited by ${limit}` : ''}.</p>${adv.slots !== total ? `<button type="button" class="btn sm acc" data-act="set:slots:advice" ${view.pending?.slots ? 'disabled' : ''}>Use ${esc(adv.slots)}</button>` : ''}</div>`
    : `<p class="st-note">${host ? 'No advice from Outcome Factory yet.' : 'Outcome Factory does not report this machine yet.'}</p>`;
  const count = total == null ? '' : row('Slots', `${used} in use`,
    `${cells(used, total)}${stepper('Slots', total, 'set:slots:-1', 'set:slots:+1', { id: 'slots', pending: view.pending, canDown: total > 1, canUp: total < MAX_SLOTS, lo: 1, hi: MAX_SLOTS })}`, result('slots', view.msg));
  return section('', `<div class="st-card st-slots">${count}${cellsRowHtml(view)}${advice}${figs}</div>`);
}

// ---- Cells: this Mac's count and the other machine's, set through PUT /api/config/slots; Railway's through PUT /api/cells/limits --
// The counts come from GET /api/cells (the header strip's route); while a save is on its way the row shows the counts it sends.
// Each count is a spin button between − and +: Tab reaches it, the arrow keys step it, a typed number saves on Enter (ctl/setup.js),
// and each step saves at once. A save disables nothing and its mark keeps its place, so no control moves.
// With a burst block in the engine a third count, On Railway, is the limit of its cells, and a line under the row says how many
// are up now (model/setup.js railwayLine).
const CELL_WHERE = { local: 'on this Mac', remote: 'on the other machine', burst: 'on Railway' };
function cellStep(which, label, n, c, busy) {
  const [lo, hi] = cellRange(which, c), where = CELL_WHERE[which];
  const btn = (by, sign, words, ok) => `<button type="button" class="btn sm" data-act="set:cells:${which}:${by}" aria-label="${words}" ${ok ? '' : 'disabled'}>${sign}</button>`;
  return `<span class="st-cstep"><span class="st-clab" aria-hidden="true">${esc(label)}</span><span class="st-step" role="group" aria-label="${esc(label)}">
    ${btn('-1', '−', `One fewer cell ${where}`, n > lo)}
    ${countInput(`cellkey:${which}`, n, label, { lo, hi, busy })}
    ${btn('+1', '+', `One more cell ${where}`, n < hi)}</span></span>`;
}
function cellsRowHtml(view) {
  const read = cellCounts(view.cells);
  if (!read) return '';
  const busy = !!view.pending?.cells, c = busy && view.cellsWant ? { ...read, ...view.cellsWant, total: view.cellsWant.local + (view.cellsWant.remote ?? 0) } : read;
  const steps = cellStep('local', 'This Mac', c.local, c, busy) + (c.remote == null ? '' : cellStep('remote', 'On the other machine', c.remote, c, busy))
    + (c.burst == null ? '' : cellStep('burst', 'On Railway', c.burst, c, busy));
  const railway = railwayLine(view.cells);
  return row('Where they run', 'Slots split by machine.', `<span class="st-cells">${steps}</span>${holdMark(busy)}`,
    (railway ? `<p class="st-rail" role="status"><b>Railway</b> ${esc(railway)}</p>` : '') + result('cells', view.msg));
}

// ---- Work streams: the repositories (or teams) each one takes, and its slots ------------------------------------------
// The lists are a draft that Save sends whole; a stream's slots save at once, alone. Save sends the whole model; the engine keeps each stream's listed outcomes, mode and
// slots, and the catch-all stream takes everything else.
function streamsHtml(view) {
  if (!view.laneCfg) return section('', view.lanesRead ? '<p class="zero">Outcome Factory does not report its work streams yet.</p>' : '<div class="skel"></div>');
  const d = view.ldraft ?? laneDraft(view.laneCfg), kind = d.key === 'team' ? 'Teams' : 'Repositories', busy = !!view.pending?.lanes;
  const clash = laneClash(d, wsName), dirty = lanesDirty(d, view.laneCfg);
  // Each stream's slots: the same control as on its graph, one number in both places (ctl/lanes.js slotsWrite).
  // Every row is a subgrid of the card's columns (setup.css .st-ws): name, field, cells, count, − and +, so they line up on all rows.
  const rows = d.lanes.map((l, i) => { const step = slotStepHtml(streamSlots(view.laneCfg, l.id, view.stats), view.pending), name = wsName(l.id); return l.catchAll
    ? `<div class="st-row st-wrow st-wall"><div class="st-t"><b>${esc(name)}</b><span>Every ${d.key === 'team' ? 'team' : 'repository'} no other work stream takes.</span></div>${step}</div>`
    : `<div class="st-row st-wrow"><div class="st-t"><b>${esc(name)}</b></div><input class="inp st-in" data-lane="lane:${i}:values" value="${esc(l.values)}" placeholder="Separate with commas" aria-label="${esc(`${kind} of ${name}`)}" autocomplete="off" spellcheck="false">${step}</div>`; }).join('');
  const save = dirty || clash || (view.msg?.id === 'lanes') ? `<div class="st-row st-wsave st-savebar">${clash ? `<p class="st-res err" role="alert" data-why="streams_clash">${esc(clash)}</p>` : result('lanes', view.msg) || '<span></span>'}
    <div class="st-c"><button type="button" class="btn sm acc" data-act="lanes:save" ${dirty && !clash && !busy ? '' : 'disabled'}${busy ? ' aria-busy="true"' : ''}>${busy ? 'Saving…' : 'Save'}</button>${busyMark('lanes', view.pending)}</div></div>` : '';
  return section('', `<div class="st-wsq"><div class="st-card st-ws">${rows}${save}</div></div>`);
}

// ---- Statuses: what each tracker status means, and where a write moves a ticket ---------------------------
// The four meanings are a visible switcher; a write's status is a drop-down (a tracker can have many). A write that two
// statuses fit comes first, as a question with no pick made: Outcome Factory moves nothing there until the owner picks.
const TRACKER = { linear: 'Linear', 'github-issues': 'GitHub Issues' };
const chips = (label, opts, cur, act, busy) => `<div class="st-chips" role="group" aria-label="${esc(label)}">${opts.map(([k, word, hint]) =>
  `<button type="button" class="chip" aria-pressed="${k === cur}" data-act="${esc(act)}:${esc(k)}"${hint ? ` title="${esc(hint)}"` : ''}${busy ? ' disabled' : ''}>${esc(word)}</button>`).join('')}</div>`;
function statusesHtml(view) {
  const v = view.statuses;
  if (v === undefined) return section('', '<div class="skel"></div>');
  if (v === null) return section('Statuses', '<p class="zero">This Outcome Factory cannot show its tracker statuses yet.</p>');
  if (v.error) return section('Statuses', `<div class="st-card"><div class="st-row"><p class="st-res err" role="alert" data-why="statuses_load_failed">Could not load the statuses: ${esc(String(v.error).replace(/[.\s]+$/, ''))}.</p><div class="st-c"><button type="button" class="btn sm" data-act="stat:load">Try again</button></div></div></div>`);
  const d = view.sdraft ?? statusDraft(v), busy = !!view.pending?.statuses, name = TRACKER[v.tracker] ?? v.tracker;
  const teams = new Set(v.statuses.map(s => s.team).filter(Boolean)).size > 1;
  const asks = statusAsks(d, v).map(a => `<div class="st-row st-ask"><div class="st-t"><b>${esc(WRITES.find(([k]) => k === a.stage)?.[1] ?? a.stage)}: which status?</b>
      <span>${esc(`"${a.status}" fits ${a.fits.join(' and ')}. Outcome Factory moves no ticket there until you pick one.`)}</span></div>
    <div class="st-c">${chips(`Status for ${a.stage}`, a.fits.map(f => [f, f]), null, `stat:out:${a.stage}`, busy)}</div></div>`).join('');
  // Rows that need a look (unmapped, or changed from the default as saved) come first; the rest follow, dense. The split reads the saved
  // state, not the draft, so a row never moves while it is being edited.
  const saved = statusDraft(v), look = s => saved.in[s.name] == null || saved.in[s.name] !== s.default;
  const statRow = s => {
    const cur = d.in[s.name], changed = cur !== s.default;
    const where = [s.type && `${name} category: ${s.type}`, teams && s.team && `team ${s.team}`].filter(Boolean).join(' · ');
    const note = cur == null ? '<span class="st-lbl warn">Not mapped. Its tickets are held.</span>' : changed ? `<span class="st-lbl">Default: ${esc(MEANS.find(([k]) => k === s.default)?.[1] ?? 'not mapped')}</span>` : '';
    return `<div class="st-row"><div class="st-t"><b>${esc(s.name)}</b>${where || note ? `<span>${esc(where)}${where && note ? ' · ' : ''}${note}</span>` : ''}</div>
      <div class="st-c">${chips(`${s.name} means`, MEANS, cur, `stat:in:${s.name}`, busy)}${changed && s.default != null ? `<button type="button" class="btn sm ghost" data-act="stat:reset:${esc(s.name)}"${busy ? ' disabled' : ''}>Reset</button>` : ''}</div></div>`;
  };
  const first = v.statuses.filter(look), rest = v.statuses.filter(s => !look(s));
  const rows = (first.length ? `<div class="st-sub">Needs a look</div>${first.map(statRow).join('')}` : '') + (rest.length ? `<div class="st-sub">${first.length ? 'Mapped as expected' : 'All mapped as expected'}</div>${rest.map(statRow).join('')}` : '');
  const names = [...new Set(v.statuses.map(s => s.name))];
  const writes = v.writes.map(w => {
    const cur = d.out[w.stage], label = WRITES.find(([k]) => k === w.stage)?.[1] ?? w.stage;
    const opts = [...new Set([...names, ...(cur ? [cur] : [])])];
    const sub = statusMissing(d, w) ? `<span class="st-lbl warn">${esc(`${name} has no "${cur}". Nothing is written.`)}</span>` : cur !== (w.default ?? null) ? `<span>Default: ${esc(w.default ?? 'nothing')}</span>` : '';
    return `<div class="st-row"><div class="st-t"><b>${esc(label)}</b>${sub}</div><div class="st-c">
      <select class="inp st-in" data-act="stat:out:${esc(w.stage)}" aria-label="${esc(`${label}: status`)}"${busy ? ' disabled' : ''}>
        <option value=""${cur == null ? ' selected' : ''}>Nothing</option>${opts.map(o => `<option value="${esc(o)}"${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div></div>`;
  }).join('');
  const dirty = statusDirty(d, v);
  const save = dirty || view.msg?.id === 'statuses' ? `<div class="st-row st-wsave st-savebar">${result('statuses', view.msg) || '<span></span>'}
    <div class="st-c">${dirty ? `<button type="button" class="btn sm" data-act="stat:undo"${busy ? ' disabled' : ''}>Undo changes</button>` : ''}<button type="button" class="btn sm acc" data-act="stat:save" ${dirty && !busy ? '' : 'disabled'}${busy ? ' aria-busy="true"' : ''}>${busy ? 'Saving…' : 'Save'}</button>${busyMark('statuses', view.pending)}</div></div>` : '';
  return (asks ? section('Needs you', `<div class="st-card st-asks">${asks}</div>`) : '')
    + section(`${name} statuses`, `<div class="st-card st-stat">${rows}</div>`)
    + section('Where Outcome Factory moves a ticket', `<div class="st-card st-stat">${writes}${save}</div>`);
}

// ---- Tools by role --------------------------------------------------------------------------------------
// Up to five tools are a visible row of choices; six or more are a drop-down.
// The logos the page ships (web/integrations); a tool without one gets its initial on a tile.
const LOGOS = { 'trash-panda': 'trash-panda.png', 'claude-swap': 'claude-swap.svg', poolshark: 'poolshark.svg', 'mission-status': 'mission-status.png' };
const logo = t => t.logo || LOGOS[t.id] ? `<img class="tlogo" src="${esc(t.logo || `integrations/${LOGOS[t.id]}`)}" alt="" width="20" height="20">`
  : `<span class="tl tmono" aria-hidden="true">${esc(String(t.name ?? t.id).trim().charAt(0).toUpperCase())}</span>`;
// A menu picker, after Linear's property menus: the chosen tool on the button, every tool in the menu.
function pickerHtml(r, busy) {
  const pick = r.tools.find(t => t.id === r.chosen);
  if (!r.tools.length) return '<span class="f">None available</span>';
  return `<details class="tpick"${busy ? ' aria-busy="true"' : ''}><summary class="tbtn" aria-label="${esc(r.name ?? r.role)}: ${esc(pick?.name ?? 'Choose')}">${pick ? `${logo(pick)}<span>${esc(pick.name ?? pick.id)}</span>` : '<span class="f">Choose</span>'}${icon('chevron-down', 14)}</summary>
    <div class="tmenu" role="menu">${r.tools.map(t => `<button type="button" role="menuitemradio" aria-checked="${t.id === r.chosen}" data-act="set:role:${esc(r.role)}:${esc(t.id)}"${busy ? ' disabled' : ''}>${logo(t)}<span class="tn">${esc(t.name ?? t.id)}</span>${t.recommended ? '<span class="trec">Recommended</span>' : ''}${t.installed === false ? '<span class="f">Not installed</span>' : ''}</button>`).join('')}</div></details>`;
}
function roleHtml(r, { pending, msg }) {
  const id = `role:${r.role}`, pick = r.tools.find(t => t.id === r.chosen);
  const state = pick?.installed === false ? `<span class="st-inst"><span class="st-lbl warn">Not installed</span>${pick.install ? ` Run <code>${esc(pick.install)}</code>` : ''}</span>` : '';
  return `<div class="st-trow" aria-label="${esc(r.name ?? r.role)}"><span class="st-tname">${esc(r.name ?? r.role)}</span>${pickerHtml(r, !!pending?.[id])}${busyMark(id, pending)}${state}${result(id, msg)}</div>`;
}
function toolsHtml(view) {
  if (view.roles === undefined) return section('', '<div class="skel"></div>');
  const rs = rolesView(view.roles, view.integrations);
  if (!rs.length) return section('', '<p class="zero">Outcome Factory does not list tools by role yet.</p>');
  return section('', `<div class="st-card st-tools">${rs.map(r => roleHtml(r, view)).join('')}</div>`);
}

// ---- The page -------------------------------------------------------------------------------------------
// setupHtml(ctx); an old setupHtml(section, ctx) call draws the same one page.
// ---- This Mac: the app's own settings (only inside the app). The app sends them as S.app; a change goes back as
// { type: 'app:set', key, value }, a button as { type: 'app:op', op }. One Settings page holds both.
// A permission row: what it is and why on the left; on the right one control that is both its state and its action.
// Open at login is a switch. The others are stateful buttons: the label says the state (Allow, Allowed, Blocked).
// Unneeded permissions are left out.
function permRows(perms, pending) {
  return perms.filter(p => p.state !== 'unneeded').map(p => {
    const busy = !!pending?.[`perm:${p.id}`];
    let ctl;
    if (p.id === 'login' && p.state !== 'todo') {
      ctl = `<button type="button" class="st-sw" role="switch" aria-checked="${p.state === 'ok'}" aria-label="${esc(p.name)}" data-act="app:op:${esc(p.action?.op ?? 'permissionAsk')}:login"${busy ? ' disabled aria-busy="true"' : ''}><i></i></button>`;
    } else {
      // A stateful button: its label is the state, in the button's own look. Allowed is done (a check, not
      // clickable); Not set asks (Allow); Blocked opens where it is fixed.
      const label = p.state === 'ok' ? 'Allowed' : p.state === 'denied' ? 'Blocked · Open settings' : p.id === 'keychain' ? 'Check' : 'Allow';
      const ico = p.state === 'ok' ? icon('check', 14) : p.state === 'denied' ? '<i class="st-dot" aria-hidden="true"></i>' : '';
      ctl = p.state === 'ok' || !p.action
        ? `<button type="button" class="btn sm st-pbtn done" disabled>${ico}${esc(label)}</button>`
        : `<button type="button" class="btn sm st-pbtn${p.state === 'denied' ? ' bad' : ''}" data-act="app:op:${esc(p.action.op)}:${esc(p.id)}" aria-label="${esc(p.action.label)}"${busy ? ' disabled aria-busy="true"' : ''}>${ico}${esc(label)}</button>`;
    }
    const note = p.state === 'denied' || (p.state === 'todo' && p.id === 'login') ? `<span class="st-pnote">${esc(p.line)}</span>` : '';
    return `<div class="st-row"><div class="st-t"><b>${esc(p.name)}</b><span>${esc(p.why)}</span>${note}</div><div class="st-c">${ctl}</div></div>`;
  }).join('');
}

// Usage sharing (This Mac > Updates and privacy): the switch, the three kinds of what is shared and what never is, all
// words from the allowlist the app bundles (A.allowlist), then the last share in plain words with the exact batch, as
// saved byte for byte (A.lastSent), one click away. Each kind lists its allowlist fields on hover.
function sharingHtml(A, view, toggle, row) {
  const list = A.allowlist, kinds = sharedKinds(list), last = lastShare(A.lastSent, list, view.now);
  const what = kinds.length ? `<div class="us-what">${kinds.map(k => `<div class="us-kind" data-kind="${esc(k.id)}" data-fields="${esc(k.fields.map(f => f.path).join(' '))}" title="${esc(k.fields.map(f => `${f.path}: ${f.summary}`).join('\n'))}" tabindex="0">
      <span class="us-ico">${shareIcon(k.id)}</span><b>${esc(k.title)}</b><span>${esc(k.summary)}</span></div>`).join('')}</div>
    ${list.shown?.never ? `<p class="us-never">${shareIcon('lock', 14)}<span>${esc(list.shown.never)}</span></p>` : ''}` : '';
  const open = !!view.shareOpen;
  const lastHtml = !last ? '<div class="us-last us-empty"><b>Nothing shared yet</b><span>The first share goes out in the next few hours. You can read it here.</span></div>'
    : `<div class="us-last"><div class="us-lh"><b>Your last share</b><span>${esc(last.at)}</span></div>
      <ul class="us-read">${kinds.map(k => last.lines[k.id] ? `<li><span class="us-ico sm">${shareIcon(k.id)}</span>${esc(last.lines[k.id])}</li>` : '').join('')}</ul>
      <button type="button" class="us-exact" data-act="app:exact" aria-expanded="${open}">${shareIcon(open ? 'down' : 'right', 14)}<span>${open ? 'Hide the exact data' : 'See the exact data'}</span></button>
      ${open ? `<div class="us-raw"><div class="us-rh"><span>Exactly as it left this Mac</span><button type="button" class="btn sm ghost" data-act="app:copy">Copy</button></div><pre class="us-bytes">${esc(A.lastSent)}</pre></div>` : ''}</div>`;
  return section('Usage sharing', `<div class="st-card">
    ${row('Help improve Outcome Factory', 'Share a few anonymous numbers about how the app runs.', toggle)}
    <div class="us-body">${what}${lastHtml}</div></div>`);
}

function appPages(view) {
  const A = view.app; if (!A) return null;
  const row = (title, sub, ctl) => `<div class="st-row"><div class="st-t"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div><div class="st-c">${ctl}</div></div>`;
  const tog = (key, on, label) => sw(`app:set:${key}`, on, label, `app:${key}`, view.pending);
  const btn = (op, label) => `<button type="button" class="btn sm" data-act="app:op:${esc(op)}">${esc(label)}</button>`;
  const card = rows => `<div class="st-card">${rows}</div>`;
  return {
    app: section('Running', card(`
      ${row('Keep Outcome Factory running', 'The app starts it, and starts it again if it stops.', tog('startEngine', A.startEngine, 'Keep Outcome Factory running'))}
      ${row('Setup guide', 'Walks through Linear, repositories and the first outcome again.', btn('guide', 'Open'))}`)),
    notifications: section('Notify me when', card((A.notes ?? []).map(n => row(n.label, '', tog(`notify.${n.key}`, n.on, n.label))).join(''))),
    permissions: section('macOS', card(permRows(A.perms ?? [], view.pending) || '<p class="st-note">Checking.</p>')),
    privacy: section('Updates', card(row('Install updates automatically', `${esc(productLabel(A.version))}. Checks every 5 minutes and installs updates on its own. Running work keeps going. Turned off, the app shows each update before it installs.`, `${tog('updates', A.updates, 'Install updates automatically')}${btn('checkUpdates', 'Check now')}`)
      + row('Restart to update without asking', 'The app restarts as soon as an update is in place, then shows What\'s new. Turned off, it asks first.', tog('autoRestart', A.autoRestart, 'Restart to update without asking'))))
      + sharingHtml(A, view, tog('metrics', A.metrics, 'Help improve Outcome Factory'), row),
    voice: A.whisper ? whisperHtml(A.whisper, view.whisperSetup ?? null) : null, // an app built without Whisper has no Voice page
    advanced: section('How the app starts Outcome Factory', card(`
      ${row('Port', '', `<input class="inp st-in" data-app-key="port" inputmode="numeric" value="${esc(A.port)}" aria-label="Port">`)}
      ${row('Start command', 'Empty: the engine inside the app.', `<input class="inp st-in" data-app-key="engineCommand" value="${esc(A.engineCommand ?? '')}" placeholder="Built in" aria-label="Start command">`)}
      ${row('Run in folder', '', `<input class="inp st-in" data-app-key="engineFolder" value="${esc(A.engineFolder ?? '')}" aria-label="Run in folder">`)}`)),
  };
}

// Settings as grouped pages, after Linear and Vercel: a side list of groups and pages, one page at a time.
function accentHtml(cur) {
  const c = accentOk(cur) ? cur.toUpperCase() : ACCENT, known = ACCENTS.some(([h]) => h === c);
  const sw = ACCENTS.map(([h, n]) => `<button type="button" class="st-acc${h === c ? ' on' : ''}" style="--c:${h}" data-act="accent:${h}" aria-pressed="${h === c}" aria-label="${n}" title="${n}"></button>`).join('');
  const custom = `<label class="st-acc st-acc-own${known ? '' : ' on'}" title="Your own colour" style="--c:${c}"><input type="color" id="st-accent" value="${c.toLowerCase()}" aria-label="Your own colour"></label>`;
  const preview = `<div class="st-prev" aria-label="Preview" inert>
    <div class="sp-card"><span class="sp-badge">2 questions</span><div class="sp-id">OSS-9</div><div class="sp-t">Alpha reads every message through Beta</div>
      <div class="sp-row on"><span>Alpha reads Slack through Beta</span><b class="sp-q">1 Q</b></div>
      <div class="sp-row"><span>Beta-chat is public</span><b class="sp-q">1 Q</b></div></div>
    <div class="sp-ask"><div class="sp-qt">Which README top should Beta use?</div>
      <div class="sp-op on"><i></i>The short one, with the install line first</div><div class="sp-op"><i></i>The long one, with the diagram</div>
      <div class="sp-btns"><button type="button" class="btn sm" tabindex="-1">Add note</button><button type="button" class="btn sm acc" tabindex="-1">Submit</button></div></div>
    <div class="sp-misc"><span class="st-sw" role="presentation" aria-checked="true"><i></i></span><span class="sp-focus">Focused field</span><span class="sp-dot"></span><span class="st-badge">Recommended</span></div></div>`;
  return section('Accent colour', `<div class="st-card st-accent"><div class="st-row"><div class="st-t"><b>Accent</b><span>Questions, your picks, focus and switches use it. Red stays for what failed.</span></div>
    <div class="st-c st-accs">${sw}${custom}${c !== ACCENT ? `<button type="button" class="btn sm ghost" data-act="accent:${ACCENT}">Reset</button>` : ''}</div></div>
    <div class="st-row">${preview}</div></div>`);
}

const NAV = [
  { group: 'Factory', pages: [['general', 'General', 'The factory name and whether it starts new work.'], ['phone', 'Phone alerts', 'An alert on this device when a question waits for you, when the factory has no work, and when it stops.'], ['capacity', 'Capacity', 'How many tickets run at once on this machine.'], ['streams', 'Work streams', 'The repositories each work stream takes, and its slots. A repository is in one work stream only.'], ['statuses', 'Statuses', 'What each tracker status means to Outcome Factory. Only your changes are saved.'], ['tools', 'Tools', 'The tool that does each kind of work.']] },
  { group: 'Appearance', pages: [['appearance', 'Accent colour', 'The one colour for what waits on you, what you picked and what has focus.']] },
  { group: 'This Mac', app: true, pages: [['app', 'App', 'How the app keeps Outcome Factory running.'], ['notifications', 'Notifications', 'What the app tells you about.'], ['permissions', 'Permissions', 'What macOS lets Outcome Factory do.'], ['privacy', 'Updates and privacy', 'Updates, and what the app shares.'], ['voice', 'Voice', 'Whisper turns speech into text on this Mac. Nothing leaves it.'], ['advanced', 'Advanced', 'Only when you run the engine yourself.']] },
];
// The one line each Factory page says about itself, in the head: [words, needs you?]. Null on pages that hold no live state.
function pageState(k, view) {
  const used = view.stats?.slots?.used, total = totalOf(view);
  if (k === 'general') return view.config == null && view.stats == null ? null : pausedOf(view) ? ['Paused', true] : [`Running${Number.isFinite(used) && total ? ` · ${used} of ${total} slots busy` : ''}`, false];
  if (k === 'phone') return view.push ? [WORDS[view.push.phase][0], view.push.phase === 'denied'] : null;
  if (k === 'capacity') return total == null ? null : [`${used ?? 0} of ${total} slots in use`, false];
  if (k === 'streams') return view.laneCfg ? [`${(view.ldraft ?? laneDraft(view.laneCfg)).lanes.length} work streams`, !!view.ldraft && lanesDirty(view.ldraft, view.laneCfg)] : null;
  if (k === 'statuses') {
    const v = view.statuses; if (!v || v.error) return null;
    const d = view.sdraft ?? statusDraft(v), n = statusAsks(d, v).length + v.statuses.filter(s => d.in[s.name] == null).length;
    return n ? [`${n} need${n === 1 ? 's' : ''} a look`, true] : ['All mapped', false];
  }
  if (k === 'tools') { const rs = view.roles ? rolesView(view.roles, view.integrations) : []; const bad = rs.filter(r => r.tools.find(t => t.id === r.chosen)?.installed === false).length;
    return rs.length ? [bad ? `${bad} not installed` : `${rs.length} tools set`, !!bad] : null; }
  return null;
}
export function setupHtml(a, b) {
  const ctx = typeof a === 'object' && a !== null ? a : (b ?? {});
  const view = { stats: null, config: null, roles: undefined, integrations: null, pending: {}, msg: null, name: '', ...ctx };
  const app = appPages(view);
  const groups = NAV.filter(g => !g.app || app).map(g => ({ ...g, pages: g.pages.filter(([k]) => k !== 'voice' || app?.voice) }));
  const all = groups.flatMap(g => g.pages);
  const cur = all.find(p => p[0] === view.page) ?? all[0];
  const body = { general: () => generalHtml(view), phone: () => phoneHtml(view.push), capacity: () => slotsHtml(view), streams: () => streamsHtml(view), statuses: () => statusesHtml(view), tools: () => toolsHtml(view), appearance: () => accentHtml(view.accent) }[cur[0]]?.() ?? app?.[cur[0]] ?? '';
  const st = pageState(cur[0], view);
  const nav = groups.map(g => `<div class="st-group"><div class="st-glab">${esc(g.group)}</div>${g.pages.map(([k, label]) =>
    `<a href="#/setup" class="st-nav${k === cur[0] ? ' on' : ''}" data-act="setup:${k}"${k === cur[0] ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</div>`).join('');
  return `<div class="set st-one st-split"><nav class="st-side" aria-label="Settings">${nav}</nav><div class="pane"><div class="phead"><h1>Settings</h1></div><div class="body st-body">
    <header class="st-head"><div class="st-h2"><h2>${esc(cur[1])}</h2>${st ? `<span class="st-state${st[1] ? ' warn' : ''}" role="status"><i aria-hidden="true"></i>${esc(st[0])}</span>` : ''}</div><p>${esc(cur[2])}</p></header>${body}</div></div></div>`;
}

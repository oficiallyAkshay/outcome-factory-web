// The keyboard map, in one place. Decisions come from state (the route, the open boxes, the lists in the model), not from
// the markup: whether a question box is open is !!viewModel().overlay; the order of a list is the model's order.
import { S, invalidate } from '../core/store.js';
import { on } from '../core/dispatch.js';
import { go, replaceHash, currentHash, back, historyLength } from '../core/router.js';
import { lessonList, railOrder, ticketRows, pickOf, setPick } from '../core/model.js';
import { step } from '../model/lists.js';
import { openQuestion, ownOpts, manyQ, togglePick } from '../model/questions.js';
import { fitAll } from '../graph/camera.js';
import { clearSelection } from '../graph/input.js';
import { openAsk } from '../uistream.js';
import { toggleHelp } from './chrome.js';
import { tour } from './tour.js';
import { goBack } from './nav.js';
import { load } from './load.js';
import { chat, saveOutcome } from './new.js';
import { lessonAct } from './lessons.js';
import { whatsNewKey } from './whatsnew.js';
import { updateKey } from './update.js';
import { flyNeeds, openFind, openNode, stepAsk, undoGraph, endArrange } from './graph.js';
import { pickedElse, sendByKey } from './answer.js';
import { viewModel } from '../core/vm.js';

const TAB_KEYS = ['home', 'graph', 'learning', 'setup'];
const closest = (el, sel) => el?.closest?.(sel) ?? null;

// The question view the keys act on: { id, where } of the question shown, or null when no question is on the page.
function shownAsk() {
  const vm = viewModel(), r = S.r;
  if (r.view === 'needs') return { id: r.ticket, where: 'page' };
  if (r.view === 'outcomes' && r.tab === 'needs') { const o = vm.outById[r.id]; return { id: r.ticket ?? (o && vm.paneAsks(o)[0]?.t.id), where: 'page' }; }
  if (r.view !== 'graph') return null;
  if (vm.overlay) return { id: vm.overlay.id, where: 'box' };
  const o = vm.outById[r.ticket];
  if (!o || S.gtab !== 'needs' || S.askOnly === o.id) return null;
  const mine = vm.paneAsks(o), a = mine.find(x => x.t.id === S.gq) ?? mine[0];
  return a ? { id: a.t.id, where: 'pane' } : null;
}

// The answer form Command+Enter sends: the one the focus is in, else the one of the question shown (box, pane or page).
const ANSWER_FORMS = 'form[data-act="answer"], form[data-act="ganswer"]';
function answerForm(target) {
  if (closest(target, '.qchat')) return null; // a key typed in the chat never sends the answer
  const at = closest(target, ANSWER_FORMS) ? null : shownAsk();
  return closest(target, ANSWER_FORMS) ?? (at && [...document.querySelectorAll(ANSWER_FORMS)].find(f => f.dataset.id === at.id)) ?? null;
}

export function handleKey(e) {
  if (S.upd && !S.upd.hidden && !S.wn) return updateKey(e); // the update window is over everything: Esc closes it, no other key acts (docked beside What's new it takes none)
  if (S.wn?.open) return whatsNewKey(e); // the What's new page is over everything: Esc closes it, the arrows move its tabs, no other key acts
  const typing = closest(e.target, 'input, textarea, select, [contenteditable]');
  // j and k are next and previous question in every question view, the box too: they only browse. Never while typing.
  const walk = { j: 1, k: -1 }[e.key];
  if (walk && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !S.help && !S.tmodal) {
    const at = shownAsk();
    if (at) { e.preventDefault(); return stepAsk(at.id, walk, at.where); }
  }
  // No other key shortcuts while answering: while a question box is open only Esc (below), j and k (above, the box only) and the keys of the box's own fields and buttons act.
  if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey && (closest(e.target, '.qnode') || !!viewModel().overlay)) return;
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    if (e.target.form?.dataset.act === 'note') { e.preventDefault(); return e.target.form.requestSubmit(); }
    const f = answerForm(e.target);
    if (f) { e.preventDefault(); return sendByKey(f); }
    if (S.r.view === 'new') { e.preventDefault(); return saveOutcome(); }
  }
  if (S.r.view === 'new' && (!typing || (closest(e.target, 'form[data-act="chat"]') && !e.target.value)) && /^[1-4]$/.test(e.key)) { const q = openAsk(S.msgs); if (q?.input.choices?.[+e.key - 1] != null) { e.preventDefault(); return chat(q.input.choices[+e.key - 1]); } }
  if (e.key === 'Escape') return escape(e, typing);
  if (!typing && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && undoGraph()) return e.preventDefault(); // Cmd+Z takes back the graph's last move
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '?') return toggleHelp();
  if (e.key === 't') return tour(); // the tour, on sample data
  if (e.key === 'e' && S.r.ticket && ['outcomes', 'graph'].includes(S.r.view)) { S.tmodal = true; return invalidate(); }
  if (S.r.view === 'learning' && S.lessons) {
    const cur = S.lesson ?? lessonList()[0]?.id;
    if (cur && e.key === 'y' && S.ltab !== 'kept') return lessonAct('kept', cur);
    if (cur && e.key === 'x' && S.ltab !== 'retired') return lessonAct('retired', cur);
    if (cur && e.key === 'e') { e.preventDefault(); return lessonAct('edit', cur); }
  }
  if (e.key === 'r') return load();
  if (e.key === 'c') return go({ view: 'new', id: null, ticket: null });
  if (S.r.view === 'needs' && /^[1-9]$/.test(e.key)) {
    const d = S.detail[S.r.ticket], q = openQuestion(d?.entries ?? []), op = q && !manyQ(q) ? ownOpts(q, false)[e.key - 1] : null; // the order the page numbers them
    if (op) { e.preventDefault(); setPick(S.r.ticket, togglePick(q, pickOf(S.r.ticket), op.key)); return pickedElse(S.r.ticket, op.key, 'p-ans') || invalidate(); }
  }
  if (S.r.view === 'graph') {
    if (e.key === '0') return fitAll();
    if (e.key === '/') { e.preventDefault(); return openFind(); }
    if (e.key === 'n') return flyNeeds();
    if (e.key === 'Enter' && S.r.ticket) return openNode(viewModel().graph.nodes.find(x => x.key === S.r.ticket));
  }
  // 1 to 4 are the tabs in the bar: Home, Graph, Outcomes, Learning. g is the graph, l the outcome list.
  if (/^[1-3]$/.test(e.key) && S.r.view !== 'needs') return go({ view: TAB_KEYS[e.key - 1], id: null, ticket: null });
  if (e.key === 'g') return go({ view: 'graph', id: null, ticket: null });
  if (e.key === 'q') return go({ view: 'needs', id: null, ticket: null });
  // Enter on a focused row opens it; on a focused link or button it does what the link or button does.
  if (e.key === 'Enter' && closest(e.target, 'a, button')) return;
  if (e.key === 'Enter' && e.target.matches?.('tr[data-ticket], tr[data-act], tr[data-run-ticket]')) { e.preventDefault(); return e.target.click(); }
  if (e.key === 'n' && S.r.ticket) { e.preventDefault(); return document.querySelector('#note-text, form[data-act="answer"] input')?.focus(); }
  // j and k move through lists; the arrows do too, but only where a list owns them, so they still scroll a page.
  const by = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key], arrow = e.key.startsWith('Arrow');
  if (by) {
    const take = () => e.preventDefault();
    if (S.r.view === 'needs') { take(); stepAsk(S.r.ticket, by, 'page'); return; }
    if (S.r.view === 'outcomes' && S.r.tab === 'tickets') { take(); const o = S.outs?.find(x => x.id === S.r.id); const id = step(ticketRows(o), S.r.ticket, by) ?? o?.kids[0]?.id; if (id) go({ ticket: id }); return; }
    if (S.r.view === 'outcomes' && S.outs && !arrow) { const id = step(railOrder(S.outs), S.r.id, by); if (id) go({ id, ticket: null }); return; }
    if (S.r.view === 'learning' && S.lessons) { take(); const ids = lessonList().map(l => l.id); S.lesson = step(ids, S.lesson ?? ids[0], by); return invalidate(); }
  }
  if (e.key === 'Enter' && S.r.view === 'outcomes' && S.r.tab === 'overview') { const a = S.outs?.find(x => x.id === S.r.id)?.asks[0]; if (a) go({ view: 'needs', ticket: a.id }); }
}

// Esc closes the topmost thing: the keys dialog, the wide ticket, the question box (which has no close button), Find,
// the rail's search; then it leaves the field you are in, then the page.
function escape(e, typing) {
  if (S.help) return toggleHelp(false);
  if (S.r.view === 'new' && (S.peek || S.pmenu)) { S.peek = null; S.pmenu = false; return invalidate(); } // Esc closes the prompt window or menu before the page
  if (S.tmodal) { S.tmodal = false; S.redo = {}; return invalidate(); } // Esc closes the full ticket first, even from its text boxes
  if (S.r.view === 'graph' && S.gsign) { S.gsign = false; return invalidate(); } // Esc ends the Stop sign mode
  if (S.r.view === 'graph' && S.snote) { S.snote = null; return invalidate(); } // Esc drops the stream note being typed; the kept one stays
  if (S.r.view === 'graph' && S.cnote) { S.cnote = null; return invalidate(); } // Esc drops the note being typed; the kept one stays
  if (S.r.view === 'graph' && !!viewModel().overlay) { S.gshut = S.r.ticket; return invalidate(); } // Esc closes the question box, which has no close button
  if (S.r.view === 'graph' && S.gfind != null) { S.gfind = null; return invalidate(); } // Esc closes Find, even from its box
  if (S.r.view === 'graph' && clearSelection()) return; // Esc clears the selected cards first, then ends the Edit layout mode
  if (endArrange()) return; // Esc ends the Edit layout mode; its moves stay saved
  if (e.target.id === 'rail-q' && S.railQ) { S.railQ = ''; return invalidate(); }
  if (typing) return e.target.blur();
  if (S.r.view === 'new' || S.r.view === 'setup') return historyLength() > 1 ? back() : go({ view: 'outcomes', ticket: null });
  if (S.r.view === 'ticket') return goBack();
  if (S.r.ticket && S.r.view === 'outcomes') { const back = S.origin; if (back && back !== currentHash()) return replaceHash(back); return go({ ticket: null }); }
  if (S.r.view === 'graph' && S.r.ticket) return go({ ticket: null });
}

on('keydown', handleKey);

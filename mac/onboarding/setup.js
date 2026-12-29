// Making it real: the setup steps over the dimmed graph, then the close. Each step keeps the bridge calls the setup
// guide has always made (mac/onboarding.swift): the tool reads and sign-ins, the repositories and their folders,
// the doctor check, the opt-ins, and the first goal. The decisions (card states, names, goal text) come from steps.js.
import { TOOLS, OPTIONAL_TOOLS, ALL_TOOLS, toolCard, allConnected, friendlyChecks, CHOICES, esc, repoChoices, preChecked, filterRepos, repoEntries, reposReady, issuesCard, issuesSettled, ISSUES_LABEL, goalText, readiness } from './steps.js';
import { LOGOS } from './logos.js';
import { folderAskHtml } from './permissions.js';
import { setupImportHtml } from './setup-import.js';
import { STORIES } from './stories.js';
import { SPRING, EASE, reduced } from './motion.js';
import { button } from './parts.js';

const $ = id => document.getElementById(id);
const STEPS = [
  { id: 'connect', title: 'Connect your tools.', lede: 'It works through the ones you already use.' },
  { id: 'project', title: 'Pick your repositories.', lede: 'Each one becomes a work stream.' },
  { id: 'choices', title: 'Choose how it runs.', lede: 'Nothing changes until you confirm.' },
  { id: 'first', title: 'Start your first outcome.', lede: 'Say what done looks like.' },
];
// The four choices, all on to start with. Usage and updates are the app's two opt-ins (steps.js CHOICES);
// notifications and start at login are macOS permissions, asked only when confirmed.
const RUNS = [
  { id: 'metrics', title: 'Help improve Outcome Factory', text: 'Share anonymous numbers, nothing personal. See it any time in Settings.' },
  { id: 'updates', title: 'Install updates automatically', text: 'Running work keeps going.' },
  { id: 'notify', title: 'Notifications', text: 'When an outcome is done, or needs you.' },
  { id: 'login', title: 'Start at login', text: 'So the work keeps going after a restart.' },
];
const MK = { ok: 'ok', todo: 'todo', busy: 'spin', checking: 'spin' };
// A control's stable key across redraws.
const keyOf = el => el.id ? `#${el.id}` : ['act', 'repoCheck', 'run', 'repo', 'issuesPick'].filter(k => el.dataset?.[k]).map(k => `${k}=${el.dataset[k]}`).join('&') || null;
// GitHub's open-issue mark, in the text colour like the GitHub logo.
const ISSUE_MARK = '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/><path d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z"/></svg>';
const mk = state => `<i class="su-mk ${MK[state] ?? state}" aria-hidden="true"></i>`;

export class Setup {
  constructor(call, film) {
    this.call = call; this.film = film;
    this.S = {
      i: 0, info: {}, prep: null,
      tools: Object.fromEntries(ALL_TOOLS.map(t => [t, null])),
      project: { checked: [], paths: {}, busy: {}, q: '' }, goalRepo: null,
      runs: Object.fromEntries([...CHOICES.map(c => [c.id, c.recommended]), ['notify', true], ['login', true]]), perms: null,
      first: null, own: { title: '', lines: '' }, msg: null, imp: { open: false, source: '' }, linearOpen: false, issues: {},
    };
    this.panel = $('su-panel'); this.body = $('su-body'); this.foot = $('su-foot');
    this.settling = 0;
  }

  // Started at launch, while the film plays: read the tools and get Outcome Factory ready.
  async boot() {
    this.S.info = await this.call('state');
    this.readAll();
    this.prepare();
    setInterval(() => { if (this.on && this.step.id === 'connect') { const w = ALL_TOOLS.filter(t => this.S.tools[t]?.waiting || this.S.tools[t]?.later); if (w.length) this.readAll(w); } }, 3000);
    addEventListener('focus', () => { if (this.on && this.step.id === 'connect') this.readAll(this.notDone()); });
  }
  get step() { return STEPS[this.S.i]; }

  // ---- The turn: the sample dims behind, and the steps begin ----
  async start() {
    const f = this.film, c = f.clock, d = f.d;
    this.on = true;
    d.pin.hidden || c.anim(d.pin, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).then(() => { d.pin.hidden = true; });
    d.skip.hidden = true;
    f.world.inset = { top: 60, bottom: 60, left: 20, right: 20 };
    // The graph steps back first; only then does the heading come in, so the two never overlap at full strength.
    f.world.move(c, { ...f.world.cam, k: f.world.cam.k * 0.92 }, SPRING.gentle);
    await c.anim(d.viewport, [{ opacity: +getComputedStyle(d.viewport).opacity }, { opacity: 0.2 }], { duration: 700, easing: EASE.inOut });
    d.ob.classList.remove('ending');
    // Other outcomes a person could have built, then Set up when they are ready.
    if (this.direct) { // opened at Connect your tools (the menu's Sign in to Claude): no film, no sample, no Set up gate
      f.cap.hide(c); d.setup.hidden = false; this.draw(true);
      await c.anim(this.panel, [{ opacity: 0, transform: 'translateY(40px) scale(.98)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft });
      return this.enter();
    }
    const sm = document.getElementById('sample');
    sm.querySelector('.sm-h').textContent = f.played ? 'That was a sample. Make it real.' : 'Make it real.'; // no sample played before a Skip from the opening
    const parts = [sm.querySelector('.sm-h'), sm.querySelector('.sm-sub'), ...sm.querySelectorAll('li')];
    f.cap.hide(c);
    parts.forEach(p => { p.style.opacity = 0; });
    sm.hidden = false;
    await Promise.all(parts.map((p, i) => c.anim(p, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: i < 2 ? i * 160 : 420 + (i - 2) * 70 })));
    f.hint('Set up', 'primary');
    await new Promise(ok => { this.gate = ok; });
    this.gate = null;
    f.hint(null);
    await Promise.all(parts.map(p => c.anim(p, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-10px)' }], { duration: 260, easing: EASE.in })));
    sm.hidden = true;
    d.setup.hidden = false;
    this.film.track?.('onboarding_step', { step: 'connect' });
    this.draw(true);
    await c.anim(this.panel, [{ opacity: 0, transform: 'translateY(40px) scale(.98)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft });
    this.enter();
  }

  // Each finished step lights the graph a little more; the repositories become the work streams.
  light(n) {
    const f = this.film, vp = f.d.viewport, to = [0.2, 0.3, 0.4, 0.5, 0.62][n] ?? 0.62;
    const from = +getComputedStyle(vp).opacity;
    vp.style.opacity = to; // the end state first: right even if the window is not drawn while it moves
    vp.animate([{ opacity: from }, { opacity: to }], { duration: 900, easing: EASE.out });
    vp.dataset.lit = String(n);
    if (n === 2) {
      const names = this.ready().map(e => e.repo.split('/').pop());
      f.streams?.lanes.forEach((l, i) => { if (names[i]) l.setLabel(names[i]); });
    }
  }

  // ---- Moving between steps ----
  async go(i) {
    const f = this.film, c = f.clock, back = i < this.S.i;
    const out = [...this.body.children, $('su-head')];
    await Promise.all(out.map(e => c.anim(e, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${back ? 24 : -24}px)` }], { duration: 200, easing: EASE.in })));
    this.S.i = i; this.S.msg = null;
    this.prefill();
    this.film.track?.('onboarding_step', { step: this.step.id });
    this.draw(true);
    const inn = [$('su-head'), ...this.body.children];
    inn.forEach(e => { e.style.opacity = 0; });
    await Promise.all(inn.map((e, j) => c.anim(e, [{ opacity: 0, transform: `translateX(${back ? -28 : 28}px)` }, { opacity: 1, transform: 'none' }], { spring: SPRING.snappy, delay: j * 45 })));
    inn.forEach(e => { e.style.opacity = ''; e.style.transform = ''; });
    this.enter();
  }
  // The goal they typed or watched, ready to edit, before the step is drawn.
  prefill() {
    const S = this.S;
    if (this.step.id !== 'first' || S.own.title) return;
    const g = this.film.goal || {}, s = g.story ? STORIES[g.story] : null;
    S.own.title = g.text || ''; S.own.lines = s ? s.lines.join('\n') : '';
  }
  enter() {
    const S = this.S, id = this.step.id;
    if (id === 'connect') { this.readAll(this.notDone()); }
    if (id === 'project' && !S.project.repos) this.loadRepos();
    if (id === 'choices') { if (!S.perms) this.call('permissions').then(r => { S.perms = r.items ?? []; }); }
    if (id === 'first') {
      if (!S.first?.up) this.call('first').then(r => { S.first = r; this.draw(); });
      setTimeout(() => { const t = $('own-title'); t?.focus({ preventScroll: true }); t?.setSelectionRange(t.value.length, t.value.length); this.fit(t); }, 50);
    }
    const h = this.panel.querySelector('h2'); if (id !== 'first') h?.focus({ preventScroll: true });
  }

  canGo() {
    const S = this.S, id = this.step.id;
    if (id === 'connect') return readiness(S.prep).state === 'ok' && allConnected(this.cards()) && issuesSettled(S.issues);
    if (id === 'project') return reposReady(S.project.checked, S.project.paths) && !S.project.checking && !!S.project.saved;
    if (id === 'choices') return !S.applying;
    if (id === 'first') return !!S.first?.up && !!S.own.title.trim() && !S.saving;
    return true;
  }
  // Why the main button is off, said beside it (the status it waits on may be below the fold).
  why() {
    const p = this.S.project;
    if (this.step.id === 'connect') return issuesSettled(this.S.issues) ? '' : 'Finish GitHub Issues, or Skip for now.';
    if (this.step.id !== 'project' || !p.repos) return '';
    if (!p.checked.length) return 'Pick a repository.';
    if (!reposReady(p.checked, p.paths)) return 'Each one needs a folder on this Mac.';
    if (p.checking) return 'Checking that everything works together…';
    if (p.checks && !p.checks.every(c => c.ok)) return 'Fix what is shown above first.';
    return '';
  }
  cards() { return Object.fromEntries(ALL_TOOLS.map(t => [t, toolCard(t, this.S.tools[t])])); }

  // ---- Drawing ----
  draw(force = false) {
    if (!this.on) return;
    const S = this.S, st = this.step, ok = this.canGo();
    const head = `<div id="su-head"><div class="su-n">${STEPS.map((_, j) => `<i class="${j < S.i ? 'past' : j === S.i ? 'on' : ''}"></i>`).join('')}</div>
      <h2 tabindex="-1">${esc(st.title)}</h2><p class="su-lede ${st.id === 'choices' ? 'em' : ''}">${esc(st.lede)}</p></div>`;
    const body = this[st.id]();
    const label = { connect: 'Continue', project: 'Continue', choices: 'Confirm', first: 'Start this outcome' }[st.id];
    const skip = (st.id === 'connect' || st.id === 'project') && !ok;
    const busy = S.applying || S.saving, why = !ok && !S.msg ? this.why() : '';
    const foot = `${S.i > 0 ? `${button('ghost', `data-act="back" ${busy ? 'disabled' : ''}`, `Back`)}` : ''}<span class="sp"></span>
      ${S.msg ? `<span class="su-msg ${S.msg.err ? 'err' : ''}" role="status">${esc(S.msg.text)}</span>` : ''}
      ${why ? `<span class="su-msg" role="status">${esc(why)}</span>` : ''}
      ${skip ? button('ghost', 'data-act="skip"', 'Skip for now') : ''}
      ${st.id === 'first' ? button('ghost', 'data-act="finish"', 'Not now') : ''}
      ${button('pri big', `data-act="next" ${ok ? '' : 'disabled'}`, `${S.applying || S.saving ? `<i class="su-mk spin dark"></i>${S.saving ? 'Starting' : 'Applying'}` : esc(label)}<kbd>↵</kbd>`)}`;
    const html = head + '\u0000' + body + '\u0000' + foot;
    if (!force && html === this.drawn) return;
    this.drawn = html;
    const hadHead = $('su-head');
    if (force || !hadHead || hadHead.outerHTML.length === 0) { this.panel.querySelector('#su-head')?.remove(); this.panel.insertAdjacentHTML('afterbegin', head); }
    else if (hadHead.querySelector('h2').textContent !== st.title) { hadHead.remove(); this.panel.insertAdjacentHTML('afterbegin', head); }
    // Focus stays on the same control through a redraw (found again by its key), or the nearest one that replaced it.
    const a = document.activeElement, inPanel = a && (this.body.contains(a) || this.foot.contains(a));
    const keep = inPanel ? { key: keyOf(a), row: a.closest('[aria-label]')?.getAttribute('aria-label'), s: a.selectionStart, e: a.selectionEnd } : null;
    this.body.innerHTML = body;
    this.foot.innerHTML = foot;
    if (keep) {
      const find = k => k && [...this.panel.querySelectorAll('button, input, select, textarea, summary')].find(x => keyOf(x) === k);
      const row = keep.row && [...this.body.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === keep.row);
      const e = find(keep.key) ?? row?.querySelector('button:not([disabled]), input, select') ?? this.foot.querySelector('[data-act="next"]:not([disabled])') ?? this.panel.querySelector('h2');
      e?.focus({ preventScroll: true });
      if (e && keep.key === keyOf(e)) { try { e.setSelectionRange(keep.s, keep.e); } catch {} }
    }
    this.fit($('own-title'));
  }

  connect() {
    const S = this.S, cards = this.cards(), rd = readiness(S.prep);
    // One next step: only the first required tool still to do has the ember button; the others wait as plain buttons.
    const next = TOOLS.find(k => cards[k].state === 'todo' && cards[k].action);
    const row = t => {
      // Busy: the card keeps the buttons it had, held (aria-disabled keeps focus on the one pressed; a second Return does nothing).
      const busy = cards[t].state === 'busy' && this.S.tools[t]?.busy, c = busy ? { ...toolCard(t, { ...this.S.tools[t], busy: null }), state: 'busy', line: cards[t].line } : cards[t], opt = OPTIONAL_TOOLS.includes(t);
      const held = busy ? ' aria-disabled="true"' : '';
      // Linear is optional: one Connect button first; its own steps (Open Linear, Paste key) once the person starts.
      const folded = opt && c.state === 'todo' && !c.pick && !S.linearOpen;
      // A waiting card keeps its own buttons too (open the sign-in page, try again): it must never be a wait with no end.
      const btn = (a, cls = '') => button(cls, `data-act="${a.act}" ${a.url ? `data-url="${esc(a.url)}"` : ''}${held}`, esc(a.label));
      const act = folded ? button('', 'data-act="linear-open"', 'Connect')
        : c.state === 'todo' || busy || (c.state === 'busy' && c.action) ? `${c.action ? btn(c.action, !opt && t === next ? 'acc' : '') : ''}${c.second ? btn(c.second) : ''}` : '';
      return `<div class="su-row ${c.state}${opt ? ' opt' : ''}" aria-label="${esc(c.name)}"><span class="su-logo" aria-hidden="true">${LOGOS[t] ?? ''}</span>
        <div class="su-t"><b>${esc(c.name)}${opt ? ' <em class="su-opt">Optional</em>' : ''}</b><span>${esc(folded ? c.why : c.line)}</span></div><div class="su-a">${act}</div>${folded || c.pick ? '<span class="su-mks"></span>' : mk(c.state)}
        ${c.teams?.length ? `<select class="inp su-team" id="team" aria-label="Linear team"><option value="">Pick a team</option>${c.teams.map(x => `<option value="${esc(x.key)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
        ${(c.state === 'todo' || busy) && c.help && (S.linearOpen || !opt) ? `<ol class="su-help">${c.help.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}</div>`;
    };
    const imp = S.imp.open ? setupImportHtml(S.imp)
      : `<div class="su-row su-impcard"><span class="su-logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h6l2 2h8v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 12v5M9.5 14.5 12 17l2.5-2.5"/></svg></span>
        <div class="su-t"><b>Use an existing setup</b><span>Start from a repository that holds your settings, runbooks and dotfiles.</span></div><div class="su-a">${button('', `data-act="import-open"`, `Choose…`)}</div><span class="su-mks"></span></div>`;
    // GitHub Issues in use: Linear has no tickets to give, so its card says so and offers nothing.
    const linearOff = t => `<div class="su-row off opt" aria-label="Linear"><span class="su-logo" aria-hidden="true">${LOGOS.linear ?? ''}</span>
        <div class="su-t"><b>Linear <em class="su-opt">Optional</em></b><span>Off. Tickets come from GitHub Issues.</span></div><div class="su-a"></div><span class="su-mks"></span></div>`;
    const on = issuesCard(S.issues, cards.github.state === 'ok').state === 'ok';
    return `<div class="su-list">${[...TOOLS, ...OPTIONAL_TOOLS].map(t => t === 'linear' && on ? linearOff(t) : row(t)).join('')}${this.issuesRow(cards.github.state === 'ok')}</div>
      <div class="su-ready ${rd.state}" role="status">${mk(rd.state)}<span>${esc(rd.line)}</span>${rd.action ? `${button('sm', `data-act="${rd.action.act}"`, `${esc(rd.action.label)}`)}` : ''}</div>
      <div class="su-imp">${imp}</div>`;
  }

  // The GitHub Issues card, in the same anatomy as the tool cards; the private repositories to pick from sit under it.
  issuesRow(githubOk) {
    const c = issuesCard(this.S.issues, githubOk);
    const chip = `<span class="su-lab">${ISSUES_LABEL}</span>`;
    const line = esc(c.line).replace(ISSUES_LABEL, chip);
    const held = c.state === 'busy' ? ' aria-disabled="true"' : '';
    const acts = c.acts.map((a, i) => button(i ? 'ghost' : '', `data-act="${a.act}"${held}`, esc(a.label))).join('');
    const pick = c.pick ? `<div class="su-pick" role="radiogroup" aria-label="Private repository">${c.pick.repos.map(r => `<label class="su-repo ${r === c.pick.on ? 'on' : ''}">
        <input type="radio" name="issues-repo" data-issues-pick="${esc(r)}" ${r === c.pick.on ? 'checked' : ''} ${c.pick.held ? 'disabled' : ''}><i class="su-box" aria-hidden="true"></i>
        <span class="su-rn">${esc(r.split('/')[0])}/<b>${esc(r.split('/').slice(1).join('/'))}</b></span></label>`).join('')}</div>` : '';
    return `<div class="su-row ${c.state} opt" aria-label="${c.name}"><span class="su-logo" aria-hidden="true">${ISSUE_MARK}</span>
      <div class="su-t"><b>${c.name} <em class="su-opt">Optional</em></b><span>${c.bad ? `<span class="su-bad">${line}</span>${c.more ? ` ${esc(c.more)}` : ''}` : line}</span></div>
      <div class="su-a">${acts}</div>${c.state ? mk(c.state) : '<span class="su-mks"></span>'}${pick}</div>`;
  }

  project() {
    const p = this.S.project;
    const list = p.repos ? repoChoices(p.repos, p.current ?? []) : null;
    if (!list) return '<div class="su-busy" role="status"><i class="su-mk spin"></i>Reading your GitHub repositories…</div>';
    const shown = filterRepos(list, p.q);
    const row = r => {
      const on = p.checked.includes(r), busy = p.busy[r], path = p.paths[r];
      const state = !on ? '' : busy ? `<span class="su-where">${mk('busy')}${esc(busy)}</span>` : path ? `<span class="su-where ok">${esc(path.replace(/^\/Users\/[^/]+/, '~'))}</span>`
        : `<span class="su-where">${button('sm', `data-act="clone-choose" data-repo="${esc(r)}"`, `Choose folder`)}${button('sm acc', `data-act="clone" data-repo="${esc(r)}"`, `Get a copy`)}</span>`;
      return `<label class="su-repo ${on ? 'on' : ''}"><input type="checkbox" data-repo-check="${esc(r)}" ${on ? 'checked' : ''}><i class="su-box" aria-hidden="true"></i>
        <span class="su-rn">${esc(r.split('/')[0])}/<b>${esc(r.split('/').slice(1).join('/'))}</b></span>${state}
        ${p.err?.[r] ? `<span class="su-err">${esc(p.err[r])}</span>` : ''}</label>`;
    };
    const status = p.checking ? `<div class="su-ready busy" role="status">${mk('busy')}<span>Checking that everything works together…</span></div>`
      : p.checks ? (p.checks.every(c => c.ok) ? `<div class="su-ready ok" role="status">${mk('ok')}<span>Everything works together.</span></div>`
        : p.checks.filter(c => !c.ok).map(c => `<div class="su-ready todo" role="status">${mk('todo')}<span><b>${esc(c.name)}.</b> ${esc(c.detail)} ${esc(c.fix ?? '')}</span></div>`).join('')) : '';
    // The folder card comes below the list, so the row just ticked does not move.
    return `<input class="inp su-q" id="repo-q" type="search" placeholder="Search your repositories" aria-label="Search your repositories" value="${esc(p.q)}" autocomplete="off">
      <div class="su-repos" role="group" aria-label="Your GitHub repositories">${shown.length ? shown.map(row).join('') : '<div class="su-busy">No repository matches.</div>'}</div>${status}
      ${p.checked.length && p.files && p.look !== 'skip' ? `<div class="su-ask">${folderAskHtml({ state: p.files, asking: p.asking })}</div>` : ''}`;
  }

  choices() {
    const S = this.S;
    return `<div class="su-list">${RUNS.map(c => `<label class="su-sw ${S.runs[c.id] ? 'on' : ''}"><div class="su-t"><b>${esc(c.title)}</b><span>${esc(c.text)}</span></div>
      <input type="checkbox" role="switch" data-run="${c.id}" ${S.runs[c.id] ? 'checked' : ''} aria-label="${esc(c.title)}"><i class="su-toggle" aria-hidden="true"></i></label>`).join('')}</div>`;
  }

  first() {
    const S = this.S, f = S.first, entries = this.ready();
    const wait = !f ? '<div class="su-ready busy" role="status"><i class="su-mk spin"></i><span>Starting Outcome Factory…</span></div>'
      : !f.up ? `<div class="su-ready todo" role="status">${mk('todo')}<span>Could not start Outcome Factory. ${esc(f.error ?? 'It did not answer in 20 seconds.')}</span>${button('sm', `data-act="first-again"`, `Try again`)}</div>` : '';
    return `<div class="su-goal"><textarea id="own-title" class="su-title" rows="1" spellcheck="false" aria-label="Your outcome" placeholder="What should be true when it is done?">${esc(S.own.title)}</textarea>
      <label class="su-dw"><span>Done when</span><textarea id="own-lines" rows="3" spellcheck="false" placeholder="One line each. Leave it empty and it writes them with you.">${esc(S.own.lines)}</textarea></label>
      ${entries.length > 1 ? `<label class="su-dw"><span>Repository</span><select class="inp" id="goal-repo">${entries.map(e => `<option value="${esc(e.name)}" ${e.name === S.goalRepo ? 'selected' : ''}>${esc(e.repo)}</option>`).join('')}</select></label>` : ''}
      </div>${wait}`;
  }
  fit(t) { if (!t) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

  // ---- Tools ----
  // force: the read that ends an action (the card stays busy until it returns, so it never flashes back).
  // One Claude read at a time, in order. A read that a newer one has overtaken is dropped before it starts, and its reply
  // (after a slow check) is dropped too, so an old answer never paints over a newer one.
  read(tool, force = false) {
    if (tool !== 'claude') return this.readNow(tool, force, () => false);
    const seq = this.claudeSeq = (this.claudeSeq ?? 0) + 1, stale = () => seq !== this.claudeSeq;
    return this.claudeQ = (this.claudeQ ?? Promise.resolve()).then(() => stale() && !force ? undefined : this.readNow(tool, force, stale));
  }
  async readNow(tool, force, stale) {
    let r = await this.call(tool), prev = this.S.tools[tool];
    if (stale() || (prev?.busy && !force)) return;
    // Signed in is not enough for Claude: it must answer once. The card says so while the app asks.
    if (tool === 'claude' && r.checking) {
      this.S.tools[tool] = { ...r, waiting: prev?.waiting }; this.draw();
      r = await this.call('claudeCheck');
      if (stale()) return;
      prev = this.S.tools[tool];
    }
    // GitHub Issues reads the private repositories each time GitHub becomes signed in (a read before that would fail).
    if (tool === 'github' && r.ok && !prev?.ok && !this.S.issues.loading) this.loadIssues();
    const ready = r.ok || (r.cli && r.config);
    if (ready && !(prev?.ok || (prev?.cli && prev?.config))) this.call('track', { event: 'tool_ready', props: { tool } });
    // An action's own error (a bad key, a failed install) stays until a read says the tool is ready.
    this.S.tools[tool] = ready ? r : { ...r, waiting: tool === 'claude' && (r.error || r.later) ? false : prev?.waiting, code: prev?.code, ...(prev?.actErr ? { error: prev.actErr, actErr: prev.actErr, ...(prev.docs ? { docs: prev.docs } : {}) } : {}) };
    this.draw();
  }
  readAll(only = ALL_TOOLS) { return Promise.all(only.map(t => this.read(t))); }
  notDone() { return TOOLS.filter(t => toolCard(t, this.S.tools[t]).state !== 'ok'); }
  async act(tool, op, busy, args = {}) {
    const S = this.S;
    S.tools[tool] = { ...S.tools[tool], busy, actErr: null, docs: null }; this.draw();
    const r = await this.call(op, args);
    if (r.waiting) { S.tools[tool] = { ...(S.tools[tool] ?? {}), busy: null, waiting: true, code: r.code, error: null, url: null }; return this.draw(); }
    S.tools[tool] = { ...(S.tools[tool] ?? {}), actErr: r.error ?? null, docs: r.docs ?? null };
    await this.read(tool, true);
  }
  prepare() {
    if (this.preparing) return this.preparing;
    this.S.prep = null; this.draw();
    this.preparing = this.call('prepare').then(r => { this.S.prep = r; this.preparing = null; if (r.ok) this.call('track', { event: 'tool_ready', props: { tool: 'app' } }); this.draw(); });
    return this.preparing;
  }

  // ---- Repositories ----
  ready() { const p = this.S.project; return repoEntries(p.checked.filter(r => p.paths[r]).map(repo => ({ repo, path: p.paths[repo] }))); }
  async loadRepos() {
    const r = await this.call('repos'), p = this.S.project;
    p.repos = r.repos ?? []; p.current = r.current ?? [];
    // The GitHub Issues repository is one of the repositories the work happens in, so it comes ticked.
    const ir = this.S.issues.repo;
    p.checked = [...new Set([...preChecked(p.current), ...(ir && p.repos.includes(ir) ? [ir] : [])])]; this.draw();
    // Never set off a macOS prompt unannounced: look in the guarded folders only after the person says so.
    const perms = await this.call('permissions');
    p.files = (perms.items ?? []).find(i => i.id === 'files')?.state ?? 'todo';
    this.draw(); this.lookForClones();
  }
  async lookForClones() {
    const p = this.S.project;
    await Promise.all(p.checked.map(async repo => { const f = await this.call('findClone', { repo }); if (f.path) p.paths[repo] = f.path; }));
    this.draw(); if (p.checked.some(repo => p.paths[repo])) this.settle();
  }
  async toggleRepo(repo, on) {
    const p = this.S.project;
    p.checks = null;
    if (!on) { p.checked = p.checked.filter(r => r !== repo); delete p.paths[repo]; this.draw(); return this.settle(); }
    if (!p.checked.includes(repo)) p.checked.push(repo);
    p.busy[repo] = 'Looking for it on this Mac…'; this.draw();
    const r = await this.call('findClone', { repo });
    delete p.busy[repo]; if (r.path) p.paths[repo] = r.path;
    this.draw();
    if (r.path) await this.settle();
  }
  // ---- GitHub Issues ----
  // The private repositories, and the one the settings already use. Read once GitHub is signed in, and on Check again.
  async loadIssues() {
    const I = this.S.issues;
    I.loading = true; I.readErr = null; this.draw();
    const r = await this.call('repos');
    I.loading = false;
    if (r.error) I.readErr = r.error;
    else { I.priv = r.private ?? []; I.repo = r.issues ?? null; }
    this.draw();
  }
  // A repository: the app makes the label there and points the tickets at its issues. None: the tickets stay on this Mac.
  async setIssues(repo) {
    const I = this.S.issues;
    I.pick = repo; I.busy = !!repo; I.err = null; this.draw();
    const r = await this.call('setIssues', { repo: repo ?? '' });
    I.busy = false;
    if (r.error) I.err = r.error;
    else { I.repo = repo; I.changing = false; if (!repo) { I.open = false; I.pick = null; } }
    this.draw();
  }
  async settle() {
    const S = this.S, p = S.project, mine = ++this.settling;
    const rows = this.ready();
    S.goalRepo = rows.some(e => e.name === S.goalRepo) ? S.goalRepo : rows[0]?.name ?? null;
    p.saved = false;
    if (!rows.length) { p.checking = false; p.checks = null; return this.draw(); }
    p.checking = true; p.checks = null; this.draw();
    const saved = await this.call('setRepos', { repos: rows });
    const d = saved.error ? { error: saved.error } : await this.call('doctor');
    if (mine !== this.settling) return;
    p.checking = false; p.saved = !saved.error;
    p.checks = d.lines ? friendlyChecks(d.lines) : [{ ok: false, name: 'Could not run the check', detail: d.error ?? '', fix: 'Go back to Connect your tools and make every card green.' }];
    this.draw();
  }

  // ---- The choices: applied only on Confirm ----
  async confirm() {
    const S = this.S, r = S.runs;
    S.applying = true; this.draw();
    await this.call('optins', { metrics: !!r.metrics, updates: !!r.updates });
    const state = id => (S.perms ?? []).find(i => i.id === id)?.state;
    if (r.notify && state('notifications') !== 'ok') await this.call('permissionAsk', { id: 'notifications' });
    if (r.login && state('login') !== 'ok') await this.call('permissionAsk', { id: 'login' });
    S.applying = false;
  }

  // ---- The first outcome ----
  async startOutcome() {
    const S = this.S;
    const title = S.own.title.trim(), lines = S.own.lines.split('\n').map(l => l.trim()).filter(Boolean);
    S.saving = true; S.msg = null; this.draw();
    const r = await this.call('goal', { text: goalText(title, lines, false), repo: S.goalRepo ?? S.project.checked[0] ?? '' });
    if (r.error || !r.id) { S.saving = false; S.msg = { err: true, text: `Could not save: ${String(r.error ?? 'Outcome Factory did not answer').replace(/\.$/, '')}.` }; return this.draw(); }
    const s = await this.call('seen', { id: r.id });
    S.saving = false;
    if (!s.seen) { S.msg = { err: true, text: `Saved as ${r.id}, but Outcome Factory has not read it yet. Press Not now.` }; return this.draw(); }
    this.call('track', { event: 'onboarding_finished', props: { outcome: this.film.goal.story ?? 'own' } });
    return this.close(r.id, title);
  }

  // ================= Beat 6: the close =================
  async close(id, title) {
    const f = this.film, c = f.clock, d = f.d;
    this.on = false;
    this.closing = { id }; // Return is taken at once, not after the screen has come in
    this.light(4);
    await c.anim(this.panel, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-24px) scale(.98)' }], { duration: 380, easing: EASE.in });
    d.setup.hidden = true;
    clearInterval(f.ambient);
    const cl = d.close;
    cl.querySelector('.cl-t').textContent = id ? title : '';
    cl.querySelector('.cl-id').textContent = id ?? '';
    cl.querySelector('.cl-card').hidden = !id;
    cl.querySelector('.cl-sub').textContent = 'Say what done looks like. It does the work, and asks when it needs you.';
    const go = cl.querySelector('[data-act="open"]');
    go.dataset.id = id ?? '';
    cl.hidden = false;
    const parts = [...cl.querySelectorAll('.cl-in')];
    parts.forEach(p => { p.style.opacity = 0; });
    c.anim(d.viewport, [{ opacity: +getComputedStyle(d.viewport).opacity }, { opacity: 0 }], { duration: 900 });
    c.anim(d.art, [{ opacity: 0, transform: 'scale(1.1)' }, { opacity: 1, transform: 'scale(1.02)' }], { duration: 2600, easing: EASE.out });
    c.anim(cl.querySelector('.ofmark .key'), [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 1000, easing: EASE.out, delay: 300 });
    await Promise.all(parts.map((p, i) => c.anim(p, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: 500 + i * 140 })));
    go.focus({ preventScroll: true });
  }
  finish() {
    if (this.replay) return this.call('finish', { replay: true }); // closes the window; the onboarded flag stays as it is
    const id = this.closing?.id ?? null;
    if (!id) this.call('track', { event: 'onboarding_finished', props: { outcome: 'none' } });
    this.call('finish', { open: id });
  }

  // ---- Events ----
  async click(e) {
    if (this.gate && e.target.closest('#hint')) return this.gate();
    const S = this.S, p = S.project;
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const a = el.dataset.act;
    if (a === 'open' && el.closest('#close')) return this.finish();
    if (!this.on) return;
    if (a === 'back') return this.go(S.i - 1);
    if (a === 'skip') { this.light(S.i + 1); return this.go(S.i + 1); }
    if (a === 'finish') { this.call('track', { event: 'onboarding_finished', props: { outcome: 'none' } }); return this.close(null); }
    if (a === 'next') return this.next();
    if (a === 'linear-open') { S.linearOpen = true; return this.draw(); }
    if (a === 'issues-open') { S.issues.open = true; this.draw(); return S.issues.priv || S.issues.loading || S.tools.github?.ok !== true ? undefined : this.loadIssues(); }
    if (a === 'issues-load') return this.loadIssues();
    if (a === 'issues-change') { Object.assign(S.issues, { open: true, changing: true, pick: S.issues.repo, err: null }); return this.draw(); }
    if (a === 'issues-retry') return this.setIssues(S.issues.pick);
    if (a === 'issues-off') return this.setIssues(null);
    if (a === 'open') { this.call('open', { url: el.dataset.url }); const t = el.closest('.su-row')?.getAttribute('aria-label'); const tool = ALL_TOOLS.find(x => toolCard(x, null).name === t); if (tool) S.tools[tool] = { ...S.tools[tool], waiting: true }; return; }
    if (a === 'prepare') return this.prepare();
    if (a === 'linear-paste') return this.act('linear', 'linearPaste', 'Checking the key with Linear…');
    if (a === 'github-install') return this.act('github', 'githubInstall', 'Installing the GitHub tool…');
    if (a === 'github-login') return this.act('github', 'githubLogin', 'Opening GitHub in your browser…');
    if (a === 'claude-install') return this.act('claude', 'claudeInstall', 'Installing Claude Code…');
    if (a === 'claude-recheck') { S.tools.claude = { checking: true }; this.draw(); return this.read('claude', true); }
    if (a === 'claude-update') return this.act('claude', 'claudeUpdate', 'Updating Claude Code…');
    if (a === 'claude-login') return this.act('claude', 'claudeLogin', 'Opening Claude in your browser…');
    if (a === 'claude-paste') return this.act('claude', 'claudePaste', 'Checking the key with Claude…');
    if (a === 'folders-allow') { p.asking = true; this.draw(); const r = await this.call('permissionAsk', { id: 'files' }); p.asking = false; p.files = r.item?.state ?? 'denied'; this.draw(); return this.lookForClones(); }
    if (a === 'folders-skip') { p.look = 'skip'; return this.draw(); }
    if (a === 'clone') { const repo = el.dataset.repo; e.preventDefault(); p.busy[repo] = 'Getting a copy from GitHub…'; delete p.err?.[repo]; this.draw(); const r = await this.call('cloneRepo', { repo }); delete p.busy[repo]; if (r.path) p.paths[repo] = r.path; if (r.error) (p.err ??= {})[repo] = `Could not get a copy: ${String(r.error).replace(/\.$/, '')}.`; this.draw(); if (r.path) this.settle(); return; }
    if (a === 'clone-choose') { const repo = el.dataset.repo; e.preventDefault(); const r = await this.call('chooseClone', { repo }); if (r.error) { (p.err ??= {})[repo] = r.error; return this.draw(); } if (r.path) { delete p.err?.[repo]; p.paths[repo] = r.path; this.draw(); this.settle(); } return; }
    if (a === 'first-again') { S.first = null; this.draw(); this.call('first').then(r => { S.first = r; this.draw(); }); return; }
    if (a === 'import-open') { S.imp = { open: true, source: '' }; return this.draw(); }
    if (a === 'import-close') { S.imp = { open: false, source: '' }; return this.draw(); }
    if (a === 'import-folder') { const r = await this.call('chooseSetupFolder'); S.imp = { ...S.imp, error: r.error ?? null, source: r.source ?? S.imp.source }; return this.draw(); }
    if (a === 'import-run') { S.imp = { ...S.imp, busy: 'Importing your setup…', error: null, result: null }; this.draw(); const r = await this.call('importSetup', { source: S.imp.source }); S.imp = { ...S.imp, busy: null, error: r.error ?? null, result: r.ok ? r : null }; if (r.ok) { p.repos = null; this.prepare(); } return this.draw(); }
    void reduced;
  }
  async next() {
    const S = this.S;
    if (!this.canGo()) return;
    if (this.step.id === 'choices') await this.confirm();
    if (this.step.id === 'first') return this.startOutcome();
    this.light(S.i + 1);
    return this.go(S.i + 1);
  }
  // Only a real Return press moves on: not a held key, not one that lands on a control, not one right after a click.
  key(e) {
    if (e.key === 'Enter' && (e.repeat || performance.now() - (this.pointerAt ?? -1e9) < 350)) { e.preventDefault(); return; }
    if (this.gate && e.key === 'Enter') { e.preventDefault(); return this.gate(); }
    if (this.closing && e.key === 'Enter') { e.preventDefault(); return this.finish(); }
    if (!this.on || e.key !== 'Enter') return;
    const t = e.target;
    if (t.id === 'own-lines' && !(e.metaKey || e.ctrlKey)) return;
    if (t.id === 'import-source') return;
    if (['BUTTON', 'SUMMARY', 'A', 'SELECT', 'LABEL'].includes(t.tagName) || (t.tagName === 'INPUT' && /^(checkbox|radio)$/.test(t.type))) return;
    e.preventDefault();
    this.next();
  }
  change(e) {
    const S = this.S, t = e.target;
    // The pick shows at once (a dry run writes nothing, so a fresh read would not have it).
    if (t.id === 'team') { const L = S.tools.linear ?? {}; this.call('setTeam', { team: t.value }).then(r => { if (r.error || !t.value) return this.read('linear'); S.tools.linear = { ...L, team: t.value, teamName: L.teams?.find(x => x.key === t.value)?.name ?? t.value }; this.draw(); }); return; }
    if (t.dataset.repoCheck) return this.toggleRepo(t.dataset.repoCheck, t.checked);
    if (t.dataset.issuesPick) return this.setIssues(t.dataset.issuesPick);
    if (t.id === 'goal-repo') { S.goalRepo = t.value; return; }
    if (t.dataset.run) { S.runs[t.dataset.run] = t.checked; t.closest('.su-sw').classList.toggle('on', t.checked); this.drawn = null; }
  }
  input(e) {
    const S = this.S, t = e.target;
    if (t.id === 'repo-q') { S.project.q = t.value; this.draw(); }
    if (t.id === 'own-title') { S.own.title = t.value; this.fit(t); const b = this.foot.querySelector('[data-act="next"]'); if (b) b.disabled = !this.canGo(); }
    if (t.id === 'own-lines') S.own.lines = t.value;
    if (t.id === 'import-source') { S.imp.source = t.value; const b = document.querySelector('[data-act="import-run"]'); if (b) b.disabled = !t.value.trim(); }
  }
}

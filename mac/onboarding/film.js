// The first minute: a cold open, the person's own goal, and a sample run of it, in the app's real cards.
// Beats: 0 cold open, 1 the goal, 2 the plan, 3 the run (it asks, it learns), 4 the verdicts. Then setup.js takes over.
import { Clock, Aborted, SPRING, EASE, reduced, words } from './motion.js';
import { STORIES, ORDER, sampleFor } from './stories.js';
import { h, sv, mark, outcomeCard, ticketCard, laneChip, setCell, pop, badge, World, Caption, Tray, fly } from './stage.js';

const TICK = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';

export class Film {
  constructor(dom, { track }) {
    this.d = dom; this.track = track;
    this.clock = new Clock();
    this.world = new World(dom.viewport);
    this.cap = new Caption(dom.cap);
    this.tray = new Tray(dom.tray);
    this.waiters = new Set();
    this.goal = { text: '', story: null };
    this.stopped = new Promise((_, no) => { this.stop = no; }); this.stopped.catch(() => {});
  }
  // A beat, or Skip: whichever comes first. Skip never waits on anything the beat is waiting on.
  guard(p) { p.catch(() => {}); return Promise.race([p, this.stopped]); }

  // ---- waiting for the person ----
  waitFor(match) {
    return new Promise((ok, no) => { const w = { match, ok, no }; this.waiters.add(w); });
  }
  offer(ev) { // a key or a click; returns true when something waited for it
    for (const w of this.waiters) { const v = w.match(ev); if (v !== undefined && v !== false) { this.waiters.delete(w); w.ok(v); return true; } }
    return false;
  }
  abort() { this.stop(new Aborted()); this.clock.abort(); for (const w of this.waiters) w.no(new Aborted()); this.waiters.clear(); clearInterval(this.ambient); }
  // kind: 'turn' is a plain line under the question (no key cap); 'primary' is the main button, where Press Return sat.
  // The turn line is plain text (#turn), not a button: there is nothing to press on it.
  hint(text, kind = '') {
    const turn = document.getElementById('turn'), el = kind === 'turn' && turn ? turn : this.d.hint;
    for (const x of [this.d.hint, turn]) if (x) { x.hidden = true; x.classList.remove('primary'); }
    if (!text) return;
    el.innerHTML = ''; el.append(text);
    if (el === this.d.hint) el.append(h('kbd', null, '↵'));
    if (kind === 'primary') el.classList.add(kind);
    el.hidden = false;
    el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: reduced.matches ? 0 : 500, easing: EASE.out, fill: 'both' });
  }

  // ================= Beat 0: cold open =================
  async coldOpen() {
    const c = this.clock, d = this.d, o = d.open;
    o.hidden = false;
    const big = o.querySelector('.bigmark'), key = big.querySelector('.key');
    const brand = o.querySelector('.brand'), line = o.querySelector('.hero-line'), sub = o.querySelector('.hero-sub'), press = o.querySelector('.press'), alpha = o.querySelector('.alpha');
    [brand, sub, press, alpha].forEach(e => { e.style.opacity = 0; });
    const ws = [...line.querySelectorAll('.w')]; ws.forEach(w => { w.style.opacity = 0; });
    d.art.style.opacity = 0;
    await c.wait(250);
    // The mark comes up whole, and the amber key drops into place above its opening.
    c.anim(big, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 900, easing: EASE.out });
    await c.anim(key, [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 0, transform: 'translateY(-14px)', offset: .4 }, { opacity: 1, transform: 'none' }], { duration: 1500, easing: EASE.out });
    // The art comes up behind the mark; the mark settles into the corner as the brand.
    const art = c.anim(d.art, [{ opacity: 0, transform: 'scale(1.12)' }, { opacity: 1, transform: 'scale(1.03)' }], { duration: 2600, easing: EASE.out });
    const bm = brand.querySelector('.ofmark').getBoundingClientRect(), bb = big.getBoundingClientRect();
    const s = bm.width / bb.width;
    const tx = bm.left - bb.left, ty = bm.top - bb.top;
    await c.wait(500);
    const fly = c.anim(big, [{ transform: 'none', opacity: 1 }, { transform: `translate(${tx}px, ${ty}px) scale(${s})`, opacity: 1, offset: 0.92 }, { transform: `translate(${tx}px, ${ty}px) scale(${s})`, opacity: 0 }], { duration: 1100, easing: EASE.inOut });
    c.anim(brand, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 850 });
    await c.wait(500);
    ws.forEach((w, i) => c.anim(w, [{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: i * 70 }));
    c.anim(sub, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 600, easing: EASE.out });
    c.anim(alpha, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 1100 });
    await fly;
    await c.wait(900);
    await c.anim(press, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: EASE.out });
    press.classList.add('breathe');
    void art;
    await this.waitFor(e => e.type === 'click' ? e.target.closest('#open') && true : e.key === 'Enter');
    press.classList.remove('breathe');
    // Push in: the words lift away and the art falls back.
    [...ws].reverse().forEach((w, i) => c.anim(w, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-24px)' }], { duration: 420, delay: i * 30, easing: EASE.in }));
    c.anim(sub, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
    c.anim(press, [{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
    c.anim(alpha, [{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
    await c.anim(d.art, [{ opacity: 1, transform: 'scale(1.03)' }, { opacity: 0.09, transform: 'scale(1.16)' }], { duration: 1000, easing: EASE.inOut });
    o.hidden = true;
  }

  // ================= Beat 1: the goal =================
  async askGoal() {
    const c = this.clock, d = this.d, a = d.ask;
    a.hidden = false;
    this.sizeField();
    const q = a.querySelector('.ask-q'), field = a.querySelector('.ask-field'), chips = [...a.querySelectorAll('.chip')], lab = a.querySelector('.chips-l');
    const ta = d.goal, ghost = a.querySelector('.ghost');
    ta.value = ''; this.goal = { text: '', story: null };
    ta.focus({ preventScroll: true }); // typing, and Return, can come while the words arrive
    const asked = this.waitFor(e => (e.type === 'submit' ? e.value : undefined));
    const qw = words(q, 'What have you been meaning to make?');
    [field, lab, ...chips].forEach(e => { e.style.opacity = 0; });
    await Promise.all(qw.map((w, i) => c.anim(w, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: i * 50 })));
    await c.anim(field, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: EASE.out });
    c.anim(lab, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 200 });
    chips.forEach((ch, i) => c.anim(ch, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.snappy, delay: 300 + i * 70 }));
    this.ghostLoop(ghost, ta);
    const res = await asked;
    this.ghostStop = true;
    ghost.textContent = '';
    return res;
  }
  sizeField() {
    // The field is as wide, in its own type size, as the card title it becomes: the words wrap the same way in both.
    const W = innerWidth, F = Math.max(26, Math.min(40, Math.floor((W - 120) * 15 / 330)));
    this.d.ask.style.setProperty('--F', `${F}px`);
    this.d.ask.style.setProperty('--Wi', `${Math.round(330 * F / 15)}px`);
    this.F = F;
  }
  async ghostLoop(ghost, ta) {
    this.ghostStop = false;
    const ex = ORDER.map(k => STORIES[k].pitch);
    let i = 0;
    const g = this.clock.gen, sleep = ms => new Promise(r => setTimeout(r, ms));
    await sleep(900);
    while (!this.ghostStop && g === this.clock.gen) {
      const t = ex[i++ % ex.length];
      for (let j = 1; j <= t.length && !this.ghostStop; j++) { ghost.textContent = ta.value ? '' : t.slice(0, j); await sleep(reduced.matches ? 0 : 38); }
      await sleep(1900);
      for (let j = t.length; j >= 0 && !this.ghostStop; j--) { ghost.textContent = ta.value ? '' : t.slice(0, j); await sleep(reduced.matches ? 0 : 14); }
      await sleep(350);
    }
  }
  // A chip writes its story's goal into the field.
  async pickStory(key) {
    const s = STORIES[key], ta = this.d.goal;
    this.ghostStop = true; this.d.ask.querySelector('.ghost').textContent = '';
    this.d.ask.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.story === key)));
    const mine = ++this.typing;
    for (let j = 1; j <= s.goal.length; j++) {
      if (mine !== this.typing) return;
      ta.value = s.goal.slice(0, j); this.grow();
      await new Promise(r => setTimeout(r, reduced.matches ? 0 : 12));
    }
    this.goal = { text: s.goal, story: key };
    this.d.ask.classList.add('ready');
    await new Promise(r => setTimeout(r, 650));
    if (mine === this.typing && ta.value === s.goal) this.offer({ type: 'submit', value: { text: s.goal, story: key } });
  }
  typing = 0;
  grow() { const ta = this.d.goal; ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; this.d.ask.classList.toggle('ready', !!ta.value.trim()); }

  // ================= Beat 2: the plan =================
  async plan({ text, story }) {
    this.played = true; // a sample has started: setup can call it one
    const c = this.clock, d = this.d, w = this.world;
    const s = story ? STORIES[story] : null;
    this.goal = { text, story };
    const a = d.ask, q = a.querySelector('.ask-q'), ta = d.goal;
    // The card the sentence becomes, built in place before anything moves.
    w.clear(); w.inset = { top: 132, bottom: 72, left: 48, right: 48 };
    d.viewport.hidden = false;
    c.anim(d.viewport, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: EASE.out });
    const hero = outcomeCard({
      id: s ? s.id : 'OF-1', title: text, hero: true, skeleton: !s,
      lines: (s ? s.lines : ['', '', '']).map((t, i) => ({ text: t, cells: [2, 2, 1][i] })),
    });
    hero.el.style.opacity = 0;
    w.add(hero, 0, 0);
    hero.rows.forEach(r => { r.el.style.opacity = 0; if (s) charSpans(r.lb, r.text); });
    const H = hero.el.offsetHeight;
    hero.y = Math.round(215 - H / 2); hero.el.style.top = `${hero.y}px`;
    w.set(w.fit({ x: 0, y: hero.y, w: 420, h: H }, 1.5, 24));
    const tt = hero.tt.getBoundingClientRect();
    // The sentence, lifted off the field.
    const src = ta.getBoundingClientRect(), cs = getComputedStyle(ta);
    const fl = h('div', 'flytext', text);
    fl.style.cssText = `left:${src.left + parseFloat(cs.paddingLeft)}px; top:${src.top + parseFloat(cs.paddingTop)}px; width:${this.d.ask.style.getPropertyValue('--Wi')}; font-size:${this.F}px`;
    d.fx.append(fl);
    ta.style.visibility = 'hidden';
    hero.tt.style.opacity = 0;
    const k = w.cam.k, sc = (15 * k) / this.F;
    const f0 = fl.getBoundingClientRect();
    const dx = tt.left - f0.left, dy = tt.top - f0.top;
    c.anim(q, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-16px)' }], { duration: 380, easing: EASE.in });
    c.anim(a.querySelector('.ask-row'), [{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
    c.anim(d.art, [{ opacity: 0.09 }, { opacity: 0 }], { duration: 900 });
    await c.anim(fl, [{ transform: 'none' }, { transform: 'translateY(-6px) scale(1.012)' }], { duration: 220, easing: EASE.out });
    const card = c.anim(hero.el, [{ opacity: 0, transform: 'scale(.965)' }, { opacity: 1, transform: 'none' }], { duration: 650, delay: 380, easing: EASE.out });
    await c.anim(fl, [{ transform: 'translateY(-6px) scale(1.012)' }, { transform: `translate(${dx}px, ${dy}px) scale(${sc})` }], { spring: SPRING.soft });
    await card;
    hero.tt.style.opacity = ''; fl.remove(); a.hidden = true; ta.style.visibility = '';
    this.track?.('onboarding_step', { step: 'plan', goal: s ? s.key : 'own' });

    await this.cap.say(c, 'Say what done looks like.', { sub: s ? '' : 'Your real plan is written when you start.' });
    for (const [i, r] of hero.rows.entries()) {
      await c.anim(r.el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: EASE.out });
      if (s) await revealChars(c, r.lb, 20);
      r.cells.forEach((x, j) => c.anim(x, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { spring: SPRING.bouncy, delay: j * 70 }));
      await c.wait(s ? 220 : 260);
      void i;
    }
    await c.wait(s ? 1300 : 1500);

    // The card breaks into its stages; the camera pulls back to the graph.
    await this.cap.say(c, 'It breaks into stages that run on their own.', { sub: s ? '' : 'Shown blank: there is no plan for it yet.' });
    const g = this.buildGraph(s ?? STORIES.climb, hero, { skeleton: !s });
    await this.burst(g);
    this.g = g;
    await c.wait(s ? 1400 : 1600);
    if (!s) await this.swapToSample(text);
  }

  // The stage cards of a story, placed and wired, hidden for the burst.
  buildGraph(s, hero, { skeleton = false } = {}) {
    const w = this.world, stages = {};
    for (const st of s.stages) {
      const c = outcomeCard({ id: skeleton ? '' : st.id, title: skeleton ? '' : st.name, w: 280, skeleton, lines: st.checks.map((t, i) => ({ text: t, cells: i % 2 ? 1 : 2 })) });
      c.k = st.k; c.st = st;
      c.el.style.opacity = 0;
      w.add(c, st.x, st.y);
      stages[st.k] = c;
    }
    const wires = [];
    for (const st of s.stages) {
      if (!st.deps.length) wires.push(w.wire(hero, stages[st.k]));
      for (const dk of st.deps) wires.push(w.wire(stages[dk], stages[st.k]));
    }
    wires.forEach(x => { x.el.style.opacity = 0; });
    return { s, hero, stages, wires, skeleton };
  }
  async burst(g) {
    const c = this.clock, w = this.world, hb = w.box(g.hero);
    const cx = hb.x + hb.w / 2, cy = hb.y + hb.h / 2;
    const list = Object.values(g.stages);
    const move = w.move(c, w.fit(w.bounds(), 1, 30), SPRING.gentle);
    const lands = list.map((n, i) => {
      const b = w.box(n);
      const fx = cx - (b.x + b.w / 2), fy = cy - (b.y + b.h / 2);
      return c.anim(n.el, [{ opacity: 0, transform: `translate(${fx}px, ${fy}px) scale(.35)` }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: 160 + i * 110 });
    });
    g.wires.forEach((x, i) => { x.el.style.opacity = ''; w.drawWire(c, x, 650, 520 + i * 90); });
    await Promise.all([move, ...lands]);
    await c.wait(500);
  }

  // A goal the person wrote has no plan offline: their card goes to the corner, and a sample that ran plays instead.
  async swapToSample(text) {
    const c = this.clock, d = this.d, w = this.world;
    const key = sampleFor(text), s = STORIES[key];
    const pin = d.pin; pin.querySelector('.pin-t').textContent = text; pin.title = text; // cut short on screen, whole on hover
    pin.hidden = false;
    const from = this.g.hero.card.getBoundingClientRect(), to = pin.getBoundingClientRect();
    await c.anim(pin, [{ opacity: 0, transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft });
    await this.cap.hide(c);
    await Promise.all(w.nodes.map(n => c.anim(n.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 320 })).concat(c.anim(w.svg, [{ opacity: 1 }, { opacity: 0 }], { duration: 320 })));
    w.clear(); w.svg.style.opacity = '';
    const hero = outcomeCard({ id: s.id, title: s.goal, lines: s.lines.map((t, i) => ({ text: t, cells: [2, 2, 1][i] })) });
    w.add(hero, 0, 0);
    hero.y = Math.round(215 - hero.el.offsetHeight / 2); hero.el.style.top = `${hero.y}px`;
    hero.el.style.opacity = 0;
    const g = this.buildGraph(s, hero);
    this.g = g; this.goal.sample = key;
    w.set(w.fit(w.bounds(), 1, 30));
    await this.cap.say(c, 'Here is one that ran.');
    await c.anim(hero.el, [{ opacity: 0, transform: 'translateX(-24px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft });
    await this.burst(g);
    await c.wait(600);
  }

  // ================= Beat 3: it runs, it asks, it learns =================
  async run() {
    const c = this.clock, w = this.world, g = this.g, s = g.s;
    this.tray.reset();
    const tray = this.tray.show(c, true);
    this.d.ob.classList.add('tray-up');
    w.inset = { top: 132, bottom: 206, left: 48, right: 48 };
    // The camera follows the work: one level of the graph at a time, with what it builds on.
    const depth = {}; const dep = st => depth[st.k] ??= st.deps.length ? 1 + Math.max(...st.deps.map(k => dep(s.stages.find(x => x.k === k)))) : 0;
    s.stages.forEach(dep);
    const levels = []; s.stages.forEach(st => (levels[depth[st.k]] ??= []).push(st));
    // A level shows its own cards and the next level's too, whole, so nothing is cut at the window's edge while the camera pans.
    const frame = lv => { const next = levels[depth[lv[0].k] + 1] ?? []; const cards = [...lv, ...next].flatMap(st => [g.stages[st.k], ...(st.deps.length ? st.deps.map(k => g.stages[k]) : [g.hero])]); return w.fit(w.bounds(cards), 1.08, 28); };
    await Promise.all([tray, w.move(c, frame(levels[0]), SPRING.gentle), this.cap.say(c, 'It runs on its own.')]);
    const outCells = g.hero.rows.flatMap(r => r.cells);
    let oi = 0;
    const tickOutcome = () => { const x = outCells[oi++]; if (x) setCell(x, 'd'); };
    const runStage = async (st, j) => {
      const card = g.stages[st.k];
      await c.wait(j * 260);
      card.oc.classList.add('run'); card.el.classList.add('live');
      if (outCells[oi]) setCell(outCells[oi], 'r');
      for (const [i, r] of card.rows.entries()) {
        if (s.q.stage === st.k && s.q.line === i) await this.ask(card, r, frame(levels[depth[st.k]]));
        for (const x of r.cells) { setCell(x, 'r'); await c.wait(560); setCell(x, 'd'); await c.wait(160); }
      }
      card.oc.classList.remove('run'); card.el.classList.remove('live');
      reached(card);
      tickOutcome();
      for (const l of s.learned.filter(l => l.from === st.k)) {
        await fly(c, this.d.fx, card.hd.getBoundingClientRect(), l.g, l.t, this.tray);
      }
    };
    for (const [i, lv] of levels.entries()) {
      if (i) await w.move(c, frame(lv), SPRING.gentle);
      await Promise.all(lv.map(runStage));
    }
    await c.wait(500);
  }

  async ask(card, row, back) {
    const c = this.clock, w = this.world, g = this.g, s = g.s, q = s.q;
    const cellQ = row.cells[0];
    setCell(cellQ, 'y');
    card.oc.classList.remove('run'); card.el.classList.add('asking');
    // No '1 question' badge here: the camera frames the question, so the cards that would carry it sit cut at the window's edge.
    // The question box beside the card, with what the suggestion comes from.
    const qn = questionNode(q, s.learned);
    const b = w.box(card);
    w.add(qn, b.x + b.w + 72, b.y - 24);
    const aw = w.wire(card, qn, { cls: 'askw' });
    // Everything but the question steps far back: the other cards, the card that asks, the lines and the tray.
    const others = w.nodes.filter(n => n !== qn);
    const dim = others.map(n => c.anim(n.el, [{ opacity: 1 }, { opacity: n === card ? 0.32 : 0.06 }], { duration: 600 }));
    w.wires.forEach(x => { if (x !== aw) x.el.classList.add('dim'); });
    this.d.ob.classList.add('waiting');
    qn.el.style.opacity = 0;
    // The question, large and in the middle of the window.
    const inset = w.inset; w.inset = { top: 150, bottom: 120, left: 48, right: 48 };
    const qb = w.box(qn);
    const cam = w.move(c, w.fit({ x: qb.x, y: qb.y, w: qb.w, h: qb.h }, 1.5, 0), SPRING.gentle);
    w.inset = inset;
    await this.cap.say(c, 'It asks when it needs you.', { sub: 'Only what only you can decide.' });
    await Promise.all([cam, ...dim]);
    await w.drawWire(c, aw, 380);
    await c.anim(qn.el, [{ opacity: 0, transform: 'translateY(10px) scale(.97)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.snappy });
    const cited = q.why.map(i => this.tray.find(s.learned[i].t)).filter(Boolean);
    cited.forEach(x => x.classList.add('cited'));
    qn.el.querySelectorAll('.why .wc').forEach((x, i) => c.anim(x, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 200 + i * 120, easing: EASE.out }));
    qn.el.classList.add('waiting');
    this.hint('Your turn. Press 1 or 2.', 'turn');
    // The answers are real buttons: the graph is hidden from assistive tech, the question is not; the suggestion has focus.
    this.d.viewport.removeAttribute('aria-hidden');
    w.nodes.forEach(n => { if (n !== qn) n.el.setAttribute('aria-hidden', 'true'); }); w.svg.setAttribute('aria-hidden', 'true');
    qn.el.querySelectorAll('.op')[q.sug]?.focus({ preventScroll: true });
    const pick = await this.waitFor(e => {
      if (e.type === 'click') { const op = e.target.closest('.qnode .op'); return op ? +op.dataset.i : undefined; }
      if (e.key === '1' || e.key === '2') return +e.key - 1;
      if (e.key === 'Enter') return q.sug;
      return undefined;
    });
    qn.el.classList.remove('waiting');
    this.d.ob.classList.remove('waiting');
    if (qn.el.contains(document.activeElement)) document.activeElement.blur();
    this.d.viewport.setAttribute('aria-hidden', 'true');
    this.hint(null);
    this.goal.answer = pick;
    this.track?.('onboarding_step', { step: 'answered' });
    const ops = [...qn.el.querySelectorAll('.op')];
    ops.forEach((o, i) => { o.classList.toggle('pick', i === pick); o.setAttribute('aria-pressed', String(i === pick)); });
    pop(ops[pick]);
    ops.forEach((o, i) => { if (i !== pick) c.anim(o, [{ opacity: 1 }, { opacity: 0.35 }], { duration: 300 }); });
    await c.wait(450);
    cited.forEach(x => x.classList.remove('cited'));
    const ans = q.answers[pick];
    const capP = this.cap.say(c, 'It learns you.', { sub: 'Next time, the suggestion starts from this.' });
    const flown = fly(c, this.d.fx, ops[pick].getBoundingClientRect(), ans.g, ans.t, this.tray);
    await c.wait(250);
    const gone = c.anim(qn.el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 300, easing: EASE.in });
    await Promise.all([flown, gone, capP]);
    qn.el.remove(); w.nodes.splice(w.nodes.indexOf(qn), 1); aw.el.remove(); w.wires.splice(w.wires.indexOf(aw), 1);
    w.wires.forEach(x => x.el.classList.remove('dim'));
    badge(card, null); badge(g.hero, null);
    card.el.classList.remove('asking'); card.oc.classList.add('run');
    const undim = others.map(n => c.anim(n.el, [{ opacity: n === card ? 0.32 : 0.06 }, { opacity: 1 }], { duration: 600 }));
    await Promise.all([w.move(c, back, SPRING.gentle), ...undim]);
    await c.wait(700);
  }

  // ================= Beat 4: verdicts, chains, streams =================
  async verdict() {
    const c = this.clock, w = this.world, g = this.g, s = g.s;
    const sub = h('span', 'count');
    const hrs = h('b', null, '0'), qs = h('b', null, '1');
    sub.append(hrs, ' hours of work. ', qs, ' question.');
    const tick = counter(c, hrs, Math.round(s.hours * 0.08), s.hours, 7600);
    // Both numbers climb together and land together: one step of the questions per share of the hours' count.
    const qsAt = Array.from({ length: Math.max(0, s.asks - 1) }, (_, i) => Math.round(7600 * (i + 1) / s.asks) - 300);
    qsAt.forEach((t, i) => c.wait(t).then(() => { qs.textContent = String(i + 2); qs.nextSibling.textContent = ' questions.'; pop(qs); }, () => {}));
    // Nothing left over from the beat before: a chip still in flight, a badge on the outcome.
    this.d.fx.textContent = ''; badge(g.hero, null);
    // The tray steps aside and the camera pulls back to the whole plan before anything is judged.
    const tray = this.tray.show(c, false);
    this.d.ob.classList.remove('tray-up');
    w.inset = { top: 150, bottom: 120, left: 48, right: 48 };
    await Promise.all([tray, w.move(c, w.fit(w.bounds(), 1, 24), SPRING.gentle), this.cap.say(c, 'Every turn ends with a verdict.', { sub })]);
    const stages = s.stages.map(st => g.stages[st.k]);
    await Promise.all(stages.map((card, i) => c.wait(i * 420).then(() => this.judge(card, s))));
    // The outcome's own lines.
    badge(g.hero, 'rev', 'Checking the done-when lines');
    await c.wait(800);
    for (const r of g.hero.rows) { r.cells.forEach(x => setCell(x, 'd')); r.el.classList.add('m'); pop(r.el); await c.wait(160); }
    badge(g.hero, null); reached(g.hero, true);
    await c.wait(300);
    // A pass starts the next outcome, and a second stream opens beside the first.
    const last = stages[stages.length - 1], lb = w.box(last), hb = w.box(g.hero);
    const nx = outcomeCard({ id: s.next.id, title: s.next.title, lines: s.next.lines.map(t => ({ text: t, cells: 2 })) });
    w.add(nx, lb.x + lb.w + 150, hb.y + 20);
    const nw = w.wire(last, nx);
    nx.el.style.opacity = 0;
    w.drawWire(c, nw, 600);
    c.anim(nx.el, [{ opacity: 0, transform: 'translateX(-40px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: 300 });
    nx.oc.classList.add('run'); setCell(nx.rows[0].cells[0], 'r');
    const lane1 = laneChip(s.lane);
    w.add(lane1, -260, hb.y + 7);
    const lw = w.wire(lane1, g.hero);
    const other = STORIES[s.other];
    const L2 = Math.max(...w.nodes.map(n => n.y + n.el.offsetHeight)) + 150;
    const lane2 = laneChip(other.lane);
    const o2 = outcomeCard({ id: other.id, title: other.goal, lines: other.lines.map((t, i) => ({ text: t, cells: [2, 2, 1][i] })) });
    w.add(lane2, -260, L2 + 107);
    w.add(o2, 0, L2 + 100);
    const st2 = other.stages.slice(0, 3).map(st => { const cc = outcomeCard({ id: st.id, title: st.name, w: 280, lines: st.checks.slice(0, 2).map((t, i) => ({ text: t, cells: i % 2 ? 1 : 2 })) }); w.add(cc, st.x, L2 + st.y); cc.st = st; return cc; });
    const w2 = [w.wire(lane2, o2), ...st2.filter(x => !x.st.deps.length).map(x => w.wire(o2, x)), ...st2.flatMap(x => x.st.deps.map(k => st2.find(y => y.st.k === k)).filter(Boolean).map(y => w.wire(y, x)))];
    this.streams = { lanes: [lane1, lane2], next: nx, o2, st2 };
    const fresh = [lane2, o2, ...st2];
    fresh.forEach(n => { n.el.style.opacity = 0; });
    [lw, ...w2].forEach(x => { x.el.style.opacity = 0; });
    w.inset = { top: 132, bottom: 64, left: 40, right: 40 };
    const cam = w.move(c, w.fit(w.bounds(), 1, 20), SPRING.gentle);
    c.anim(lane1.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 200 });
    [lw, ...w2].forEach((x, i) => { x.el.style.opacity = ''; w.drawWire(c, x, 600, 400 + i * 60); });
    fresh.forEach((n, i) => c.anim(n.el, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.soft, delay: 300 + i * 110 }));
    o2.oc.classList.add('run'); setCell(o2.rows[0].cells[0], 'd'); setCell(o2.rows[0].cells[1], 'r');
    st2.forEach((x, i) => { if (i === 0) x.rows.forEach(r => r.cells.forEach(y => setCell(y, 'd'))); else setCell(x.rows[0].cells[0], 'r'); });
    this.live();
    await cam;
    await tick;
    qs.textContent = String(s.asks); qs.nextSibling.textContent = s.asks === 1 ? ' question.' : ' questions.';
    sub.classList.add('settled'); pop(sub);
    this.cap.announce(`Every turn ends with a verdict. ${sub.textContent}`); // read once, with the final numbers
    await c.wait(700);
    // The end of the beat: the camera settles on the second stream's plan, whose text reads at full size, and Continue is the one thing to press.
    const keep = new Set([lane2, o2, ...st2]);
    w.nodes.filter(n => !keep.has(n)).forEach(n => c.anim(n.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }));
    await w.move(c, w.fit(w.bounds([o2, ...st2]), 1.08, 28), SPRING.gentle);
    this.d.ob.classList.add('ending');
    this.hint('Continue', 'primary');
    await this.waitFor(e => e.key === 'Enter' || (e.type === 'click' && e.target.closest('#hint')));
    this.hint(null); // the graph stays dimmed ('ending') until setup has stepped it back
  }

  async judge(card, s) {
    const c = this.clock, w = this.world, fail = s.fail.stage === card.k;
    badge(card, 'rev', 'Checking the done-when lines');
    await c.wait(900);
    for (const [i, r] of card.rows.entries()) {
      if (fail && i === s.fail.line) { r.el.classList.add('miss'); pop(r.el); } else { r.el.classList.add('m'); }
      await c.wait(150);
    }
    if (!fail) { badge(card, null); reached(card); return; }
    badge(card, 'bad', '1 line not met');
    await c.wait(500);
    const b = w.box(card);
    const t = ticketCard({ id: `OF-${parseInt(s.q.id.slice(3), 10) + 1}`, title: s.fail.file });
    w.add(t, b.x + 44, b.y + b.h + 44);
    const tw = w.wire(card, t, { vertical: true });
    t.el.style.opacity = 0;
    w.drawWire(c, tw, 450);
    await c.anim(t.el, [{ opacity: 0, transform: 'translateY(-30px) scale(.6)' }, { opacity: 1, transform: 'none' }], { spring: SPRING.bouncy, delay: 150 });
    await c.wait(400); t.set('working');
    await c.wait(1300); t.set('done');
    await c.wait(350);
    const r = card.rows[s.fail.line];
    r.el.classList.remove('miss'); r.el.classList.add('m');
    r.cells.forEach(x => setCell(x, 'd'));
    const nc = h('a', 'oc-tk d'); r.tks.append(nc); pop(nc);
    badge(card, null); reached(card);
  }

  // When the film is skipped before it built a graph: a finished sample, still, for setup to dim.
  backdrop() {
    const w = this.world, s = this.g?.s || STORIES.climb;
    clearInterval(this.ambient);
    w.clear(); w.inset = { top: 60, bottom: 60, left: 20, right: 20 };
    const hero = outcomeCard({ id: s.id, title: s.goal, lines: s.lines.map((t, i) => ({ text: t, cells: [2, 2, 1][i] })) });
    w.add(hero, 0, 0); hero.y = Math.round(215 - hero.el.offsetHeight / 2); hero.el.style.top = `${hero.y}px`;
    this.g = this.buildGraph(s, hero);
    Object.values(this.g.stages).forEach(n => { n.el.style.opacity = ''; n.rows.forEach(r => r.cells.forEach(x => setCell(x, 'd'))); });
    this.g.wires.forEach(x => { x.el.style.opacity = ''; });
    w.set(w.fit(w.bounds(), 1, 20));
    this.live();
  }

  // Cells keep moving in the background: something is always running.
  live() {
    clearInterval(this.ambient);
    if (reduced.matches) return;
    this.ambient = setInterval(() => {
      const all = [...this.world.el.querySelectorAll('.oc:not(.done) .oc-tk')];
      const run = all.filter(x => x.classList.contains('r')), todo = all.filter(x => x.classList.contains('o') && !x.classList.contains('sk'));
      if (run.length > 2 || (!todo.length && run.length)) setCell(run[Math.floor(Math.random() * run.length)], 'd');
      if (todo.length && run.length < 4) setCell(todo[Math.floor(Math.random() * todo.length)], 'r');
    }, 900);
  }
}

// ---- helpers ----

function reached(card, outcome = false) {
  if (card.hd.querySelector('.chk')) return;
  const k = h('span', 'chk'); k.innerHTML = TICK;
  card.hd.append(k); pop(k);
  card.rows.forEach(r => r.el.classList.add('m'));
  card.oc.classList.add('passed');
  if (outcome) card.oc.classList.add('done');
}

function charSpans(el, text) {
  el.textContent = '';
  for (const ch of text) { const s = document.createElement('span'); s.className = 'ch'; s.textContent = ch; el.append(s); }
}
async function revealChars(clock, el, per = 20) {
  const cs = [...el.querySelectorAll('.ch')];
  const g = clock.gen;
  for (const ch of cs) {
    if (g !== clock.gen) throw new Aborted();
    ch.classList.add('on');
    if (clock.fast > 1 || reduced.matches) { cs.forEach(x => x.classList.add('on')); break; }
    await new Promise(r => setTimeout(r, ch.textContent === ' ' ? per * 0.5 : per));
  }
}

// Counts on timers and real time, not frames: it ends on time in a window that is not being drawn.
function counter(clock, el, from, to, ms) {
  return new Promise(ok => {
    const t0 = performance.now(), g = clock.gen;
    const step = () => {
      if (g !== clock.gen) { el.textContent = String(to); return ok(); }
      const p = Math.min(1, ((performance.now() - t0) * clock.fast) / ms), e = 1 - Math.pow(1 - p, 3);
      el.textContent = String(Math.round(from + (to - from) * e));
      if (p < 1) setTimeout(step, 16); else ok();
    };
    step();
  });
}

// The app's question box (view.js askNodeHtml), answered with 1 or 2. The suggestion says what it comes from.
function questionNode(q, learned) {
  const el = h('div', 'qnode on'); el.setAttribute('role', 'group'); el.setAttribute('aria-label', q.title);
  const nh = h('div', 'nh'); nh.append(h('span', 'nname', 'Needs you'), h('span', 'qwhere', q.id));
  const body = h('div', 'qbody'), dq = h('div', 'dq'); dq.append(h('h1', null, q.title));
  const opts = h('div', 'qopts');
  const order = q.choices.map((c, i) => i);
  order.forEach(i => {
    const c = q.choices[i];
    const b = h('button', `op${i === q.sug ? ' pick' : ''}`); b.type = 'button'; b.dataset.i = i;
    b.setAttribute('aria-label', `${i + 1}. ${c.label}. ${c.detail}${i === q.sug ? '. Suggested' : ''}`); b.setAttribute('aria-keyshortcuts', String(i + 1));
    const ot = h('span', 'ot'), ol = h('span', 'ol');
    ol.append(h('i', 'okey', String(i + 1)), h('b', null, c.label));
    if (i === q.sug) ol.append(h('i', 'rec', 'Suggested'));
    ot.append(ol, h('small', null, c.detail));
    b.append(h('span', 'ofmark'), ot);
    const wrap = h('div', 'opw'); wrap.append(b); opts.append(wrap);
  });
  const why = h('div', 'why');
  why.append(h('span', 'wl', 'Suggested from what it learned:'));
  q.why.forEach(i => { const x = h('span', 'wc'); x.append(h('i'), document.createTextNode(learned[i].t)); why.append(x); });
  body.append(dq, opts, why);
  el.append(nh, body);
  return { el, kind: 'q', w: 380 };
}

export { sv, mark };

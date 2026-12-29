// The body of one media case, run inside the page in every place: the browsers (scripts/media-browser.mjs, page.evaluate) and the built
// Mac app (scripts/media/mac-probe.js, the app's own page). The runner puts `const CASE, SHAPE, PHASE, SIZE` in front. It returns
// { attempt: 'pass' | 'fail', why }. The page reaches the engine through the run's server (scripts/media/proxy.mjs), whose control routes
// under /api/__proxy/ set a fault on the stored files (a delay, a hold until a click, the engine away, a file missing) and list every file asked.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (cond, why) => { if (!cond) throw new Error(why); };
const until = async (fn, why, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const v = await fn(); if (v) return v; } throw new Error(`never: ${why}`); };
const P = (cmd, q = '') => fetch(`/api/__proxy/${cmd}${q ? `?${q}` : ''}`).then(r => r.json());
const land = (shape, extra = '') => P('hook/land', `shape=${shape}${extra}`); // a fresh copy of a shape: { id, drawn, videos, links, hashes }
const blobImgs = () => [...document.querySelectorAll('img')].filter(i => /\/api\/blobs\//.test(i.currentSrc || i.src));
const hashOf = i => decodeURIComponent((i.currentSrc || i.src).split('/api/blobs/')[1]?.split('?')[0] ?? '');
const loaded = i => i.complete && i.naturalWidth > 0;
const rect = el => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left }; };
const options = () => [...document.querySelectorAll('[role=radio], [role=checkbox]')].filter(e => e.closest('.qopts, .plist, .pmulti'));
const shown = id => document.body.innerText.includes(id) && options().length > 0;
const shot = () => ({ imgs: blobImgs().map(i => ({ hash: hashOf(i), loaded: loaded(i), ...rect(i) })), videos: [...document.querySelectorAll('video')].map(rect), links: document.querySelectorAll('.qfiles a, .att a, .doc, [data-doc]').length, firstOption: options()[0] ? rect(options()[0]).top : null });
// Opens a question by its address and returns what the first frame drew: the observer runs in the same task as the draw, before the paint.
async function open(id) {
  let first = null;
  const mo = new MutationObserver(() => { if (!first && shown(id)) first = shot(); });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true });
  // The page sends an address it does not know yet (a question that has just landed) to another question, so the address is put again until it holds.
  let put = 0;
  try { await until(() => { if (location.hash !== `#/needs/${id}` && Date.now() - put > 1500) { put = Date.now(); location.hash = `#/needs/${id}`; } return first; }, `the question ${id} drawn`, 20000); } finally { mo.disconnect(); }
  return first;
}
const allLoaded = (n, ms = 15000) => until(() => { const l = blobImgs(); return l.length >= n && l.every(loaded); }, `${n} pictures loaded`, ms);
const placeholders = (s, m) => {
  ok(s.imgs.length >= m.drawn, `the first frame has ${s.imgs.length} of ${m.drawn} pictures`);
  const bare = s.imgs.filter(i => !(i.w > 0 && i.h > 0));
  ok(!bare.length, `${bare.length} of ${s.imgs.length} pictures have no place in the first frame`);
  ok(s.videos.length >= m.videos, `the first frame has ${s.videos.length} of ${m.videos} videos`);
  ok(s.videos.every(v => v.w > 0 && v.h > 0), 'a video has no place in the first frame');
};
const still = (a, b, what) => ok(a == null || b == null || Math.abs(a - b) <= 1, `${what} moved from ${a} to ${b}`);
const pick = () => { const o = options()[0]; o.click(); return until(() => options()[0].getAttribute('aria-checked') === 'true', 'the option picked', 3000); };
const send = () => document.querySelector('button[type=submit].qadd').click();
const answered = async id => !(await P('hook/answered', `id=${id}`)).open;
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const CASES = {
  // The question is listed for 5 seconds before the click: every picture is there in the first frame, and no file is asked for after it.
  async 'loaded-before-click'() {
    const m = (await P('hook/manifest')).find(x => x.shape === SHAPE);
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await sleep(5000);
    await P('mark'); await P('click');
    const s = await open(m.id);
    ok(s.imgs.length >= m.drawn && s.imgs.every(i => i.loaded), `${s.imgs.filter(i => i.loaded).length} of ${m.drawn} pictures were there in the first frame (${s.imgs.length} drawn)`);
    await sleep(1500);
    const log = await P('log');
    ok(!log.length, `${log.length} files were asked for after the click`);
  },
  // The question is opened the moment it lands, with slow files: a place for each item in the first frame.
  async 'opened-at-once'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await P('set', 'delay=1500');
    const m = await land(SHAPE);
    const s = await open(m.id);
    placeholders(s, m);
    await allLoaded(m.drawn);
    still(s.firstOption, shot().firstOption, 'the first option');
  },
  async 'lands-while-open'() {
    const first = await land(SHAPE);
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await open(first.id); await allLoaded(first.drawn);
    const scroller = [...document.querySelectorAll('*')].find(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4 && e.contains(options()[0]));
    if (scroller) scroller.scrollTop = 20;
    await sleep(300);
    const before = { top: options()[0] && rect(options()[0]).top, scroll: scroller?.scrollTop ?? 0 };
    await P('mark');
    const next = await land(SHAPE, '&salt=7');
    await until(async () => (await P('log')).some(e => next.hashes.includes(e.hash)), 'the files of the new question asked for', 15000);
    await sleep(800);
    still(before.top, options()[0] && rect(options()[0]).top, 'the open question');
    ok((scroller?.scrollTop ?? 0) === before.scroll, 'the open question scrolled');
  },
  async 'slow-engine'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await P('set', 'delay=3000');
    const m = await land(SHAPE);
    const s = await open(m.id);
    placeholders(s, m);
    await sleep(500);
    await pick();
    still(s.firstOption, shot().firstOption, 'the first option (picked)');
    send();
    await until(() => answered(m.id), 'the answer sent while the files were on their way', 8000);
  },
  async 'engine-away'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await P('set', 'delay=1500');
    const m = await land(SHAPE);
    await open(m.id); await sleep(300);
    await P('set', 'away=1'); await sleep(1800); await P('set', 'away=0&delay=0');
    await allLoaded(m.drawn, 30000);
  },
  async 'file-missing'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    const m = await land(SHAPE);
    await P('set', `missing=${m.hashes[0]}`);
    await open(m.id); await sleep(2500);
    const text = document.body.innerText;
    ok(/missing|not found|could not|couldn.t|can.t be shown|unavailable|failed/i.test(text.replace(/\s+/g, ' ')), 'the missing picture does not say so in its place');
    const again = [...document.querySelectorAll('button, a')].find(e => /try again/i.test(e.textContent));
    ok(again, 'the missing picture has no Try again');
    await P('set', 'missing='); again.click();
    await until(() => blobImgs().some(i => hashOf(i) === m.hashes[0] && loaded(i)), 'the picture after Try again', 8000);
  },
  async 'options-in-reach'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    const m = (await P('hook/manifest')).find(x => x.shape === SHAPE);
    await open(m.id); await allLoaded(m.drawn, 4000).catch(() => {}); // a picture that never loads is another case's fault: here only the shape of the options counts
    const list = options();
    ok(list.length >= 2, `${list.length} options`);
    list.forEach((o, i) => {
      ok(o.scrollHeight <= o.clientHeight + 1, `option ${i + 1} is squeezed: ${o.clientHeight} of ${o.scrollHeight} px (${SIZE})`);
      o.scrollIntoView({ block: 'center' });
      const r = rect(o);
      ok(r.top >= -1 && (r.bottom <= innerHeight + 1 || r.h > innerHeight), `option ${i + 1} cannot be brought into view (${SIZE})`);
      if (i) ok(r.top >= rect(list[i - 1]).bottom - 1 || r.left > rect(list[i - 1]).left, `option ${i + 1} overlaps the one before (${SIZE})`);
    });
  },
  async 'one-scroll'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    const m = (await P('hook/manifest')).find(x => x.shape === SHAPE);
    await open(m.id); await allLoaded(m.drawn, 4000).catch(() => {}); await sleep(500);
    const parts = [...document.querySelectorAll('body *')].filter(e => /auto|scroll|overlay/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.getBoundingClientRect().width > 0);
    const doc = document.scrollingElement.scrollHeight > innerHeight + 1 ? 1 : 0;
    ok(parts.length + doc <= 1, `${parts.length + doc} parts scroll: ${parts.map(e => e.className || e.tagName).join(', ')}${doc ? ', the page' : ''}`);
  },
  async 'second-open'() {
    const m = (await P('hook/manifest')).find(x => x.shape === SHAPE);
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    if (PHASE === '1') { await open(m.id); await allLoaded(m.drawn); location.hash = '#/'; await sleep(500); await P('mark'); await open(m.id); await sleep(1500); const log = await P('log'); ok(!log.length, `${log.length} files asked for at the second open`); return; }
    await P('mark'); const s = await open(m.id); await sleep(1500);
    const log = await P('log');
    ok(!log.length, `${log.length} files asked for after a restart`);
    ok(s.imgs.length >= m.drawn, 'the pictures of the question are not drawn');
  },
  async 'many-questions'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    const many = await P('hook/seed-many');
    const read = async () => { const t = performance.now(); await fetch('/api/questions').then(r => r.text()); return performance.now() - t; };
    const quiet = [], busy = [];
    for (let i = 0; i < 5; i++) quiet.push(await read());
    for (let i = 0; i < 5; i++) {
      const imgs = many.hashes.map(h => { const im = new Image(); im.src = `/api/blobs/${h}?run=${i}`; return im; });
      await sleep(5);
      busy.push(await read());
      await until(() => imgs.every(im => im.complete), 'the pictures read', 30000);
    }
    const slack = 25, q = { m: median(quiet), w: Math.max(...quiet) }, b = { m: median(busy), w: Math.max(...busy) };
    ok(b.m <= q.m * 1.1 + slack, `the median read is ${b.m.toFixed(0)} ms with the pictures loading, ${q.m.toFixed(0)} ms without`);
    ok(b.w <= q.w * 1.1 + slack * 2, `the worst read is ${b.w.toFixed(0)} ms with the pictures loading, ${q.w.toFixed(0)} ms without`);
  },
  async 'answered-while-loading'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    await P('set', 'delay=3000');
    const m = await land(SHAPE);
    await open(m.id); await sleep(400);
    await pick(); await P('mark');
    const at = Date.now(); send();
    await until(() => answered(m.id), 'the answer sent', 8000);
    await sleep(4500);
    const log = (await P('log')).filter(e => m.hashes.includes(e.hash));
    ok(!log.some(e => e.at > at + 500), 'files of the question were asked for after the answer');
    ok(!log.some(e => !e.status && !e.aborted), 'a load of the question went on after the answer');
  },
  async 'next-and-back'() {
    await until(() => document.body.innerText.trim().length > 20, 'the app drawn', 30000);
    const ms = [];
    for (let i = 0; i < 10; i++) ms.push(await land(SHAPE, `&salt=${20 + i}`));
    const mine = new Map(ms.map(m => [m.id, new Set(m.hashes)]));
    const check = async m => {
      await until(() => shown(m.id), `${m.id} drawn`, 20000);
      await allLoaded(m.drawn, 20000);
      const got = blobImgs().map(hashOf), own = mine.get(m.id);
      ok(got.length >= m.drawn, `${m.id} shows ${got.length} of ${m.drawn} pictures`);
      const foreign = got.filter(h => !own.has(h));
      ok(!foreign.length, `${m.id} shows ${foreign.length} pictures of another question`);
    };
    for (const m of ms) await open(m.id); // the page knows each question before the fast walk
    for (const m of ms) { location.hash = `#/needs/${m.id}`; await sleep(120); }
    await check(ms.at(-1));
    for (const m of [...ms].reverse()) { location.hash = `#/needs/${m.id}`; await sleep(120); }
    await check(ms[0]);
    for (const m of ms) { location.hash = `#/needs/${m.id}`; await check(m); }
  },
};

try { await CASES[CASE](); return { attempt: 'pass', why: '' }; } catch (e) { return { attempt: 'fail', why: String(e?.message ?? e).split('\n')[0] }; }

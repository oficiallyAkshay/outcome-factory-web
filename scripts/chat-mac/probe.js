// The body of one case, run inside the Mac app's own page (the app's chat probe mode, mac/core.swift ChatProbe): a function body that
// returns a JSON text, [{ key, attempt, why }]. scripts/chat-mac/run.mjs puts `const CASE = '<key>';` in front. It mounts the one chat panel
// (web/chatpanel.js) on the question T-1 of the test engine, in the page the app loaded, and drives it like a person: typing, keys, clicks.
const page = name => import(new URL(name, location.href).href); // the app's own page address: of-app://app/
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 20000, what = 'the page') => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { const v = f(); if (v) return v; } throw new Error(`${what} did not show (the panel says: ${(document.getElementById('chat-probe')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160)})`); };
const done = (attempt, why = '') => JSON.stringify([{ key: CASE, attempt, why: attempt === 'pass' ? '' : why }]);
try {
  const { registerContracts } = await page('chat-contracts.js');
  const { mountPanel } = await page('chatpanel.js');
  registerContracts();
  window.__chatProbePage = Date.now(); // the page the case started in: a reload would lose it
  const host = document.createElement('div'); host.id = 'chat-probe'; host.style.cssText = 'position:fixed;inset:0 40% 0 0;background:#fff;z-index:99999';
  document.body.append(host);
  const mount = () => mountPanel(host, 'question', 'T-1');
  mount();
  const box = () => host.querySelector('[data-cp-text]');
  const type = text => { const t = box(); t.focus(); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, text); t.dispatchEvent(new Event('input', { bubbles: true })); };
  const key = (name, shift) => { const e = new KeyboardEvent('keydown', { key: name, code: name, shiftKey: !!shift, bubbles: true, cancelable: true }); box().dispatchEvent(e); return e; };
  const said = () => host.innerText;
  await until(box, 30000, 'the message box');
  await wait(1500); // the history of earlier cases on this board is read
  const replies = () => (said().match(/test reply agent/g) ?? []).length, before = replies();

  if (CASE === 'flow.keys') {
    type('first line');
    const shift = key('Enter', true);
    await wait(500);
    if (shift.defaultPrevented) return done('fail', 'Shift+Enter was taken: it must break the line');
    if (replies() > before) return done('fail', 'Shift+Enter sent the message');
    key('Enter', false);
    const sent = await until(() => replies() > before, 6000, 'the reply after Enter').then(() => true, () => false);
    return done(sent ? 'pass' : 'fail', 'Enter did not send the message');
  }
  if (CASE === 'flow.restart') {
    type('hello [test:answer]');
    host.querySelector('form').requestSubmit();
    await until(() => replies() > before, 20000, 'the reply');
    // The driver now stops the engine and starts it again on the same database.
    let down = false;
    for (const end = Date.now() + 60000; Date.now() < end; await wait(60)) {
      const ok = await fetch('/api/questions/T-1/chat').then(r => r.ok, () => false);
      if (!ok) down = true; else if (down) break;
    }
    if (!down) return done('fail', 'the engine never went away');
    // The chat is read again from the engine that started anew, through the page's own contract.
    const { contractOf } = await page('model/chatpanel.js');
    const past = await contractOf('question', 'T-1').history();
    const heard = past.filter(m => m.from === 'agent' && /test reply agent/.test(m.text)).length;
    if (heard <= before) return done('fail', 'the chat read after the restart has no reply');
    return done(window.__chatProbePage ? 'pass' : 'fail', 'the page was lost');
  }
  if (CASE === 'flow.screen-grab') {
    const plus = host.querySelector('[data-act^="attmenu"]');
    if (!plus) return done('fail', 'the chat box has no add button');
    plus.click(); await wait(300);
    return done(host.querySelector('[data-act^="attgrab"]') ? 'pass' : 'fail', 'the chat box has no Grab a screen region');
  }
  if (CASE === 'flow.microphone') {
    return done(host.querySelector('[data-act^="dictate"]') ? 'pass' : 'fail', 'the chat box has no microphone button');
  }
  return done('fail', `no such case ${CASE}`);
} catch (e) { return done('fail', String(e?.message ?? e)); }

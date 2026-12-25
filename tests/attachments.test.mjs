// Files in the answer box and the goal box: paste, drag and the + menu's picker each add a chip, the chip's remove takes it away,
// the Mac app's screen grab comes back as a picture chip, and sending the answer uploads each file to the ticket first.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDom } from './helpers/dom.mjs';

const posted = [];
globalThis.webkit = { messageHandlers: { of: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
const dom = makeDom('<div id="r"></div>');
dom.install();
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window); // installWindow listens for resize
const { makeEnv, Qe } = await import('./fe-env.mjs');
const { S } = await import('../web/core/store.js');
const { dispatcher } = await import('../web/core/dispatch.js');
const { answerFooterHtml } = await import('../web/views/question.js');
const { submitAnswer } = await import('../web/ctl/answer.js');
const { installWindow } = await import('../web/ctl/native.js');
const { addFiles, kindOf, metaOf, MAX_FILES } = await import('../web/model/attach.js');
dispatcher.install(dom.document);

const { document: doc, window: win } = dom;
const view = () => ({ items: S.attach, menu: S.attachMenu, drag: S.attachDrag, msg: S.attachMsg, grab: globalThis.ofGrabs === true });
const a = { t: { id: 'X-1' }, q: null };
// The box as the page draws it, drawn again from the state after each event (the page's own draw does the same on invalidate).
const draw = () => { doc.getElementById('r').innerHTML = `<form class="answer" data-act="answer" data-id="X-1">${answerFooterHtml(a, { attach: view(), note: true })}</form>`; };
const box = () => doc.querySelector('.qans');
const field = () => doc.querySelector('.qans textarea');
const chips = () => [...doc.querySelectorAll('.qans [data-att]')];
const fire = (el, type, init = {}) => { el.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true, ...init })); draw(); };
const click = el => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })); draw(); };
const png = (name = 'image.png') => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' });
const pdf = () => new File(['%PDF-1.4'], 'registry-sla.pdf', { type: 'application/pdf' });
const log = () => new File(['retry 1 failed'], 'deploy.log', { type: '' });

beforeEach(() => { makeEnv({}); posted.length = 0; delete globalThis.ofGrabs; draw(); });

test('a file is a picture, a PDF, a text file or a file, and its chip says which with its size', () => {
  assert.deepEqual([png(), pdf(), log(), new File(['x'], 'a.bin')].map(kindOf), ['image', 'pdf', 'text', 'file']);
  assert.equal(metaOf({ name: 'a.pdf', type: 'application/pdf', size: 14 * 1024 }), 'PDF · 14 KB');
  const { list, refused } = addFiles([], Array.from({ length: MAX_FILES + 1 }, (_, i) => new File(['x'], `f${i}.txt`)));
  assert.equal(list.length, MAX_FILES);
  assert.match(refused[0], /at most 10 files/);
  assert.equal(addFiles(list.slice(0, 1), [new File(['x'], 'f0.txt')]).list.length, 1, 'the same file is not added twice');
});

test('a paste with a picture in it adds a picture chip; a paste of text adds nothing', () => {
  fire(field(), 'paste', { clipboardData: { files: [] } });
  assert.equal(chips().length, 0);
  fire(field(), 'paste', { clipboardData: { files: [png()] } });
  assert.equal(chips().length, 1);
  assert.ok(doc.querySelector('.atthumb'), 'a picture shows as a thumbnail');
  assert.match(S.attach['X-1'][0].name, /^pasted-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.png$/, 'a pasted picture gets a name');
});

// With the note open the drop zone covers the bordered box (.qbox) that holds the chips, the field and the footer.
test('a file dragged over the box shows the drop zone, and the drop adds its chip', () => {
  fire(field(), 'dragover', { dataTransfer: { types: ['Files'] } });
  assert.ok(doc.querySelector('.qbox').classList.contains('atdrag'));
  assert.match(box().textContent, /Drop to add/);
  fire(field(), 'drop', { dataTransfer: { types: ['Files'], files: [pdf()] } });
  assert.ok(!doc.querySelector('.qbox').classList.contains('atdrag'), 'the drop zone goes');
  assert.equal(chips().length, 1);
  assert.match(chips()[0].textContent, /registry-sla\.pdf/);
  assert.match(chips()[0].textContent, /PDF · 1 KB|PDF · 8 B/);
});

test('the + menu opens the picker, and the picked files add their chips', () => {
  click(doc.querySelector('[data-act="attmenu:X-1"]'));
  const item = doc.querySelector('[data-act="attpick:X-1"]');
  assert.match(item.textContent, /Pictures or files/);
  assert.equal(doc.querySelector('[data-act="attgrab:X-1"]'), null, 'no screen grab in a browser');
  let opened = 0;
  doc.querySelector('[data-attach-input="X-1"]').addEventListener('click', () => { opened++; });
  click(item);
  assert.equal(opened, 1, 'Pictures or files opens the file picker');
  const input = doc.querySelector('[data-attach-input="X-1"]');
  input.files = [log(), pdf()];
  fire(input, 'change');
  assert.deepEqual(chips().map(c => c.querySelector('b')?.textContent), ['deploy.log', 'registry-sla.pdf']);
  assert.equal(doc.querySelector('.atmenu'), null, 'the menu closes');
});

test('remove takes the chip away, and only that one', () => {
  fire(field(), 'paste', { clipboardData: { files: [png(), pdf(), log()] } });
  assert.equal(chips().length, 3);
  click(doc.querySelector('[aria-label="Remove registry-sla.pdf"]'));
  assert.deepEqual(S.attach['X-1'].map(f => f.name).slice(1), ['deploy.log']);
  assert.equal(chips().length, 2);
});

test('in the Mac app, Grab a screen region asks the app, and the region it grabs comes back as a picture chip', () => {
  globalThis.ofGrabs = true; draw();
  click(doc.querySelector('[data-act="attmenu:X-1"]'));
  click(doc.querySelector('[data-act="attgrab:X-1"]'));
  assert.deepEqual(posted, [{ type: 'grab', key: 'X-1' }]);
  installWindow();
  globalThis.of.grabbed({ key: 'X-1' }); draw(); // Esc: nothing grabbed
  assert.equal(chips().length, 0);
  // What mac/core.swift Grab.call sends: the PNG as base64.
  globalThis.of.grabbed({ key: 'X-1', name: 'screen-region-2026-12-18-10-00-00.png', type: 'image/png', data: 'iVBORw==' }); draw();
  assert.equal(chips().length, 1);
  assert.ok(doc.querySelector('.atthumb.new'));
  assert.match(box().textContent, /Screen region/);
  assert.deepEqual({ ...S.attach['X-1'][0], file: undefined, url: undefined }, { name: 'screen-region-2026-12-18-10-00-00.png', type: 'image/png', size: 4, kind: 'image', file: undefined, url: undefined, grab: true });
});

test('sending the answer uploads each file to the ticket, in order, before the answer', async () => {
  const sent = [];
  const env = makeEnv({
    'GET tickets/X-1': { id: 'X-1', entries: [Qe(1, { choices: [] })] },
    'POST tickets/X-1/attachments': (body, path) => { sent.push({ path, body }); return { status: 201, json: { hash: 'h' } }; },
    'POST tickets/X-1/answer': () => ({ ok: true }),
  });
  S.detail['X-1'] = { entries: [Qe(1, { choices: [] })] };
  const files = [png('shot.png'), pdf()];
  fire(field(), 'paste', { clipboardData: { files } });
  await submitAnswer('X-1', 'Use 3 retries');
  assert.deepEqual(sent.map(s => s.path), ['tickets/X-1/attachments?name=shot.png', 'tickets/X-1/attachments?name=registry-sla.pdf']);
  const bytesOf = async f => [...new Uint8Array(await f.arrayBuffer())];
  assert.deepEqual(sent.map(s => [...new Uint8Array(s.body)]), await Promise.all(files.map(bytesOf)), 'each file goes as its own bytes');
  const order = env.calls.filter(c => c.method === 'POST').map(c => c.path.split('?')[0]);
  assert.deepEqual(order, ['tickets/X-1/attachments', 'tickets/X-1/attachments', 'tickets/X-1/answer']);
  assert.deepEqual(S.attach['X-1'], [], 'the box is empty once they are sent');
});

// The Mac app's page loads through its own scheme handler (mac/page.swift), which WebKit gives no body for a Blob or File: the engine got
// 0 bytes for every kind of file. The bytes go as an ArrayBuffer, which the handler does receive (proved in the built app).
test('a file goes to the engine as its bytes, never as a File or Blob body', async () => {
  const env = makeEnv({ 'POST tickets/X-1/attachments': () => ({ status: 201, json: { hash: 'h' } }) });
  const { postFile } = await import('../web/core/api.js');
  await postFile('tickets/X-1/attachments?name=a.png', png('a.png'), 'image/png');
  const body = env.calls.find(c => c.method === 'POST').body;
  assert.ok(body instanceof ArrayBuffer, 'an ArrayBuffer');
  assert.deepEqual([...new Uint8Array(body)], [0x89, 0x50, 0x4e, 0x47]);
});

test('a file the engine refuses shows its reason once, and the written answer stays in the box', async () => {
  makeEnv({
    'GET tickets/X-1': { id: 'X-1', entries: [Qe(1, { choices: [] })] },
    'POST tickets/X-1/attachments': () => ({ status: 400, json: { error: 'Could not send pasted.png: the file is empty.' } }),
  });
  S.detail['X-1'] = { entries: [Qe(1, { choices: [] })] };
  S.attach = {}; S.attachMsg = {};
  fire(field(), 'paste', { clipboardData: { files: [png('pasted.png')] } });
  await submitAnswer('X-1', 'Use 3 retries');
  assert.equal(S.attachMsg['X-1'], 'Could not send pasted.png: the file is empty.', 'the reason is not wrapped twice');
  assert.equal(S.attach['X-1'].length, 1, 'the file stays');
  assert.equal(S.draft['X-1'], 'Use 3 retries', 'the written answer stays');
  doc.getElementById('r').innerHTML = `<form class="answer" data-act="answer" data-id="X-1">${answerFooterHtml(a, { attach: view(), note: true, sent: S.sent })}</form>`;
  assert.equal(doc.getElementById('r').textContent.split('the file is empty').length - 1, 1, 'the reason shows once');
});

test('an empty file is refused when it is added, with its reason', () => {
  const { list, refused } = addFiles([], [new File([], 'blank.txt', { type: 'text/plain' }), png('ok.png')]);
  assert.deepEqual(list.map(f => f.name), ['ok.png']);
  assert.deepEqual(refused, ['blank.txt is empty']);
});

test('an engine without the route keeps the files and the answer, and says why', async () => {
  const env = makeEnv({ 'GET tickets/X-1': { id: 'X-1', entries: [Qe(1, { choices: [] })] }, 'POST tickets/X-1/answer': () => ({ ok: true }) });
  S.detail['X-1'] = { entries: [Qe(1, { choices: [] })] };
  fire(field(), 'paste', { clipboardData: { files: [pdf()] } });
  await submitAnswer('X-1', 'Use 3 retries');
  assert.equal(env.sent('POST', /answer$/).length, 0, 'the answer waits for its files');
  assert.equal(S.attach['X-1'].length, 1);
  assert.match(S.sent.msg, /this engine cannot take files yet/);
});

// A pick question with its note shut, drawn from the state as the page draws it.
const pickQ = { t: { id: 'X-1' }, q: { body: { choices: [{ label: 'One' }, { label: 'Two' }] } } };
const drawShut = () => { doc.getElementById('r').innerHTML = `<form class="answer" data-act="answer" data-id="X-1">${answerFooterHtml(pickQ, { attach: view(), note: !!S.noteOpen['X-1'] })}</form>`; };
const fireShut = (el, type, init = {}) => { el.dispatchEvent(new win.Event(type, { bubbles: true, cancelable: true, ...init })); drawShut(); };

test('with the note shut the footer has no + tool; Add note opens the field and the + tool with it', () => {
  drawShut();
  assert.ok(field().hidden, 'the note is shut');
  assert.equal(doc.querySelector('.qans .attb'), null, 'no + tool without the note');
  assert.ok(doc.querySelector('[data-act="gnote:X-1"]'), 'Add note shows');
  S.noteOpen['X-1'] = true; drawShut(); // what Add note does (ctl/graph.js)
  assert.ok(!field().hidden, 'Add note opens the field');
  assert.ok(doc.querySelector('.qans .attb'), 'the + tool shows with the note');
});

test('a paste or a drop of files on a shut note opens it, so the files never show without it', () => {
  drawShut();
  fireShut(box(), 'paste', { clipboardData: { files: [png()] } });
  assert.equal(chips().length, 1);
  assert.ok(!field().hidden, 'the paste opens the note');
  assert.ok(doc.querySelector('.qans .attb'));
  makeEnv({}); drawShut();
  assert.ok(field().hidden);
  fireShut(box(), 'dragover', { dataTransfer: { types: ['Files'] } });
  assert.ok(box().classList.contains('atdrag'), 'a shut note still shows the drop zone');
  fireShut(box(), 'drop', { dataTransfer: { types: ['Files'], files: [pdf()] } });
  assert.equal(chips().length, 1);
  assert.ok(!field().hidden, 'the drop opens the note');
  S.noteOpen = {};
  assert.match(answerFooterHtml(pickQ, { attach: view() }), /<textarea(?![^>]*hidden)/, 'a box that holds files keeps its note open');
});

// The chip's name and size sit in their own block, never in `.att` (app.css: the question's picture row, with a top margin that
// pushed the size line out of the chip.
test('a file chip draws its name and size in a block of its own, not in the question picture row', async () => {
  const { attachHeadHtml } = await import('../web/views/attach.js');
  doc.getElementById('r').innerHTML = attachHeadHtml('X-1', { items: { 'X-1': [{ name: 'deploy.log', kind: 'text', size: 14 * 1024 }] } });
  const chip = doc.querySelector('.atchip');
  assert.equal(chip.querySelector('.att'), null, 'no .att block in the chip');
  assert.equal(chip.querySelector('.atname b').textContent, 'deploy.log');
});

test('test mode: the region the app hands over is sent to the ticket through the attachments route, with no person', async () => {
  const sent = [];
  makeEnv({ 'POST tickets/X-1/attachments': (body, path) => { sent.push({ path, size: body.byteLength }); return { status: 201, json: { hash: 'h' } }; } });
  installWindow();
  await globalThis.of.testGrab({ ticket: 'X-1', name: 'screen-region-2026-12-22-10-00-00.png', type: 'image/png', data: 'iVBORw==' });
  assert.deepEqual(sent, [{ path: 'tickets/X-1/attachments?name=screen-region-2026-12-22-10-00-00.png', size: 4 }]);
  assert.deepEqual(S.attach['X-1'], [], 'sent files leave the box');
  await globalThis.of.testGrab({ ticket: 'X-1' }); // nothing grabbed: nothing sent
  assert.equal(sent.length, 1);
});

test('voice test mode: the sound file the app hands over is sent to the ticket as a voice-note attachment over 0 bytes, with no click', async () => {
  const sent = [];
  makeEnv({ 'POST tickets/X-1/attachments': (body, path) => { sent.push({ path, size: body.byteLength }); return { status: 201, json: { hash: 'h' } }; } });
  installWindow();
  await globalThis.of.testVoice({ state: 'end', ticket: 'X-1', text: 'Fixed words.', audio: 'AAECAw==', type: 'audio/mp4', seconds: 1, levels: [0.5] });
  assert.equal(sent.length, 1);
  assert.match(sent[0].path, /^tickets\/X-1\/attachments\?name=voice-note-.*\.m4a$/);
  assert.equal(sent[0].size, 4);
  assert.deepEqual(S.attach['X-1'], [], 'the sent note leaves the box');
  await globalThis.of.testVoice({ ticket: 'X-1', text: 'No sound' }); // no audio: nothing sent
  await globalThis.of.testVoice({ text: 'x', audio: 'AAECAw==' }); // no ticket: nothing sent
  assert.equal(sent.length, 1);
});

test('test mode: a send the engine refuses at first goes again, so a hidden app that starts before its engine still posts the region', async () => {
  const sent = []; let n = 0;
  makeEnv({ 'POST tickets/X-1/attachments': (body, path) => { n++; if (n < 3) return { status: 503, json: { error: 'starting' } }; sent.push({ path, size: body.byteLength }); return { status: 201, json: { hash: 'h' } }; } });
  installWindow();
  await globalThis.of.testGrab({ ticket: 'X-1', name: 'screen-region-2026-12-22-10-00-00.png', type: 'image/png', data: 'iVBORw==', pause: 1 });
  assert.equal(n, 3, 'two refused, then sent');
  assert.deepEqual(sent, [{ path: 'tickets/X-1/attachments?name=screen-region-2026-12-22-10-00-00.png', size: 4 }]);
  assert.deepEqual(S.attach['X-1'], [], 'one file, sent once');
});

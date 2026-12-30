// A note that carries its drawing (`svg`) shows it from the notes feed itself: a data image, no picture request, nothing to lose when
// the engine goes away, and a script inside the drawing never runs because the drawing is only ever an <img>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageHtml } from '../web/views/whatsnew.js';
import { whatsNew, planNotes } from '../web/model/whatsnew.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><script>globalThis.ran=1</script><rect width="4" height="4"/></svg>';
const feed = extra => [{ version: '0.20.0', date: '2026-12-12', title: 'Set up publishing', sentence: 'Publish with one click.', ...extra }];
const plan = extra => whatsNew({ last: '0.11.0', current: '0.20.1', entries: feed(extra) });
const imgs = html => html.match(/<img class="wn-pic"[^>]*>/g) ?? [];

test('an entry with svg draws it as a data image on the card and in the large view, with no picture request', () => {
  const p = plan({ svg: SVG, picture: 'https://example.test/p.svg' });
  const id = planNotes(p)[0].id;
  for (const html of [pageHtml(p), pageHtml(p, { note: id })]) {
    const tags = imgs(html);
    assert.ok(tags.length >= 1);
    for (const t of tags) {
      assert.match(t, /src="data:image\/svg\+xml;charset=utf-8,/);
      assert.doesNotMatch(t, /example\.test|data-retry/);
    }
  }
});

test('with the engine away after the notes are read, the picture is still in the page', () => {
  const p = plan({ svg: SVG });
  globalThis.fetch = () => { throw new Error('engine away'); };
  assert.match(imgs(pageHtml(p))[0], /^<img class="wn-pic" src="data:image\/svg\+xml/);
});

test('a script inside the svg is never put into the page as markup', () => {
  const html = pageHtml(plan({ svg: SVG }));
  assert.doesNotMatch(html, /<script|<svg|globalThis\.ran=1/);
  assert.ok(decodeURIComponent(imgs(html)[0].match(/charset=utf-8,([^"]*)"/)[1]).includes('<script>'), 'kept whole inside the image text');
});

test('an entry with no svg uses its picture link, retried as before, and one with neither keeps the empty grid', () => {
  const t = imgs(pageHtml(plan({ picture: 'https://example.test/p.svg' })));
  assert.equal(t.length, 1);
  assert.match(t[0], /src="https:\/\/example\.test\/p\.svg"[^>]*data-retry="1"/);
  assert.equal(imgs(pageHtml(plan({}))).length, 0);
  assert.match(pageHtml(plan({})), /<div class="wn-stage"><\/div>/);
});

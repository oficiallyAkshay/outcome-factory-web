import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const svg = readFileSync(new URL('../.github/notes/edit-proof-drawer.svg', import.meta.url), 'utf8')
const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1])

test('the edit-proof note picture is a pane skeleton with a drawer at its side', () => {
  assert.match(svg, /^<svg[^>]*viewBox="0 0 640 384"/)
  assert.doesNotMatch(svg, /<script|<image|<foreignObject/)
  const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map(m => Number(m[1]))
  assert.ok(sizes.length > 0 && Math.min(...sizes) >= 10)
  // the drawer bleeds off the right edge
  assert.match(svg, /id="drawer"[^>]*x="\d+"[^>]*width="(\d+)"/)
})

test('only the drawer heading and the preview facts are words, with one amber mark', () => {
  assert.deepEqual(texts, ['Edit proof', 'Pass 2 of 3', 'Next check Jan 2'])
  const amber = svg.match(/#E0A458/gi) ?? []
  assert.equal(amber.length, 1)
})

test('every word sits inside the drawer pane', () => {
  const m = svg.match(/id="drawer"[^>]*x="(\d+)"[^>]*width="(\d+)"/)
  const left = Number(m[1])
  for (const t of svg.matchAll(/<text[^>]*x="(\d+)"[^>]*font-size="(\d+)"[^>]*>([^<]*)</g)) {
    const x = Number(t[1]), w = t[3].length * Number(t[2]) * 0.62
    assert.ok(x >= left + 16 && x + w <= 640 - 16, `${t[3]} stays inside the pane`)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const svg = readFileSync(new URL('../.github/notes/refused-try-again.svg', import.meta.url), 'utf8')

test('the refused-call note picture draws the menu with Try again under the refusal', () => {
  assert.match(svg, /^<svg[^>]*viewBox="0 0 640 384"/)
  assert.ok(svg.indexOf('The call was refused') < svg.indexOf('>Try again<'))
  const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map(m => Number(m[1]))
  assert.ok(sizes.length > 0 && Math.min(...sizes) >= 10)
  assert.doesNotMatch(svg, /<script|<image|<foreignObject/)
})

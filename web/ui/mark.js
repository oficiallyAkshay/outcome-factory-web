// The Outcome Factory mark, the picked brand ("The opening": an arched opening cut into a block, an amber key above it).
// The one shared copy of its paths: the page (views/status.js), the guide (mac/onboarding, which build.sh copies this file into)
// and the Mac app's Swift copy (mac/mark.swift, pinned equal by tests/mark.test.mjs) all draw from here.
// Paths: docs/brand/logos/mark.svg of the engine repository, a 120-unit grid.
export const MARK_BLOCKS = [
  'M15 10H44L49.5 37.5A22.5 22.5 0 0 0 37.5 57.5V112H15A5 5 0 0 1 10 107V15A5 5 0 0 1 15 10Z',
  'M105 10H76L70.5 37.5A22.5 22.5 0 0 1 82.5 57.5V112H105A5 5 0 0 0 110 107V15A5 5 0 0 0 105 10Z',
];
export const MARK_KEY = 'M47.5 7.5H72.5L66.75 33H53.25Z';

// The inner markup of the mark: two blocks (class blk, the text colour) and the key (class key, the accent, amber by default).
export const markInner = () => `${MARK_BLOCKS.map(d => `<path class="blk" d="${d}"/>`).join('')}<path class="key" d="${MARK_KEY}"/>`;
export const markSvg = (cls = '') => `<svg class="ofmark ${cls}" viewBox="0 0 120 120" aria-hidden="true">${markInner()}</svg>`;

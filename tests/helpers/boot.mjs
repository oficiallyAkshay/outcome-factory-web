// The page's test boot, shared by the page tests: the test DOM has no layout and no canvas, so a canvas draws nothing (the review
// scribble asks for a 2d context) and the graph canvas gets a size, so the graph draws into it.
export const sizeGraph = dom => {
  dom.window.HTMLElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => (k === 'canvas' ? null : () => {}), set: () => true });
  for (const [k, v] of [['clientWidth', 1200], ['clientHeight', 800]]) Object.defineProperty(dom.window.HTMLElement.prototype, k, { configurable: true, get() { return this.id === 'graph-canvas' ? v : 0; } });
};

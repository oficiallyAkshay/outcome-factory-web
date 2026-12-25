// One listener per event type for the whole page, and a registry of named actions.
// An element names its action with data-act and gives its arguments as data-* (read from ctx.data). The older strings
// `data-act="prefix:arg:arg"` still work: the name is everything before the first ':', and ctx.arg is the rest.
//   register(name, handler, type = 'click')   the action `name` of an event type (click, submit, change, input)
//   on(type, handler, { capture })            a hook for events with no data-act (an id, a key, a press); every hook of a type runs
//   fallback(handler)                         clicks no named action took (a row with data-ticket, a lesson); runs until one answers
//   register(name, fn, 'call') + call(name, ...a)  a named callback a drawer hands to a component it draws (the graph's pick, open,
//                                             link and arrange): the controller registers it, the drawer calls it, and imports no controller
// A handler gets ctx { e, name, act, arg, args, el, data }. It may return false to say "not mine": the click then goes on to the fallbacks.
// Capture listeners are used only where a hook says so (the compare line and the machine menu's keys), so the order of
// listeners never matters between features.

// 'gpick:T-1:a:b' -> { name: 'gpick', arg: 'T-1:a:b', args: ['T-1', 'a', 'b'] }; 'back' -> { name: 'back', arg: '', args: [] }
import { clicked } from './times.js';

export function parseAct(act) {
  const s = String(act ?? '');
  const i = s.indexOf(':');
  const name = i < 0 ? s : s.slice(0, i), arg = i < 0 ? '' : s.slice(i + 1);
  return { name, arg, args: arg === '' ? [] : arg.split(':') };
}

const TYPES = ['click', 'input', 'change', 'submit', 'keydown', 'pointerdown'];

export function createDispatcher() {
  const acts = Object.fromEntries([...TYPES, 'call'].map(t => [t, new Map()]));
  const call = (name, ...a) => acts.call.get(name)?.(...a);
  const hooks = new Map(); // 'type' or 'type!' (capture) -> [handler]
  const fallbacks = [];
  const bound = new Set();
  const key = (type, capture) => (capture ? `${type}!` : type);

  const register = (name, handler, type = 'click') => {
    if (!acts[type]) throw new Error(`Unknown event type for an action: ${type}`);
    if (acts[type].has(name)) throw new Error(`Action registered twice: ${type} ${name}`);
    acts[type].set(name, handler);
  };
  const on = (type, handler, { capture = false } = {}) => {
    const k = key(type, capture);
    (hooks.get(k) ?? hooks.set(k, []).get(k)).push(handler);
    if (root) bind(type, capture);
  };
  const fallback = handler => { fallbacks.push(handler); };

  const has = (name, type = 'click') => !!acts[type]?.has(name); // is an action registered (tests/no-dead-controls.test.mjs)

  // Find the action the event is for and run it. Returns true when a handler took it.
  function dispatch(type, e) {
    if (type === 'click') clicked(); // the time of a click that draws a page starts here (core/times.js)
    const el = e.target?.closest?.('[data-act]') ?? null;
    if (el) {
      const act = el.dataset.act, { name, arg, args } = parseAct(act);
      const handler = acts[type]?.get(name);
      if (handler) {
        const r = handler({ e, name, act, arg, args, el, data: el.dataset });
        if (r !== false) return true;
      }
    }
    if (type === 'click') for (const f of fallbacks) if (f({ e, el, act: el?.dataset.act ?? null, data: el?.dataset ?? {} }) !== false) return true;
    return false;
  }

  let root = null;
  function bind(type, capture) {
    const k = key(type, capture);
    if (bound.has(k)) return;
    bound.add(k);
    root.addEventListener(type, e => {
      if (!capture) {
        if (type === 'submit') e.preventDefault(); // a form never reloads the page
        dispatch(type, e);
      }
      for (const h of hooks.get(k) ?? []) h(e);
    }, capture);
  }
  // Attach the listeners to the document: one per event type used.
  function install(doc = globalThis.document) {
    root = doc;
    for (const t of TYPES) bind(t, false);
    for (const k of hooks.keys()) bind(k.replace(/!$/, ''), k.endsWith('!'));
  }
  return { register, on, fallback, dispatch, install, parseAct, call, has };
}

export const dispatcher = createDispatcher();
export const { register, on, fallback, install, call } = dispatcher;

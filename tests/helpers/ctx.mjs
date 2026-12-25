// The page's card context for a test: what the view model builds from the engine's open questions, the answers being read and a
// paused factory. A test sets the three fields on `ctx`; `cardModel` passes it down the way draw.js does (explicitly, no module state).
import { cardModel as model } from '../../web/model/card.js';

export const ctx = { asking: null, reading: new Map(), paused: false };
export const resetCtx = () => Object.assign(ctx, { asking: null, reading: new Map(), paused: false });
export const cardModel = (o, by = {}, opts = {}) => model(o, by, { ctx, ...opts });

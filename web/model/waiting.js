// LOCAL TRIAL: what a finished proof line that is not met waits on. The rows come from web/waiting.json,
// which scripts/waiting-local.mjs writes on this Mac; the engine sends none yet.
let lines = {};
export const setWaiting = next => { lines = next ?? {}; };
export const waitingFor = (outcome, n) => lines[`${outcome}:${n}`] ?? null;

// Done reports are the size of a done outcome's text, and one is read each time a finished outcome opens: a window open for days kept every one.
// Only the newest few stay (and the one on screen); a closed pane reads its report again.
import { S } from '../core/store.js';

export const REPORT_KEEP = 6;
export function trimReports(id) {
  const all = Object.keys(S.reports);
  for (const k of all.slice(0, Math.max(0, all.length - REPORT_KEEP))) if (k !== id && k !== S.reportOpen) delete S.reports[k];
}

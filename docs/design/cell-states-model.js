// The study's one decision, pure: a row's "cell" text (its letter, then the card's marks) as the options of cellHtml (web/ui/cells.js),
// the way the outcome card draws that cell (web/card/view.js tkHtml): asked, to-you, wait, own (the dot), n3 (place 100 or later), # (a place).
export function todayCell(cell) {
  const [letter, ...marks] = String(cell).split(/\s+/);
  const has = m => marks.includes(m);
  const cls = ['oc-tk', has('own') && 'own', has('to-you') && 'to-you', has('wait') && 'wait', has('n3') && 'n3'].filter(Boolean).join(' ');
  const num = has('own') ? '<i class="od"></i>' : has('n3') ? '112' : has('#') ? '3' : null;
  return { letter, asked: has('asked'), cls, num };
}

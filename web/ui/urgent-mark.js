// The bolt and the mark on an urgent card: shared by the card (card/) and the urgent views, so the card imports no view.
import { esc } from './html.js';

export const BOLT = (s = 14) => `<svg class="ug-bolt" width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></svg>`;

// How many urgent fixes a card holds and how many tickets they went ahead of; its hover lists those tickets.
export const urgentMarkHtml = m => `<span class="ug-mk" tabindex="0">${BOLT(13)}${m.n === 1 ? 'Urgent fix' : `${m.n} urgent fixes`}${m.jumped.length ? ` · went ahead of ${m.jumped.length}` : ''}${m.jumped.length ? `<span class="ug-tip" role="tooltip"><b>Went ahead of</b>${m.jumped.slice(0, 6).map(j => `<span>${esc(j)}</span>`).join('')}${m.jumped.length > 6 ? `<span>${m.jumped.length - 6} more</span>` : ''}</span>` : ''}</span>`;

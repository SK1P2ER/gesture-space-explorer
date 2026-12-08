import { type ClearView, clearViewFor } from '../app/jezeroLandmarks';

/** The header and the time bar above, the camera preview and the bottom controls below: the landmark stays between. */
export const EXPLORE_CLEAR_SELECTOR = 'header.hud, #preview, #timebar, footer.hud.bottom > *:not(#footer-menu)';

/** What exploreClear reads from the page: `window` in the app. */
export interface ClearPage {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly document: Pick<Document, 'querySelector' | 'querySelectorAll'>;
  getComputedStyle(el: Element): { visibility: string };
}

/**
 * The part of the view a framed Explore landmark may use: clear of the Explore card (when it shows) and of the bars
 * above and below. Bars in the top 40% push the top down, bars in the bottom half push the bottom up, 8 px apart.
 */
export function exploreClear(page: ClearPage = window): ClearView {
  const card = page.document.querySelector<HTMLElement>('#mission-overlay.explore');
  const rect = card && !card.hidden && card.getClientRects().length ? card.getBoundingClientRect() : null;
  let bottom = 0,
    top = 0;
  for (const el of page.document.querySelectorAll<HTMLElement>(EXPLORE_CLEAR_SELECTOR)) {
    if (el.hidden || !el.getClientRects().length || page.getComputedStyle(el).visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.height <= 0) continue;
    if (r.top > page.innerHeight * 0.5) bottom = Math.max(bottom, page.innerHeight - r.top + 8);
    else if (r.bottom < page.innerHeight * 0.4) top = Math.max(top, r.bottom + 8);
  }
  return clearViewFor(page.innerWidth, page.innerHeight, rect, 8, bottom, top);
}

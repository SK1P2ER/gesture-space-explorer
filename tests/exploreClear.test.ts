import { describe, expect, it, vi } from 'vitest';
import { clearViewFor, FULL_VIEW } from '../src/app/jezeroLandmarks';
import { type ClearPage, EXPLORE_CLEAR_SELECTOR, exploreClear } from '../src/ui/exploreClear';

interface Box {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
}
interface FakeEl {
  hidden?: boolean;
  rects?: number;
  visibility?: string;
  box: Box;
}

const W = 1000;
const H = 800;
const rectOf = ({ top, bottom, left = 0, right = W }: Box) => ({
  top,
  bottom,
  left,
  right,
  width: right - left,
  height: bottom - top,
  x: left,
  y: top,
});
const element = (el: FakeEl) => ({
  hidden: el.hidden ?? false,
  getClientRects: () => ({ length: el.rects ?? 1 }),
  getBoundingClientRect: () => rectOf(el.box),
  visibility: el.visibility ?? 'visible',
});

/** A page with the Explore card (or none) and the bars the selector finds. */
const page = (card: FakeEl | null, bars: FakeEl[]) => {
  const querySelector = vi.fn((_: string) => (card ? element(card) : null));
  const querySelectorAll = vi.fn((_: string) => bars.map(element));
  const p = {
    innerWidth: W,
    innerHeight: H,
    document: { querySelector, querySelectorAll },
    getComputedStyle: (el: { visibility: string }) => ({ visibility: el.visibility }),
  };
  return { page: p as unknown as ClearPage, querySelector, querySelectorAll };
};

const header: FakeEl = { box: { top: 0, bottom: 60 } };
const footer: FakeEl = { box: { top: 740, bottom: 790 } };

describe('exploreClear', () => {
  it('reads the Explore card and exactly these bars', () => {
    expect(EXPLORE_CLEAR_SELECTOR).toBe('header.hud, #preview, #timebar, footer.hud.bottom > *:not(#footer-menu)');
    const p = page(null, []);
    exploreClear(p.page);
    expect(p.querySelector).toHaveBeenCalledWith('#mission-overlay.explore');
    expect(p.querySelectorAll).toHaveBeenCalledWith(EXPLORE_CLEAR_SELECTOR);
  });

  it('keeps the landmark below the top bars and above the bottom ones, 8 px apart', () => {
    const view = exploreClear(page(null, [header, footer]).page);
    // header: its bottom + 8; footer: from its top to the bottom of the view, + 8.
    expect(view).toEqual(clearViewFor(W, H, null, 8, H - 740 + 8, 60 + 8));
    expect(view).not.toEqual(FULL_VIEW);
  });

  it('takes the tallest bar on each side', () => {
    const timebar: FakeEl = { box: { top: 60, bottom: 110 } };
    const preview: FakeEl = { box: { top: 600, bottom: 780 } };
    expect(exploreClear(page(null, [header, timebar, footer, preview]).page)).toEqual(
      clearViewFor(W, H, null, 8, H - 600 + 8, 110 + 8),
    );
  });

  it('leaves out bars in the middle band (bottom below 40%, top above 50%)', () => {
    const middle: FakeEl = { box: { top: 350, bottom: 380 } };
    expect(exploreClear(page(null, [middle]).page)).toEqual(clearViewFor(W, H, null, 8, 0, 0));
  });

  it('skips bars that are hidden, not laid out, invisible or flat', () => {
    const skipped: FakeEl[] = [
      { ...footer, hidden: true },
      { ...footer, rects: 0 },
      { ...footer, visibility: 'hidden' },
      { box: { top: 700, bottom: 700 } },
    ];
    expect(exploreClear(page(null, skipped).page)).toEqual(clearViewFor(W, H, null, 8, 0, 0));
  });

  it('keeps clear of the Explore card only while it shows', () => {
    const card: FakeEl = { box: { top: 100, bottom: 500, left: 600, right: 980 } };
    expect(exploreClear(page(card, [header]).page)).toEqual(clearViewFor(W, H, rectOf(card.box), 8, 0, 68));
    expect(exploreClear(page({ ...card, hidden: true }, [header]).page)).toEqual(clearViewFor(W, H, null, 8, 0, 68));
    expect(exploreClear(page({ ...card, rects: 0 }, [header]).page)).toEqual(clearViewFor(W, H, null, 8, 0, 68));
  });
});

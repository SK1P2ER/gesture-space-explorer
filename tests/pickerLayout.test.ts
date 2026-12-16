import { describe, expect, it } from 'vitest';
import type { PickerTarget, Rect } from '../src/app/destinationPicker';
import { dockLayout, freeBands, phoneLayout, studioRegions } from '../src/ui/pickerLayout';

const IDS = ['tranquility', 'jezero', 'conamara', 'kraken'];

const overlaps = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const targetInsideRow = (t: PickerTarget, row: Rect) =>
  t.x - t.r >= row.left && t.x + t.r <= row.right && t.y - t.r >= row.top && t.y + t.r <= row.bottom;

describe('pickerLayout', () => {
  describe('freeBands', () => {
    it('returns free bands clear of top, bottom, and side obstacles without creating narrow slivers', () => {
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 844, bottom: 44 }, // status header
        { left: 0, top: 348, right: 844, bottom: 390 }, // footer
        { left: 12, top: 56, right: 240, bottom: 260 }, // left mission card
      ];
      const bands = freeBands(obstacles, { width: 844, height: 390 });
      expect(bands.length).toBeGreaterThan(0);
      for (const band of bands) {
        expect(band.right - band.left).toBeGreaterThanOrEqual(120);
        expect(band.bottom).toBeGreaterThan(band.top);
        for (const obstacle of obstacles) {
          expect(overlaps(band, obstacle)).toBe(false);
        }
      }
      // Should include a tall right-hand band starting 8px clear of the left mission card.
      expect(bands.some((b) => b.left === 248 && b.right === 832 && b.top === 52 && b.bottom === 340)).toBe(true);
    });
  });

  describe('dockLayout', () => {
    it('places desktop row and 310px side card clear of obstacles with slim=false', () => {
      const viewport = { width: 1280, height: 800 };
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 1280, bottom: 52 },
        { left: 0, top: 748, right: 1280, bottom: 800 },
      ];
      const footerItems: Rect[] = [
        { left: 20, top: 754, right: 220, bottom: 786 },
        { left: 980, top: 754, right: 1260, bottom: 786 },
      ];
      const res = dockLayout({ ids: IDS, obstacles, footerItems, preview: null, viewport });
      expect(res.slim).toBe(false);
      expect(res.cardRect.right - res.cardRect.left).toBe(310);
      expect(res.row.right).toBeLessThanOrEqual(res.cardRect.left - 18);
      expect(res.row.right).toBeLessThanOrEqual(560);
      expect(overlaps(res.cardRect, res.row)).toBe(false);
      for (const obs of [...obstacles, ...footerItems]) {
        expect(overlaps(res.cardRect, obs)).toBe(false);
        expect(overlaps(res.row, obs)).toBe(false);
      }
      expect(res.targets).toHaveLength(IDS.length);
      for (const target of res.targets) expect(targetInsideRow(target, res.row)).toBe(true);
    });

    it('stacks card above the world row on narrow portrait phones and sets slim at <= 380px', () => {
      for (const [width, height, expectedSlim] of [
        [320, 568, true],
        [360, 640, true],
        [390, 844, false],
      ] as const) {
        const obstacles: Rect[] = [
          { left: 0, top: 0, right: width, bottom: 48 },
          { left: 0, top: height - 46, right: width, bottom: height },
        ];
        const res = dockLayout({
          ids: IDS,
          obstacles,
          footerItems: obstacles,
          preview: null,
          viewport: { width, height },
        });
        expect(res.slim, `${width}x${height} slim`).toBe(expectedSlim);
        expect(res.cardRect.bottom, `${width}x${height} above row`).toBeLessThanOrEqual(res.row.top - 10);
        expect(res.cardRect.top, `${width}x${height} below header`).toBeGreaterThanOrEqual(56);
        expect(res.row.bottom, `${width}x${height} above footer`).toBeLessThanOrEqual(height - 54);
        for (const target of res.targets) expect(targetInsideRow(target, res.row)).toBe(true);
      }
    });

    it('shifts short-landscape card past left footer buttons when >= 220px remains and guards empty under list', () => {
      const viewport = { width: 568, height: 320 };
      const obstacles: Rect[] = [{ left: 0, top: 0, right: 568, bottom: 38 }];
      // A wider footer reaches x=290 under the default cardLeft (568 - 12 - 310 = 246).
      const footerItems: Rect[] = [
        { left: 12, top: 280, right: 160, bottom: 308 },
        { left: 170, top: 280, right: 290, bottom: 308 },
      ];
      const shifted = dockLayout({ ids: IDS, obstacles, footerItems, preview: null, viewport });
      expect(shifted.cardRect.left).toBe(298);
      expect(shifted.cardRect.right).toBe(556);
      expect(shifted.cardRect.right - shifted.cardRect.left).toBe(258);
      expect(shifted.slim).toBe(true); // 258 < 280
      for (const item of footerItems) {
        expect(overlaps(shifted.cardRect, item)).toBe(false);
        expect(overlaps(shifted.row, item)).toBe(false);
      }

      // When no footer item reaches under the card column, Math.max(...[]) = -Infinity must not alter cardLeft.
      const clear = dockLayout({
        ids: IDS,
        obstacles,
        footerItems: [{ left: 12, top: 280, right: 150, bottom: 308 }],
        preview: null,
        viewport,
      });
      expect(clear.cardRect.left).toBe(246);
      expect(clear.cardRect.right - clear.cardRect.left).toBe(310);
      expect(clear.slim).toBe(false);

      // Settings alone leaves full width, but the preview only leaves 168px in height.
      const short = dockLayout({
        ids: IDS, obstacles, viewport, footerItems: [{ left: 12, top: 280, right: 120, bottom: 308 }],
        preview: { left: 416, top: 12, right: 556, bottom: 130 },
      });
      expect(short.cardRect.bottom - short.cardRect.top).toBe(168);
      expect(short.cardRect.right - short.cardRect.left).toBe(310);
      expect(short.slim).toBe(true);
    });

    it('clears the camera preview both in the top-right corner and below the card top', () => {
      const viewport = { width: 844, height: 390 };
      const obstacles: Rect[] = [{ left: 0, top: 0, right: 844, bottom: 36 }];
      const topPreview: Rect = { left: 700, top: 12, right: 832, bottom: 92 };
      const belowTop = dockLayout({ ids: IDS, obstacles, footerItems: [], preview: topPreview, viewport });
      expect(belowTop.cardRect.top).toBeGreaterThanOrEqual(topPreview.bottom + 10);
      expect(overlaps(belowTop.cardRect, topPreview)).toBe(false);

      const lowerPreview: Rect = { left: 700, top: 270, right: 832, bottom: 360 };
      const aboveBottom = dockLayout({ ids: IDS, obstacles, footerItems: [], preview: lowerPreview, viewport });
      expect(aboveBottom.cardRect.bottom).toBeLessThanOrEqual(lowerPreview.top - 10);
      expect(overlaps(aboveBottom.cardRect, lowerPreview)).toBe(false);
    });

    it('lifts the world row above a tall Burmese footer item sitting under the row', () => {
      const viewport = { width: 740, height: 340 };
      const obstacles: Rect[] = [{ left: 0, top: 0, right: 740, bottom: 36 }];
      // Wrapped Burmese place name starts at y = 210 (< 0.72 * 340 = 244.8, > 0.5 * 340 = 170).
      const footerItems: Rect[] = [{ left: 12, top: 210, right: 200, bottom: 328 }];
      const res = dockLayout({ ids: IDS, obstacles, footerItems, preview: null, viewport });
      expect(res.row.bottom).toBeLessThanOrEqual(202);
      expect(overlaps(res.row, footerItems[0])).toBe(false);
    });
  });

  describe('phoneLayout', () => {
    it('places portrait card and targets in the full-width free band and enlarges confirmation orb', () => {
      const viewport = { width: 360, height: 640 };
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 360, bottom: 48 },
        { left: 0, top: 594, right: 360, bottom: 640 },
      ];
      const bands = freeBands(obstacles, viewport);
      const select = phoneLayout({
        ids: IDS,
        bands,
        obstacles: [],
        viewport,
        portrait: true,
        confirmation: false,
      });
      expect(select).not.toBeNull();
      expect(select!.targets).toHaveLength(IDS.length);
      for (const obs of obstacles) expect(overlaps(select!.card, obs)).toBe(false);
      for (const target of select!.targets) {
        expect(target.y + target.r).toBeLessThan(select!.card.top);
      }

      const confirm = phoneLayout({
        ids: ['jezero'],
        bands,
        obstacles: [],
        viewport,
        portrait: true,
        confirmation: true,
      });
      expect(confirm).not.toBeNull();
      expect(confirm!.targets).toHaveLength(1);
      expect(confirm!.targets[0].r).toBeGreaterThan(select!.targets[0].r);
      expect(confirm!.targets[0].r).toBeLessThanOrEqual(64);
    });

    it('splits short landscape phones with right card clear of obstacles and returns null if card is too short', () => {
      const viewport = { width: 740, height: 340 };
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 740, bottom: 40 },
        { left: 0, top: 300, right: 740, bottom: 340 },
      ];
      const bands = freeBands(obstacles, viewport);
      const res = phoneLayout({ ids: IDS, bands, obstacles, viewport, portrait: false, confirmation: false });
      expect(res).not.toBeNull();
      expect(res!.card.left).toBe(Math.round(740 * 0.56));
      for (const obs of obstacles) expect(overlaps(res!.card, obs)).toBe(false);
      for (const target of res!.targets) {
        expect(target.x + target.r).toBeLessThanOrEqual(res!.card.left);
      }

      // Cramped height where card.bottom - card.top < 210 falls back to null.
      const cramped = phoneLayout({
        ids: IDS,
        bands: freeBands(
          [
            { left: 0, top: 0, right: 600, bottom: 60 },
            { left: 0, top: 230, right: 600, bottom: 280 },
          ],
          { width: 600, height: 280 },
        ),
        obstacles: [
          { left: 0, top: 0, right: 600, bottom: 60 },
          { left: 0, top: 230, right: 600, bottom: 280 },
        ],
        viewport: { width: 600, height: 280 },
        portrait: false,
        confirmation: false,
      });
      expect(cramped).toBeNull();
    });
  });

  describe('studioRegions', () => {
    it('uses full right-column height on short landscape and trims header clear of the console card', () => {
      const viewport = { width: 844, height: 390 };
      // Left-side status header and footer buttons sit outside the right console column.
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 420, bottom: 44 },
        { left: 0, top: 346, right: 420, bottom: 390 },
      ];
      const res = studioRegions({ ids: IDS, obstacles, cardHeight: 260, viewport });
      expect(res.cell.top).toBe(8);
      expect(res.cell.bottom).toBe(382);
      expect(res.header.right).toBe(res.cell.left - 8);
      expect(res.cardRect.bottom - res.cardRect.top).toBe(260);
      expect(res.cardRect.top).toBeCloseTo(8 + (374 - 260) / 2);
      expect(overlaps(res.header, res.cardRect)).toBe(false);
      expect(res.targets).toHaveLength(IDS.length);
    });

    it('clamps card height to the portrait console cell and avoids top/bottom chrome', () => {
      const viewport = { width: 390, height: 844 };
      const obstacles: Rect[] = [
        { left: 0, top: 0, right: 390, bottom: 48 },
        { left: 0, top: 794, right: 390, bottom: 844 },
      ];
      const res = studioRegions({ ids: IDS, obstacles, cardHeight: 999, viewport });
      expect(res.cardRect.top).toBe(res.cell.top);
      expect(res.cardRect.bottom).toBe(res.cell.bottom);
      for (const obs of obstacles) {
        expect(overlaps(res.cardRect, obs)).toBe(false);
        expect(overlaps(res.header, obs)).toBe(false);
      }
    });
  });
});

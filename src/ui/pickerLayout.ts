// Pure screen-space layout geometry for the 3D destination picker. No DOM, no THREE: the view supplies measured
// obstacle rectangles and the viewport size, and applies the returned slots to its elements and orb targets.
import { dockNarrow, layoutTargets, type PickerTarget, type Rect } from '../app/destinationPicker';
import { type StudioLayout, studioLayout } from './studioLayout';

export interface Viewport {
  width: number;
  height: number;
}

export interface DockLayoutInput {
  ids: readonly string[];
  obstacles: readonly Rect[];
  footerItems: readonly Rect[];
  preview: Rect | null;
  viewport: Viewport;
}

export interface DockLayoutResult {
  targets: PickerTarget[];
  cardRect: Rect;
  row: Rect;
  slim: boolean;
}

export interface PhoneLayoutInput {
  ids: readonly string[];
  bands: readonly Rect[];
  obstacles: readonly Rect[];
  viewport: Viewport;
  portrait: boolean;
  confirmation: boolean;
}

export interface PhoneLayoutResult {
  card: Rect;
  targets: PickerTarget[];
}

export interface StudioRegionsInput {
  ids: readonly string[];
  obstacles: readonly Rect[];
  cardHeight: number;
  viewport: Viewport;
}

export interface StudioRegionsResult {
  targets: PickerTarget[];
  cardRect: Rect;
  cell: Rect;
  header: Rect;
  arrangement: StudioLayout['arrangement'];
}

/**
 * Free rectangles between the HUD and the panels, from the page's measured obstacle boxes (no overlap by
 * construction): every vertical gap, across the full width and beside any tall column on the left or right.
 */
export function freeBands(rects: readonly Rect[], viewport: Viewport): Rect[] {
  const { width: w, height: h } = viewport;
  const m = 12;
  // Columns beside any side panel, short ones too (in a short landscape view the room beside the mission card is
  // what holds a whole destination card).
  const lefts = [m, ...rects.filter((r) => r.left < w * 0.3 && r.right < w * 0.5).map((r) => r.right + 8)];
  const rights = [w - m, ...rects.filter((r) => r.right > w * 0.7 && r.left > w * 0.5).map((r) => r.left - 8)];
  const out: Rect[] = [];
  for (const left of lefts) for (const right of rights) {
    if (right - left < 120) continue;
    const spans = rects.filter((r) => r.right > left && r.left < right).map((r) => [r.top - 8, r.bottom + 8] as const).sort((a, b) => a[0] - b[0]);
    let edge = m;
    for (const [top, bottom] of [...spans, [h - m, h] as const]) {
      if (top > edge) out.push({ left, top: edge, right, bottom: top });
      edge = Math.max(edge, bottom);
    }
  }
  return out;
}

/** Planetarium dock layout: bottom world row + side/stacked destination card, clear of footer items and camera preview. */
export function dockLayout({ ids, obstacles, footerItems, preview, viewport }: DockLayoutInput): DockLayoutResult {
  const { width: w, height: h } = viewport;
  const narrow = dockNarrow(w, h);
  const shortLandscape = !narrow && h <= 500;
  const pad = narrow || shortLandscape ? 12 : 20;
  const items = narrow ? obstacles : footerItems;
  const cardRight = w - pad;
  let cardLeft = narrow ? pad : w - pad - 310;
  if (shortLandscape) {
    // Footer items reaching in from the left under the card's column (Settings, on a 568px phone on its side) would
    // end the card at the footer: when it can stay 220px wide (its buttons wrap their labels, see data-slim and the
    // short-landscape row in destinationPicker.css), the card starts after them and reaches the bottom.
    const under = items.filter((o) => o.top > h * .5 && o.right > cardLeft && o.left < cardRight);
    const after = Math.max(...under.map((o) => o.right + 8));
    if (under.length && under.every((o) => o.left < cardLeft) && cardRight - after >= 220) cardLeft = after;
  }
  // The planet row ends where the footer starts; beside the card, where any footer item under the row starts (a
  // Burmese place name sits higher than the threshold below).
  const bottom = Math.min(h - pad,
    ...obstacles.filter((r) => r.top > h * .72).map((r) => r.top - 8),
    ...(narrow ? [] : items.filter((r) => r.top > h * .5 && r.left < cardLeft).map((r) => r.top - 8)));
  const top = Math.max(pad, ...obstacles.filter((r) => r.top < h * .16).map((r) => r.bottom + 8));
  // Beside the card: 26px clear of it with the 12px edge, 18px with the 20px one (the card 310px wide: w - 348).
  const row = { left: pad, top: bottom - 94, right: narrow ? w - pad : Math.min(cardLeft - 38 + pad, 560), bottom };
  const slot = (row.right - row.left) / ids.length;
  const r = Math.min(26, slot * .28);
  const targets = ids.map((baseId, i) => ({ baseId, x: row.left + (i + .5) * slot, y: row.top + 29, r }));
  const cardObstacles = narrow ? obstacles : items.filter((o) => o.right > cardLeft && o.left < cardRight);
  let cardTopLimit = narrow
    ? top
    : Math.max(pad, ...cardObstacles.filter((o) => o.bottom < h * .5).map((o) => o.bottom + 8));
  let cardBottom = narrow
    ? row.top - 10
    : Math.min(h - pad, ...cardObstacles.filter((o) => o.top > h * .5).map((o) => o.top - 8));
  if (preview && preview.right > preview.left && preview.bottom > preview.top && preview.right > cardLeft && preview.left < cardRight) {
    // Below the card's top it ends the card; in the top corner (a short landscape phone's dock) it starts it.
    if (preview.top > cardTopLimit + 10) cardBottom = Math.min(cardBottom, preview.top - 10);
    else if (!narrow && preview.bottom < h * .5) cardTopLimit = Math.max(cardTopLimit, preview.bottom + 10);
  }
  const cardTop = Math.max(cardTopLimit, cardBottom - (narrow ? Math.min(420, h * .56) : 390));
  const cardRect = { left: cardLeft, right: cardRight, top: cardTop, bottom: cardBottom };
  // The narrowest cards take the compact confirm layout (destinationPicker.css, data-slim).
  const slim = narrow ? w <= 380 : cardRight - cardLeft < 280;
  return { targets, cardRect, row, slim };
}

/** Flow-screen layout for narrow portrait phones and short landscape viewports. */
export function phoneLayout({ ids, bands, obstacles, viewport, portrait, confirmation }: PhoneLayoutInput): PhoneLayoutResult | null {
  const { width: w, height: h } = viewport;
  if (portrait) {
    const band = bands.filter((b) => b.left === 12 && b.right === w - 12)
      .sort((a, b) => (b.bottom - b.top) - (a.bottom - a.top))[0];
    const height = Math.min(352, Math.round(h * .45));
    if (!band) return null;
    const card = { ...band, top: band.bottom - height };
    const stage = { ...band, bottom: card.top - 12 };
    const targets = layoutTargets(ids, stage);
    if (!targets) return null;
    if (confirmation) targets[0].r = Math.max(targets[0].r, Math.min(64, (stage.bottom - stage.top - 58) / 2.4));
    return { card, targets };
  }

  const split = Math.round(w * .56);
  const card = { left: split, right: w - 12, top: 12, bottom: h - 12 };
  for (const r of obstacles) {
    if (r.left >= card.right || r.right <= card.left) continue;
    if (r.top < h / 2) card.top = Math.max(card.top, r.bottom + 8);
    else card.bottom = Math.min(card.bottom, r.top - 8);
  }
  if (card.bottom - card.top < 210) return null;
  const stages = bands.map((b) => ({ ...b, right: Math.min(b.right, split - 12) }))
    .filter((b) => b.right - b.left >= 90)
    .sort((a, b) => (b.bottom - b.top) * (b.right - b.left) - (a.bottom - a.top) * (a.right - a.left));
  for (const stage of stages) {
    const targets = layoutTargets(ids, stage);
    if (!targets) continue;
    if (confirmation) targets[0].r = Math.max(targets[0].r, Math.min(64, (stage.bottom - stage.top - 58) / 2.4));
    return { card, targets };
  }
  return null;
}

/** SPIKE: the studio's fixed regions inside the page's free area (below the status header, above the footer). */
export function studioRegions({ ids, obstacles, cardHeight, viewport }: StudioRegionsInput): StudioRegionsResult {
  const { width: w, height: h } = viewport;
  let top = 0, bottom = h;
  for (const r of obstacles) { if (r.bottom <= h * 0.4) top = Math.max(top, r.bottom); else if (r.top >= h * 0.6) bottom = Math.min(bottom, r.top); }
  const L = studioLayout(ids, { left: 0, top, right: w, bottom }, { width: w, height: h });
  if (!L.portrait) {
    // Landscape: the console column takes the whole height its own side of the page has free (the status header
    // and the footer's buttons sit on the left), so a phone on its side keeps a whole card.
    let cTop = 8, cBottom = h - 8;
    for (const r of obstacles) { if (r.right <= L.cell.left || r.left >= L.cell.right) continue; if (r.bottom <= h * 0.4) cTop = Math.max(cTop, r.bottom + 8); else if (r.top >= h * 0.6) cBottom = Math.min(cBottom, r.top - 8); }
    L.cell.top = cTop; L.cell.bottom = cBottom;
    L.header.right = L.cell.left - 8;
  }
  const cellH = L.cell.bottom - L.cell.top, ch = Math.min(cardHeight, cellH);
  const cardTop = L.portrait ? L.cell.top : L.cell.top + (cellH - ch) / 2;
  const cardRect = { left: L.cell.left, right: L.cell.right, top: cardTop, bottom: cardTop + ch };
  return { targets: L.targets, cardRect, cell: L.cell, header: L.header, arrangement: L.arrangement };
}

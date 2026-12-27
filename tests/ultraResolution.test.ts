import { expect, it } from 'vitest';
import { ULTRA_TIERS, UltraResolution, ultraRatio } from '../src/performance/ultraResolution';

function simulate(g: UltraResolution, hz: number, seconds: number, tracking = false) {
  const changes: (number | null)[] = [];
  for (let n = 0; n < hz * seconds; n++) {
    if (g.frame(1000 / hz, 60, tracking)) changes.push(g.tier);
  }
  return changes;
}

it.each([[390, 664], [856, 226], [1024, 768], [1366, 1024], [768, 1024], [5120, 2880], [320, 320]])(
  'preserves %i × %i viewport framing within pixel and dimension ceilings', (w, h) => {
    let previous = 0;
    for (const tier of ULTRA_TIERS) {
      const ratio = ultraRatio(w, h, tier);
      expect(ratio).toBeGreaterThan(previous);
      expect(ratio).toBe(ultraRatio(h, w, tier));
      expect(w * ratio / (h * ratio)).toBeCloseTo(w / h, 10);
      const width = Math.floor(w * ratio), height = Math.floor(h * ratio);
      expect(width * height).toBeLessThanOrEqual(tier * tier * 16 / 9);
      expect(Math.max(width, height)).toBeLessThanOrEqual(tier * 16 / 9);
      previous = ratio;
    }
  },
);

it('has exactly 3840 × 2160 pixels at UHD on 16:9 and fails closed on invalid input', () => {
  expect(ultraRatio(1280, 720)).toBe(3);
  expect(ultraRatio(1280, 720, 4320)).toBe(3);
  for (const invalid of [NaN, -3, 0, Infinity]) {
    expect(ultraRatio(invalid, 320)).toBe(0);
    expect(ultraRatio(320, invalid)).toBe(0);
  }
});

it('starts at 1080p and needs sustained headroom for every promotion', () => {
  const g = new UltraResolution();
  expect(g.ratio(1920, 1080)).toBe(1);
  expect(simulate(g, 60, 4)).toEqual([]);
  expect(simulate(g, 60, 17)).toEqual([1440, 1800, 2160]);
  expect(simulate(g, 120, 30)).toEqual([]);
});

it('steps down under sustained pressure and avoids oscillation after a drop', () => {
  const g = new UltraResolution();
  simulate(g, 60, 6);
  expect(simulate(g, 45, 6)).toEqual([]);
  expect(simulate(g, 40, 2)).toEqual([1080]);
  expect(simulate(g, 60, 15)).toEqual([]);
  expect(simulate(g, 60, 6)).toEqual([1440]);
  expect(simulate(g, 20, 20)).toEqual([1080, 900, 720, null]);
});

it('enforces a reduced budget immediately, then recovers only after fresh measurements', () => {
  const g = new UltraResolution();
  simulate(g, 90, 25);
  expect(g.setCeiling(1000)).toBe(true);
  expect(g.tier).toBe(900);
  expect(simulate(g, 60, 12)).toEqual([]);
  g.reset();
  expect(g.tier).toBe(900);
  expect(g.setCeiling(1800)).toBe(false);
  expect(simulate(g, 60, 4)).toEqual([]);
  expect(simulate(g, 60, 25)).toEqual([1080, 1440, 1800]);
  g.reset();
  expect(g.tier).toBe(1080);
});

it('ignores hidden time and keeps full HD on a steady 30 Hz phone', () => {
  const g = new UltraResolution();
  for (const pause of [60_000, Infinity, 0, -1, NaN]) {
    expect(simulate(g, 20, 1.5)).toEqual([]);
    expect(g.frame(pause)).toBe(false);
  }
  expect(simulate(g, 30, 30)).toEqual([]);
  expect(g.tier).toBe(1080);
  simulate(g, 60, 4);
  g.resetTiming();
  expect(simulate(g, 60, 3)).toEqual([]);
});

it('uses wall time at 120 Hz and never promotes from skipped draws at a 30 fps cap', () => {
  const g = new UltraResolution();
  for (let i=0; i<480; i++) g.frame(1000/120,60);
  expect(g.tier).toBe(1080);
  for (let i=0; i<180; i++) g.frame(1000/120,60);
  expect(g.tier).toBe(1440);
  for (let i=0; i<1800; i++) g.frame(1000/120,30);
  expect(g.tier).toBe(1080);
});

it('backs out below the 720 floor on a slow ground view and retries only after a cooldown', () => {
  const g = new UltraResolution();
  g.setCeiling(720);
  g.reset();
  expect(simulate(g, 15, 4)).toEqual([null]);
  expect(g.ratio(856, 227)).toBeNull();
  expect(simulate(g, 60, 15)).toEqual([]);
  expect(simulate(g, 60, 6)).toEqual([720]);
});

it('drops UHD immediately when the camera starts and never supersamples slow tracking', () => {
  const g = new UltraResolution();
  simulate(g, 60, 25);
  expect(g.tier).toBe(2160);
  expect(g.frame(0, 60, true)).toBe(true);
  expect(g.ratio(392, 728)).toBeNull();
  expect(simulate(g, 10, 30, true)).toEqual([]);
  expect(simulate(g, 30, 30, true)).toEqual([]);
  expect(simulate(g, 60, 4, true)).toEqual([]);
  g.frame(2000, 60, true); // time hidden is not headroom
  expect(simulate(g, 60, 4, true)).toEqual([]);
  expect(simulate(g, 60, 30, true)).toEqual([720, 900, 1080]);
  expect(simulate(g, 60, 24)).toEqual([1440, 1800, 2160]);
});

it('reacts to overload during a trial tier even while settling, without bouncing back', () => {
  const g = new UltraResolution();
  g.reset(true);
  expect(simulate(g, 60, 5.3, true)).toEqual([720]);
  expect(simulate(g, 10, 0.5, true)).toEqual([null]);
  expect(simulate(g, 60, 15, true)).toEqual([]);
  for (let i = 0; i < 600; i++) expect(g.frame(1000 / 60, 30, true)).toBe(false);
  expect(g.tier).toBeNull();
  expect(simulate(g, 60, 6, true)).toEqual([720]);
});

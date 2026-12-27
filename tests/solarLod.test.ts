import { expect, it } from 'vitest';
import { SolarCadence, SolarLod } from '../src/solar/lod';

function sample(lod: SolarLod, fps: number, count: number, mobile = false, tracking = false) {
  let level = -1;
  for (let i = 0; i < count; i++) level = lod.update(0.8, 1 / fps, mobile, tracking);
  return level;
}

it('uses projected size and resists zoom jitter', () => {
  const lod = new SolarLod();
  const levels = [0, 0.089, 0.09, 0.2, 0.36, 0.65, 0.64, 0.59, 0.1, 0.085, 0.08, 3, Number.NaN];
  expect(levels.map((size) => lod.update(size, 1 / 60, false, false))).toEqual([0, 0, 1, 2, 3, 4, 4, 3, 1, 1, 0, 4, 0]);
});

it('cuts one level per slow window and requires sustained recovery', () => {
  const lod = new SolarLod();
  expect(sample(lod, 20, 18)).toBe(4);
  expect(sample(lod, 20, 3)).toBe(3);
  expect(sample(lod, 60, 180)).toBe(3);
  expect(sample(lod, 60, 65)).toBe(4);
  expect(sample(lod, 12, 150)).toBe(0);
});

it('protects tracking immediately and uses distinct mobile budgets', () => {
  expect(sample(new SolarLod(), 60, 120, false, true)).toBe(1);
  const phone = new SolarLod();
  expect(sample(phone, 35, 100, true)).toBe(4);
  expect(sample(phone, 35, 1, true, true)).toBe(2);
  expect(sample(phone, 35, 40, true, true)).toBe(1);
  expect(sample(new SolarLod(), 35, 40)).toBe(3);
});

it('ignores tab suspensions and stale timing from a previous view', () => {
  const lod = new SolarLod();
  for (const dt of [0, -1, 30, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(sample(lod, 20, 17)).toBe(4);
    expect(lod.update(0.8, dt, false, false)).toBe(4);
  }
  expect(lod.update(0.04, 0.15, false, false)).toBe(0);
  expect(sample(lod, 60, 120)).toBe(4);
});

it('counts presentations rather than animation callbacks and skips hidden time', () => {
  const cadence = new SolarCadence();
  const lod = new SolarLod();
  let time = 0;
  let level = 0;
  for (let i = 0; i <= 21; i++) {
    const elapsed = cadence.elapsed(1000 + 50 * i);
    time += elapsed;
    level = lod.update(0.8, elapsed, true, true);
  }
  expect(time).toBeCloseTo(1.05);
  expect(level).toBe(1);
  expect(cadence.elapsed(2150)).toBeCloseTo(0.1);
  expect(cadence.elapsed(10000)).toBe(0);
  cadence.suspend();
  expect(cadence.elapsed(10100)).toBe(0);
  expect(lod.update(0.8, 1 / 60, true, false)).toBe(4);
});

it('paces distant and tracked effects while preserving immediate detail changes', () => {
  const cadence = new SolarCadence();
  const ticks = (level: number, tracking: boolean) =>
    Array.from({ length: 60 }, (_, i) => cadence.due(i / 60, level, tracking, false)).filter(Boolean).length;
  expect(ticks(0, true)).toBe(15);
  expect(ticks(2, true)).toBe(30);
  expect(ticks(2, false)).toBe(60);
  expect(cadence.due(1, 2, true, true)).toBe(true);
  expect(cadence.due(1, 2, true, true)).toBe(false);
  expect(cadence.due(1, 0, true, true)).toBe(true);
  cadence.suspend();
  expect(cadence.due(1, 0, true, true)).toBe(true);
});

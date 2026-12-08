import { describe, expect, it, vi } from 'vitest';
import { GoldenCache, type GoldenSite } from '../src/app/goldenCache';
import { presetTimes } from '../src/app/timePresets';
import { baseById } from '../src/data/bases';
import { BODIES } from '../src/data/bodies';

const HOUR = 3_600_000;
const site = (id: string): GoldenSite => {
  const base = baseById(id)!;
  return { base, body: { body: BODIES.find((b) => b.id === base.body)! } };
};
const jezero = site('jezero');
const fake = (golden: number | null) => vi.fn((..._: Parameters<typeof presetTimes>) => ({ day: 0, golden, night: 0 }));

describe('GoldenCache', () => {
  it('asks for the preset times of the base, at the anchor', () => {
    const times = fake(123);
    expect(new GoldenCache(times).available(jezero, 5 * HOUR + 10)).toBe(true);
    expect(times).toHaveBeenCalledWith(
      { body: jezero.body.body, lat: jezero.base.lat, lon: jezero.base.lon },
      5 * HOUR + 10,
    );
  });

  it('says no when no sunset is ahead', () => {
    expect(new GoldenCache(fake(null)).available(jezero, 0)).toBe(false);
  });

  it('works it out once per base and hour', () => {
    const times = fake(1);
    const cache = new GoldenCache(times);
    cache.available(jezero, 5 * HOUR);
    cache.available(jezero, 5 * HOUR + 1);
    cache.available(jezero, 6 * HOUR - 1);
    expect(times).toHaveBeenCalledTimes(1);
    cache.available(jezero, 6 * HOUR); // the next hour
    expect(times).toHaveBeenCalledTimes(2);
    cache.available(site('tranquility'), 6 * HOUR); // another base
    expect(times).toHaveBeenCalledTimes(3);
    cache.available(jezero, 6 * HOUR); // only the last answer is kept
    expect(times).toHaveBeenCalledTimes(4);
  });

  it('keeps the cached answer within the hour, even if it would now differ', () => {
    const times = fake(1);
    const cache = new GoldenCache(times);
    expect(cache.available(jezero, 5 * HOUR)).toBe(true);
    times.mockReturnValue({ day: 0, golden: null, night: 0 });
    expect(cache.available(jezero, 5 * HOUR + 30 * 60_000)).toBe(true);
    expect(cache.available(jezero, 6 * HOUR)).toBe(false);
  });

  it('uses the real preset times by default', () => {
    const anchor = Date.UTC(2026, 11, 8, 12);
    const expected =
      presetTimes({ body: jezero.body.body, lat: jezero.base.lat, lon: jezero.base.lon }, anchor).golden !== null;
    expect(new GoldenCache().available(jezero, anchor)).toBe(expected);
  });
});

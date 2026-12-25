import { describe, expect, it } from 'vitest';
import { flightProgress } from '../src/sim/travel';
import { flightSpeed } from '../src/ui/flightSpeed';

describe('flight speed HUD', () => {
  const trip = { km: 4000, seconds: 10, elapsed: 5 };
  it('matches the change in remaining distance over simulation time', () => {
    const remaining = (t: number) => trip.km * (1 - flightProgress(t / trip.seconds));
    for (const elapsed of [1, 5, 8.8]) {
      const rate = (remaining(elapsed - .001) - remaining(elapsed + .001)) / .002;
      expect(parseFloat(flightSpeed({ ...trip, elapsed }, 'en').value)).toBeCloseTo(rate, 0);
    }
  });
  it('stops at both ends and handles zero duration', () => {
    for (const elapsed of [-1, 0, 10, 11]) expect(flightSpeed({ ...trip, elapsed }, 'en').value).toBe('0 km/s');
    expect(flightSpeed({ ...trip, seconds: 0 }, 'en').value).toBe('0 km/s');
  });
  it('marks simulation speed in each language', () => {
    expect(flightSpeed(trip, 'en')).toEqual({ label: 'Sim speed', value: '750 km/s' });
    expect(flightSpeed(trip, 'ja').label).toBe('模擬速度');
    expect(flightSpeed(trip, 'my').value).toBe('၇၅၀ km/s');
  });
});

import { expect, it, vi } from 'vitest';
import { completeLunarTrip, LUNAR_TRIP_KEY_PREFIX, parseLunarTrip, readLunarTrips, startLunarTrip } from '../src/app/lunarTrip';

function makeStorage(records = new Map<string, string>()) {
  return {
    get length() { return records.size; },
    key: (index: number) => [...records.keys()][index] ?? null,
    getItem: (key: string) => records.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { records.set(key, value); }),
  };
}

it('starts a trip without credit for the observation stop and accepts it in a checkpoint', () => {
  const trip = startLunarTrip();
  expect(trip.observed).toBe(false);
  expect(parseLunarTrip(trip)).toEqual(trip);
  expect(parseLunarTrip({ id: 'invalid trip', observed: false })).toBeNull();
  expect(parseLunarTrip({ id: trip.id, observed: 'yes' })).toBeNull();
});

it('stores separate round trips and keeps the first arrival result when a landing is replayed', () => {
  const storage = makeStorage();
  const first = completeLunarTrip(storage, { id: 'early', observed: true }, 1000, []).summary;
  const second = completeLunarTrip(storage, { id: 'later', observed: false }, 2000, []).summary;
  const replay = completeLunarTrip(storage, { id: 'early', observed: false }, 3000, []);
  expect(replay).toEqual({ summary: first, trips: [second, first] });
  expect(storage.setItem).toHaveBeenCalledTimes(2);
  expect(readLunarTrips(storage)).toEqual([second, first]);
});

it('skips malformed dates, mismatched IDs and records from other archives', () => {
  const storage = makeStorage(new Map([
    [LUNAR_TRIP_KEY_PREFIX + 'valid', JSON.stringify({ id: 'valid', observed: true, arrivedAt: 10 })],
    [LUNAR_TRIP_KEY_PREFIX + 'invalid', JSON.stringify({ id: 'invalid', observed: false, arrivedAt: 9e15 })],
    [LUNAR_TRIP_KEY_PREFIX + 'wrong-key', JSON.stringify({ id: 'elsewhere', observed: false, arrivedAt: 20 })],
    [LUNAR_TRIP_KEY_PREFIX + 'broken', '{malformed'],
    ['gse.jezero.trip.other', JSON.stringify({ id: 'other', observed: false, arrivedAt: 20 })],
  ]));
  expect(readLunarTrips(storage)).toEqual([{ id: 'valid', observed: true, arrivedAt: 10 }]);
});

it('keeps the completed trip in the current session if browser storage is unavailable', () => {
  const storage = makeStorage();
  storage.setItem.mockImplementation(() => { throw new Error('Storage blocked'); });
  const first = completeLunarTrip(storage, { id: 'blocked', observed: true }, 1000, []);
  const replay = completeLunarTrip(storage, { id: 'blocked', observed: false }, 2000, first.trips);
  expect(replay).toEqual(first);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

it('keeps a guided trip guided across a checkpoint and a replayed landing', () => {
  const storage = makeStorage();
  const trip = startLunarTrip(true);
  expect(parseLunarTrip(trip)).toEqual({ id: trip.id, observed: false, guided: true });
  expect(parseLunarTrip({ ...trip, guided: 'true' })).toEqual({ id: trip.id, observed: false });
  const { summary } = completeLunarTrip(storage, { ...trip, observed: true }, 1000, []);
  expect(completeLunarTrip(storage, { id: trip.id, observed: false }, 2000, []).summary).toEqual(summary);
  expect(readLunarTrips(storage)).toEqual([summary]);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

it('round-trips selected views in first-visit order and keeps them when replaying the landing', () => {
  const legacy = { id: 'moon-views', observed: true };
  const checkpoint = parseLunarTrip({ ...legacy, observations: ['pad', 'unknown', 'earth', 'pad'] })!;
  expect(checkpoint).toEqual({ ...legacy, observations: ['pad', 'earth'] });
  expect(parseLunarTrip({ ...legacy, observations: 'pad' })).toEqual(legacy);
  expect(parseLunarTrip({ ...legacy, observed: false, observations: ['pad'] })).toEqual({ ...legacy, observed: false });
  const storage = makeStorage();
  const { summary } = completeLunarTrip(storage, checkpoint, 1000, []);
  expect(readLunarTrips(storage)).toEqual([summary]);
  expect(completeLunarTrip(storage, legacy, 2000, []).summary).toEqual(summary);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

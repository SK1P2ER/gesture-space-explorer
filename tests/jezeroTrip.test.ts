import { expect, it, vi } from 'vitest';
import { completeJezeroTrip, JEZERO_LAST_TRIP_KEY, JEZERO_TRIP_KEY_PREFIX, parseJezeroTrip, readJezeroTrips } from '../src/app/jezeroTrip';

function makeStorage(records = new Map<string, string>()) {
  return {
    get length() { return records.size; },
    key: (index: number) => [...records.keys()][index] ?? null,
    getItem: (key: string) => records.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { records.set(key, value); }),
  };
}

const domeTrip = { id: 'return-1', outbound: true, landmarks: ['habitat'] } as const;
const padTrip = { id: 'return-2', outbound: true, landmarks: ['pad'] } as const;

it('keeps both journeys and reuses an older summary when its saved approach completes again', () => {
  const storage = makeStorage();
  const first = completeJezeroTrip(storage, domeTrip, 1000, []).summary;
  const second = completeJezeroTrip(storage, padTrip, 2000, []).summary;
  const replay = completeJezeroTrip(storage, { ...domeTrip, landmarks: ['pad'] }, 3000, []);
  expect(replay).toEqual({ summary: first, trips: [second, first] });
  expect(storage.setItem).toHaveBeenCalledTimes(2);
  expect(readJezeroTrips(storage)).toEqual([second, first]);
});

it('accepts distinct valid landmarks and treats malformed summary data as empty', () => {
  expect(parseJezeroTrip({ id: 'return-2', outbound: false, landmarks: ['habitat', 'habitat', 'unknown'] }))
    .toEqual({ id: 'return-2', outbound: false, landmarks: ['habitat'] });
  const storage = makeStorage(new Map([
    [JEZERO_LAST_TRIP_KEY, JSON.stringify(domeTrip)],
    [JEZERO_TRIP_KEY_PREFIX + 'invalid', '{bad json'],
    [JEZERO_TRIP_KEY_PREFIX + 'wrong-key', JSON.stringify({ ...padTrip, arrivedAt: 1000 })],
  ]));
  expect(readJezeroTrips(storage)).toEqual([]);
});

it('includes the legacy latest trip in the archive after a new return', () => {
  const legacy = { ...domeTrip, arrivedAt: 1000 };
  const storage = makeStorage(new Map([[JEZERO_LAST_TRIP_KEY, JSON.stringify(legacy)]]));
  expect(readJezeroTrips(storage)).toEqual([legacy]);
  const { summary } = completeJezeroTrip(storage, padTrip, 2000, []);
  expect(readJezeroTrips(storage)).toEqual([summary, legacy]);
  expect(completeJezeroTrip(storage, domeTrip, 3000, []).summary).toEqual(legacy);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
});

it('retains completed trips in the current session when writes fail', () => {
  const storage = makeStorage();
  storage.setItem.mockImplementation(() => { throw new Error('Storage blocked'); });
  const first = completeJezeroTrip(storage, domeTrip, 1000, []);
  const second = completeJezeroTrip(storage, padTrip, 2000, first.trips);
  expect(second.trips).toEqual([second.summary, first.summary]);
});

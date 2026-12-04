import { isMoonObservationId, type MoonObservationId } from './moonObservations';

export interface LunarTrip {
  id: string;
  observed: boolean;
  guided?: true;
  observations?: readonly MoonObservationId[];
}

export interface LunarTripSummary extends LunarTrip {
  arrivedAt: number;
}

export const LUNAR_TRIP_KEY_PREFIX = 'gse.moon.trip.';
type TripReader = Pick<Storage, 'getItem' | 'key' | 'length'>;
type TripStorage = TripReader & Pick<Storage, 'setItem'>;

export function startLunarTrip(guided = false): LunarTrip {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return guided ? { id, observed: false, guided: true } : { id, observed: false };
}

export function parseLunarTrip(value: unknown): LunarTrip | null {
  if (!value || typeof value !== 'object') return null;
  const { id, observed, guided, observations } = value as Partial<LunarTrip>;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || typeof observed !== 'boolean') return null;
  const trip: LunarTrip = { id, observed };
  if (guided === true) trip.guided = true;
  if (observed && Array.isArray(observations)) {
    const views = [...new Set(observations.filter(isMoonObservationId))];
    if (views.length) trip.observations = views;
  }
  return trip;
}

function readTrip(storage: TripReader, key: string): LunarTripSummary | null {
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null');
    const trip = parseLunarTrip(value);
    const arrivedAt: unknown = value?.arrivedAt;
    return trip && key === LUNAR_TRIP_KEY_PREFIX + trip.id && typeof arrivedAt === 'number' && Number.isFinite(arrivedAt)
      && arrivedAt > 0 && arrivedAt <= 8.64e15 ? { ...trip, arrivedAt } : null;
  } catch {
    return null;
  }
}

function byArrival(a: LunarTripSummary, b: LunarTripSummary) {
  return b.arrivedAt - a.arrivedAt || a.id.localeCompare(b.id, 'en');
}

export function readLunarTrips(storage: TripReader | null): LunarTripSummary[] {
  if (!storage) return [];
  const trips: LunarTripSummary[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(LUNAR_TRIP_KEY_PREFIX)) continue;
      const trip = readTrip(storage, key);
      if (trip) trips.push(trip);
    }
  } catch { /* Storage can become unavailable while reading the archive. */ }
  return trips.sort(byArrival);
}

/** A restored landing uses its original ID and arrival result. Distinct journeys have independent storage keys. */
export function completeLunarTrip(
  storage: TripStorage | null,
  trip: LunarTrip,
  arrivedAt: number,
  previous: readonly LunarTripSummary[],
): { summary: LunarTripSummary; trips: LunarTripSummary[] } {
  const trips = new Map(previous.map((entry) => [entry.id, entry]));
  for (const entry of readLunarTrips(storage)) trips.set(entry.id, entry);
  let summary = trips.get(trip.id);
  if (!summary) {
    summary = { ...trip, arrivedAt };
    trips.set(trip.id, summary);
    try { storage?.setItem(LUNAR_TRIP_KEY_PREFIX + trip.id, JSON.stringify(summary)); }
    catch { /* The current session can still show the completed trip. */ }
  }
  return { summary, trips: [...trips.values()].sort(byArrival) };
}

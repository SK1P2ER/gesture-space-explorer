import { LANDMARK_IDS, type LandmarkId } from './jezeroLandmarks';

export interface JezeroTrip {
  id: string;
  outbound: boolean;
  landmarks: readonly LandmarkId[];
}

export interface JezeroTripSummary extends JezeroTrip {
  arrivedAt: number;
}

export const JEZERO_LAST_TRIP_KEY = 'gse.jezero.latestTrip';
export const JEZERO_TRIP_KEY_PREFIX = 'gse.jezero.trip.';
type TripStorage = Pick<Storage, 'getItem' | 'key' | 'length' | 'setItem'>;

export function startJezeroTrip(outbound: boolean): JezeroTrip {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { id, outbound, landmarks: [] };
}

export function parseJezeroTrip(value: unknown): JezeroTrip | null {
  if (!value || typeof value !== 'object') return null;
  const { id, outbound, landmarks } = value as Partial<JezeroTrip>;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || typeof outbound !== 'boolean' || !Array.isArray(landmarks)) return null;
  return { id, outbound, landmarks: LANDMARK_IDS.filter((landmark) => landmarks.includes(landmark)) };
}

function readTrip(storage: Pick<Storage, 'getItem'>, key: string): JezeroTripSummary | null {
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null');
    const trip = parseJezeroTrip(value);
    const arrivedAt: unknown = value?.arrivedAt;
    return trip && typeof arrivedAt === 'number' && Number.isFinite(arrivedAt) && arrivedAt > 0 && arrivedAt <= 8.64e15
      ? { ...trip, arrivedAt }
      : null;
  } catch {
    return null;
  }
}

export function readJezeroTrips(storage: TripStorage | null): JezeroTripSummary[] {
  if (!storage) return [];
  const trips = new Map<string, JezeroTripSummary>();
  const legacy = readTrip(storage, JEZERO_LAST_TRIP_KEY);
  if (legacy) trips.set(legacy.id, legacy);
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(JEZERO_TRIP_KEY_PREFIX)) continue;
      const trip = readTrip(storage, key);
      if (trip && key === JEZERO_TRIP_KEY_PREFIX + trip.id) trips.set(trip.id, trip);
    }
  } catch { /* Storage may be unavailable. Keep any trip already read. */ }
  return [...trips.values()].sort(byArrival);
}

function byArrival(a: JezeroTripSummary, b: JezeroTripSummary) {
  return b.arrivedAt - a.arrivedAt || a.id.localeCompare(b.id, 'en');
}

/** Each trip has its own key so separate journeys can be added without replacing the archive. */
export function completeJezeroTrip(
  storage: TripStorage | null,
  trip: JezeroTrip,
  arrivedAt: number,
  previous: readonly JezeroTripSummary[],
): { summary: JezeroTripSummary; trips: JezeroTripSummary[] } {
  const trips = new Map(previous.map((entry) => [entry.id, entry]));
  for (const entry of readJezeroTrips(storage)) trips.set(entry.id, entry);
  let summary = trips.get(trip.id);
  if (!summary) {
    summary = { ...trip, arrivedAt };
    trips.set(trip.id, summary);
    try { storage?.setItem(JEZERO_TRIP_KEY_PREFIX + trip.id, JSON.stringify(summary)); }
    catch { /* The recap and archive stay available in the current session. */ }
  }
  return { summary, trips: [...trips.values()].sort(byArrival) };
}

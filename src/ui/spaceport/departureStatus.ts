import { flights } from '../../app/flightLink';
import type { JourneyRoute } from '../../app/journeyStatus';

export const JST_OFFSET_MS = 9 * 3_600_000;
/** The port's base id (its stable save and route key). */
export const PORT = 'cape';

export interface PortFlight {
  readonly number: string;
  readonly from: string;
  readonly to: string;
  readonly available: boolean;
}

/**
 * ready: the journey can be opened. reviewed: its destination was confirmed in this session. boarding: its boarding
 * pass is being opened. closed: the app would refuse to open it now. Nothing here is a schedule.
 */
export type FlightStatus = 'ready' | 'reviewed' | 'boarding' | 'closed';

export function flightStatus(flight: PortFlight, confirmed: string | null, opening: boolean): FlightStatus {
  if (opening) return 'boarding';
  if (!flight.available) return 'closed';
  return flight.to === confirmed ? 'reviewed' : 'ready';
}

/** The app's own flights that leave from here, each with whether its journey can be opened now. */
export function portDepartures(available: (route: JourneyRoute) => boolean): PortFlight[] {
  return flights
    .filter((f) => f.from === PORT)
    .map(({ number, from, to, route }) => ({ number, from, to, available: available(route) }));
}

/** Same flights in the same state? Compared every frame, so without allocating. */
export function sameFlights(a: readonly PortFlight[], b: readonly PortFlight[]): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((f, i) => f.number === b[i].number && f.to === b[i].to && f.from === b[i].from && f.available === b[i].available))
  );
}

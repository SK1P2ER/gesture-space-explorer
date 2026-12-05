// SPCE-LINE journey messages for the routes from Tanegashima, derived from the mission and scene each frame.

export const JOURNEY_ROUTE = { from: 'cape', to: 'jezero' } as const;
export const RETURN_ROUTE = { from: 'jezero', to: 'cape' } as const;
export const MOON_ROUTE = { from: 'cape', to: 'tranquility' } as const;
export const MOON_RETURN_ROUTE = { from: 'tranquility', to: 'cape' } as const;
export const JOURNEY_ROUTES = [JOURNEY_ROUTE, RETURN_ROUTE, MOON_ROUTE, MOON_RETURN_ROUTE] as const;
export type JourneyRoute = typeof JOURNEY_ROUTES[number];

/** departing: countdown and the launch presentation; transit: the flight; preparing: landing and the destination
 * scene getting ready; failed: the destination could not be prepared (recoverable); arrived: the destination is
 * interactive. */
export type JourneyPhase = 'departing' | 'transit' | 'preparing' | 'failed' | 'arrived';
export type PrepState = 'idle' | 'loading' | 'ready' | 'failed';

export interface JourneySnapshot {
  mode: string;
  /** The base you are at (BaseView, Launch) or landing on (Docking). */
  baseId: string | null;
  destinationId: string | null;
  countdown: boolean;
  presenting: boolean;
  trip: { from: string; to: string } | null;
  horizon: boolean;
  prep: PrepState;
}

/** Is this snapshot part of the route's departure or flight (the only ways onto the route)? */
function startsRoute(s: JourneySnapshot, route: JourneyRoute) {
  if (s.mode === 'launch') return s.baseId === route.from && s.destinationId === route.to;
  if (s.mode === 'travel') return s.trip?.from === route.from && s.trip?.to === route.to;
  return false;
}

/**
 * The phase for a snapshot. `onRoute` says the departure or flight was seen before docking and arrival.
 * Null: no journey message (other routes, a cancelled
 * departure, exploring, leaving).
 */
export function deriveJourney(s: JourneySnapshot, onRoute: boolean, route: JourneyRoute = JOURNEY_ROUTE): JourneyPhase | null {
  if (startsRoute(s, route)) return s.mode === 'launch' ? 'departing' : 'transit';
  if (!onRoute || s.baseId !== route.to) return null;
  if (s.mode === 'docking') return 'preparing';
  if (s.mode !== 'baseView' || s.horizon) return null;
  if (s.prep === 'ready') return 'arrived';
  if (s.prep === 'failed') return 'failed';
  return 'preparing';
}

/** Keeps the route across the frames where the snapshot alone can't tell (docking and arrival). */
export class JourneyTracker {
  route: JourneyRoute | null = null;
  phase: JourneyPhase | null = null;
  constructor(private readonly routes: readonly JourneyRoute[] = [JOURNEY_ROUTE, RETURN_ROUTE]) {}
  /** A saved approach may touch down on its first frame, so restore the route before updating the scene. */
  restoreApproach(fromId: string | undefined, toId: string) {
    this.route = this.routes.find(({ from, to }) => from === fromId && to === toId) ?? null;
  }
  update(s: JourneySnapshot): JourneyPhase | null {
    this.route = this.routes.find((route) => startsRoute(s, route)) ?? this.route;
    const phase = this.route ? deriveJourney(s, true, this.route) : null;
    if (phase === null) this.route = null;
    this.phase = phase;
    return phase;
  }
  /** Ends the journey (exploring started): later frames show nothing until the route starts again. */
  end() { this.route = null; this.phase = null; }
}

export type JourneySim = 'none' | 'slow' | 'fail';

/**
 * Getting the destination ready after touchdown. Ready once the scene has been interactive for two updates in a row
 * (it exists and a frame was drawn between). A simulation (?journeysim=slow|fail, dev or ?debug) delays it, or fails
 * the first attempt; Try again (retry) starts a new attempt.
 */
export class DestinationPrep {
  state: PrepState = 'idle';
  attempts = 0;
  private startedAt = 0;
  private seen = 0;
  constructor(readonly sim: JourneySim = 'none', readonly delayMs = 4000) {}
  begin(now: number) { this.state = 'loading'; this.startedAt = now; this.seen = 0; this.attempts++; }
  retry(now: number) { if (this.state === 'failed') this.begin(now); }
  fail() { if (this.state === 'loading') this.state = 'failed'; }
  reset() { this.state = 'idle'; this.attempts = 0; this.seen = 0; }
  update(now: number, interactive: boolean) {
    if (this.state !== 'loading') return;
    this.seen = interactive ? this.seen + 1 : 0;
    if (this.sim !== 'none' && now - this.startedAt < this.delayMs) return;
    if (this.sim === 'fail' && this.attempts === 1) { this.state = 'failed'; return; }
    if (this.seen >= 2) this.state = 'ready';
  }
}

export function parseJourneySim(search: string, allowed: boolean): JourneySim {
  if (!allowed) return 'none';
  const v = new URLSearchParams(search).get('journeysim');
  return v === 'slow' || v === 'fail' ? v : 'none';
}

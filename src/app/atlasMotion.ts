import type { Vec2 } from '../gestures/perception';

type Phase = 'idle' | 'near' | 'scanning' | 'locked' | 'fist' | 'lost';

// Presentation only. Rendering between camera samples must never earn dwell
// time, move hit targets, or release a booking.
export class AtlasMotion {
  /** Zero for desktop and outside the mobile atlas. */
  mobileIntervalMs = 0;
  private shown: Vec2 | null = null;
  private lastFrame = 0;
  private locked = false;
  private releasedAt = -Infinity;

  reset() {
    this.mobileIntervalMs = 0;
    this.shown = null;
    this.locked = false;
    this.releasedAt = -Infinity;
  }

  hold(point: Vec2, state: 'near' | 'scanning') {
    return { pointer: this.shown ?? point, state };
  }

  frame(now: number, point: Vec2 | null, phase: Phase, reduced: boolean) {
    if (!point) {
      this.reset();
      return { pointer: null, state: undefined };
    }
    const dt = now - this.lastFrame;
    this.lastFrame = now;
    const previous = this.shown;
    const pinned = phase === 'locked' || phase === 'fist';
    if (this.locked && !pinned && phase !== 'lost') this.releasedAt = now;
    if (phase !== 'lost') this.locked = pinned;

    let state: Phase | 'moving' = phase;
    let pointer = point;
    if (previous && !reduced && dt >= 0 && dt < 150) {
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      const distance = Math.hypot(dx, dy);
      if (phase === 'lost') pointer = previous;
      else if (phase !== 'fist' && distance > .0005) {
        // Short ease out of a lock. Fast sweeps otherwise catch up sooner.
        const sweep = Math.min(1, distance / .13);
        const baseTau = pinned ? 24 : now - this.releasedAt < 100 ? 30 : 27 - 11 * sweep;
        // Space sparse mobile updates over several display frames. Settle
        // within one detection interval, faster on sweeps and target lock.
        const slowTau = Math.min(84, this.mobileIntervalMs * .26) * (1 - .35 * sweep);
        const tau = pinned ? baseTau : Math.max(baseTau, slowTau);
        const gain = 1 - Math.exp(-dt / tau);
        pointer = { x: previous.x + gain * dx, y: previous.y + gain * dy };
        if (phase === 'idle' && distance > .006) state = 'moving';
      }
    }
    this.shown = pointer;
    return { pointer, state };
  }
}

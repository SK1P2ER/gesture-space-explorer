import type { Delegate } from './handTracker';

// Increment only after submitting the actual 3D scene. RAF can keep firing
// while the governor skips draws. No dashboard or GPU readback required.
let presentations = 0;
export function recordHandPresentation() { presentations++; }

/** Retain aggregate pressure per hand-count and delegate for this page only.
 * A score of 1 meets both 30 submitted FPS and 120 ms worker turnaround.
 * A new selection can happen only on the next explicit camera start. */
export class LiveDelegateScore {
  private scores = new Map<number, Partial<Record<Delegate, number>>>();

  observe(count: number, delegate: Delegate) {
    let previous = 0, first = 0, initialFrames = 0;
    const ages: number[] = [];
    return (start: number, end: number, positive: boolean) => {
      const age = end - start;
      if (!positive || !Number.isFinite(age) || age < 0 || age > 250) {
        ages.length = 0;
        previous = 0;
        return;
      }
      if (!previous || end <= previous || end - previous > 500) {
        first = end;
        initialFrames = presentations;
        ages.length = 0;
      }
      previous = end;
      ages.push(age);
      if (ages.length < 24 || (end - first < 2000 && ages.length < 120)) return;
      previous = 0;
      const frames = presentations - initialFrames;
      if (frames <= 0 || end - first < 2000) return;
      const fps = 1000 * frames / (end - first);
      const p95 = ages.sort((a, b) => a - b)[Math.ceil(ages.length * 0.95) - 1];
      const pressure = Math.max(30 / fps, p95 / 120);
      const scores = this.scores.get(count) ?? {};
      const old = scores[delegate];
      scores[delegate] = old === undefined ? pressure : (old + pressure) / 2;
      this.scores.set(count, scores);
    };
  }

  choose(count: number, preferred: Delegate): Delegate {
    const scores = this.scores.get(count);
    const other = preferred === 'CPU' ? 'GPU' : 'CPU';
    const current = scores?.[preferred], alternative = scores?.[other];
    // Only trial the unmeasured delegate if the synthetic winner misses
    // a budget by >10%. Require a clear advantage once both have run.
    if (current === undefined) return preferred;
    return current > 1.1 * (alternative ?? 1) ? other : preferred;
  }
}

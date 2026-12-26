export interface FrameSnapshot {
  readonly samples: number;
  readonly fps: number | null;
  readonly medianMs: number | null;
  readonly p95Ms: number | null;
}

/**
 * Cadence of frames submitted by the app, measured on the page clock.
 * Record once per actual render, including the time spent skipping callbacks
 * in paced modes. Display scan-out and GPU completion are outside this metric.
 */
export class FrameMetrics {
  private readonly intervals = new Float64Array(120);
  private previous: number | null = null;
  private count = 0;
  private next = 0;

  reset(): void {
    this.previous = null;
    this.count = 0;
    this.next = 0;
  }

  record(nowMs: number): void {
    if (!Number.isFinite(nowMs) || nowMs < 0 || nowMs === this.previous) return;
    const last = this.previous;
    this.previous = nowMs;
    if (last === null) return;
    const dt = nowMs - last;
    // Start a new window after suspension or a clock reset. Keep shorter
    // hitches in the sample so the overlay exposes their cost.
    if (dt < 0 || dt >= 1000) {
      this.count = 0;
      this.next = 0;
      return;
    }
    this.intervals[this.next] = dt;
    this.next = (this.next + 1) % this.intervals.length;
    this.count = Math.min(this.count + 1, this.intervals.length);
  }

  /** Sort a copy only on dashboard refresh. Earlier snapshots remain independent. */
  snapshot(): FrameSnapshot {
    const n = this.count;
    if (!n) return { samples: 0, fps: null, medianMs: null, p95Ms: null };
    const sorted = this.intervals.slice(0, n).sort();
    const elapsed = sorted.reduce((sum, ms) => sum + ms, 0);
    const mid = Math.floor(n / 2);
    return {
      samples: n,
      fps: (1000 * n) / elapsed,
      medianMs: n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
      p95Ms: sorted[Math.ceil(n * 0.95) - 1], // nearest rank, as in FrameTimes
    };
  }
}

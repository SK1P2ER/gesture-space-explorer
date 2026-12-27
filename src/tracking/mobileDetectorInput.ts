const INPUT_EDGES = [640, 480, 384] as const;

/** Each tracker run starts at full detail. At 15 Hz the total budget is
 * 67 ms. Leave room for the camera clock, rendering and message dispatch.
 * Recover only after sustained headroom so a transient spike cannot cause
 * resolution oscillation. This affects the detector, never the preview. */
export class DetectorBudget {
  private tier = 0;
  private slow = 0;
  private fast = 0;

  get edge() { return INPUT_EDGES[this.tier]; }

  record(ms: number) {
    this.slow = ms > 50 ? this.slow + 1 : 0;
    this.fast = ms >= 0 && ms <= 30 ? this.fast + 1 : 0;
    if (this.slow >= 3) {
      this.tier = Math.min(this.tier + 1, INPUT_EDGES.length - 1);
      this.slow = 0;
    } else if (this.fast >= 60) {
      this.tier = Math.max(this.tier - 1, 0);
      this.fast = 0;
    }
  }
}

/** Redmi Auto only. Use repeated late replies as a load signal, never as a
 * device temperature reading. Acquire both hands at full detail and reduce
 * only the transfer surface while both remain visible. */
export class TwoHandBudget {
  // Lite can meet the latency limit and still miss the 12 Hz cadence
  // budget. Reduce only after sustained pressure and keep hysteresis.
  private readonly busyMs: number;
  private readonly recoveryMs: number;

  constructor(lite = false) {
    this.busyMs = lite ? 1000 / 12 : 120;
    this.recoveryMs = lite ? 60 : 90;
  }

  private reduced = false;
  private slow = 0;
  private fast = 0;
  // Saturating load score. Six severe replies (or seven with one quick
  // reply between them) avoid waiting for 12 consecutive late frames.
  private pressure = 0;
  private costlyPairs = 0;
  private retryAt = 0;
  private last = -Infinity;

  get edge() { return this.reduced ? 320 : 384; }

  record(ms: number, hands: number, now: number, cpuMs = 0) {
    const interrupted = now - this.last > 500 || now <= this.last;
    this.last = now;
    if (interrupted) this.costlyPairs = this.pressure = this.slow = this.fast = 0;
    if (hands !== 2 || ms > 250 || !(ms >= 0) || (interrupted && this.reduced)) {
      this.restore(now);
      return;
    }
    if (this.reduced) {
      this.fast = ms <= this.recoveryMs ? this.fast + 1 : 0;
      if (this.fast >= 60) this.restore(now);
    } else {
      this.slow = now >= this.retryAt && ms > this.busyMs ? this.slow + 1 : 0;
      this.pressure = now < this.retryAt ? 0 : Math.max(0, this.pressure + (ms > 160 ? 1 : -1));
      // A detector that alone exceeds the latency target for four
      // successive pairs needs relief sooner than sporadic dispatch lag.
      // Never infer CPU load from a delayed copy or a stale result.
      this.costlyPairs = now >= this.retryAt && cpuMs > this.busyMs && ms > this.busyMs ? this.costlyPairs + 1 : 0;
      if (this.costlyPairs >= 4 || this.slow >= 12 || this.pressure >= 6) this.reduced = true;
    }
  }

  private restore(now: number) {
    // A dropout at reduced detail must not trigger a rapid resize loop.
    if (this.reduced) this.retryAt = now + 15_000;
    this.reduced = false;
    this.costlyPairs = this.pressure = this.slow = this.fast = 0;
  }
}

/**
 * A camera can ignore the ideal 640x480 constraints. Keep the full field of
 * view, but avoid feeding a 1080p/4K surface into each synchronous detection.
 * The scratch canvas is never attached to the DOM or shared with photo code.
 */
export class MobileDetectorInput {
  private context?: CanvasRenderingContext2D;
  private unavailable = false;

  detect<T>(video: HTMLVideoElement, run: (source: HTMLVideoElement | HTMLCanvasElement) => T, edge = 640): T {
    const { videoWidth: w, videoHeight: h } = video;
    const longest = Math.max(w, h);
    if (this.unavailable || !w || !h || longest <= edge) return run(video);
    const width = Math.max(1, Math.round(edge * w / longest));
    const height = Math.max(1, Math.round(edge * h / longest));
    let ctx: CanvasRenderingContext2D;
    try {
      const surface = this.context ?? document.createElement('canvas').getContext('2d');
      if (!surface) throw new Error('No detector canvas');
      ctx = this.context = surface;
      if (ctx.canvas.width !== width) ctx.canvas.width = width;
      if (ctx.canvas.height !== height) ctx.canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
    } catch {
      // A browser declining the optimization must not disconnect the camera.
      this.unavailable = true;
      this.dispose();
      return run(video);
    }
    try {
      return run(ctx.canvas);
    } finally {
      ctx.clearRect(0, 0, width, height);
    }
  }

  dispose() {
    if (this.context) {
      this.context.canvas.width = 0;
      this.context = undefined;
    }
  }
}

const ENTRY = [0.09, 0.2, 0.36, 0.65];

/** Distance and frame budget are independent. Only the Sun's effects are reduced. */
export class SolarLod {
  private distance = 0;
  private ceiling = 4;
  private elapsed = 0;
  private frames = 0;
  private goodWindows = 0;
  private mode = -1;

  /** Off-screen and hidden intervals must not lower the next visible sample. */
  suspend() {
    this.elapsed = this.frames = this.goodWindows = 0;
  }

  update(diameterFraction: number, dtSeconds: number, mobile: boolean, tracking: boolean): number {
    const size = Number.isFinite(diameterFraction) ? Math.max(0, diameterFraction) : 0;
    // Enter at the nominal boundary but leave only after shrinking by 8%.
    while (this.distance < ENTRY.length && size >= ENTRY[this.distance]) this.distance++;
    while (this.distance > 0 && size < ENTRY[this.distance - 1] * 0.92) this.distance--;

    // Give inference priority over the most expensive passes, even before timing settles.
    const desired = Math.min(this.distance, tracking ? (mobile ? 2 : 1) : 4);
    const mode = desired + Number(mobile) * 5 + Number(tracking) * 10;
    // A camera-bound Lite session can shed all eruptions. On exit the GPU
    // budget changes immediately, so re-evaluate detail from the visible size.
    if (mobile && !tracking && this.mode >= 10) this.ceiling = 4;
    if (mode !== this.mode || !(dtSeconds > 0 && dtSeconds <= 0.25)) {
      this.mode = mode;
      this.suspend();
      return Math.min(desired, this.ceiling);
    }

    this.elapsed += dtSeconds;
    this.frames++;
    if (this.elapsed >= 1) {
      const fps = this.frames / this.elapsed;
      // A 60 Hz desktop display should not lose effects solely due to vsync.
      const budget = mobile ? (desired <= 1 || tracking ? 45 : 30) : 60;
      const current = Math.min(desired, this.ceiling);
      if (fps < budget * 0.92 && current > 0) {
        this.ceiling = current - 1;
        this.goodWindows = 0;
      } else if (fps >= budget * 0.98 && this.ceiling < 4) {
        if (++this.goodWindows >= 4) {
          this.ceiling++;
          this.goodWindows = 0;
        }
      } else {
        this.goodWindows = 0;
      }
      this.frames = this.elapsed = 0;
    }
    return Math.min(desired, this.ceiling);
  }
}

/** The mobile governor may present only a subset of animation callbacks. */
export class SolarCadence {
  private previousMs = Number.NaN;
  private level = -1;
  private interval = 0;
  private next = 0;

  suspend() {
    this.previousMs = Number.NaN;
    this.level = -1;
  }

  elapsed(nowMs: number): number {
    const dt = (nowMs - this.previousMs) / 1000;
    this.previousMs = nowMs;
    // Discard tab resumes and avoid replaying missed simulation steps.
    return dt > 0 && dt <= 0.25 ? dt : 0;
  }

  /** Only throttle effects. Keep transforms and picking live on every presentation. */
  due(time: number, level: number, tracking: boolean, reduced: boolean): boolean {
    const interval = reduced ? Infinity : level === 0 ? 1 / 15 : tracking ? 1 / 30 : 0;
    if (this.level !== level || interval !== this.interval) {
      this.level = level;
      this.interval = interval;
      this.next = time + interval;
      return true;
    }
    if (time + 0.001 < this.next) return false;
    // Preserve phase under small display jitter and never enqueue catch-up draws.
    this.next = time >= this.next + interval ? time + interval : this.next + interval;
    return true;
  }
}

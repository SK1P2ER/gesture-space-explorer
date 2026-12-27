/** A worker can keep the screen at 60 Hz even when input is far behind.
 * Gate supersampling separately. These timings are from detector dispatch
 * through gesture processing, not sensor-to-display latency. */
export class HandHeadroom {
  private last = -Infinity;
  private streak = 0;
  private misses = 0;
  private ready = false;

  reset() {
    this.last = -Infinity;
    this.streak = this.misses = 0;
    this.ready = false;
  }

  sample(start: number, finish: number) {
    const gap = finish - this.last;
    const age = finish - start;
    if (!Number.isFinite(age) || age < 0 || gap <= 0 || gap > 200) this.reset();
    this.last = finish;
    if (gap <= 80 && gap > 0 && age >= 0 && age <= 80) {
      this.misses = 0;
      if (++this.streak >= 10) this.ready = true;
    } else {
      this.streak = 0;
      if (++this.misses >= 2) this.ready = false;
    }
  }

  canUpscale(now: number) {
    return this.ready && now >= this.last && now - this.last <= 150;
  }
}

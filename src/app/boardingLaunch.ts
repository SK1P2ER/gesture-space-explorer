import type { PickerInput } from './destinationPicker';

/** Free boarding only. A visible, still palm separates the booking fist from launch. */
export class BoardingLaunch {
  waiting = true;
  progress = 0;
  private previous: number | null = null;
  private palmStart: number | null = null;
  private palmX = 0;
  private held = 0;
  private wasThumb = false;
  private fired = false;

  reset() {
    this.waiting = true;
    this.fired = false;
    this.previous = this.palmStart = null;
    this.interrupt();
  }

  private interrupt() {
    this.progress = this.held = 0;
    this.wasThumb = false;
  }

  observe(i: PickerInput, maxGapMs = 250) {
    if (this.fired) return false;
    const gap = this.previous === null ? 0 : i.t - this.previous;
    if (gap < 0 || gap > maxGapMs || !i.hand) this.reset();
    if (!i.hand) return false;
    this.previous = i.t;
    const raw = i.rawPose ?? i.pose;
    if (this.waiting) {
      if (raw !== 'palm' || i.pose !== 'palm' || i.thumbsUp || i.palmX === undefined) {
        this.palmStart = null;
      } else if (this.palmStart === null || Math.abs(i.palmX - this.palmX) > 0.08) {
        this.palmStart = i.t;
        this.palmX = i.palmX;
      } else if (i.t - this.palmStart >= 150) this.waiting = false;
      return false;
    }
    if (!i.boardingThumb || raw !== 'fist' || i.pose !== 'fist') {
      this.interrupt();
      return false;
    }
    if (this.wasThumb) this.held += Math.min(100, gap);
    this.wasThumb = true;
    this.progress = Math.min(1, this.held / 800);
    this.fired = this.progress === 1;
    return this.fired;
  }
}
